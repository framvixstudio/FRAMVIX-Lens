-- Add event registration and Instagram gate metadata to public gallery access responses.
create or replace function public.lens_resolve_gallery_access_token(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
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
  select t.id,t.owner_id,t.event_id,t.access_type,t.guest_access_id,
    e.client_downloads_enabled,e.guest_downloads_enabled,e.screenshot_watermark,
    pg_catalog.jsonb_build_object(
      'id',e.id,'slug',e.slug,'title',e.title,'event_type',e.event_type,
      'event_date',e.event_date,'venue',e.venue,'client_name',e.client_name,
      'welcome_message',e.welcome_message,'status',e.status,
      'screenshot_watermark',e.screenshot_watermark,
      'client_downloads_enabled',e.client_downloads_enabled,
      'guest_downloads_enabled',e.guest_downloads_enabled,
      'download_mode',e.download_mode,'max_photo_selection',e.max_photo_selection,
      'selection_deadline',e.selection_deadline,'selection_phase',e.selection_phase,
      'gallery_design',e.gallery_design,'watermark',e.custom_settings->'watermark',
      'cover_media_id',e.cover_media_id,
      'guest_registration_required',e.guest_registration_required,
      'guest_require_name',e.guest_require_name,
      'guest_require_phone',e.guest_require_phone,
      'guest_require_email',e.guest_require_email,
      'instagram_follow_required',e.instagram_follow_required,
      'instagram_profile_url',nullif(e.custom_settings->>'instagramProfileUrl','')
    )
  into v_token_id,v_owner_id,v_event_id,v_access_type,v_guest_access_id,
    v_client_downloads_enabled,v_guest_downloads_enabled,v_screenshot_watermark,v_event
  from private.gallery_access_tokens t
  join public.events e on e.id=t.event_id and e.owner_id=t.owner_id
  where t.token_hash=p_token_hash and t.revoked_at is null
    and (t.expires_at is null or t.expires_at>pg_catalog.clock_timestamp())
    and e.published=true
    and (
      (t.access_type='client' and e.client_gallery_enabled=true)
      or (t.access_type in ('guest','individual') and e.guest_discovery_enabled=true)
    )
    and (t.access_type<>'individual' or t.guest_access_id is not null)
  limit 1
  for update of t;
  if not found then return null; end if;

  if v_guest_access_id is not null then
    select g.download_allowed,g.screenshot_allowed,g.all_photos_allowed,g.access_mode
    into v_guest_download_allowed,v_guest_screenshot_allowed,v_guest_all_photos_allowed,v_guest_access_mode
    from public.event_guest_access g
    where g.id=v_guest_access_id and g.owner_id=v_owner_id and g.event_id=v_event_id and g.blocked=false;
    if not found then return null; end if;
  elsif v_access_type in ('guest','individual') then
    v_guest_download_allowed:=v_guest_downloads_enabled;
  else
    v_guest_download_allowed:=v_client_downloads_enabled;
  end if;

  update private.gallery_access_tokens set last_used_at=pg_catalog.clock_timestamp() where id=v_token_id;

  v_permissions:=pg_catalog.jsonb_build_object(
    'download_allowed',v_guest_download_allowed,
    'screenshot_allowed',v_guest_screenshot_allowed,
    'all_photos_allowed',v_guest_all_photos_allowed,
    'access_mode',v_guest_access_mode,
    'screenshot_watermark',v_screenshot_watermark
  );
  return pg_catalog.jsonb_build_object(
    'token_id',v_token_id,'owner_id',v_owner_id,'event_id',v_event_id,
    'access_type',v_access_type,'guest_access_id',v_guest_access_id,
    'event',v_event,'permissions',v_permissions
  );
end;
$function$;