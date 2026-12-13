// Serve only the static demo build. No notebook database or server credentials.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { pipeline } from 'node:stream';
import { pathToFileURL } from 'node:url';

const root = resolve('dist-demo');
const types = {
  '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css',
  '.txt': 'text/plain', '.woff2': 'font/woff2', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.png': 'image/png',
};

export const server = createServer((request, response) => {
  const end = status => { response.writeHead(status); response.end(); };
  if (request.method !== 'GET' && request.method !== 'HEAD') return end(405);
  const path = request.url.split('?', 1)[0];
  const asset = /^\/(assets|icons|licenses)\/[\w.-]+$/.test(path);
  if (!asset && !['/', '/manifest.webmanifest', '/service-worker.js', '/revision.txt'].includes(path)) return end(404);
  const file = resolve(root, path === '/' ? 'index.html' : path.slice(1));
  const type = types[extname(file)];
  if (!type || !statSync(file, { throwIfNoEntry: false })?.isFile()) return end(404);
  response.writeHead(200, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Content-Security-Policy': "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
    'X-Notes-Demo': 'local',
  });
  if (request.method === 'HEAD') return response.end();
  pipeline(createReadStream(file), response, () => {});
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(Number(process.env.PORT ?? 4174), process.env.HOST ?? '127.0.0.1');
}
