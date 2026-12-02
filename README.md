# Zibai

Participants draw a 32×32 avatar on their phone and submit it; the operator reviews entries in `/admin` and downloads PNGs to load into the game. See `Zibai Implementation Plan.md`.

## Run locally

```
npm install
npm run dev
```

- Participant page: http://localhost:3000
- Admin: http://localhost:3000/admin (password `admin` unless `ADMIN_PASSWORD` is set)

Without Supabase settings the dev server stores everything in `.data/` (delete the folder to reset). Copy `.env.example` to `.env` and fill in the Supabase values to use the real backend locally.

## Layout

| Path | Purpose |
|---|---|
| `public/index.html`, `public/js/app.js` | Submission flow: draw → details → optional profile image → preview → submit |
| `public/js/editor.js` | Pixel editor (pencil, eraser, fill, eyedropper, undo/redo, grid) |
| `public/js/crop.js` | 4:3 crop → 640×480 PNG in the browser |
| `public/admin.html`, `public/js/admin.js` | Gallery, rename, loaded flag, reject, downloads + zips (JSZip) |
| `api/submit.js` | Validates input, builds the avatar PNG (pngjs), stores row + files |
| `api/admin.js` | `POST { action: list \| update \| reject \| sign }`, header `x-admin-password` |
| `lib/store*.js` | Supabase store, or the local `.data/` store for development |
| `supabase/schema.sql` | Table + private `entries` bucket |
| `dev-server.js` | Local stand-in for Vercel |

## Deploy

1. Create a Supabase project and run `supabase/schema.sql` in the SQL editor.
2. Import the folder into Vercel (framework preset: Other).
3. Set env vars: `ADMIN_PASSWORD`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` (service role key), optionally `SUPABASE_BUCKET`, `RATE_LIMIT_PER_MIN`.

Check the setup any time with `npm run check:supabase` (uses `.env`; creates no entries).

Before the event, clear test entries and restart numbering at #0001 by deleting any test files in the `entries` bucket and running in the SQL editor:

```sql
truncate public.submissions restart identity;
```
