-- Resolve the active studio owner for a verified user or privileged team member.
create or replace function public.lens_resolve_studio_owner_id(
  p_actor_id uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_owner_count integer;
begin
  if p_actor_id is null then
    return null;
  end if;

  if exists (
    select 1 from public.studio_profiles sp
    where sp.owner_id = p_actor_id
  ) then
    return p_actor_id;
  end if;

  select count(distinct tm.owner_id), (pg_catalog.array_agg(distinct tm.owner_id))[1]
    into v_owner_count, v_owner_id
    from public.team_members tm
   where tm.user_id = p_actor_id
     and tm.status = 'active'
     and tm.role in ('admin','editor');

  if v_owner_count <> 1 then
    return null;
  end if;

  return v_owner_id;
end;
$function$;

revoke all on function public.lens_resolve_studio_owner_id(uuid) from public, anon, authenticated;
grant execute on function public.lens_resolve_studio_owner_id(uuid) to service_role;

-- Drive media proxy access. Studio membership is checked explicitly because this RPC runs as service_role.
create or replace function public.lens_can_access_drive_media(
  p_owner_id uuid,
  p_actor_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $function$
  select p_owner_id is not null
     and p_actor_id is not null
     and (
       p_owner_id = p_actor_id
       or exists (
         select 1
           from public.team_members tm
          where tm.owner_id = p_owner_id
            and tm.user_id = p_actor_id
            and tm.status = 'active'
            and tm.role in ('admin','editor')
       )
     );
$function$;

revoke all on function public.lens_can_access_drive_media(uuid, uuid) from public, anon, authenticated;
grant execute on function public.lens_can_access_drive_media(uuid, uuid) to service_role;

-- Grant the new Drive-native CatEye RPC exclusively to the trusted Edge Function.
revoke all on function public.lens_search_guest_faces_drive_native(text, text, text, jsonb, double precision, integer)
  from public, anon, authenticated;
grant execute on function public.lens_search_guest_faces_drive_native(text, text, text, jsonb, double precision, integer)
  to service_role;


-- Drive-native guest download audit: authorize the match and log the delivery without
-- requiring a preview_bucket/preview_path in Supabase Storage.
create or replace function public.lens_record_guest_download_drive_native(
  p_token_hash text,
  p_session_hash text,
  p_notice_version text,
  p_media_asset_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_event_id uuid;
  v_token_id uuid;
  v_guest_id uuid;
  v_guest_name text;
  v_access_mode text;
  v_download_allowed boolean;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_session_hash is null or p_session_hash !~ '^[a-f0-9]{64}$'
     or p_media_asset_id is null then
    raise exception 'Invalid guest download request' using errcode = '22023';
  end if;

  select t.owner_id, t.event_id, t.id, g.id, g.guest_name, g.access_mode,
         (g.download_allowed and e.guest_downloads_enabled and e.download_mode = 'free')
    into v_owner_id, v_event_id, v_token_id, v_guest_id, v_guest_name,
         v_access_mode, v_download_allowed
    from private.gallery_access_tokens t
    join public.events e
      on e.id = t.event_id and e.owner_id = t.owner_id
    join public.event_guest_access g
      on g.id = t.guest_access_id
     and g.event_id = t.event_id
     and g.owner_id = t.owner_id
   where t.token_hash = p_token_hash
     and t.access_type = 'individual'
     and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
     and e.published = true
     and e.guest_discovery_enabled = true
     and g.blocked = false
   for update of t, g;

  if not found then
    raise exception 'This guest access link is unavailable' using errcode = 'P0002';
  end if;

  if not v_download_allowed then
    raise exception 'Downloads are disabled for this guest' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.media_assets m
     where m.id = p_media_asset_id
       and m.owner_id = v_owner_id
       and m.event_id = v_event_id
       and m.media_type = 'photo'
       and m.is_hidden = false
       and m.storage_provider = 'google_drive'
       and m.drive_file_id is not null
  ) then
    raise exception 'This Drive photo is unavailable' using errcode = 'P0002';
  end if;

  if v_access_mode = 'all-photos' then
    if not exists (
      select 1 from public.event_guest_access g
       where g.id = v_guest_id and g.all_photos_allowed = true
    ) then
      raise exception 'Full-gallery access is not enabled for this guest' using errcode = '42501';
    end if;
  elsif v_access_mode = 'selfie-only' then
    if p_notice_version is null or not exists (
      select 1 from private.guest_search_consents c
       where c.access_token_id = v_token_id
         and c.guest_session_hash = p_session_hash
         and c.notice_version = p_notice_version
         and c.revoked_at is null
    ) then
      raise exception 'Active selfie-search consent is required to download a matched photo' using errcode = '42501';
    end if;
    if not exists (
      select 1 from private.guest_face_search_matches m
       where m.access_token_id = v_token_id
         and m.guest_session_hash = p_session_hash
         and m.media_asset_id = p_media_asset_id
         and m.expires_at > pg_catalog.clock_timestamp()
    ) then
      raise exception 'Only recent matches from your current selfie search can be downloaded' using errcode = '42501';
    end if;
  else
    raise exception 'This guest access mode is not supported for downloads' using errcode = '42501';
  end if;

  update public.events
     set download_count = download_count + 1
   where id = v_event_id and owner_id = v_owner_id;

  update public.event_guest_access
     set last_seen_at = pg_catalog.clock_timestamp()
   where id = v_guest_id;

  update private.gallery_access_tokens
     set last_used_at = pg_catalog.clock_timestamp()
   where id = v_token_id;

  insert into public.activity_events(owner_id,event_id,actor_label,action,details,metadata)
  values (
    v_owner_id, v_event_id, v_guest_name, 'guest_photo_download',
    'Guest downloaded a Drive-backed photo copy',
    pg_catalog.jsonb_build_object('guest_access_id',v_guest_id,'media_asset_id',p_media_asset_id)
  );

  return pg_catalog.jsonb_build_object('recorded',true,'download_allowed',true);
end;
$function$;

revoke all on function public.lens_record_guest_download_drive_native(text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.lens_record_guest_download_drive_native(text, text, text, uuid)
  to service_role;
