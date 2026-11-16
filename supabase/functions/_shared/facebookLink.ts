// Shared by the import-link Edge Function (Deno) and the client/tests (Vite, Vitest).
// No imports and no Deno or DOM globals beyond the web standards (URL, fetch, AbortController, streams).

export const FACEBOOK_HOSTS: readonly string[] = ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch'];

export const DESCRIPTION_MAX = 10_000;

/** The address when it is https on one of the Facebook hosts, without credentials or a port; otherwise null. */
export function checkFacebookUrl(raw: string): URL | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  // The raw authority is checked too: URL drops a default port (:443) and an empty userinfo ("@").
  const m = /^https:\/\/([^/?#]*)/i.exec(s);
  if (!m) return null;
  if (m[1].includes('@') || m[1].includes(':')) return null;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') return null;
  return FACEBOOK_HOSTS.includes(url.hostname) ? url : null;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
      return String.fromCodePoint(code);
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });
}

/** The value of attribute `name` in one tag's attribute text, or null. */
function attribute(tag: string, name: string): string | null {
  const re = new RegExp(`(?:^|[\\s"'/])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  const m = re.exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
}

function metaContent(html: string, key: 'og:description' | 'description'): string | null {
  for (const m of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = m[1];
    const id = (attribute(attrs, 'property') ?? attribute(attrs, 'name') ?? '').trim().toLowerCase();
    if (id !== key) continue;
    const content = attribute(attrs, 'content');
    if (content !== null) return content;
  }
  return null;
}

function toPlain(value: string): string {
  let s = decodeEntities(value);
  s = s.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<\/?[a-z!][^>]*>/gi, '');
  s = s.replace(/\r\n?/g, '\n');
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
  return s.trim();
}

/** The description of a page as plain text: og:description, else the description meta tag; null when empty. */
export function extractDescription(html: string): string | null {
  for (const key of ['og:description', 'description'] as const) {
    const raw = metaContent(html, key);
    if (raw === null) continue;
    const plain = toPlain(raw);
    if (plain !== '') return Array.from(plain).slice(0, DESCRIPTION_MAX).join('');
  }
  return null;
}

export interface FetchPageOptions {
  fetch: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Test seam: turns a checked Facebook address into the address that is really asked for. */
  rewrite?: (url: URL) => URL;
}

export type FetchPageResult = { text: string } | { error: 'fetchFailed' };

const FAILED: FetchPageResult = { error: 'fetchFailed' };

/** Reads at most maxBytes of the body; stops at the limit without reading on. */
async function readLimited(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  const all = new Uint8Array(Math.min(total, maxBytes));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, Math.max(0, all.length - at));
    all.set(part, at);
    at += part.length;
  }
  // Not fatal: a multi-byte character cut at the limit just becomes U+FFFD.
  return new TextDecoder('utf-8').decode(all);
}

/** Fetches a Facebook page and returns its description. Redirects stay inside the Facebook hosts. */
export async function fetchPageText(start: URL, opts: FetchPageOptions): Promise<FetchPageResult> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const maxBytes = opts.maxBytes ?? 1_048_576;
  const maxRedirects = opts.maxRedirects ?? 3;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // fetch and the body read both honour the signal; the race covers a stand-in that does not.
  const aborted = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('timeout'))));
  aborted.catch(() => undefined);
  const work = async (): Promise<FetchPageResult> => {
    let current = start;
    for (let hops = 0; ; hops += 1) {
      const target = opts.rewrite ? opts.rewrite(current) : current;
      const res = await opts.fetch(target.href, {
        redirect: 'manual',
        signal: controller.signal,
        // One-off requests: no pooled keep-alive connection that outlives the call (a server that wants to shut down would wait for it).
        headers: { connection: 'close' },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        res.body?.cancel().catch(() => undefined);
        if (!location || hops >= maxRedirects) return FAILED;
        let next: URL | null = null;
        try {
          next = checkFacebookUrl(new URL(location, current).href);
        } catch {
          next = null;
        }
        if (!next) return FAILED;
        current = next;
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        res.body?.cancel().catch(() => undefined);
        return FAILED;
      }
      const text = extractDescription(await readLimited(res, maxBytes));
      return text === null ? FAILED : { text };
    }
  };
  try {
    return await Promise.race([work(), aborted]);
  } catch {
    return FAILED;
  } finally {
    clearTimeout(timer);
  }
}
