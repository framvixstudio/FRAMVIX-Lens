-- Studio-authorized updates to client final selections.
-- Keeps the server-side client_selections table as the source of truth.

create or replace function public.lens_studio_update_client_selection(
  p_event_id uuid,
  p_media_asset_id uuid,
  p_actor_id uuid,
  p_selected boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_selection_phase text;
  v_changed integer := 0;
  v_inserted integer := 0;
begin
  if p_event_id is null or p_media_asset_id is null
     or p_actor_id is null or p_selected is null then
    raise exception 'Invalid studio-selection request' using errcode = '22023';
  end if;

  select e.owner_id, e.selection_phase
    into v_owner_id, v_selection_phase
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
       and tm.role in ('admin','editor','photographer')
  ) then
    raise exception 'Not authorized to manage this event selection' using errcode = '42501';
  end if;

  if v_selection_phase = 'locked' then
    raise exception 'Reopen final selections before changing approved photos' using errcode = '42501';
  end if;

  if v_selection_phase <> 'final' then
    raise exception 'Open final selection before promoting client favourites' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from public.media_assets m
     where m.id = p_media_asset_id
       and m.owner_id = v_owner_id
       and m.event_id = p_event_id
       and m.media_type = 'photo'
       and m.is_hidden = false
       and m.storage_provider = 'google_drive'
       and m.drive_file_id is not null
  ) then
    raise exception 'This original Drive photo is unavailable for final selection' using errcode = 'P0002';
  end if;

  if p_selected then
    -- Preserve the actual client token that created each shortlist entry.
    insert into public.client_selections (
      owner_id, event_id, media_asset_id, access_token_id, selection_phase, note
    )
    select
      v_owner_id, p_event_id, p_media_asset_id, cf.access_token_id, 'final',
      'Promoted from client shortlist by studio'
    from public.client_favorites cf
    join private.gallery_access_tokens t
      on t.id = cf.access_token_id
     and t.owner_id = cf.owner_id
     and t.event_id = cf.event_id
     and t.access_type = 'client'
     and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
    where cf.owner_id = v_owner_id
      and cf.event_id = p_event_id
      and cf.media_asset_id = p_media_asset_id
    on conflict (access_token_id, media_asset_id)
    do update set
      selection_phase = 'final',
      note = excluded.note,
      selected_at = pg_catalog.clock_timestamp();

    get diagnostics v_inserted = row_count;

    if v_inserted = 0 then
      raise exception 'No active client shortlist entry was found for this photo' using errcode = 'P0002';
    end if;
  else
    delete from public.client_selections cs
     where cs.owner_id = v_owner_id
       and cs.event_id = p_event_id
       and cs.media_asset_id = p_media_asset_id;
    get diagnostics v_changed = row_count;
  end if;

  insert into public.activity_events (
    owner_id, event_id, actor_user_id, actor_label, action, details, metadata
  ) values (
    v_owner_id,
    p_event_id,
    p_actor_id,
    'FRAMVIX Studio',
    case when p_selected then 'studio_photo_promoted_to_final' else 'studio_photo_removed_from_final' end,
    case when p_selected then 'Studio promoted a client shortlist photo to final delivery'
         else 'Studio removed a photo from final delivery' end,
    pg_catalog.jsonb_build_object(
      'media_asset_id', p_media_asset_id,
      'selection_rows_changed', case when p_selected then v_inserted else v_changed end
    )
  );

  return pg_catalog.jsonb_build_object(
    'selected', p_selected,
    'changed', case when p_selected then v_inserted else v_changed end,
    'selection_phase', v_selection_phase
  );
end;
$function$;

revoke all on function public.lens_studio_update_client_selection(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.lens_studio_update_client_selection(uuid,uuid,uuid,boolean) to service_role;

comment on function public.lens_studio_update_client_selection(uuid,uuid,uuid,boolean)
is 'Allows an authenticated studio owner/editor to promote a client shortlist photo to final selection or remove it, while preserving client token attribution.';
