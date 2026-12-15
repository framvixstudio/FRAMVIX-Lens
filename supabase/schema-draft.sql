-- FRAMVIX Lens database schema draft
-- REVIEW BEFORE APPLYING. This is not yet a CLI-generated migration.
-- Target: a NEW Supabase project dedicated to FRAMVIX Lens.
-- Never run this against the existing FRAMVIX website project.
--
-- Access model:
--   * Studio admin uses Supabase Auth (authenticated role).
--   * Client/guest URLs are random bearer tokens.
--   * Only SHA-256 token digests are stored in private.gallery_access_tokens.
--   * Client/guest data access is mediated by Edge Functions using server-only
--     credentials. Do not grant anon direct table access.
--   * Original/preview buckets are private. Edge Functions return short-lived
--     signed media URLs only after validating the event access token.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists public.studio_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'FRAMVIX Studio',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  slug text not null,
  title text not null,
  event_type text not null default 'Wedding',
  event_date date,
  venue text,
  client_name text,
  client_email text,
  client_phone text,
  welcome_message text,
  status text not null default 'upcoming'
    check (status in ('upcoming','live','processing','delivered','archived')),
  client_gallery_enabled boolean not null default false,
  guest_discovery_enabled boolean not null default false,
  client_downloads_enabled boolean not null default true,
  guest_downloads_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug)
);

create table if not exists private.gallery_access_tokens (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  access_type text not null check (access_type in ('client','guest')),
  token_hash char(64) not null unique,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);

create index if not exists gallery_access_tokens_event_idx
  on private.gallery_access_tokens(event_id, access_type);

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  file_name text not null,
  mime_type text not null,
  media_type text not null check (media_type in ('photo','video')),
  file_size_bytes bigint not null check (file_size_bytes >= 0),
  width integer,
  height integer,
  duration_seconds numeric(10,2),
  storage_provider text not null default 'supabase'
    check (storage_provider in ('supabase','google_drive')),
  original_bucket text,
  original_path text,
  drive_file_id text,
  preview_bucket text,
  preview_path text,
  thumbnail_bucket text,
  thumbnail_path text,
  sort_order integer not null default 0,
  is_hidden boolean not null default false,
  uploaded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (event_id, id)
);

alter table public.events
  add column if not exists cover_media_id uuid
  references public.media_assets(id) on delete set null;

create index if not exists events_owner_date_idx
  on public.events(owner_id, event_date desc);

create index if not exists media_assets_event_sort_idx
  on public.media_assets(event_id, sort_order, uploaded_at desc);

create table if not exists public.client_selections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  media_asset_id uuid not null references public.media_assets(id) on delete cascade,
  access_token_id uuid not null references private.gallery_access_tokens(id) on delete cascade,
  note text,
  selected_at timestamptz not null default now(),
  unique (access_token_id, media_asset_id)
);

create table if not exists public.client_favorites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  media_asset_id uuid not null references public.media_assets(id) on delete cascade,
  access_token_id uuid not null references private.gallery_access_tokens(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (access_token_id, media_asset_id)
);

create table if not exists private.guest_search_consents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  access_token_id uuid not null references private.gallery_access_tokens(id) on delete cascade,
  guest_session_hash char(64) not null,
  notice_version text not null,
  accepted_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (access_token_id, guest_session_hash)
);

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid references public.events(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- RLS: all exposed public-schema tables are owner-scoped.
alter table public.studio_profiles enable row level security;
alter table public.events enable row level security;
alter table public.media_assets enable row level security;
alter table public.client_selections enable row level security;
alter table public.client_favorites enable row level security;
alter table public.audit_events enable row level security;

-- Private schema tables also use RLS as defence in depth. Server-side Edge
-- Functions use the service role and must validate every token and event scope.
alter table private.gallery_access_tokens enable row level security;
alter table private.guest_search_consents enable row level security;

drop policy if exists "Studio owners read own profile" on public.studio_profiles;
create policy "Studio owners read own profile"
  on public.studio_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Studio owners create own profile" on public.studio_profiles;
create policy "Studio owners create own profile"
  on public.studio_profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Studio owners update own profile" on public.studio_profiles;
create policy "Studio owners update own profile"
  on public.studio_profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Studio owners manage own events" on public.events;
create policy "Studio owners manage own events"
  on public.events for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Studio owners manage own media" on public.media_assets;
create policy "Studio owners manage own media"
  on public.media_assets for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1 from public.events e
      where e.id = event_id and e.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Studio owners read client selections" on public.client_selections;
create policy "Studio owners read client selections"
  on public.client_selections for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "Studio owners manage client selections" on public.client_selections;
create policy "Studio owners manage client selections"
  on public.client_selections for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Studio owners read client favorites" on public.client_favorites;
create policy "Studio owners read client favorites"
  on public.client_favorites for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "Studio owners manage client favorites" on public.client_favorites;
create policy "Studio owners manage client favorites"
  on public.client_favorites for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Studio owners read audit events" on public.audit_events;
create policy "Studio owners read audit events"
  on public.audit_events for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "Studio owners insert audit events" on public.audit_events;
create policy "Studio owners insert audit events"
  on public.audit_events for insert to authenticated
  with check ((select auth.uid()) = owner_id);

-- Explicit Data API grants are required for the authenticated studio app.
-- Do not grant anon access to these tables. Client and guest access must go
-- through token-validating Edge Functions, not direct PostgREST table access.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.studio_profiles,
  public.events,
  public.media_assets,
  public.client_selections,
  public.client_favorites,
  public.audit_events
to authenticated;

revoke all on private.gallery_access_tokens from public, anon, authenticated;
revoke all on private.guest_search_consents from public, anon, authenticated;
grant all on private.gallery_access_tokens to service_role;
grant all on private.guest_search_consents to service_role;

-- Private buckets. Event files are stored as:
--   <owner_id>/<event_id>/<media_id>/original.ext
--   <owner_id>/<event_id>/<media_id>/preview.webp
insert into storage.buckets (id, name, public, allowed_mime_types)
values
  ('lens-originals', 'lens-originals', false,
   array['image/jpeg','image/png','image/webp','image/avif','video/mp4','video/quicktime','video/webm']),
  ('lens-previews', 'lens-previews', false,
   array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do update
set public = false,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Lens owner access to private media" on storage.objects;
create policy "Lens owner access to private media"
  on storage.objects for all to authenticated
  using (
    bucket_id in ('lens-originals','lens-previews')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id in ('lens-originals','lens-previews')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- IMPORTANT:
-- 1. This draft intentionally does not create client/guest Edge Functions.
-- 2. Never store raw share tokens; Edge Functions hash tokens with Web Crypto
--    SHA-256 and store only the hex digest in private.gallery_access_tokens.
-- 3. Never expose the Supabase service_role/secret key in Vite/browser code.
-- 4. Keep originals private. Resolve a token server-side, then issue short-lived
--    signed URLs for only the media the token is allowed to view.
-- 5. Add vector face embeddings only after selecting and validating the final
--    recognition model and consent/retention process.
