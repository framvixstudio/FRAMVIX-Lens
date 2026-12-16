-- FRAMVIX Lens — initial production schema
-- Target: a NEW Supabase project created solely for FRAMVIX Lens.
-- Never apply this migration to the FRAMVIX public website project.
--
-- Media architecture:
--   Google Drive (FRAMVIX-owned): original JPEG/RAW/video files.
--   Supabase Storage (private): optimized web previews and thumbnails only.
--   Supabase Postgres: event, guest, permission, selection and media metadata.
--
-- Public/guest access:
--   No anon direct table access is granted. All bearer links are resolved by
--   server-side Edge Functions which hash and validate tokens before issuing
--   short-lived signed URLs to private preview objects.

create schema if not exists private;
create schema if not exists extensions;

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Studio identity and team membership
-- ---------------------------------------------------------------------------

create table if not exists public.studio_profiles (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  studio_name text not null default 'FRAMVIX Studio',
  logo_url text,
  contact_email text,
  contact_phone text,
  timezone text not null default 'Asia/Kolkata',
  brand_settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  email text not null,
  display_name text,
  role text not null default 'editor'
    check (role in ('admin','editor','photographer','viewer')),
  status text not null default 'invited'
    check (status in ('invited','active','suspended')),
  invited_at timestamptz not null default now(),
  joined_at timestamptz,
  unique (owner_id, email)
);

create index if not exists team_members_user_idx
  on public.team_members(user_id, status);

create or replace function public.lens_has_studio_access(studio_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select studio_owner = auth.uid()
    or exists (
      select 1
      from public.team_members tm
      where tm.owner_id = studio_owner
        and tm.user_id = auth.uid()
        and tm.status = 'active'
    );
$$;

create or replace function public.lens_is_studio_admin(studio_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $lens_admin$
  select studio_owner = auth.uid()
    or exists (
      select 1
      from public.team_members tm
      where tm.owner_id = studio_owner
        and tm.user_id = auth.uid()
        and tm.status = 'active'
        and tm.role = 'admin'
    );
$lens_admin$;

create or replace function public.lens_can_edit_studio(studio_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $lens_edit$
  select studio_owner = auth.uid()
    or exists (
      select 1
      from public.team_members tm
      where tm.owner_id = studio_owner
        and tm.user_id = auth.uid()
        and tm.status = 'active'
        and tm.role in ('admin','editor','photographer')
    );
$lens_edit$;

revoke all on function public.lens_has_studio_access(uuid) from public, anon;
revoke all on function public.lens_is_studio_admin(uuid) from public, anon;
revoke all on function public.lens_can_edit_studio(uuid) from public, anon;
grant execute on function public.lens_has_studio_access(uuid) to authenticated, service_role;
grant execute on function public.lens_is_studio_admin(uuid) to authenticated, service_role;
grant execute on function public.lens_can_edit_studio(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Events and gallery configuration
-- ---------------------------------------------------------------------------

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  slug text not null,
  event_code text,
  title text not null,
  event_type text not null default 'Wedding',
  event_date date,
  venue text,
  client_name text,
  client_email text,
  client_phone text,
  description text,
  studio_notes text,
  welcome_message text,
  status text not null default 'upcoming'
    check (status in ('upcoming','live','processing','delivered','archived')),
  published boolean not null default false,
  show_in_live_app boolean not null default false,
  client_gallery_enabled boolean not null default false,
  guest_discovery_enabled boolean not null default false,
  client_downloads_enabled boolean not null default true,
  guest_downloads_enabled boolean not null default false,
  download_mode text not null default 'free'
    check (download_mode in ('disabled','free','client-only','paid')),
  download_password_enabled boolean not null default false,
  screenshot_watermark boolean not null default true,
  instagram_follow_required boolean not null default false,
  guest_registration_required boolean not null default false,
  guest_require_name boolean not null default true,
  guest_require_phone boolean not null default false,
  guest_require_email boolean not null default false,
  max_photo_selection integer not null default 0
    check (max_photo_selection >= 0),
  selection_deadline timestamptz,
  selection_phase text not null default 'shortlist'
    check (selection_phase in ('shortlist','final','locked')),
  selection_locked_at timestamptz,
  auto_archive_days integer not null default 365
    check (auto_archive_days >= 0 and auto_archive_days <= 3650),
  gallery_design jsonb not null default '{}'::jsonb,
  custom_settings jsonb not null default '{}'::jsonb,
  cover_media_id uuid,
  gallery_views bigint not null default 0 check (gallery_views >= 0),
  guest_searches bigint not null default 0 check (guest_searches >= 0),
  download_count bigint not null default 0 check (download_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug),
  unique (owner_id, id)
);

create index if not exists events_owner_date_idx
  on public.events(owner_id, event_date desc);

create index if not exists events_owner_status_idx
  on public.events(owner_id, status, published);

-- ---------------------------------------------------------------------------
-- Event folders and media metadata
-- ---------------------------------------------------------------------------

create table if not exists public.event_folders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  name text not null,
  description text,
  color text not null default '#e78a43',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, name),
  unique (event_id, id),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade
);

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  folder_id uuid,
  file_name text not null,
  mime_type text not null,
  media_type text not null
    check (media_type in ('photo','video')),
  file_size_bytes bigint not null default 0 check (file_size_bytes >= 0),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  duration_seconds numeric(10,2) check (duration_seconds is null or duration_seconds >= 0),
  checksum_sha256 char(64),
  storage_provider text not null default 'google_drive'
    check (storage_provider in ('google_drive','supabase')),
  drive_file_id text,
  drive_original_path text,
  preview_bucket text,
  preview_path text,
  thumbnail_bucket text,
  thumbnail_path text,
  processing_status text not null default 'uploaded'
    check (processing_status in ('queued','uploading','uploaded','processing','ready','failed')),
  processing_error text,
  sort_order integer not null default 0,
  is_hidden boolean not null default false,
  uploaded_by uuid references auth.users(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, id),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade,
  foreign key (event_id, folder_id)
    references public.event_folders(event_id, id)
    on delete set null (folder_id)
);

alter table public.events
  add constraint events_cover_media_fk
  foreign key (id, cover_media_id)
  references public.media_assets(event_id, id)
  on delete set null (cover_media_id);

create index if not exists media_assets_event_sort_idx
  on public.media_assets(event_id, sort_order, uploaded_at desc);

create index if not exists media_assets_event_type_idx
  on public.media_assets(event_id, media_type, is_hidden);

create index if not exists media_assets_owner_status_idx
  on public.media_assets(owner_id, processing_status);

-- ---------------------------------------------------------------------------
-- Guests and individual event permissions
-- ---------------------------------------------------------------------------

create table if not exists public.guest_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null,
  mobile text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);

create index if not exists guest_profiles_owner_name_idx
  on public.guest_profiles(owner_id, full_name);

create table if not exists public.event_guest_access (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  guest_profile_id uuid,
  guest_name text not null,
  mobile text,
  email text,
  role text not null default 'guest'
    check (role in ('guest','admin')),
  admin_access boolean not null default false,
  screenshot_allowed boolean not null default false,
  download_allowed boolean not null default false,
  all_photos_allowed boolean not null default false,
  blocked boolean not null default false,
  access_mode text not null default 'selfie-only'
    check (access_mode in ('selfie-only','all-photos','selected-folders')),
  registered_at timestamptz not null default now(),
  last_seen_at timestamptz,
  device_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, id),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade,
  foreign key (owner_id, guest_profile_id)
    references public.guest_profiles(owner_id, id)
    on delete set null (guest_profile_id)
);

create index if not exists event_guest_access_event_idx
  on public.event_guest_access(event_id, blocked, role);

create index if not exists event_guest_access_mobile_idx
  on public.event_guest_access(event_id, mobile);

-- ---------------------------------------------------------------------------
-- Private gallery tokens — only a SHA-256 digest is stored
-- ---------------------------------------------------------------------------

create table if not exists private.gallery_access_tokens (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  guest_access_id uuid,
  access_type text not null
    check (access_type in ('client','guest','individual')),
  token_hash char(64) not null unique,
  created_by uuid not null references auth.users(id),
  label text,
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (event_id, id),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade,
  foreign key (event_id, guest_access_id)
    references public.event_guest_access(event_id, id)
    on delete cascade
);

create index if not exists gallery_access_tokens_event_idx
  on private.gallery_access_tokens(event_id, access_type, revoked_at);

-- ---------------------------------------------------------------------------
-- Client selections and guest favourites
-- ---------------------------------------------------------------------------

create table if not exists public.client_selections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  media_asset_id uuid not null,
  access_token_id uuid not null,
  selection_phase text not null default 'shortlist'
    check (selection_phase in ('shortlist','final')),
  note text,
  selected_at timestamptz not null default now(),
  unique (access_token_id, media_asset_id),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade,
  foreign key (event_id, media_asset_id)
    references public.media_assets(event_id, id)
    on delete cascade,
  foreign key (event_id, access_token_id)
    references private.gallery_access_tokens(event_id, id)
    on delete cascade
);

create index if not exists client_selections_event_phase_idx
  on public.client_selections(event_id, selection_phase);

create table if not exists public.guest_favorites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  media_asset_id uuid not null,
  access_token_id uuid not null references private.gallery_access_tokens(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (access_token_id, media_asset_id),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade,
  foreign key (event_id, media_asset_id)
    references public.media_assets(event_id, id)
    on delete cascade,
  foreign key (event_id, access_token_id)
    references private.gallery_access_tokens(event_id, id)
    on delete cascade
);

-- ---------------------------------------------------------------------------
-- Media jobs and activity/audit history
-- ---------------------------------------------------------------------------

create table if not exists public.media_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  media_asset_id uuid,
  job_type text not null
    check (job_type in ('drive-upload','preview-generation','thumbnail-generation','face-index','delete-media')),
  status text not null default 'queued'
    check (status in ('queued','running','completed','failed','cancelled')),
  progress_percent integer not null default 0
    check (progress_percent between 0 and 100),
  attempts integer not null default 0 check (attempts >= 0),
  error_message text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade,
  foreign key (event_id, media_asset_id)
    references public.media_assets(event_id, id)
    on delete set null (media_asset_id)
);

create index if not exists media_jobs_event_status_idx
  on public.media_jobs(event_id, status, created_at desc);

create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_label text not null default 'FRAMVIX Studio',
  action text not null,
  details text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete set null (event_id)
);

create index if not exists activity_events_event_date_idx
  on public.activity_events(event_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Consent and face embeddings are private schema only
-- ---------------------------------------------------------------------------

create table if not exists private.guest_search_consents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  access_token_id uuid not null,
  guest_session_hash char(64) not null,
  notice_version text not null,
  accepted_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (access_token_id, guest_session_hash, notice_version),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade,
  foreign key (event_id, access_token_id)
    references private.gallery_access_tokens(event_id, id)
    on delete cascade
);

create table if not exists private.face_embeddings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  media_asset_id uuid not null,
  face_index integer not null default 0 check (face_index >= 0),
  model_name text not null,
  model_version text not null,
  embedding jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id)
    on delete cascade,
  foreign key (event_id, media_asset_id)
    references public.media_assets(event_id, id)
    on delete cascade,
  unique (media_asset_id, model_name, model_version, face_index)
);

create index if not exists face_embeddings_event_idx
  on private.face_embeddings(event_id, media_asset_id);

-- ---------------------------------------------------------------------------
-- Shared updated_at trigger
-- ---------------------------------------------------------------------------

create or replace function public.lens_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'studio_profiles',
    'guest_profiles',
    'events',
    'event_folders',
    'media_assets',
    'event_guest_access'
  ] loop
    execute format('drop trigger if exists %I on public.%I', 'set_updated_at_' || table_name, table_name);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.lens_set_updated_at()',
      'set_updated_at_' || table_name,
      table_name
    );
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security for studio/admin API
-- ---------------------------------------------------------------------------

alter table public.studio_profiles enable row level security;
alter table public.team_members enable row level security;
alter table public.events enable row level security;
alter table public.event_folders enable row level security;
alter table public.media_assets enable row level security;
alter table public.guest_profiles enable row level security;
alter table public.event_guest_access enable row level security;
alter table public.client_selections enable row level security;
alter table public.guest_favorites enable row level security;
alter table public.media_jobs enable row level security;
alter table public.activity_events enable row level security;

alter table private.gallery_access_tokens enable row level security;
alter table private.guest_search_consents enable row level security;
alter table private.face_embeddings enable row level security;

-- Studio profiles
drop policy if exists "Studio members read profile" on public.studio_profiles;
create policy "Studio members read profile"
  on public.studio_profiles for select to authenticated
  using (public.lens_has_studio_access(owner_id));

drop policy if exists "Studio owner creates profile" on public.studio_profiles;
create policy "Studio owner creates profile"
  on public.studio_profiles for insert to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "Studio owner updates profile" on public.studio_profiles;
create policy "Studio owner updates profile"
  on public.studio_profiles for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Team members
drop policy if exists "Studio members read team" on public.team_members;
create policy "Studio members read team"
  on public.team_members for select to authenticated
  using (public.lens_has_studio_access(owner_id));

drop policy if exists "Studio owner manages team" on public.team_members;
create policy "Studio owner manages team"
  on public.team_members for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Events
drop policy if exists "Studio members manage events" on public.events;
drop policy if exists "Studio members read events" on public.events;
create policy "Studio members read events"
  on public.events for select to authenticated
  using (public.lens_has_studio_access(owner_id));
create policy "Studio editors manage events"
  on public.events for all to authenticated
  using (public.lens_can_edit_studio(owner_id))
  with check (public.lens_can_edit_studio(owner_id));

-- Event folders
drop policy if exists "Studio members manage event folders" on public.event_folders;
drop policy if exists "Studio members read event folders" on public.event_folders;
create policy "Studio members read event folders"
  on public.event_folders for select to authenticated
  using (
    public.lens_has_studio_access(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_folders.owner_id)
  );
create policy "Studio editors manage event folders"
  on public.event_folders for all to authenticated
  using (
    public.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_folders.owner_id)
  )
  with check (
    public.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_folders.owner_id)
  );

-- Media assets
drop policy if exists "Studio members manage media assets" on public.media_assets;
drop policy if exists "Studio members read media assets" on public.media_assets;
create policy "Studio members read media assets"
  on public.media_assets for select to authenticated
  using (
    public.lens_has_studio_access(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = media_assets.owner_id)
  );
create policy "Studio editors manage media assets"
  on public.media_assets for all to authenticated
  using (
    public.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = media_assets.owner_id)
  )
  with check (
    public.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = media_assets.owner_id)
  );

-- Guest profiles and event access
drop policy if exists "Studio members manage guest profiles" on public.guest_profiles;
drop policy if exists "Studio members read guest profiles" on public.guest_profiles;
create policy "Studio members read guest profiles"
  on public.guest_profiles for select to authenticated
  using (public.lens_has_studio_access(owner_id));
create policy "Studio editors manage guest profiles"
  on public.guest_profiles for all to authenticated
  using (public.lens_can_edit_studio(owner_id))
  with check (public.lens_can_edit_studio(owner_id));

drop policy if exists "Studio members manage event guest access" on public.event_guest_access;
drop policy if exists "Studio members read event guest access" on public.event_guest_access;
create policy "Studio members read event guest access"
  on public.event_guest_access for select to authenticated
  using (
    public.lens_has_studio_access(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_guest_access.owner_id)
  );
create policy "Studio editors manage event guest access"
  on public.event_guest_access for all to authenticated
  using (
    public.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_guest_access.owner_id)
  )
  with check (
    public.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_guest_access.owner_id)
  );

-- Client selections and guest favourites are studio-visible only.
-- Guests/clients mutate these via token-validating Edge Functions.
drop policy if exists "Studio members read client selections" on public.client_selections;
create policy "Studio members read client selections"
  on public.client_selections for select to authenticated
  using (public.lens_has_studio_access(owner_id));

drop policy if exists "Studio members read guest favorites" on public.guest_favorites;
create policy "Studio members read guest favorites"
  on public.guest_favorites for select to authenticated
  using (public.lens_has_studio_access(owner_id));

-- Media jobs and audit events
drop policy if exists "Studio members manage media jobs" on public.media_jobs;
drop policy if exists "Studio members read media jobs" on public.media_jobs;
create policy "Studio members read media jobs"
  on public.media_jobs for select to authenticated
  using (public.lens_has_studio_access(owner_id));
create policy "Studio editors manage media jobs"
  on public.media_jobs for all to authenticated
  using (public.lens_can_edit_studio(owner_id))
  with check (public.lens_can_edit_studio(owner_id));

drop policy if exists "Studio members read activity events" on public.activity_events;
create policy "Studio members read activity events"
  on public.activity_events for select to authenticated
  using (public.lens_has_studio_access(owner_id));

drop policy if exists "Studio members insert activity events" on public.activity_events;
create policy "Studio members insert activity events"
  on public.activity_events for insert to authenticated
  with check (public.lens_can_edit_studio(owner_id));

-- Private schema: no direct access for browser roles.
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

revoke all on private.gallery_access_tokens from public, anon, authenticated;
revoke all on private.guest_search_consents from public, anon, authenticated;
revoke all on private.face_embeddings from public, anon, authenticated;
grant all on private.gallery_access_tokens to service_role;
grant all on private.guest_search_consents to service_role;
grant all on private.face_embeddings to service_role;

-- Explicit grants for current Supabase Data API projects.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.studio_profiles,
  public.team_members,
  public.events,
  public.event_folders,
  public.media_assets,
  public.guest_profiles,
  public.event_guest_access,
  public.client_selections,
  public.guest_favorites,
  public.media_jobs,
  public.activity_events
to authenticated;

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- ---------------------------------------------------------------------------
-- Private preview storage
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'lens-previews',
  'lens-previews',
  false,
  20971520,
  array['image/jpeg','image/png','image/webp','image/avif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Lens studio members manage private previews" on storage.objects;
create policy "Lens studio members read private previews"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'lens-previews'
    and public.lens_has_studio_access(((storage.foldername(name))[1])::uuid)
  );

create policy "Lens studio editors manage private previews"
  on storage.objects for all to authenticated
  using (
    bucket_id = 'lens-previews'
    and public.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'lens-previews'
    and public.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  );

-- ---------------------------------------------------------------------------
-- Edge Function contracts (implemented separately)
-- ---------------------------------------------------------------------------
-- create-gallery-link:
--   Authenticated owner/team admin creates a random bearer token. Hash with
--   Web Crypto SHA-256; persist only the hex digest in private.gallery_access_tokens.
-- resolve-gallery:
--   Accept token once, hash it, check revoked_at/expiry/published, then return
--   safe event metadata and short-lived signed URLs for lens-previews.
-- update-client-selection:
--   Validate client token, event scope, selection phase/deadline/limit, then
--   upsert client_selections. Never accept owner_id from browser input.
-- register-guest:
--   Validate guest token + event policy, create guest profile/access records.
-- guest-photo-search:
--   Validate guest token and stored consent; rate-limit; query face embeddings
--   only for the token's event; return candidates, not identity verification.
-- record-gallery-activity:
--   Validate token and write views/download/search events server-side.
--
-- Never put service_role, Google OAuth refresh tokens or private Drive
-- credentials in any VITE_* variable or browser bundle.
