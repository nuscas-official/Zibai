// Development-only store: rows in .data/db.json, files in .data/files/.
// Signed URLs point at /api/file on the dev server.
import { promises as fs } from 'node:fs';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { avatarPath, winPath } from './store.js';

const ROOT = path.resolve('.data');
const DB = path.join(ROOT, 'db.json');
const FILES = path.join(ROOT, 'files');
const SECRET = randomBytes(32);

let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn, fn));

async function readDb() {
  try {
    return JSON.parse(await fs.readFile(DB, 'utf8'));
  } catch {
    return { seq: 0, rows: [] };
  }
}

async function writeDb(data) {
  await fs.mkdir(ROOT, { recursive: true });
  await fs.writeFile(DB, JSON.stringify(data));
}

function signature(p, exp) {
  return createHmac('sha256', SECRET).update(`${p}:${exp}`).digest('hex');
}

function safeFile(p) {
  if (!/^(avatars|wins)\/\d+\.png$/.test(p)) return null;
  return path.join(FILES, p);
}

export default {
  insert: (row) =>
    serial(async () => {
      const data = await readDb();
      const now = new Date().toISOString();
      const full = { id: ++data.seq, loaded: false, created_at: now, updated_at: now, ...row };
      data.rows.push(full);
      await writeDb(data);
      return full;
    }),

  async upload(p, buffer) {
    const file = safeFile(p);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, buffer);
  },

  async list() {
    return (await readDb()).rows;
  },

  update: (id, patch) =>
    serial(async () => {
      const data = await readDb();
      const row = data.rows.find((r) => r.id === id);
      if (!row) throw new Error('Not found.');
      Object.assign(row, patch, { updated_at: new Date().toISOString() });
      await writeDb(data);
      return row;
    }),

  remove: (id) =>
    serial(async () => {
      const data = await readDb();
      data.rows = data.rows.filter((r) => r.id !== id);
      await writeDb(data);
      for (const p of [avatarPath(id), winPath(id)]) await fs.rm(safeFile(p), { force: true });
    }),

  async sign(paths, expiresIn) {
    const exp = Math.floor(Date.now() / 1000) + expiresIn;
    return paths.map((p) => ({
      path: p,
      url: `/api/file?path=${encodeURIComponent(p)}&exp=${exp}&sig=${signature(p, exp)}`,
      error: null,
    }));
  },

  // Used by the dev server's /api/file route.
  async readSigned(p, exp, sig) {
    const file = safeFile(p);
    if (!file || !sig || Number(exp) < Date.now() / 1000) return null;
    const a = Buffer.from(signature(p, exp));
    const b = Buffer.from(String(sig));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      return await fs.readFile(file);
    } catch {
      return null;
    }
  },
};
