import { describe, expect, it } from 'vitest';
import { checkFacebookUrl, extractDescription, FACEBOOK_HOSTS, fetchPageText } from '../../supabase/functions/_shared/facebookLink';

// T-041 / R-038, the pure module shared by the Edge Function and the client. No network: `fetch` is a stand-in.

describe('crit. 3: only Facebook hosts over https', () => {
  const valid = [
    'https://facebook.com/x',
    'https://www.facebook.com/reel/123',
    'https://m.facebook.com/story.php?id=1',
    'https://web.facebook.com/x',
    'https://fb.watch/abc/',
    'https://WWW.FACEBOOK.COM/x',
    '  https://www.facebook.com/x  ',
  ];
  const invalid = [
    'https://example.com/recept',
    'http://www.facebook.com/x',
    'https://facebook.com.evil.example/x',
    'https://evilfacebook.com/x',
    'https://notfb.watch/x',
    'https://sub.www.facebook.com/x',
    'https://203.0.113.5/x',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://user:pw@www.facebook.com/x',
    'https://@facebook.com',
    'https://www.facebook.com@evil.example/x',
    'https://www.facebook.com:8443/x',
    'https://facebook.com:443/x',
    'https://localhost/x',
    'https://facebook.com./x',
    'javascript:alert(1)',
    'ftp://facebook.com/x',
    'www.facebook.com/x',
    'dit is geen adres',
    '',
    '   ',
  ];

  it('lists exactly the five allowed hosts', () => {
    expect([...FACEBOOK_HOSTS].sort()).toEqual(['facebook.com', 'fb.watch', 'm.facebook.com', 'web.facebook.com', 'www.facebook.com']);
  });

  it.each(valid)('accepts %s', (raw) => {
    const url = checkFacebookUrl(raw);
    expect(url).not.toBeNull();
    expect(url!.protocol).toBe('https:');
    expect(FACEBOOK_HOSTS).toContain(url!.hostname);
  });

  it.each(invalid)('refuses %j', (raw) => {
    expect(checkFacebookUrl(raw)).toBeNull();
  });
});

describe('crit. 5: reading the description from HTML', () => {
  const meta = (attrs: string) => `<meta ${attrs}>`;
  const html = (...tags: string[]) => `<!doctype html><html><head>${tags.join('')}</head><body></body></html>`;

  it('og:description wins over description, in either order in the page', () => {
    const og = meta('property="og:description" content="OG"');
    const plain = meta('name="description" content="PLAIN"');
    expect(extractDescription(html(plain, og))).toBe('OG');
    expect(extractDescription(html(og, plain))).toBe('OG');
  });

  it('without og: the description is used', () => {
    expect(extractDescription(html(meta('name="description" content="PLAIN"')))).toBe('PLAIN');
  });

  it('the order of the attributes does not matter', () => {
    expect(extractDescription(html(meta('content="A" property="og:description"')))).toBe('A');
    expect(extractDescription(html(meta('content="B" name="description"')))).toBe('B');
    expect(extractDescription(html('<meta content="C" property="og:description" />'))).toBe('C');
  });

  it('HTML entities become characters', () => {
    const got = extractDescription(html(meta('property="og:description" content="Tom &amp; Jerry&#039;s&#10;regel 2 &#x1F9C5; &quot;x&quot;"')));
    expect(got).toBe('Tom & Jerry\'s\nregel 2 🧅 "x"');
  });

  it('tags inside the description are removed and a script never reaches the result', () => {
    const got = extractDescription(html(meta('property="og:description" content="Hallo &lt;b&gt;vet&lt;/b&gt; &lt;script&gt;alert(1)&lt;/script&gt;wereld"')));
    expect(got).not.toBeNull();
    expect(got).not.toMatch(/<\/?(b|script)/i);
    expect(got).toContain('Hallo');
    expect(got).toContain('vet');
    expect(got).toContain('wereld');
  });

  it('control characters go, line ends are normalised to \\n', () => {
    const got = extractDescription(html(meta('property="og:description" content="a&#0;b&#7;c&#13;&#10;d"')));
    expect(got).toBe('abc\nd');
  });

  it('no description, an empty one, or only spaces gives null', () => {
    expect(extractDescription(html())).toBeNull();
    expect(extractDescription(html(meta('property="og:description" content=""')))).toBeNull();
    expect(extractDescription(html(meta('property="og:description" content="   "')))).toBeNull();
    expect(extractDescription('')).toBeNull();
  });

  it('more than 10.000 characters is cut at 10.000 code points (emoji count once)', () => {
    const got = extractDescription(html(meta(`property="og:description" content="${'🍅'.repeat(10_050)}"`)));
    expect(Array.from(got!)).toHaveLength(10_000);
    const exact = extractDescription(html(meta(`property="og:description" content="${'x'.repeat(10_000)}"`)));
    expect(exact).toHaveLength(10_000);
  });
});

describe('crit. 4, 5: fetchPageText with a stand-in fetch', () => {
  const page = (desc: string | null) =>
    `<html><head>${desc === null ? '' : `<meta property="og:description" content="${desc}">`}</head></html>`;
  const redirect = (to: string, status = 302) => new Response(null, { status, headers: { location: to } });
  const ok = (body: string) => new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
  const start = new URL('https://www.facebook.com/start');

  /** A fetch that serves the given responses in order and remembers the addresses it was asked for. */
  function sequence(...responses: Array<Response | (() => Response)>) {
    const asked: string[] = [];
    const fn = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      const next = responses[asked.length - 1];
      if (!next) throw new Error('unexpected extra request');
      return typeof next === 'function' ? next() : next;
    }) as typeof fetch;
    return { fn, asked };
  }

  it('a plain page gives its description', async () => {
    const s = sequence(ok(page('Hallo')));
    expect(await fetchPageText(start, { fetch: s.fn })).toEqual({ text: 'Hallo' });
  });

  it('3 redirects within the host list work', async () => {
    const s = sequence(
      redirect('https://m.facebook.com/a'),
      redirect('https://web.facebook.com/b'),
      redirect('https://fb.watch/c'),
      ok(page('Klaar')),
    );
    expect(await fetchPageText(start, { fetch: s.fn })).toEqual({ text: 'Klaar' });
    expect(s.asked).toHaveLength(4);
  });

  it('4 redirects fail', async () => {
    const s = sequence(
      redirect('https://m.facebook.com/a'),
      redirect('https://m.facebook.com/b'),
      redirect('https://m.facebook.com/c'),
      redirect('https://m.facebook.com/d'),
      ok(page('Te laat')),
    );
    expect(await fetchPageText(start, { fetch: s.fn })).toEqual({ error: 'fetchFailed' });
    expect(s.asked.length).toBeLessThanOrEqual(4);
  });

  it.each(['https://evil.example/', 'http://www.facebook.com/x', 'https://www.facebook.com@evil.example/'])(
    'a redirect to %s fails without asking for it',
    async (target) => {
      const s = sequence(redirect(target), ok(page('Mag niet')));
      expect(await fetchPageText(start, { fetch: s.fn })).toEqual({ error: 'fetchFailed' });
      expect(s.asked).toEqual([start.href]);
    },
  );

  it('a relative Location is resolved against the current address', async () => {
    const s = sequence(redirect('/elders?x=1'), ok(page('Relatief')));
    expect(await fetchPageText(start, { fetch: s.fn })).toEqual({ text: 'Relatief' });
    expect(s.asked[1]).toBe('https://www.facebook.com/elders?x=1');
  });

  it('a redirect without Location fails', async () => {
    const s = sequence(new Response(null, { status: 302 }));
    expect(await fetchPageText(start, { fetch: s.fn })).toEqual({ error: 'fetchFailed' });
  });

  it('crit. 6: an error status, an empty body and a page without description all fail', async () => {
    expect(await fetchPageText(start, { fetch: sequence(new Response('boom', { status: 500 })).fn })).toEqual({ error: 'fetchFailed' });
    expect(await fetchPageText(start, { fetch: sequence(ok('')).fn })).toEqual({ error: 'fetchFailed' });
    expect(await fetchPageText(start, { fetch: sequence(ok(page(null))).fn })).toEqual({ error: 'fetchFailed' });
  });

  it('a network error fails', async () => {
    const fn = (async () => {
      throw new TypeError('network');
    }) as typeof fetch;
    expect(await fetchPageText(start, { fetch: fn })).toEqual({ error: 'fetchFailed' });
  });

  it('too slow (answer never comes) fails within the time limit', async () => {
    const fn = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })) as typeof fetch;
    const t0 = Date.now();
    expect(await fetchPageText(start, { fetch: fn, timeoutMs: 80 })).toEqual({ error: 'fetchFailed' });
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('too slow while reading the body (stream stalls) also fails within the time limit', async () => {
    const fn = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
        },
      });
      return new Response(body, { status: 200 });
    }) as typeof fetch;
    const t0 = Date.now();
    expect(await fetchPageText(start, { fetch: fn, timeoutMs: 80 })).toEqual({ error: 'fetchFailed' });
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('a huge answer is not read beyond the byte limit, and without description in it the result is a failure', async () => {
    let pulled = 0;
    const chunk = new Uint8Array(1024).fill(120); // "x"
    const fn = (async () => {
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += chunk.length;
          controller.enqueue(chunk);
          if (pulled > 50 * 1024 * 1024) controller.close(); // safety stop: a bug must not hang the test
        },
      });
      return new Response(body, { status: 200 });
    }) as typeof fetch;
    const res = await fetchPageText(start, { fetch: fn, maxBytes: 100_000 });
    expect(res).toEqual({ error: 'fetchFailed' });
    // some read-ahead of the stream is fine; reading on to many times the limit is not
    expect(pulled).toBeLessThan(100_000 + 256 * 1024);
  });

  it('the default limit is 1 MB', async () => {
    let pulled = 0;
    const chunk = new Uint8Array(64 * 1024).fill(120);
    const fn = (async () => {
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += chunk.length;
          controller.enqueue(chunk);
          if (pulled > 20 * 1024 * 1024) controller.close();
        },
      });
      return new Response(body, { status: 200 });
    }) as typeof fetch;
    expect(await fetchPageText(start, { fetch: fn })).toEqual({ error: 'fetchFailed' });
    expect(pulled).toBeGreaterThanOrEqual(1_048_576);
    expect(pulled).toBeLessThan(1_048_576 + 1024 * 1024);
  });

  it('crit. 8 (test seam): rewrite changes only what is asked for; the redirect check still uses the Facebook address', async () => {
    const s = sequence(ok(page('Omgeleid')));
    const res = await fetchPageText(start, {
      fetch: s.fn,
      rewrite: (u: URL) => new URL(`http://127.0.0.1:54399${u.pathname}${u.search}`),
    });
    expect(res).toEqual({ text: 'Omgeleid' });
    expect(s.asked).toEqual(['http://127.0.0.1:54399/start']);
  });

  it('the text that comes back is plain text, at most 10.000 characters', async () => {
    const s = sequence(ok(page('🍅'.repeat(12_000))));
    const res = await fetchPageText(start, { fetch: s.fn });
    expect('text' in res && Array.from(res.text)).toHaveLength(10_000);
  });
});
