-- Run once in the Supabase SQL editor.

create table if not exists public.submissions (
  id          serial primary key,
  name        text not null check (char_length(name) between 1 and 24),
  nickname    text not null check (nickname ~ '^[A-Z0-9]{3}$'),
  pixels      text not null,              -- base64 of 32x32 RGBA (4096 bytes)
  has_win     boolean not null default false,
  loaded      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- RLS on with no policies: only the service key (used by the API functions) can read/write.
alter table public.submissions enable row level security;

-- Private bucket holding avatars/{id}.png and wins/{id}.png
insert into storage.buckets (id, name, public)
values ('entries', 'entries', false)
on conflict (id) do nothing;
