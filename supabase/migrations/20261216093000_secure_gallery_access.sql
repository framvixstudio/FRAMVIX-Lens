-- FRAMVIX Lens — secure gallery access primitives
-- Only trusted Edge Functions using the Supabase secret key may execute these RPCs.
-- Raw bearer tokens are never stored in Postgres.

create or replace function public.lens_create_gallery_access_token(
  p_event_id uuid,
  p_access_type text,
  p_token_hash text,
  p_actor_id uuid,
  p_label text default null,
  p_expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_client_enabled boolean;
  v_guest_enabled boolean;
  v_token_id uuid;
begin
  if p_event_id is null or p_actor_id is null then
    raise exception 'Invalid gallery access request' using errcode = '22023';
  end if;

  if p_access_type is null or p_access_type not in ('client', 'guest') then
    raise exception 'Unsupported gallery access type' using errcode = '22023';
  end if;

  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}
    raise exception 'Invalid gallery token digest' using errcode = '22023';
  end if;

  if p_label is not null and pg_catalog.length(pg_catalog.btrim(p_label)) > 120 then
    raise exception 'Gallery link label is too long' using errcode = '22023';
  end if;

  if p_expires_at is not null and p_expires_at <= pg_catalog.clock_timestamp() then
    raise exception 'Gallery link expiry must be in the future' using errcode = '22023';
  end if;

  select e.owner_id, e.client_gallery_enabled, e.guest_discovery_enabled
    into v_owner_id, v_client_enabled, v_guest_enabled
    from public.events e
   where e.id = p_event_id
   for update;

  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;

  -- Link administration is limited to the studio owner and active team admins.
  if v_owner_id <> p_actor_id and not exists (
    select 1
      from public.team_members tm
     where tm.owner_id = v_owner_id
       and tm.user_id = p_actor_id
       and tm.status = 'active'
       and tm.role = 'admin'
  ) then
    raise exception 'Not authorized to manage gallery links' using errcode = '42501';
  end if;

  if p_access_type = 'client' and not v_client_enabled then
    raise exception 'Enable the client gallery before generating its link' using errcode = '22023';
  end if;

  if p_access_type = 'guest' and not v_guest_enabled then
    raise exception 'Enable guest discovery before generating its link' using errcode = '22023';
  end if;

  -- Creating a new link is a rotation: all older links of this type are invalidated.
  update private.gallery_access_tokens
     set revoked_at = pg_catalog.clock_timestamp()
   where event_id = p_event_id
     and access_type = p_access_type
     and revoked_at is null;

  insert into private.gallery_access_tokens (
    owner_id,
    event_id,
    access_type,
    token_hash,
    created_by,
    label,
    expires_at
  ) values (
    v_owner_id,
    p_event_id,
    p_access_type,
    p_token_hash,
    p_actor_id,
    nullif(pg_catalog.btrim(coalesce(p_label, '')), ''),
    p_expires_at
  )
  returning id into v_token_id;

  return v_token_id;
end;
$function$;

create or replace function public.lens_revoke_gallery_access_tokens(
  p_event_id uuid,
  p_access_type text,
  p_actor_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_revoked_count integer;
begin
  if p_event_id is null or p_actor_id is null then
    raise exception 'Invalid gallery access request' using errcode = '22023';
  end if;

  if p_access_type is null or p_access_type not in ('client', 'guest') then
    raise exception 'Unsupported gallery access type' using errcode = '22023';
  end if;

  select e.owner_id
    into v_owner_id
    from public.events e
   where e.id = p_event_id
   for update;

  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;

  if v_owner_id <> p_actor_id and not exists (
    select 1
      from public.team_members tm
     where tm.owner_id = v_owner_id
       and tm.user_id = p_actor_id
       and tm.status = 'active'
       and tm.role = 'admin'
  ) then
    raise exception 'Not authorized to manage gallery links' using errcode = '42501';
  end if;

  update private.gallery_access_tokens
     set revoked_at = pg_catalog.clock_timestamp()
   where event_id = p_event_id
     and access_type = p_access_type
     and revoked_at is null;

  get diagnostics v_revoked_count = row_count;
  return v_revoked_count;
end;
$function$;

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
      'max_photo_selection', e.max_photo_selection,
      'selection_deadline', e.selection_deadline,
      'selection_phase', e.selection_phase,
      'gallery_design', e.gallery_design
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

-- These SECURITY DEFINER RPCs are an internal Edge Function interface, not a browser API.
revoke all on function public.lens_create_gallery_access_token(uuid, text, text, uuid, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.lens_revoke_gallery_access_tokens(uuid, text, uuid)
  from public, anon, authenticated;
revoke all on function public.lens_resolve_gallery_access_token(text)
  from public, anon, authenticated;

grant execute on function public.lens_create_gallery_access_token(uuid, text, text, uuid, text, timestamptz)
  to service_role;
grant execute on function public.lens_revoke_gallery_access_tokens(uuid, text, uuid)
  to service_role;
grant execute on function public.lens_resolve_gallery_access_token(text)
  to service_role;

comment on function public.lens_create_gallery_access_token(uuid, text, text, uuid, text, timestamptz)
  is 'Internal service-role RPC. Creates a gallery bearer link from a SHA-256 token digest; revokes older links of the same event/type.';
comment on function public.lens_revoke_gallery_access_tokens(uuid, text, uuid)
  is 'Internal service-role RPC. Revokes all active gallery bearer links of the requested event/type.';
comment on function public.lens_resolve_gallery_access_token(text)
  is 'Internal service-role RPC. Resolves a SHA-256 digest to safe, publishable event metadata and access permissions.';
 then
    raise exception 'Invalid gallery token digest' using errcode = '22023';
  end if;

  if p_label is not null and pg_catalog.length(pg_catalog.btrim(p_label)) > 120 then
    raise exception 'Gallery link label is too long' using errcode = '22023';
  end if;

  if p_expires_at is not null and p_expires_at <= pg_catalog.clock_timestamp() then
    raise exception 'Gallery link expiry must be in the future' using errcode = '22023';
  end if;

  select e.owner_id, e.client_gallery_enabled, e.guest_discovery_enabled
    into v_owner_id, v_client_enabled, v_guest_enabled
    from public.events e
   where e.id = p_event_id
   for update;

  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;

  -- Link administration is limited to the studio owner and active team admins.
  if v_owner_id <> p_actor_id and not exists (
    select 1
      from public.team_members tm
     where tm.owner_id = v_owner_id
       and tm.user_id = p_actor_id
       and tm.status = 'active'
       and tm.role = 'admin'
  ) then
    raise exception 'Not authorized to manage gallery links' using errcode = '42501';
  end if;

  if p_access_type = 'client' and not v_client_enabled then
    raise exception 'Enable the client gallery before generating its link' using errcode = '22023';
  end if;

  if p_access_type = 'guest' and not v_guest_enabled then
    raise exception 'Enable guest discovery before generating its link' using errcode = '22023';
  end if;

  -- Creating a new link is a rotation: all older links of this type are invalidated.
  update private.gallery_access_tokens
     set revoked_at = pg_catalog.clock_timestamp()
   where event_id = p_event_id
     and access_type = p_access_type
     and revoked_at is null;

  insert into private.gallery_access_tokens (
    owner_id,
    event_id,
    access_type,
    token_hash,
    created_by,
    label,
    expires_at
  ) values (
    v_owner_id,
    p_event_id,
    p_access_type,
    p_token_hash,
    p_actor_id,
    nullif(pg_catalog.btrim(coalesce(p_label, '')), ''),
    p_expires_at
  )
  returning id into v_token_id;

  return v_token_id;
end;
$function$;

create or replace function public.lens_revoke_gallery_access_tokens(
  p_event_id uuid,
  p_access_type text,
  p_actor_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_revoked_count integer;
begin
  if p_event_id is null or p_actor_id is null then
    raise exception 'Invalid gallery access request' using errcode = '22023';
  end if;

  if p_access_type is null or p_access_type not in ('client', 'guest') then
    raise exception 'Unsupported gallery access type' using errcode = '22023';
  end if;

  select e.owner_id
    into v_owner_id
    from public.events e
   where e.id = p_event_id
   for update;

  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;

  if v_owner_id <> p_actor_id and not exists (
    select 1
      from public.team_members tm
     where tm.owner_id = v_owner_id
       and tm.user_id = p_actor_id
       and tm.status = 'active'
       and tm.role = 'admin'
  ) then
    raise exception 'Not authorized to manage gallery links' using errcode = '42501';
  end if;

  update private.gallery_access_tokens
     set revoked_at = pg_catalog.clock_timestamp()
   where event_id = p_event_id
     and access_type = p_access_type
     and revoked_at is null;

  get diagnostics v_revoked_count = row_count;
  return v_revoked_count;
end;
$function$;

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
      'max_photo_selection', e.max_photo_selection,
      'selection_deadline', e.selection_deadline,
      'selection_phase', e.selection_phase,
      'gallery_design', e.gallery_design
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
  limit 1;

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
  elsif v_access_type = 'guest' then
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

-- These SECURITY DEFINER RPCs are an internal Edge Function interface, not a browser API.
revoke all on function public.lens_create_gallery_access_token(uuid, text, text, uuid, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.lens_revoke_gallery_access_tokens(uuid, text, uuid)
  from public, anon, authenticated;
revoke all on function public.lens_resolve_gallery_access_token(text)
  from public, anon, authenticated;

grant execute on function public.lens_create_gallery_access_token(uuid, text, text, uuid, text, timestamptz)
  to service_role;
grant execute on function public.lens_revoke_gallery_access_tokens(uuid, text, uuid)
  to service_role;
grant execute on function public.lens_resolve_gallery_access_token(text)
  to service_role;

comment on function public.lens_create_gallery_access_token(uuid, text, text, uuid, text, timestamptz)
  is 'Internal service-role RPC. Creates a gallery bearer link from a SHA-256 token digest; revokes older links of the same event/type.';
comment on function public.lens_revoke_gallery_access_tokens(uuid, text, uuid)
  is 'Internal service-role RPC. Revokes all active gallery bearer links of the requested event/type.';
comment on function public.lens_resolve_gallery_access_token(text)
  is 'Internal service-role RPC. Resolves a SHA-256 digest to safe, publishable event metadata and access permissions.';
