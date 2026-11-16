// Test-only: a local stand-in for Facebook (T-041 / R-038). Real Facebook is never asked.
// Runs as its own process (`node tests/helpers/fake-facebook.ts`, started by playwright.config.ts) or inside a test
// process through ensureFakeFacebook(). Only erasable TypeScript and node built-ins, so node can run it directly.
//
// Paths: /minestrone and /onion-sauce (og:description = the fixture text), /login (no description), /error (500),
// /empty (200, empty body), /slow (answers after 12 s), /redirect-ok (to another fake Facebook page),
// /redirect-away (to a non-Facebook address), /big (more than 1 MB, no description).
// Control: GET /__count (requests seen, excluding /__ paths), GET /__reset.
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';

export const FAKE_FACEBOOK_PORT = 54399;
/** Where the browser/test process reaches the fake server. */
export const FAKE_FACEBOOK_LOCAL = `http://127.0.0.1:${FAKE_FACEBOOK_PORT}`;
/** The Facebook address a user would paste for a fake page (the function rewrites it to the fake origin). */
export const fakeFacebookLink = (path: string): string => `https://www.facebook.com${path}`;

const encode = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
    .replace(/\r?\n/g, '&#10;');

const page = (description: string | null): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>Facebook</title>` +
  (description === null ? '' : `<meta property="og:description" content="${encode(description)}">`) +
  `</head><body>Log in to Facebook</body></html>`;

export function startFakeFacebook(): Promise<Server> {
  const minestrone = readFileSync('tests/fixtures/import-minestrone.txt', 'utf8');
  const onion = readFileSync('tests/fixtures/import-onion-sauce.txt', 'utf8');
  let count = 0;
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path === '/__count') {
      res.end(String(count));
      return;
    }
    if (path === '/__reset') {
      count = 0;
      res.end('0');
      return;
    }
    count += 1;
    const html = (body: string) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    };
    switch (path) {
      case '/minestrone':
        return html(page(minestrone));
      case '/onion-sauce':
        return html(page(onion));
      case '/login':
        return html(page(null));
      case '/error':
        res.writeHead(500);
        return void res.end('boom');
      case '/empty':
        res.writeHead(200, { 'content-type': 'text/html' });
        return void res.end();
      case '/slow': {
        const timer = setTimeout(() => html(page(minestrone)), 12_000);
        res.on('close', () => clearTimeout(timer));
        return;
      }
      case '/redirect-ok':
        res.writeHead(302, { location: 'https://m.facebook.com/minestrone' });
        return void res.end();
      case '/redirect-away':
        res.writeHead(302, { location: 'https://evil.example/' });
        return void res.end();
      case '/big': {
        res.writeHead(200, { 'content-type': 'text/html' });
        const chunk = 'x'.repeat(64 * 1024);
        let sent = 0;
        const push = (): void => {
          while (sent < 3 * 1024 * 1024) {
            sent += chunk.length;
            if (!res.write(chunk)) return void res.once('drain', push);
          }
          res.end();
        };
        res.on('error', () => undefined);
        return push();
      }
      default:
        res.writeHead(404);
        return void res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(FAKE_FACEBOOK_PORT, '0.0.0.0', () => resolve(server));
  });
}

export const fakeFacebookCount = async (): Promise<number> =>
  Number(await (await fetch(`${FAKE_FACEBOOK_LOCAL}/__count`)).text());
export const resetFakeFacebook = async (): Promise<void> => {
  await (await fetch(`${FAKE_FACEBOOK_LOCAL}/__reset`)).text();
};

/** Starts the server in this process unless one already answers on the port (e.g. the Playwright one). */
export async function ensureFakeFacebook(): Promise<Server | null> {
  try {
    await fakeFacebookCount();
    return null;
  } catch {
    return startFakeFacebook();
  }
}

if (process.argv[1] && /fake-facebook\.ts$/.test(process.argv[1].replace(/\\/g, '/'))) {
  await startFakeFacebook();
  console.log(`fake facebook on ${FAKE_FACEBOOK_PORT}`);
}
