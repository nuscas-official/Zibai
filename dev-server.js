// Local stand-in for Vercel: serves public/ and runs the api/ handlers.
// Uses Supabase if SUPABASE_URL/SUPABASE_SERVICE_KEY are set (e.g. in .env),
// otherwise the local file store in .data/.
import http from 'node:http';
import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');
if (!process.env.ADMIN_PASSWORD) {
  process.env.ADMIN_PASSWORD = 'admin';
  console.log('ADMIN_PASSWORD not set; using "admin" for local development.');
}

const { getStore } = await import('./lib/store.js');
const routes = {
  '/api/submit': (await import('./api/submit.js')).default,
  '/api/admin': (await import('./api/admin.js')).default,
};

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.resolve('public');
const MAX_BODY = 4.5 * 1024 * 1024; // Vercel's request limit
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) reject(Object.assign(new Error('Body too large'), { status: 413 }));
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function decorate(res) {
  res.status = (code) => ((res.statusCode = code), res);
  res.json = (obj) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  decorate(res);
  const url = new URL(req.url, 'http://localhost');
  try {
    if (routes[url.pathname]) {
      const raw = await readBody(req);
      req.body = raw.length && /json/.test(req.headers['content-type'] || '') ? JSON.parse(raw) : {};
      return await routes[url.pathname](req, res);
    }

    if (url.pathname === '/api/file') {
      const store = await getStore();
      const q = url.searchParams;
      const data = store.readSigned && (await store.readSigned(q.get('path'), q.get('exp'), q.get('sig')));
      if (!data) return res.status(403).json({ error: 'Invalid or expired link.' });
      res.setHeader('Content-Type', 'image/png');
      return res.end(data);
    }

    let file = path.join(PUBLIC, decodeURIComponent(url.pathname));
    if (!file.startsWith(PUBLIC)) return res.status(403).end();
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    if (!path.extname(file)) file += '.html';
    const data = await fs.readFile(file);
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  } catch (err) {
    if (err.code === 'ENOENT') return res.status(404).end('Not found');
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

server.listen(PORT, () => {
  console.log(`Zibai dev server: http://localhost:${PORT}  (admin: /admin)`);
});
