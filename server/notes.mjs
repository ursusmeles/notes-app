import { createHash } from 'node:crypto';
import { attachLive } from './live.mjs';
import { createReadStream, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { receiveAttachment, sendAttachment } from './attachments.mjs';
import { attachmentLimit } from '../shared/attachments.mjs';
import { notebookArchiveLimit } from '../shared/notebookArchive.mjs';
import { openNotebooks } from './notebooks.mjs';
import { openStore, RequestError } from './store.mjs';
import { searchPhotos, trackCover } from './unsplash.mjs';
import { serveDemo } from './staticDemo.mjs';

const directory = resolve(process.env.NOTES_DATA || 'data');
mkdirSync(directory, { recursive: true, mode: 0o700 });
const store = openStore(resolve(directory, 'notes.sqlite'));

async function jsonBody(req, max) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new RequestError(415, 'Expected JSON');
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > max) throw new RequestError(413, 'Request exceeds size limit');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new RequestError(400, 'Invalid JSON'); }
}
const [command, name] = process.argv.slice(2);
if (command) {
  try {
    const notebooks = openNotebooks(directory, store);
    try {
      if (command === 'notebook-creation-key') console.log(notebooks.replaceCreationKey());
      else if (!['pair', 'revoke'].includes(command) || !name?.trim()) throw new Error('Use pair NAME or revoke NAME');
      else if (command === 'pair') console.log(notebooks.pairLegacy(name.trim()));
      else console.log(notebooks.revokeLegacy(name.trim()) ? 'Device revoked.' : 'Unknown device.');
    } finally { notebooks.close(); }
  } finally { store.close(); }
} else {
  const notebooks = openNotebooks(directory, store);
  const root = resolve('dist');
  // Publication must never turn a successful offline sync into a failed write.
  function publish(task) {
    try { task(); } catch (error) { console.error('Website publication failed:', error.name); }
  }
  setInterval(() => publish(() => notebooks.websites.publishDue()), 5000).unref();
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
    '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
  const bearer = req => /^Bearer ((?:create_)?[A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '')?.[1];
  const demoHost = process.env.NOTES_DEMO_HOST?.toLowerCase();
  const serve = createServer(async (req, res) => {
    // Match the dedicated virtual host before any API, share or private asset route.
    if (demoHost && req.headers.host?.split(':', 1)[0].toLowerCase() === demoHost) {
      return serveDemo(req, res);
    }
    const reply = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      if (req.url === '/health' && req.method === 'GET') return reply(200, { service: 'notes-sync', version: 1 });
      const website = /^\/api\/notes\/([A-Za-z0-9-]{1,128})\/website$/.exec(req.url);
      const publicWebsite = /^\/api\/websites\/([a-f0-9]{32})$/.exec(req.url);
      if (publicWebsite) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        if (req.method !== 'GET') return reply(405);
        const feed = notebooks.websites.publicSite(publicWebsite[1]);
        return feed ? reply(200, feed) : reply(404);
      }
      const publicShare = /^\/api\/shares\/([A-Za-z0-9_-]{16})$/.exec(req.url);
      if (publicShare) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        if (req.method !== 'GET') return reply(405);
        const note = notebooks.shares.publicNote(publicShare[1]);
        return note ? reply(200, note) : reply(404);
      }
      const noteShare = /^\/api\/notes\/([A-Za-z0-9-]{1,128})\/share$/.exec(req.url);
      const attachment = /^\/api\/attachments\/([a-f0-9]{64})$/.exec(req.url);
      if (attachment) {
        if (req.headers.origin === 'https://localhost') {
          res.setHeader('Access-Control-Allow-Origin', 'https://localhost');
          res.setHeader('Vary', 'Origin');
        }
        if (req.method === 'OPTIONS') {
          res.setHeader('Access-Control-Allow-Methods', 'GET, PUT');
          res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
          return reply(204);
        }
        const notebook = notebooks.authorize(bearer(req));
        if (!notebook) return reply(401);
        const files = resolve(directory, 'attachments', notebook.id);
        if (req.method === 'GET') return sendAttachment(files, attachment[1], res) || reply(404);
        if (req.method !== 'PUT') return reply(405);
        if (Number(req.headers['content-length']) > attachmentLimit) return reply(413);
        if (req.headers['content-type'] !== 'application/octet-stream') return reply(415);
        await receiveAttachment(files, attachment[1], req);
        return reply(204);
      }
      const delta = req.url === '/api/sync-v4';
      const coverSync = delta || req.url === '/api/sync-v3';
      const syncPath = req.url === '/api/sync' || req.url === '/api/sync-v2' || coverSync;
      const manageNotebook = /^\/api\/notebooks\/([a-f0-9-]{36})\/access$/.exec(req.url);
      const importPath = req.url === '/api/notebooks/import';
      const enrollPath = req.url === '/api/notebooks/device';
      const notebookPath = req.url === '/api/notebooks' || req.url === '/api/notebooks/current' || manageNotebook || importPath || enrollPath;
      const unsplashUrl = req.url?.startsWith('/api/unsplash/') ? new URL(req.url, 'http://localhost') : null;
      const history = /^\/api\/notes\/([a-zA-Z0-9-]{1,128})\/history(?:\/([a-f0-9]{64}))?$/.exec(req.url);
      if (history || syncPath || notebookPath || unsplashUrl || noteShare || website) {
        // The Android WebView is cross-origin. The desktop app uses the API on its own origin.
        if (req.headers.origin === 'https://localhost') {
          res.setHeader('Access-Control-Allow-Origin', 'https://localhost');
          res.setHeader('Vary', 'Origin');
        }
        if (req.method === 'OPTIONS') {
          res.setHeader('Access-Control-Allow-Methods', notebookPath ? 'GET, POST, PATCH' : 'GET, POST');
          res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
          return reply(204);
        }
        const token = bearer(req);
        if (!token) return reply(401);
        if (manageNotebook) {
          if (!['GET', 'PATCH'].includes(req.method)) return reply(405);
          if (!notebooks.canCreate(token)) return reply(403);
          const change = req.method === 'PATCH' ? await jsonBody(req, 2048) : undefined;
          return reply(200, notebooks.manage(manageNotebook[1], token, change));
        }
        if (importPath) {
          if (req.method !== 'POST') return reply(405);
          if (!notebooks.canCreate(token)) return reply(403);
          return reply(201, notebooks.importArchive(await jsonBody(req, notebookArchiveLimit + 2048), token));
        }
        if (req.url === '/api/notebooks' && req.method === 'POST') {
          if (!notebooks.canCreate(token)) return reply(403);
          return reply(201, notebooks.create(await jsonBody(req, 2048), token));
        }
        const notebook = notebooks.authorize(token);
        if (!notebook) return reply(401);
        if (history) {
          if (req.method !== 'GET') return reply(405);
          const data = notebooks.useStore(notebook, db => history[2] ? db.version(history[1], history[2]) : db.history(history[1]));
          return data ? reply(200, history[2] ? { note: data } : { versions: data }) : reply(404);
        }
        if (website) {
          if (!['GET', 'POST'].includes(req.method)) return reply(405);
          const action = req.method === 'POST' ? await jsonBody(req, 512 * 1024 + 1024) : undefined;
          if (notebooks.authorize(token)?.id !== notebook.id) return reply(401);
          const status = notebooks.websites.manage(notebook, website[1], action);
          if (action?.action === 'connect' || action?.action === 'connectBlog') {
            notify(notebook.id, notebooks.useStore(notebook, db => db.info().revision));
          }
          return reply(200, status);
        }
        if (noteShare) {
          if (!['GET', 'POST'].includes(req.method)) return reply(405);
          const action = req.method === 'POST' ? await jsonBody(req, 2048) : undefined;
          if (notebooks.authorize(token)?.id !== notebook.id) return reply(401);
          return reply(200, notebooks.shares.manage(notebook, noteShare[1], action));
        }
        if (enrollPath) {
          if (req.method !== 'POST') return reply(405);
          return reply(200, notebooks.enroll(token, await jsonBody(req, 2048)));
        }
        if (unsplashUrl) {
          if (unsplashUrl.pathname === '/api/unsplash/photos' && req.method === 'GET') {
            return reply(200, await searchPhotos(unsplashUrl.searchParams));
          }
          if (unsplashUrl.pathname === '/api/unsplash/selection' && req.method === 'POST') {
            await trackCover(await jsonBody(req, 4096));
            return reply(204);
          }
          return reply(404);
        }
        if (notebookPath) {
          if (req.url === '/api/notebooks/current' && req.method === 'GET') {
            return reply(200, notebooks.info(token));
          }
          if (req.url === '/api/notebooks/current' && req.method === 'PATCH') {
            return reply(200, notebooks.rename(notebook, await jsonBody(req, 2048), token));
          }
          return reply(405);
        }
        if (req.method === 'GET') {
          return reply(200, notebooks.useStore(notebook, db => ({ ...db.info(), databaseProtocol: 2, coverProtocol: 1, deltaProtocol: 1, collaborationProtocol: 1 })));
        }
        if (req.method !== 'POST') return reply(405);
        const payload = await jsonBody(req, 16 * 1024 * 1024);
        if (notebooks.authorize(token)?.id !== notebook.id) return reply(401);
        const result = notebooks.useStore(notebook, db => {
          const before = db.info().revision;
          const clientId = delta && typeof payload?.clientId === 'string' && /^[a-f0-9-]{36}$/.test(payload.clientId)
            ? createHash('sha256').update(token + ':' + payload.clientId).digest('hex') : undefined;
          const synced = db.sync(payload, req.url !== '/api/sync', coverSync, delta, clientId);
          if (synced && synced.revision !== before) notify(notebook.id, synced.revision, token, payload.clientId);
          if (payload.changes.length) publish(() => notebooks.websites.synced(notebook, db));
          return synced;
        });
        return result ? reply(200, result) : reply(204);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405);
      const path = new URL(req.url, 'http://localhost').pathname;
      const sharePage = /^\/s\/[A-Za-z0-9_-]{16}$/.test(path);
      if (!sharePage && !['/', '/manifest.webmanifest', '/revision.txt', '/service-worker.js'].includes(path) &&
          !/^\/(assets|icons|licenses)\/[\w.-]+$/.test(path)) return reply(404);
      const file = resolve(root, path === '/' || sharePage ? 'index.html' : path.slice(1));
      if (!file.startsWith(root + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) return reply(404);
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:; connect-src 'self' https: wss: ws://localhost:* ws://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
      if (path.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      if (sharePage) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (!(error instanceof RequestError)) console.error('Notes request failed:', error.name);
      reply(error instanceof RequestError ? error.status : 500);
    }
  });
  const notify = attachLive(serve, notebooks, demoHost);
  serve.requestTimeout = 30_000;
  serve.listen(Number(process.env.PORT || 8787), process.env.NOTES_BIND || '127.0.0.1');
}
