-- FRAMVIX Lens — Drive-native gallery delivery and secure Google OAuth.
-- No photo/video derivatives are stored in Supabase Storage.
-- Google Drive refresh tokens are encrypted by Supabase Vault.

create table if not exists private.drive_connections (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token_secret_id uuid not null,
  granted_scopes text[] not null default array['https://www.googleapis.com/auth/drive.readonly'],
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists private.drive_oauth_states (
  state_hash char(64) primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table private.drive_connections enable row level security;
alter table private.drive_oauth_states enable row level security;
revoke all on private.drive_connections from public, anon, authenticated;
revoke all on private.drive_oauth_states from public, anon, authenticated;
grant all on private.drive_connections to service_role;
grant all on private.drive_oauth_states to service_role;

-- One-time OAuth state, stored only as a digest and consumed on callback.
create or replace function public.lens_create_drive_oauth_state(
  p_owner_id uuid,
  p_actor_id uuid,
  p_state_hash text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $function$
begin
  if p_owner_id is null or p_actor_id is null
     or p_state_hash is null or p_state_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid Drive connection request' using errcode = '22023';
  end if;

  if p_owner_id <> p_actor_id and not exists (
    select 1
      from public.team_members tm
     where tm.owner_id = p_owner_id
       and tm.user_id = p_actor_id
       and tm.status = 'active'
       and tm.role in ('admin','editor')
  ) then
    raise exception 'Not authorized to connect studio Google Drive' using errcode = '42501';
  end if;

  delete from private.drive_oauth_states
   where expires_at <= pg_catalog.clock_timestamp();

  insert into private.drive_oauth_states(state_hash, owner_id, actor_id, expires_at)
  values (p_state_hash, p_owner_id, p_actor_id, pg_catalog.clock_timestamp() + interval '10 minutes');
end;
$function$;

-- A callback cannot replay a state value or choose an owner ID.
create or replace function public.lens_consume_drive_oauth_state(
  p_state_hash text,
  p_actor_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
begin
  if p_state_hash is null or p_state_hash !~ '^[a-f0-9]{64}

-- Refresh tokens are stored encrypted in Vault, never in an exposed table or browser.
create or replace function public.lens_store_drive_refresh_token(
  p_owner_id uuid,
  p_refresh_token text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_secret_id uuid;
  v_secret_name text;
begin
  if p_owner_id is null or p_refresh_token is null or pg_catalog.length(p_refresh_token) < 20 then
    raise exception 'Invalid Google Drive refresh token' using errcode = '22023';
  end if;

  v_secret_name := 'framvix-drive-refresh-' || p_owner_id::text;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner_id::text, 0));

  select refresh_token_secret_id
    into v_secret_id
    from private.drive_connections
   where owner_id = p_owner_id
   for update;

  if v_secret_id is null then
    v_secret_id := vault.create_secret(
      p_refresh_token,
      v_secret_name,
      'FRAMVIX Lens server-side Google Drive read-only refresh token',
      null
    );
  else
    perform vault.update_secret(
      v_secret_id,
      p_refresh_token,
      v_secret_name,
      'FRAMVIX Lens server-side Google Drive read-only refresh token',
      null
    );
  end if;

  insert into private.drive_connections(owner_id, refresh_token_secret_id, granted_scopes, connected_at, updated_at)
  values (
    p_owner_id,
    v_secret_id,
    array['https://www.googleapis.com/auth/drive.readonly'],
    pg_catalog.clock_timestamp(),
    pg_catalog.clock_timestamp()
  )
  on conflict (owner_id) do update
    set refresh_token_secret_id = excluded.refresh_token_secret_id,
        granted_scopes = excluded.granted_scopes,
        connected_at = excluded.connected_at,
        updated_at = excluded.updated_at;
end;
$function$;

create or replace function public.lens_get_drive_refresh_token(
  p_owner_id uuid
)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select ds.decrypted_secret
    from private.drive_connections dc
    join vault.decrypted_secrets ds
      on ds.id = dc.refresh_token_secret_id
   where dc.owner_id = p_owner_id;
$function$;

-- Validate a recent selfie-match preview without granting download permission.
create or replace function public.lens_validate_guest_match_preview(
  p_token_hash text,
  p_session_hash text,
  p_notice_version text,
  p_media_asset_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
      from private.gallery_access_tokens t
      join public.events e
        on e.id = t.event_id and e.owner_id = t.owner_id
      join public.event_guest_access g
        on g.id = t.guest_access_id
       and g.owner_id = t.owner_id
       and g.event_id = t.event_id
      join private.guest_search_consents c
        on c.owner_id = t.owner_id
       and c.event_id = t.event_id
       and c.access_token_id = t.id
       and c.guest_session_hash = p_session_hash
       and c.notice_version = p_notice_version
       and c.revoked_at is null
      join private.guest_face_search_matches m
        on m.access_token_id = t.id
       and m.event_id = t.event_id
       and m.guest_session_hash = p_session_hash
       and m.media_asset_id = p_media_asset_id
       and m.expires_at > pg_catalog.clock_timestamp()
      join public.media_assets a
        on a.id = m.media_asset_id
       and a.owner_id = t.owner_id
       and a.event_id = t.event_id
       and a.media_type = 'photo'
       and a.is_hidden = false
       and a.drive_file_id is not null
     where t.token_hash = p_token_hash
       and t.access_type = 'individual'
       and t.revoked_at is null
       and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
       and g.blocked = false
       and g.access_mode = 'selfie-only'
       and e.published = true
       and e.guest_discovery_enabled = true
  );
$function$;

-- Extend the safe event projection with event watermark metadata and download policy.
create or replace function public.lens_resolve_gallery_access_token(
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_token_id uuid;
  v_owner_id uuid;
  v_event_id uuid;
  v_access_type text;
  v_guest_access_id uuid;
  v_event jsonb;
  v_permissions jsonb;
  v_client_downloads_enabled boolean;
  v_guest_downloads_enabled boolean;
  v_screenshot_watermark boolean;
  v_guest_download_allowed boolean := false;
  v_guest_screenshot_allowed boolean := false;
  v_guest_all_photos_allowed boolean := false;
  v_guest_access_mode text := 'selfie-only';
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  select
    t.id,
    t.owner_id,
    t.event_id,
    t.access_type,
    t.guest_access_id,
    e.client_downloads_enabled,
    e.guest_downloads_enabled,
    e.screenshot_watermark,
    pg_catalog.jsonb_build_object(
      'id', e.id,
      'slug', e.slug,
      'title', e.title,
      'event_type', e.event_type,
      'event_date', e.event_date,
      'venue', e.venue,
      'client_name', e.client_name,
      'welcome_message', e.welcome_message,
      'status', e.status,
      'screenshot_watermark', e.screenshot_watermark,
      'client_downloads_enabled', e.client_downloads_enabled,
      'guest_downloads_enabled', e.guest_downloads_enabled,
      'download_mode', e.download_mode,
      'max_photo_selection', e.max_photo_selection,
      'selection_deadline', e.selection_deadline,
      'selection_phase', e.selection_phase,
      'gallery_design', e.gallery_design,
      'watermark', e.custom_settings->'watermark'
    )
  into
    v_token_id,
    v_owner_id,
    v_event_id,
    v_access_type,
    v_guest_access_id,
    v_client_downloads_enabled,
    v_guest_downloads_enabled,
    v_screenshot_watermark,
    v_event
  from private.gallery_access_tokens t
  join public.events e
    on e.id = t.event_id
   and e.owner_id = t.owner_id
  where t.token_hash = p_token_hash
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
    and e.published = true
    and (
      (t.access_type = 'client' and e.client_gallery_enabled = true)
      or
      (t.access_type in ('guest', 'individual') and e.guest_discovery_enabled = true)
    )
    and (t.access_type <> 'individual' or t.guest_access_id is not null)
  limit 1
  for update of t;

  if not found then
    return null;
  end if;

  if v_guest_access_id is not null then
    select
      g.download_allowed,
      g.screenshot_allowed,
      g.all_photos_allowed,
      g.access_mode
    into
      v_guest_download_allowed,
      v_guest_screenshot_allowed,
      v_guest_all_photos_allowed,
      v_guest_access_mode
    from public.event_guest_access g
    where g.id = v_guest_access_id
      and g.owner_id = v_owner_id
      and g.event_id = v_event_id
      and g.blocked = false;

    if not found then
      return null;
    end if;
  elsif v_access_type in ('guest', 'individual') then
    v_guest_download_allowed := v_guest_downloads_enabled;
  else
    v_guest_download_allowed := v_client_downloads_enabled;
  end if;

  update private.gallery_access_tokens
     set last_used_at = pg_catalog.clock_timestamp()
   where id = v_token_id;

  v_permissions := pg_catalog.jsonb_build_object(
    'download_allowed', v_guest_download_allowed,
    'screenshot_allowed', v_guest_screenshot_allowed,
    'all_photos_allowed', v_guest_all_photos_allowed,
    'access_mode', v_guest_access_mode,
    'screenshot_watermark', v_screenshot_watermark
  );

  return pg_catalog.jsonb_build_object(
    'token_id', v_token_id,
    'owner_id', v_owner_id,
    'event_id', v_event_id,
    'access_type', v_access_type,
    'guest_access_id', v_guest_access_id,
    'event', v_event,
    'permissions', v_permissions
  );
end;
$function$;

revoke all on function public.lens_create_drive_oauth_state(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.lens_consume_drive_oauth_state(text, uuid) from public, anon, authenticated;
revoke all on function public.lens_store_drive_refresh_token(uuid, text) from public, anon, authenticated;
revoke all on function public.lens_get_drive_refresh_token(uuid) from public, anon, authenticated;
revoke all on function public.lens_validate_guest_match_preview(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.lens_resolve_gallery_access_token(text) from public, anon, authenticated;

grant execute on function public.lens_create_drive_oauth_state(uuid, uuid, text) to service_role;
grant execute on function public.lens_consume_drive_oauth_state(text, uuid) to service_role;
grant execute on function public.lens_store_drive_refresh_token(uuid, text) to service_role;
grant execute on function public.lens_get_drive_refresh_token(uuid) to service_role;
grant execute on function public.lens_validate_guest_match_preview(text, text, text, uuid) to service_role;
grant execute on function public.lens_resolve_gallery_access_token(text) to service_role;

comment on table private.drive_connections is
  'Per-studio Google Drive OAuth connection metadata; the refresh token itself is stored encrypted in Supabase Vault.';
comment on function public.lens_get_drive_refresh_token(uuid) is
  'Internal service-role-only RPC. Decrypts the owner refresh token via Vault for a trusted Edge Function.';
 or p_actor_id is null then
    return null;
  end if;

  -- The actor who starts the flow must be the actor who returns with the code.
  delete from private.drive_oauth_states
   where state_hash = p_state_hash
     and actor_id = p_actor_id
     and expires_at > pg_catalog.clock_timestamp()
  returning owner_id into v_owner_id;

  return v_owner_id;
end;
$function$;

-- Refresh tokens are stored encrypted in Vault, never in an exposed table or browser.
create or replace function public.lens_store_drive_refresh_token(
  p_owner_id uuid,
  p_refresh_token text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_secret_id uuid;
  v_secret_name text;
begin
  if p_owner_id is null or p_refresh_token is null or pg_catalog.length(p_refresh_token) < 20 then
    raise exception 'Invalid Google Drive refresh token' using errcode = '22023';
  end if;

  v_secret_name := 'framvix-drive-refresh-' || p_owner_id::text;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner_id::text, 0));

  select refresh_token_secret_id
    into v_secret_id
    from private.drive_connections
   where owner_id = p_owner_id
   for update;

  if v_secret_id is null then
    v_secret_id := vault.create_secret(
      p_refresh_token,
      v_secret_name,
      'FRAMVIX Lens server-side Google Drive read-only refresh token',
      null
    );
  else
    perform vault.update_secret(
      v_secret_id,
      p_refresh_token,
      v_secret_name,
      'FRAMVIX Lens server-side Google Drive read-only refresh token',
      null
    );
  end if;

  insert into private.drive_connections(owner_id, refresh_token_secret_id, granted_scopes, connected_at, updated_at)
  values (
    p_owner_id,
    v_secret_id,
    array['https://www.googleapis.com/auth/drive.readonly'],
    pg_catalog.clock_timestamp(),
    pg_catalog.clock_timestamp()
  )
  on conflict (owner_id) do update
    set refresh_token_secret_id = excluded.refresh_token_secret_id,
        granted_scopes = excluded.granted_scopes,
        connected_at = excluded.connected_at,
        updated_at = excluded.updated_at;
end;
$function$;

create or replace function public.lens_get_drive_refresh_token(
  p_owner_id uuid
)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select ds.decrypted_secret
    from private.drive_connections dc
    join vault.decrypted_secrets ds
      on ds.id = dc.refresh_token_secret_id
   where dc.owner_id = p_owner_id;
$function$;

-- Validate a recent selfie-match preview without granting download permission.
create or replace function public.lens_validate_guest_match_preview(
  p_token_hash text,
  p_session_hash text,
  p_notice_version text,
  p_media_asset_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select exists (
    select 1
      from private.gallery_access_tokens t
      join public.events e
        on e.id = t.event_id and e.owner_id = t.owner_id
      join public.event_guest_access g
        on g.id = t.guest_access_id
       and g.owner_id = t.owner_id
       and g.event_id = t.event_id
      join private.guest_search_consents c
        on c.owner_id = t.owner_id
       and c.event_id = t.event_id
       and c.access_token_id = t.id
       and c.guest_session_hash = p_session_hash
       and c.notice_version = p_notice_version
       and c.revoked_at is null
      join private.guest_face_search_matches m
        on m.access_token_id = t.id
       and m.event_id = t.event_id
       and m.guest_session_hash = p_session_hash
       and m.media_asset_id = p_media_asset_id
       and m.expires_at > pg_catalog.clock_timestamp()
      join public.media_assets a
        on a.id = m.media_asset_id
       and a.owner_id = t.owner_id
       and a.event_id = t.event_id
       and a.media_type = 'photo'
       and a.is_hidden = false
       and a.drive_file_id is not null
     where t.token_hash = p_token_hash
       and t.access_type = 'individual'
       and t.revoked_at is null
       and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
       and g.blocked = false
       and g.access_mode = 'selfie-only'
       and e.published = true
       and e.guest_discovery_enabled = true
  );
$function$;

-- Extend the safe event projection with event watermark metadata and download policy.
create or replace function public.lens_resolve_gallery_access_token(
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_token_id uuid;
  v_owner_id uuid;
  v_event_id uuid;
  v_access_type text;
  v_guest_access_id uuid;
  v_event jsonb;
  v_permissions jsonb;
  v_client_downloads_enabled boolean;
  v_guest_downloads_enabled boolean;
  v_screenshot_watermark boolean;
  v_guest_download_allowed boolean := false;
  v_guest_screenshot_allowed boolean := false;
  v_guest_all_photos_allowed boolean := false;
  v_guest_access_mode text := 'selfie-only';
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  select
    t.id,
    t.owner_id,
    t.event_id,
    t.access_type,
    t.guest_access_id,
    e.client_downloads_enabled,
    e.guest_downloads_enabled,
    e.screenshot_watermark,
    pg_catalog.jsonb_build_object(
      'id', e.id,
      'slug', e.slug,
      'title', e.title,
      'event_type', e.event_type,
      'event_date', e.event_date,
      'venue', e.venue,
      'client_name', e.client_name,
      'welcome_message', e.welcome_message,
      'status', e.status,
      'screenshot_watermark', e.screenshot_watermark,
      'client_downloads_enabled', e.client_downloads_enabled,
      'guest_downloads_enabled', e.guest_downloads_enabled,
      'download_mode', e.download_mode,
      'max_photo_selection', e.max_photo_selection,
      'selection_deadline', e.selection_deadline,
      'selection_phase', e.selection_phase,
      'gallery_design', e.gallery_design,
      'watermark', e.custom_settings->'watermark'
    )
  into
    v_token_id,
    v_owner_id,
    v_event_id,
    v_access_type,
    v_guest_access_id,
    v_client_downloads_enabled,
    v_guest_downloads_enabled,
    v_screenshot_watermark,
    v_event
  from private.gallery_access_tokens t
  join public.events e
    on e.id = t.event_id
   and e.owner_id = t.owner_id
  where t.token_hash = p_token_hash
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
    and e.published = true
    and (
      (t.access_type = 'client' and e.client_gallery_enabled = true)
      or
      (t.access_type in ('guest', 'individual') and e.guest_discovery_enabled = true)
    )
    and (t.access_type <> 'individual' or t.guest_access_id is not null)
  limit 1
  for update of t;

  if not found then
    return null;
  end if;

  if v_guest_access_id is not null then
    select
      g.download_allowed,
      g.screenshot_allowed,
      g.all_photos_allowed,
      g.access_mode
    into
      v_guest_download_allowed,
      v_guest_screenshot_allowed,
      v_guest_all_photos_allowed,
      v_guest_access_mode
    from public.event_guest_access g
    where g.id = v_guest_access_id
      and g.owner_id = v_owner_id
      and g.event_id = v_event_id
      and g.blocked = false;

    if not found then
      return null;
    end if;
  elsif v_access_type in ('guest', 'individual') then
    v_guest_download_allowed := v_guest_downloads_enabled;
  else
    v_guest_download_allowed := v_client_downloads_enabled;
  end if;

  update private.gallery_access_tokens
     set last_used_at = pg_catalog.clock_timestamp()
   where id = v_token_id;

  v_permissions := pg_catalog.jsonb_build_object(
    'download_allowed', v_guest_download_allowed,
    'screenshot_allowed', v_guest_screenshot_allowed,
    'all_photos_allowed', v_guest_all_photos_allowed,
    'access_mode', v_guest_access_mode,
    'screenshot_watermark', v_screenshot_watermark
  );

  return pg_catalog.jsonb_build_object(
    'token_id', v_token_id,
    'owner_id', v_owner_id,
    'event_id', v_event_id,
    'access_type', v_access_type,
    'guest_access_id', v_guest_access_id,
    'event', v_event,
    'permissions', v_permissions
  );
end;
$function$;

revoke all on function public.lens_create_drive_oauth_state(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.lens_consume_drive_oauth_state(text) from public, anon, authenticated;
revoke all on function public.lens_store_drive_refresh_token(uuid, text) from public, anon, authenticated;
revoke all on function public.lens_get_drive_refresh_token(uuid) from public, anon, authenticated;
revoke all on function public.lens_validate_guest_match_preview(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.lens_resolve_gallery_access_token(text) from public, anon, authenticated;

grant execute on function public.lens_create_drive_oauth_state(uuid, uuid, text) to service_role;
grant execute on function public.lens_consume_drive_oauth_state(text) to service_role;
grant execute on function public.lens_store_drive_refresh_token(uuid, text) to service_role;
grant execute on function public.lens_get_drive_refresh_token(uuid) to service_role;
grant execute on function public.lens_validate_guest_match_preview(text, text, text, uuid) to service_role;
grant execute on function public.lens_resolve_gallery_access_token(text) to service_role;

comment on table private.drive_connections is
  'Per-studio Google Drive OAuth connection metadata; the refresh token itself is stored encrypted in Supabase Vault.';
comment on function public.lens_get_drive_refresh_token(uuid) is
  'Internal service-role-only RPC. Decrypts the owner refresh token via Vault for a trusted Edge Function.';
