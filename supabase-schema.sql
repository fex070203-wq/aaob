-- An Archive of Becoming: Supabase schema and Row Level Security
-- IMPORTANT: replace YOUR_ADMIN_EMAIL@example.com below with the exact admin email
-- used in supabase-config.js. Never use a service_role key in browser code.

create table if not exists public.archive_public (
  id integer primary key check (id = 1),
  events jsonb not null default '[]'::jsonb,
  days jsonb not null default '{}'::jsonb,
  public_letters jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.archive_private (
  id integer primary key check (id = 1),
  letters jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.archive_public enable row level security;
alter table public.archive_private enable row level security;

-- Public can read only the public archive row. This table must never contain private letters.
drop policy if exists "public archive is readable" on public.archive_public;
create policy "public archive is readable"
on public.archive_public for select
to anon, authenticated
using (id = 1);

-- Only the configured email can create/change/delete public archive data.
drop policy if exists "archive owner inserts public data" on public.archive_public;
create policy "archive owner inserts public data"
on public.archive_public for insert to authenticated
with check (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

drop policy if exists "archive owner updates public data" on public.archive_public;
create policy "archive owner updates public data"
on public.archive_public for update to authenticated
using (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'))
with check (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

drop policy if exists "archive owner deletes public data" on public.archive_public;
create policy "archive owner deletes public data"
on public.archive_public for delete to authenticated
using (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

-- Private letters are in a separate table. There is intentionally NO anon policy.
drop policy if exists "archive owner reads private letters" on public.archive_private;
create policy "archive owner reads private letters"
on public.archive_private for select to authenticated
using (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

drop policy if exists "archive owner inserts private letters" on public.archive_private;
create policy "archive owner inserts private letters"
on public.archive_private for insert to authenticated
with check (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

drop policy if exists "archive owner updates private letters" on public.archive_private;
create policy "archive owner updates private letters"
on public.archive_private for update to authenticated
using (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'))
with check (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

drop policy if exists "archive owner deletes private letters" on public.archive_private;
create policy "archive owner deletes private letters"
on public.archive_private for delete to authenticated
using (id = 1 and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

-- Public photo bucket: visitors can view published photos; only the admin can upload/change/delete.
insert into storage.buckets (id, name, public)
values ('archive-media', 'archive-media', true)
on conflict (id) do update set public = true;

drop policy if exists "archive photos are publicly readable" on storage.objects;
create policy "archive photos are publicly readable"
on storage.objects for select to anon, authenticated
using (bucket_id = 'archive-media');

drop policy if exists "archive owner uploads photos" on storage.objects;
create policy "archive owner uploads photos"
on storage.objects for insert to authenticated
with check (bucket_id = 'archive-media' and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

drop policy if exists "archive owner updates photos" on storage.objects;
create policy "archive owner updates photos"
on storage.objects for update to authenticated
using (bucket_id = 'archive-media' and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'))
with check (bucket_id = 'archive-media' and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

drop policy if exists "archive owner deletes photos" on storage.objects;
create policy "archive owner deletes photos"
on storage.objects for delete to authenticated
using (bucket_id = 'archive-media' and lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL@example.com'));

-- Explicit API privileges; RLS above still decides which rows each role can access.
grant select on public.archive_public to anon, authenticated;
grant insert, update, delete on public.archive_public to authenticated;
grant select, insert, update, delete on public.archive_private to authenticated;
