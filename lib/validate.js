// Shared input checks for /api/submit and admin edits.

export const SIZE = 32;
export const PIXEL_BYTES = SIZE * SIZE * 4; // 1024 RGBA values
export const NAME_MAX = 24; // open question in the plan; adjust once decided
export const WIN_MAX_BYTES = 1.5 * 1024 * 1024;
export const WIN_W = 640;
export const WIN_H = 480;

const NICK_RE = /^[A-Z0-9]{3}$/;

export function cleanName(raw) {
  if (typeof raw !== 'string') return { error: 'Name is required.' };
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!name) return { error: 'Name is required.' };
  if ([...name].length > NAME_MAX) return { error: `Name must be at most ${NAME_MAX} characters.` };
  return { value: name };
}

export function cleanNickname(raw) {
  if (typeof raw !== 'string') return { error: 'Nickname is required.' };
  const nick = raw.trim().toUpperCase();
  if (!NICK_RE.test(nick)) return { error: 'Nickname must be exactly 3 letters or digits (A–Z, 0–9).' };
  return { value: nick };
}

// Pixels arrive as base64 of 4096 bytes. Alpha must be 0 or 255, and fully
// transparent cells must be rgba(0,0,0,0) so exports are clean.
export function decodePixels(b64) {
  if (typeof b64 !== 'string') return { error: 'Pixel data missing.' };
  const buf = Buffer.from(b64, 'base64');
  if (buf.length !== PIXEL_BYTES) return { error: 'Pixel data must be 32×32 RGBA.' };
  let opaque = 0;
  for (let i = 0; i < buf.length; i += 4) {
    const a = buf[i + 3];
    if (a === 255) opaque++;
    else if (a !== 0 || buf[i] || buf[i + 1] || buf[i + 2]) return { error: 'Invalid pixel colour.' };
  }
  if (opaque === 0) return { error: 'The avatar is empty.' };
  return { value: buf };
}

// Reads width/height from a PNG's IHDR chunk without decoding it.
export function pngDimensions(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 24 || sig.some((b, i) => buf[i] !== b)) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export function decodeWin(b64) {
  if (b64 == null || b64 === '') return { value: null };
  if (typeof b64 !== 'string') return { error: 'Invalid win image.' };
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > WIN_MAX_BYTES) return { error: 'Win image is larger than 1.5 MB.' };
  const dim = pngDimensions(buf);
  if (!dim) return { error: 'Win image must be a PNG.' };
  if (dim.width !== WIN_W || dim.height !== WIN_H) return { error: 'Win image must be 640×480.' };
  return { value: buf };
}

export function validateSubmission(body) {
  if (!body || typeof body !== 'object') return { error: 'Invalid request.' };
  const name = cleanName(body.name);
  if (name.error) return name;
  const nickname = cleanNickname(body.nickname);
  if (nickname.error) return nickname;
  const pixels = decodePixels(body.pixels);
  if (pixels.error) return pixels;
  const win = decodeWin(body.win);
  if (win.error) return win;
  return { name: name.value, nickname: nickname.value, pixels: pixels.value, win: win.value };
}
