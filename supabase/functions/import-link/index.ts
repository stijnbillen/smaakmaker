// T-041 / R-038: fetches the description of a Facebook page for the recipe import.
// Only the public key and the caller's own token are used (no service-role key); the attempt counter is the
// security-definer function import_fetch_claim() in the database.
import { checkFacebookUrl, fetchPageText } from '../_shared/facebookLink.ts';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
// Test seam: only honoured against the local stack, so a cloud deployment can never be redirected by it.
const TEST_ORIGIN = Deno.env.get('IMPORT_LINK_TEST_ORIGIN') ?? '';
const LOCAL_STACK = SUPABASE_URL === 'http://kong:8000';

function rewrite(url: URL): URL {
  if (!TEST_ORIGIN || !LOCAL_STACK) return url;
  return new URL(`${url.pathname}${url.search}`, TEST_ORIGIN);
}

/** The signed-in user's token, verified by the Auth service. The anon key is a valid JWT but has no user. */
async function isSignedIn(authorization: string | null): Promise<boolean> {
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, authorization } });
    if (!res.ok) return false;
    const user = await res.json();
    return typeof user?.id === 'string' && user.id !== '';
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method' });

  const authorization = req.headers.get('authorization');
  if (!(await isSignedIn(authorization))) return json(401, { error: 'unauthorized' });

  let target: unknown;
  try {
    target = (await req.json())?.url;
  } catch {
    return json(400, { error: 'badRequest' });
  }
  if (typeof target !== 'string') return json(400, { error: 'badRequest' });
  const url = checkFacebookUrl(target);
  if (!url) return json(400, { error: 'notFacebook' });

  let allowed: boolean;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/import_fetch_claim`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, authorization: authorization as string, 'content-type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) return json(503, { error: 'unavailable' });
    allowed = (await res.json()) === true;
  } catch {
    return json(503, { error: 'unavailable' });
  }
  if (!allowed) return json(429, { error: 'tooMany' });

  const result = await fetchPageText(url, { fetch, rewrite });
  return json(200, result);
});
