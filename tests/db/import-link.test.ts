import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { anonClient, anonKey, assertSupabaseUp, createTestUser, deleteTestUser, supabaseUrl, type TestUser } from '../helpers/supabase-admin';
import { sql } from '../helpers/pg';
import { ensureFakeFacebook, fakeFacebookCount, fakeFacebookLink, resetFakeFacebook } from '../helpers/fake-facebook';

// T-041 / R-038 against the local Supabase and the LOCAL Edge Function (`supabase start` / `supabase functions serve`).
// Facebook is the fake server on port 54399 (the function is pointed at it by IMPORT_LINK_TEST_ORIGIN); real Facebook is never asked.
const minestrone = readFileSync('tests/fixtures/import-minestrone.txt', 'utf8');
const onionSauce = readFileSync('tests/fixtures/import-onion-sauce.txt', 'utf8');
const plain = (s: string): string => s.replace(/\r\n/g, '\n').trim();

interface Answer {
  status: number;
  body: { text?: string; error?: string } | null;
}

async function call(token: string | null, url: unknown, headers: Record<string, string> = {}): Promise<Answer> {
  const res = await fetch(`${supabaseUrl()}/functions/v1/import-link`, {
    method: 'POST',
    headers: {
      apikey: anonKey(),
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify({ url }),
  });
  const raw = await res.text();
  let body: Answer['body'] = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

describe('import-link Edge Function (R-038)', () => {
  let user: TestUser;
  let fake: Server | null = null;

  const rows = async (): Promise<number> =>
    Number((await sql<{ n: string }>(`select count(*)::text as n from public.import_fetches where user_id = '${user.id}'`))[0].n);
  const clearRows = (): Promise<unknown> => sql(`delete from public.import_fetches where user_id = '${user.id}'`);
  const seed = (n: number, ageHours = 1): Promise<unknown> =>
    sql(
      `insert into public.import_fetches (id, user_id, fetched_at)
       select gen_random_uuid(), '${user.id}', now() - interval '${ageHours} hours' from generate_series(1, ${n})`,
    );
  const ask = (path: string) => call(user.session.access_token, fakeFacebookLink(path));

  beforeAll(async () => {
    await assertSupabaseUp();
    fake = await ensureFakeFacebook();
    user = await createTestUser('ilnk');
  });

  afterAll(async () => {
    if (user) await deleteTestUser(user);
    await new Promise<void>((done) => (fake ? fake.close(() => done()) : done()));
  });

  // Every test starts with an unused counter, so the 20 of one test are never used up by another (shared users).
  beforeEach(async () => {
    await clearRows();
    await resetFakeFacebook();
  });

  describe('crit. 2: only for signed-in users', () => {
    const forged = (): string => {
      const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
      return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', exp: Math.floor(Date.now() / 1000) - 3600 })}.${'a'.repeat(43)}`;
    };
    const tampered = (): string => {
      const [h, p] = user.session.access_token.split('.');
      return `${h}.${p}.${'b'.repeat(43)}`;
    };

    it.each([
      ['no Authorization header', () => null],
      ['only the public (anon) key as token', () => anonKey()],
      ['a forged, expired token', forged],
      ['a real token with a broken signature', tampered],
    ])('%s gives 401, fetches nothing and counts nothing', async (_name, token) => {
      const res = await call(token(), fakeFacebookLink('/minestrone'));
      expect(res.status).toBe(401);
      expect(await fakeFacebookCount()).toBe(0);
      expect(await rows()).toBe(0);
    });

    it('a valid token works (the 401 above is not a general failure)', async () => {
      const res = await ask('/minestrone');
      expect(res.status).toBe(200);
    });
  });

  describe('crit. 3: only Facebook addresses', () => {
    it.each([
      'https://example.com/recept',
      'http://www.facebook.com/minestrone',
      'https://facebook.com.evil.example/minestrone',
      'https://127.0.0.1/x',
      'https://user:pw@www.facebook.com/x',
      'https://www.facebook.com:8443/x',
      'https://facebook.com:443/x',
      'https://localhost/x',
      'dit is geen adres',
      '',
    ])('%j is refused with notFacebook, nothing fetched, nothing counted', async (url) => {
      const res = await call(user.session.access_token, url);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'notFacebook' });
      expect(await fakeFacebookCount()).toBe(0);
      expect(await rows()).toBe(0);
    });

    it('a body without a string url is refused too', async () => {
      const res = await call(user.session.access_token, 42);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expect(await fakeFacebookCount()).toBe(0);
      expect(await rows()).toBe(0);
    });
  });

  describe('crit. 1, 8: the text of the two examples', () => {
    it('example 1 comes back as the fixture text, and the attempt is counted', async () => {
      const res = await ask('/minestrone');
      expect(res.status).toBe(200);
      expect(res.body?.text).toBe(plain(minestrone));
      expect(await rows()).toBe(1);
    });

    it('example 2 comes back as the fixture text', async () => {
      const res = await ask('/onion-sauce');
      expect(res.body?.text).toBe(plain(onionSauce));
    });
  });

  describe('crit. 4: redirects', () => {
    it('to another Facebook page works', async () => {
      const res = await ask('/redirect-ok');
      expect(res.body?.text).toBe(plain(minestrone));
    });

    it('to a non-Facebook address gives fetchFailed', async () => {
      const res = await ask('/redirect-away');
      expect(res.body).toEqual({ error: 'fetchFailed' });
    });
  });

  describe('crit. 5, 6: limits and failures all give fetchFailed, and count as an attempt', () => {
    it.each(['/error', '/login', '/empty', '/big', '/nergens'])('%s', async (path) => {
      const res = await ask(path);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ error: 'fetchFailed' });
      expect(await rows()).toBe(1);
    });

    it('a page that answers after 12 s fails after about 10 s', async () => {
      const t0 = Date.now();
      const res = await ask('/slow');
      const took = Date.now() - t0;
      expect(res.body).toEqual({ error: 'fetchFailed' });
      expect(took).toBeGreaterThan(8_000);
      expect(took).toBeLessThan(11_800);
    }, 30_000);
  });

  describe('crit. 7: at most 20 attempts per 24 hours', () => {
    it('with 20 attempts in the last 24 hours the 21st gives tooMany, fetches nothing and adds no row', async () => {
      await seed(20);
      const res = await ask('/minestrone');
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: 'tooMany' });
      expect(await fakeFacebookCount()).toBe(0);
      expect(await rows()).toBe(20);
    });

    it('19 recent attempts still allow one more, and then the next is refused', async () => {
      await seed(19);
      expect((await ask('/minestrone')).status).toBe(200);
      expect(await rows()).toBe(20);
      expect((await ask('/minestrone')).status).toBe(429);
    });

    it('an attempt older than 24 hours does not count', async () => {
      await seed(19);
      await sql(`insert into public.import_fetches (id, user_id, fetched_at) values (gen_random_uuid(), '${user.id}', now() - interval '25 hours')`);
      expect((await ask('/minestrone')).status).toBe(200);
    });

    it('failed attempts count: 20 failed ones fill the allowance', async () => {
      for (let i = 0; i < 20; i += 1) expect((await ask('/login')).body).toEqual({ error: 'fetchFailed' });
      expect((await ask('/minestrone')).status).toBe(429);
    }, 60_000);

    it('25 calls at the same moment never get more than 20 through', async () => {
      const answers = await Promise.all(Array.from({ length: 25 }, () => ask('/login')));
      const refused = answers.filter((a) => a.status === 429).length;
      expect(answers.length - refused).toBeLessThanOrEqual(20);
      expect(await rows()).toBeLessThanOrEqual(20);
      expect(refused).toBeGreaterThanOrEqual(5);
    }, 60_000);

    it('the count is per user: another user starts at zero', async () => {
      await seed(20);
      const other = await createTestUser('ilnk2');
      try {
        const res = await call(other.session.access_token, fakeFacebookLink('/minestrone'));
        expect(res.status).toBe(200);
      } finally {
        await deleteTestUser(other);
      }
    });

    it('the signed-in user cannot read, insert, change or delete the table through the API', async () => {
      await seed(1);
      const select = await user.client.from('import_fetches').select('*');
      expect(select.error).not.toBeNull();
      expect(select.data ?? []).toHaveLength(0);
      const insert = await user.client.from('import_fetches').insert({ user_id: user.id });
      expect(insert.error).not.toBeNull();
      const update = await user.client.from('import_fetches').update({ fetched_at: '2000-01-01' }).eq('user_id', user.id);
      expect(update.error).not.toBeNull();
      const del = await user.client.from('import_fetches').delete().eq('user_id', user.id);
      expect(del.error).not.toBeNull();
      expect(await rows()).toBe(1);
    });

    it('anon can neither read the table nor call the counting function', async () => {
      const anon = anonClient();
      const select = await anon.from('import_fetches').select('*');
      expect(select.error).not.toBeNull();
      const claim = await anon.rpc('import_fetch_claim');
      expect(claim.error).not.toBeNull();
    });
  });
});
