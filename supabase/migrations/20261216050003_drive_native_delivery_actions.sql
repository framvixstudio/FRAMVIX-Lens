-- Drive-native client and guest actions. Public actions validate Drive file IDs, never Supabase preview paths.
create or replace function public.lens_record_guest_download(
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

  select
    t.owner_id,
    t.event_id,
    t.id,
    g.id,
    g.guest_name,
    g.access_mode,
    (g.download_allowed and e.guest_downloads_enabled and e.download_mode = 'free')
  into
    v_owner_id,
    v_event_id,
    v_token_id,
    v_guest_id,
    v_guest_name,
    v_access_mode,
    v_download_allowed
  from private.gallery_access_tokens t
  join public.events e on e.id = t.event_id and e.owner_id = t.owner_id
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
  for update of t,g;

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
    raise exception 'This Google Drive photo is unavailable' using errcode = 'P0002';
  end if;

  if v_access_mode = 'all-photos' then
    if not exists (
      select 1 from public.event_guest_access g
       where g.id = v_guest_id
         and g.all_photos_allowed = true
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
    v_owner_id,v_event_id,v_guest_name,'guest_photo_download',
    'Guest downloaded a watermarked private photo preview',
    pg_catalog.jsonb_build_object('guest_access_id',v_guest_id,'media_asset_id',p_media_asset_id)
  );

  return pg_catalog.jsonb_build_object('recorded',true,'download_allowed',true);
end;
$function$;

create or replace function public.lens_update_guest_favorite(
  p_token_hash text,
  p_session_hash text,
  p_notice_version text,
  p_media_asset_id uuid,
  p_favorited boolean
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
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_session_hash is null or p_session_hash !~ '^[a-f0-9]{64}$'
     or p_notice_version is null
     or p_media_asset_id is null
     or p_favorited is null then
    raise exception 'Invalid guest-favorite request' using errcode = '22023';
  end if;

  select t.owner_id, t.event_id, t.id, g.id, g.guest_name
    into v_owner_id, v_event_id, v_token_id, v_guest_id, v_guest_name
    from private.gallery_access_tokens t
    join public.events e
      on e.id = t.event_id
     and e.owner_id = t.owner_id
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

  if not exists (
    select 1
      from private.guest_search_consents c
     where c.access_token_id = v_token_id
       and c.guest_session_hash = p_session_hash
       and c.notice_version = p_notice_version
       and c.revoked_at is null
  ) then
    raise exception 'Active selfie-search consent is required to favourite a match' using errcode = '42501';
  end if;

  if p_favorited then
    if not exists (
      select 1
        from public.media_assets m
       where m.id = p_media_asset_id
         and m.owner_id = v_owner_id
         and m.event_id = v_event_id
         and m.media_type = 'photo'
         and m.is_hidden = false
         and m.storage_provider = 'google_drive'
         and m.drive_file_id is not null
    ) then
      raise exception 'This Drive photo is not available for guest favourites' using errcode = 'P0002';
    end if;

    if not exists (
      select 1
        from private.guest_face_search_matches m
       where m.access_token_id = v_token_id
         and m.guest_session_hash = p_session_hash
         and m.media_asset_id = p_media_asset_id
         and m.expires_at > pg_catalog.clock_timestamp()
    ) then
      raise exception 'Only recent matches from your current selfie search can be favourited' using errcode = '42501';
    end if;

    insert into public.guest_favorites (
      owner_id, event_id, media_asset_id, access_token_id
    ) values (
      v_owner_id, v_event_id, p_media_asset_id, v_token_id
    )
    on conflict (access_token_id, media_asset_id) do nothing;
  else
    delete from public.guest_favorites
     where access_token_id = v_token_id
       and media_asset_id = p_media_asset_id;
  end if;

  insert into public.activity_events (
    owner_id, event_id, actor_label, action, details, metadata
  ) values (
    v_owner_id,
    v_event_id,
    v_guest_name,
    case when p_favorited then 'guest_photo_favorited' else 'guest_photo_unfavorited' end,
    case when p_favorited then 'Guest added a matched photo to favourites'
         else 'Guest removed a matched photo from favourites' end,
    pg_catalog.jsonb_build_object(
      'guest_access_id', v_guest_id,
      'media_asset_id', p_media_asset_id
    )
  );

  return pg_catalog.jsonb_build_object('favorited', p_favorited);
end;
$function$;

create or replace function public.lens_update_client_selection(
  p_token_hash text,
  p_media_asset_id uuid,
  p_selected boolean,
  p_note text default null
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
  v_selection_phase text;
  v_selection_deadline timestamptz;
  v_max_selection integer;
  v_current_count integer;
  v_event_enabled boolean;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_media_asset_id is null or p_selected is null
     or pg_catalog.length(pg_catalog.btrim(coalesce(p_note, ''))) > 500 then
    raise exception 'Invalid client-selection request' using errcode = '22023';
  end if;

  select t.owner_id, t.event_id, t.id, e.selection_phase, e.selection_deadline,
         e.max_photo_selection, e.client_gallery_enabled
    into v_owner_id, v_event_id, v_token_id, v_selection_phase, v_selection_deadline,
         v_max_selection, v_event_enabled
    from private.gallery_access_tokens t
    join public.events e on e.id = t.event_id and e.owner_id = t.owner_id
   where t.token_hash = p_token_hash
     and t.access_type = 'client'
     and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
     and e.published = true
     and e.client_gallery_enabled = true
   for update of t, e;

  if not found or not v_event_enabled then
    raise exception 'This client gallery is unavailable' using errcode = 'P0002';
  end if;

  if v_selection_phase = 'locked' then
    raise exception 'Final photo selection is locked by the studio' using errcode = '42501';
  end if;

  if v_selection_phase <> 'final' then
    raise exception 'Final photo selection has not been opened by the studio yet' using errcode = '42501';
  end if;

  if v_selection_deadline is not null and v_selection_deadline < pg_catalog.clock_timestamp() then
    raise exception 'The photo-selection deadline has passed' using errcode = '42501';
  end if;

  if p_selected = false then
    delete from public.client_selections
     where access_token_id = v_token_id
       and media_asset_id = p_media_asset_id;
    insert into public.activity_events(owner_id,event_id,actor_label,action,details,metadata)
    values(v_owner_id,v_event_id,'Client','client_photo_deselected','Client removed a photo from final delivery',
      pg_catalog.jsonb_build_object('media_asset_id',p_media_asset_id));
    return pg_catalog.jsonb_build_object('selected',false,'selection_phase',v_selection_phase);
  end if;

  if not exists (
    select 1
      from public.media_assets m
     where m.id = p_media_asset_id
       and m.event_id = v_event_id
       and m.owner_id = v_owner_id
       and m.media_type = 'photo'
       and m.is_hidden = false
and m.storage_provider = 'google_drive'
       and m.drive_file_id is not null
  ) then
    raise exception 'This Drive photo is not available for selection' using errcode = 'P0002';
  end if;

  select count(*)::integer
    into v_current_count
    from public.client_selections cs
   where cs.access_token_id = v_token_id;

  if not exists (
    select 1 from public.client_selections cs
     where cs.access_token_id = v_token_id
       and cs.media_asset_id = p_media_asset_id
  ) and v_max_selection > 0 and v_current_count >= v_max_selection then
    raise exception 'The maximum number of selected photos has been reached' using errcode = '22023';
  end if;

  insert into public.client_selections (
    owner_id, event_id, media_asset_id, access_token_id, selection_phase, note
  ) values (
    v_owner_id, v_event_id, p_media_asset_id, v_token_id, v_selection_phase,
    nullif(pg_catalog.btrim(coalesce(p_note, '')), '')
  )
  on conflict (access_token_id, media_asset_id)
  do update set selection_phase = excluded.selection_phase, note = excluded.note, selected_at = pg_catalog.clock_timestamp();

  insert into public.activity_events(owner_id, event_id, actor_label, action, details, metadata)
  values (v_owner_id, v_event_id, 'Client', 'client_photo_selected', 'Client selected a photo for delivery',
          pg_catalog.jsonb_build_object('media_asset_id', p_media_asset_id, 'selection_phase', v_selection_phase));

  return pg_catalog.jsonb_build_object('selected', true, 'selection_phase', v_selection_phase);
end;
$function$;

create or replace function public.lens_update_client_favorite(
  p_token_hash text,
  p_media_asset_id uuid,
  p_favorited boolean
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
  v_enabled boolean;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_media_asset_id is null or p_favorited is null then
    raise exception 'Invalid client-favorite request' using errcode = '22023';
  end if;

  select t.owner_id, t.event_id, t.id, e.client_gallery_enabled
    into v_owner_id, v_event_id, v_token_id, v_enabled
    from private.gallery_access_tokens t
    join public.events e on e.id = t.event_id and e.owner_id = t.owner_id
   where t.token_hash = p_token_hash
     and t.access_type = 'client'
     and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
     and e.published = true
     and e.client_gallery_enabled = true
   for update of t;

  if not found or not v_enabled then
    raise exception 'This client gallery is unavailable' using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.media_assets m
     where m.id = p_media_asset_id
       and m.event_id = v_event_id
       and m.owner_id = v_owner_id
       and m.media_type = 'photo'
       and m.is_hidden = false
and m.storage_provider = 'google_drive'
       and m.drive_file_id is not null
  ) then
    raise exception 'This Drive photo is not available in the gallery' using errcode = 'P0002';
  end if;

  if p_favorited then
    insert into public.client_favorites(owner_id, event_id, media_asset_id, access_token_id)
    values (v_owner_id, v_event_id, p_media_asset_id, v_token_id)
    on conflict (access_token_id, media_asset_id) do nothing;
  else
    delete from public.client_favorites
     where access_token_id = v_token_id
       and media_asset_id = p_media_asset_id;
  end if;

  insert into public.activity_events(owner_id, event_id, actor_label, action, details, metadata)
  values (v_owner_id, v_event_id, 'Client',
          case when p_favorited then 'client_photo_favorited' else 'client_photo_unfavorited' end,
          case when p_favorited then 'Client added a photo to favourites' else 'Client removed a photo from favourites' end,
          pg_catalog.jsonb_build_object('media_asset_id', p_media_asset_id));

  return pg_catalog.jsonb_build_object('favorited', p_favorited);
end;
$function$;

create or replace function public.lens_record_client_gallery_activity(
  p_token_hash text,
  p_action text,
  p_media_asset_id uuid default null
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
  v_downloads_enabled boolean;
  v_download_mode text;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_action is null or p_action not in ('gallery_view','photo_download') then
    raise exception 'Invalid gallery activity request' using errcode = '22023';
  end if;

  select t.owner_id, t.event_id, t.id, e.client_downloads_enabled, e.download_mode
    into v_owner_id, v_event_id, v_token_id, v_downloads_enabled, v_download_mode
    from private.gallery_access_tokens t
    join public.events e on e.id = t.event_id and e.owner_id = t.owner_id
   where t.token_hash = p_token_hash
     and t.access_type = 'client'
     and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
     and e.published = true
     and e.client_gallery_enabled = true
   for update of t;

  if not found then
    raise exception 'This client gallery is unavailable' using errcode = 'P0002';
  end if;

  if p_action = 'gallery_view' then
    if p_media_asset_id is not null then
      raise exception 'Gallery views do not accept a photo ID' using errcode = '22023';
    end if;
    update public.events
       set gallery_views = gallery_views + 1
     where id = v_event_id and owner_id = v_owner_id;
    insert into public.activity_events(owner_id,event_id,actor_label,action,details,metadata)
    values(v_owner_id,v_event_id,'Client','client_gallery_view','Client opened the private event gallery',
      pg_catalog.jsonb_build_object('access_token_id',v_token_id));
  else
    if p_media_asset_id is null then
      raise exception 'A photo ID is required for a download' using errcode = '22023';
    end if;
    if not v_downloads_enabled or v_download_mode not in ('free','client-only') then
      raise exception 'Client downloads are disabled for this event' using errcode = '42501';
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
      raise exception 'This Drive photo is not available for download' using errcode = 'P0002';
    end if;
    update public.events
       set download_count = download_count + 1
     where id = v_event_id and owner_id = v_owner_id;
    insert into public.activity_events(owner_id,event_id,actor_label,action,details,metadata)
    values(v_owner_id,v_event_id,'Client','client_photo_download','Client downloaded a watermarked gallery preview',
      pg_catalog.jsonb_build_object('access_token_id',v_token_id,'media_asset_id',p_media_asset_id));
  end if;

  update private.gallery_access_tokens
     set last_used_at = pg_catalog.clock_timestamp()
   where id = v_token_id;

  return pg_catalog.jsonb_build_object('recorded',true,'action',p_action);
end;
$function$;

revoke all on function public.lens_record_guest_download(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.lens_update_guest_favorite(text, text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.lens_update_client_selection(text, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.lens_update_client_favorite(text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.lens_record_client_gallery_activity(text, text, uuid) from public, anon, authenticated;

grant execute on function public.lens_record_guest_download(text, text, text, uuid) to service_role;
grant execute on function public.lens_update_guest_favorite(text, text, text, uuid, boolean) to service_role;
grant execute on function public.lens_update_client_selection(text, uuid, boolean, text) to service_role;
grant execute on function public.lens_update_client_favorite(text, uuid, boolean) to service_role;
grant execute on function public.lens_record_client_gallery_activity(text, text, uuid) to service_role;
