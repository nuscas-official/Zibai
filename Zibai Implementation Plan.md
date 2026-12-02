# Albedo — Implementation Plan

## Overview
On-site event, 2 days, ~100 submissions/day. Participants submit from their phones → Vercel + Supabase → admin gallery → operator downloads the PNGs and loads them into the game by hand (external proprietary program that only accepts PNG uploads).

**Outputs per entry**
- Avatar: transparent 32×32 RGBA PNG
- Win image (optional): 640×480 PNG

## Stack
- **Vercel (Hobby, free):** static site + serverless API functions
- **Supabase (free):** Postgres table + private Storage bucket
- **Libraries:** `pngjs` (server-side PNG encoding), `JSZip` (zips built in the browser). The pixel editor uses no library, just a plain canvas.

## Data
**Table `submissions`**
| column | notes |
|---|---|
| id | serial; zero-padded to 4 digits in filenames |
| name | character name |
| nickname | exactly 3 chars, A–Z / 0–9; editable by admin |
| pixels | 1024 RGBA values (~4 KB): source of truth for the avatar |
| has_win | bool |
| loaded | bool: "Loaded into game" |
| created_at, updated_at | |

**Storage**
- `avatars/{id}.png`: built once by the server when the entry is submitted
- `wins/{id}.png`: 640×480, made in the browser

Nothing is upscaled or stored as a thumbnail.

## Submission flow (participant)
1. Draw on the 32×32 grid (the draft autosaves to localStorage)
2. Enter name + 3-letter nickname
3. Optional: upload a win image → crop to 4:3 → resized to 640×480 → PNG (all in the browser)
4. Preview → submit → confirmation screen shows the entry # and nickname

## Server (Vercel functions)
The browser never talks to Supabase directly. Only the functions do, using the service key.
- `POST /api/submit`
  - checks: 1024 valid colours, nickname format, name length; win PNG is 640×480 and ≤ 1.5 MB
  - builds the avatar PNG (RGBA) from the pixel data
  - inserts the row and uploads the files
  - basic per-IP rate limit
- Admin endpoints (one shared password): list, rename, set loaded, reject, and issue short-lived signed download URLs

## Pixel editor
- **Transparency:** every cell starts as `rgba(0,0,0,0)`, and the eraser sets cells back to that
- **MVP:**
  - pencil, eraser, fill, eyedropper
  - undo/redo using full-grid snapshots (4 KB each)
  - fixed palette + colour picker, clear, grid toggle
- **Polish:** mirror, spray, line, rect, brush size
- **Stretch:** layers (store each layer as its own typed-array grid)
- **Mobile:**
  - pointer events with `touch-action: none`
  - fill in the pixels between pointer samples, so fast strokes don't leave gaps

## Admin gallery
- **Each card:**
  - the avatar, drawn from its pixel data on a canvas at ~8× (`image-rendering: pixelated`), so no image request is needed
  - name + nickname in large text, and the ID
  - a "open profile" marker with click-to-preview, which loads that one full win PNG only when clicked (needed for moderation)
- **Actions:** inline rename, "Loaded into game" checkbox, filter for "not yet loaded"
- **Downloads:** single files, a zip of entries not yet loaded, and a zip of everything
  - Files are fetched straight from Storage through signed URLs, and zips are built in the browser. This keeps them under Vercel's 4.5 MB response limit.
- **Filenames:** `0017_ABC_avatar.png`, `0017_ABC_win.png`, so each entry's two files sort next to each other

## Limits check (200 entries, everything exported once)
| | Usage | Free limit |
|---|---|---|
| Database (pixel data) | ~1 MB | 500 MB |
| Storage (avatars + win PNGs) | ~180 MB | 1 GB |
| Egress (100 gallery refreshes ~100 MB + one full export ~180 MB) | ~0.3 GB | 5 GB |
| Largest request (win upload) | ≤ ~1 MB | 4.5 MB |

## Build order
1. Editor core + 32×32 PNG export. **Test it in the real game early** (transparency, scaling).
2. Supabase schema and bucket + `/api/submit`.
3. Submission flow UI, including the win-image crop. **Test a 640×480 PNG in the game.**
4. Admin gallery + downloads.
5. Editor polish tools, then test on real phones (especially iOS Safari).
6. Event prep:
   - QR code at the venue
   - full dry run, from submission to loading into the game
   - open Supabase the day before (free projects pause after 7 days of inactivity)
   - check the event fits Vercel Hobby's non-commercial terms
   - export everything at the end of each day (the free tier has no backups)
7. Stretch: layers.

## Open questions
- How does the game render the 32×32 PNG? If it blurs it or ignores the alpha channel, add an upscaled export option (nearest-neighbour, generated when downloading, not stored).
- What maximum length for the character name?