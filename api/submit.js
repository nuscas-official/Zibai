import { validateSubmission } from '../lib/validate.js';
import { encodeAvatar } from '../lib/png.js';
import { getStore, avatarPath, winPath } from '../lib/store.js';
import { clientIp, rateLimited } from '../lib/http.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  if (rateLimited(clientIp(req))) return res.status(429).json({ error: 'Too many submissions. Wait a minute and try again.' });

  const input = validateSubmission(req.body);
  if (input.error) return res.status(400).json({ error: input.error });

  try {
    const store = await getStore();
    const avatar = encodeAvatar(input.pixels);
    const row = await store.insert({
      name: input.name,
      nickname: input.nickname,
      pixels: input.pixels.toString('base64'),
      has_win: Boolean(input.win),
    });
    try {
      await store.upload(avatarPath(row.id), avatar);
      if (input.win) await store.upload(winPath(row.id), input.win);
    } catch (err) {
      await store.remove(row.id).catch(() => {});
      throw err;
    }
    return res.status(200).json({ id: row.id, nickname: row.nickname });
  } catch (err) {
    console.error('submit failed', err);
    return res.status(500).json({ error: 'Could not save your entry. Please try again.' });
  }
}
