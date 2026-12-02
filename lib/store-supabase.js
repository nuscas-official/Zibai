import { createClient } from '@supabase/supabase-js';
import { avatarPath, winPath } from './store.js';

const BUCKET = process.env.SUPABASE_BUCKET || 'entries';
const COLUMNS = 'id,name,nickname,pixels,has_win,loaded,created_at,updated_at';

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function check({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

export default {
  async insert(row) {
    return check(await db.from('submissions').insert(row).select(COLUMNS).single());
  },

  async upload(path, buffer) {
    check(await db.storage.from(BUCKET).upload(path, buffer, { contentType: 'image/png', upsert: true }));
  },

  async list() {
    return check(await db.from('submissions').select(COLUMNS).order('id', { ascending: true }));
  },

  async update(id, patch) {
    const data = { ...patch, updated_at: new Date().toISOString() };
    return check(await db.from('submissions').update(data).eq('id', id).select(COLUMNS).single());
  },

  async remove(id) {
    await db.storage.from(BUCKET).remove([avatarPath(id), winPath(id)]);
    check(await db.from('submissions').delete().eq('id', id));
  },

  async sign(paths, expiresIn) {
    const data = check(await db.storage.from(BUCKET).createSignedUrls(paths, expiresIn));
    return data.map((d) => ({ path: d.path, url: d.signedUrl, error: d.error || null }));
  },
};
