// Single admin endpoint: POST { action, ... } with header x-admin-password.
// Actions: list, update, reject, sign.
import { checkAdmin } from '../lib/http.js';
import { cleanName, cleanNickname } from '../lib/validate.js';
import { getStore } from '../lib/store.js';

const SIGN_SECONDS = 300;
const PATH_RE = /^(avatars|wins)\/\d+\.png$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  const authError = checkAdmin(req);
  if (authError) return res.status(401).json({ error: authError });

  const body = req.body || {};
  try {
    const store = await getStore();
    switch (body.action) {
      case 'list':
        return res.json({ rows: await store.list() });

      case 'update': {
        const id = Number(body.id);
        if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid id.' });
        const patch = {};
        if ('name' in body) {
          const r = cleanName(body.name);
          if (r.error) return res.status(400).json({ error: r.error });
          patch.name = r.value;
        }
        if ('nickname' in body) {
          const r = cleanNickname(body.nickname);
          if (r.error) return res.status(400).json({ error: r.error });
          patch.nickname = r.value;
        }
        if ('loaded' in body) patch.loaded = Boolean(body.loaded);
        return res.json({ row: await store.update(id, patch) });
      }

      case 'reject': {
        const id = Number(body.id);
        if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid id.' });
        await store.remove(id);
        return res.json({ ok: true });
      }

      case 'sign': {
        const paths = Array.isArray(body.paths) ? body.paths : [];
        if (!paths.length || paths.length > 1000 || !paths.every((p) => PATH_RE.test(p))) {
          return res.status(400).json({ error: 'Invalid paths.' });
        }
        return res.json({ urls: await store.sign(paths, SIGN_SECONDS) });
      }

      default:
        return res.status(400).json({ error: 'Unknown action.' });
    }
  } catch (err) {
    console.error('admin failed', err);
    return res.status(500).json({ error: err.message || 'Server error.' });
  }
}
