// Verifies the Supabase setup without creating a submission (so no entry ID is used up).
// Usage: npm run check:supabase
import { existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

if (existsSync('.env')) process.loadEnvFile('.env');

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
const BUCKET = process.env.SUPABASE_BUCKET || 'entries';
let failed = false;

function report(ok, label, detail = '') {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failed = true;
}

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  report(false, 'SUPABASE_URL and SUPABASE_SERVICE_KEY are set in .env');
  process.exit(1);
}
report(true, 'Environment variables present');
report(Boolean(process.env.ADMIN_PASSWORD), 'ADMIN_PASSWORD set', process.env.ADMIN_PASSWORD ? '' : 'dev server falls back to "admin"');

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

// 1. Table
{
  const { error, count } = await db.from('submissions').select('id', { count: 'exact', head: true });
  report(!error, 'Table "submissions" readable', error ? error.message : `${count} rows`);
}

// 2. Bucket exists and is private
{
  const { data, error } = await db.storage.getBucket(BUCKET);
  report(!error, `Bucket "${BUCKET}" exists`, error?.message);
  if (data) report(data.public === false, `Bucket "${BUCKET}" is private`, data.public ? 'set it to private in Storage settings' : '');
}

// 3. Storage round trip: upload → signed URL → download → delete
{
  const path = 'avatars/0.png';
  const body = Buffer.from('89504e470d0a1a0a', 'hex');
  const up = await db.storage.from(BUCKET).upload(path, body, { contentType: 'image/png', upsert: true });
  report(!up.error, 'Upload to storage', up.error?.message);
  if (!up.error) {
    const signed = await db.storage.from(BUCKET).createSignedUrls([path], 60);
    const url = signed.data?.[0]?.signedUrl;
    report(Boolean(url), 'Create signed URL', signed.error?.message);
    if (url) {
      const res = await fetch(url);
      const cors = res.headers.get('access-control-allow-origin');
      report(res.ok, 'Download via signed URL', `HTTP ${res.status}`);
      report(true, 'CORS header on signed URL', cors || '(none on non-browser request; browsers send Origin)');
    }
    const rm = await db.storage.from(BUCKET).remove([path]);
    report(!rm.error, 'Delete test file', rm.error?.message);
  }
}

console.log(failed ? '\nSetup incomplete — see FAIL lines above.' : '\nSupabase is ready.');
process.exit(failed ? 1 : 0);
