// Picks the storage backend: Supabase when configured, otherwise a local
// file store under .data/ for development.
//
// Interface:
//   insert({ name, nickname, pixels, has_win }) -> row
//   upload(path, buffer)
//   list() -> rows
//   update(id, patch) -> row
//   remove(id)
//   sign(paths, expiresIn) -> [{ path, url }]

let storePromise;

export function getStore() {
  if (!storePromise) {
    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) {
      storePromise = import('./store-supabase.js').then((m) => m.default);
    } else if (process.env.VERCEL) {
      storePromise = Promise.reject(new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY must be set.'));
    } else {
      storePromise = import('./store-local.js').then((m) => m.default);
    }
  }
  return storePromise;
}

export const avatarPath = (id) => `avatars/${id}.png`;
export const winPath = (id) => `wins/${id}.png`;
