import { createHash, timingSafeEqual } from 'node:crypto';

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

// Best-effort per-IP limit. On Vercel each warm instance has its own memory,
// so this only stops bursts. Keep it generous: the whole venue may share one IP.
const hits = new Map();
export function rateLimited(ip, limit = Number(process.env.RATE_LIMIT_PER_MIN || 20)) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > limit;
}

export function checkAdmin(req) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return 'ADMIN_PASSWORD is not configured.';
  const given = String(req.headers['x-admin-password'] || '');
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b) ? null : 'Wrong password.';
}
