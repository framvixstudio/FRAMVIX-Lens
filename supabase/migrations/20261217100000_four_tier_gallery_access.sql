alter table private.gallery_access_tokens
  add column if not exists link_kind text not null default 'guest',
  add column if not exists guest_access_mode text not null default 'selfie-only',
  add column if not exists parent_token_id uuid references private.gallery_access_tokens(id) on delete cascade;

update private.gallery_access_tokens
   set link_kind = case when access_type='client' then 'client' else 'guest' end
 where link_kind='guest' and access_type='client';

alter table private.gallery_access_tokens drop constraint if exists gallery_access_tokens_link_kind_check;
alter table private.gallery_access_tokens add constraint gallery_access_tokens_link_kind_check
  check (link_kind in ('client','guest','full-guest','vip'));
alter table private.gallery_access_tokens drop constraint if exists gallery_access_tokens_guest_access_mode_check;
alter table private.gallery_access_tokens add constraint gallery_access_tokens_guest_access_mode_check
  check (guest_access_mode in ('selfie-only','all-photos','selected-folders'));

create index if not exists gallery_access_tokens_parent_idx
  on private.gallery_access_tokens(parent_token_id) where parent_token_id is not null;

create or replace function public.lens_create_gallery_access_link(
  p_event_id uuid,
  p_link_kind text,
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
  v_published boolean;
  v_guest_downloads_enabled boolean;
  v_download_mode text;
  v_token_id uuid;
  v_guest_id uuid;
  v_revoked_count integer;
  v_access_type text;
  v_guest_access_mode text;
begin
  if p_event_id is null or p_actor_id is null
     or p_link_kind is null or p_link_kind not in ('client','guest','full-guest','vip')
     or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or (p_expires_at is not null and p_expires_at <= pg_catalog.clock_timestamp())
     or (p_label is not null and pg_catalog.length(pg_catalog.btrim(p_label)) > 120) then
    raise exception 'Invalid gallery access request' using errcode = '22023';
  end if;

  select e.owner_id,e.client_gallery_enabled,e.guest_discovery_enabled,e.published,
         e.guest_downloads_enabled,e.download_mode
    into v_owner_id,v_client_enabled,v_guest_enabled,v_published,
         v_guest_downloads_enabled,v_download_mode
    from public.events e where e.id=p_event_id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;

  if v_owner_id <> p_actor_id and not exists (
    select 1 from public.team_members tm
    where tm.owner_id=v_owner_id and tm.user_id=p_actor_id
      and tm.status='active' and tm.role='admin'
  ) then raise exception 'Not authorized to manage gallery links' using errcode = '42501'; end if;

  if not v_published then raise exception 'Publish this event before creating a live gallery link' using errcode = '22023'; end if;
  if p_link_kind='client' and not v_client_enabled then
    raise exception 'Enable the client gallery before generating its link' using errcode = '22023';
  end if;
  if p_link_kind in ('guest','full-guest','vip') and not v_guest_enabled then
    raise exception 'Enable guest access before generating this link' using errcode = '22023';
  end if;

  -- Regenerating one access type revokes only that type and its own registered guest tokens.
  -- Block only guest records whose own tokens were revoked in this operation.
  -- This avoids old revoked tokens accidentally blocking later registrations.
  with revoked_tokens as (
    update private.gallery_access_tokens t
       set revoked_at=pg_catalog.clock_timestamp()
     where t.event_id=p_event_id and t.revoked_at is null
       and (t.link_kind=p_link_kind or t.parent_token_id in (
         select root.id from private.gallery_access_tokens root
         where root.event_id=p_event_id and root.link_kind=p_link_kind
       ) or (p_link_kind in ('guest','full-guest') and t.access_type='individual' and t.parent_token_id is null and t.link_kind=p_link_kind))
     returning t.guest_access_id
  ),
  blocked_guests as (
    update public.event_guest_access g
       set blocked=true
      from revoked_tokens r
     where r.guest_access_id=g.id
       and g.owner_id=v_owner_id and g.event_id=p_event_id
     returning g.id
  )
  select count(*) into v_revoked_count
    from revoked_tokens r
    left join blocked_guests b on b.id=r.guest_access_id;

  if p_link_kind='vip' then
    insert into public.event_guest_access(
      owner_id,event_id,guest_name,role,admin_access,screenshot_allowed,
      download_allowed,all_photos_allowed,blocked,access_mode,registered_at,last_seen_at,device_label
    ) values (
      v_owner_id,p_event_id,'VIP Guest','guest',false,false,
      v_guest_downloads_enabled and v_download_mode='free',
      true,false,'all-photos',pg_catalog.clock_timestamp(),pg_catalog.clock_timestamp(),'VIP gallery link'
    ) returning id into v_guest_id;

    insert into private.gallery_access_tokens(
      owner_id,event_id,guest_access_id,access_type,link_kind,guest_access_mode,
      token_hash,created_by,label,expires_at
    ) values (
      v_owner_id,p_event_id,v_guest_id,'individual','vip','all-photos',
      p_token_hash,p_actor_id,coalesce(nullif(pg_catalog.btrim(p_label),''),'VIP gallery link'),p_expires_at
    ) returning id into v_token_id;
    return v_token_id;
  end if;

  v_access_type := case when p_link_kind='client' then 'client' else 'guest' end;
  v_guest_access_mode := case when p_link_kind='full-guest' then 'all-photos' else 'selfie-only' end;

  insert into private.gallery_access_tokens(
    owner_id,event_id,access_type,link_kind,guest_access_mode,
    token_hash,created_by,label,expires_at
  ) values (
    v_owner_id,p_event_id,v_access_type,p_link_kind,v_guest_access_mode,
    p_token_hash,p_actor_id,nullif(pg_catalog.btrim(coalesce(p_label,'')),''),p_expires_at
  ) returning id into v_token_id;

  return v_token_id;
end;
$function$;

create or replace function public.lens_revoke_gallery_access_link(
  p_event_id uuid,
  p_link_kind text,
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
  if p_event_id is null or p_actor_id is null
     or p_link_kind is null or p_link_kind not in ('client','guest','full-guest','vip') then
    raise exception 'Invalid gallery access request' using errcode = '22023';
  end if;

  select e.owner_id into v_owner_id from public.events e where e.id=p_event_id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if v_owner_id <> p_actor_id and not exists (
    select 1 from public.team_members tm where tm.owner_id=v_owner_id
      and tm.user_id=p_actor_id and tm.status='active' and tm.role='admin'
  ) then raise exception 'Not authorized to manage gallery links' using errcode = '42501'; end if;

  -- Revoke the link family and block only guest records affected by this operation.
  with revoked_tokens as (
    update private.gallery_access_tokens t
       set revoked_at=pg_catalog.clock_timestamp()
     where t.event_id=p_event_id and t.revoked_at is null
       and (t.link_kind=p_link_kind or t.parent_token_id in (
         select root.id from private.gallery_access_tokens root
         where root.event_id=p_event_id and root.link_kind=p_link_kind
       ) or (p_link_kind in ('guest','full-guest') and t.access_type='individual' and t.parent_token_id is null and t.link_kind=p_link_kind))
     returning t.guest_access_id
  ),
  blocked_guests as (
    update public.event_guest_access g
       set blocked=true
      from revoked_tokens r
     where r.guest_access_id=g.id
       and g.owner_id=v_owner_id and g.event_id=p_event_id
     returning g.id
  )
  select count(*) into v_revoked_count
    from revoked_tokens r
    left join blocked_guests b on b.id=r.guest_access_id;
  return v_revoked_count;
end;
$function$;

revoke all on function public.lens_create_gallery_access_link(uuid,text,text,uuid,text,timestamptz) from public,anon,authenticated;
revoke all on function public.lens_revoke_gallery_access_link(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.lens_create_gallery_access_link(uuid,text,text,uuid,text,timestamptz) to service_role;
grant execute on function public.lens_revoke_gallery_access_link(uuid,text,uuid) to service_role;

create or replace function public.lens_register_guest_access(
  p_event_token_hash text,
  p_guest_name text,
  p_mobile text,
  p_email text,
  p_device_label text,
  p_individual_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_event_token_id uuid;
  v_parent_expires_at timestamptz;
  v_owner_id uuid;
  v_event_id uuid;
  v_link_kind text;
  v_guest_access_mode text;
  v_event_title text;
  v_event_slug text;
  v_event_date date;
  v_venue text;
  v_client_name text;
  v_welcome_message text;
  v_guest_registration_required boolean;
  v_guest_require_name boolean;
  v_guest_require_phone boolean;
  v_guest_require_email boolean;
  v_guest_downloads_enabled boolean;
  v_download_mode text;
  v_screenshot_watermark boolean;
  v_guest_id uuid;
  v_individual_token_id uuid;
  v_guest_name text;
begin
  if p_event_token_hash is null or p_event_token_hash !~ '^[a-f0-9]{64}$'
     or p_individual_token_hash is null or p_individual_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid guest access request' using errcode = '22023';
  end if;

  if pg_catalog.length(pg_catalog.btrim(coalesce(p_guest_name, ''))) > 120
     or pg_catalog.length(pg_catalog.btrim(coalesce(p_mobile, ''))) > 32
     or pg_catalog.length(pg_catalog.btrim(coalesce(p_email, ''))) > 254
     or pg_catalog.length(pg_catalog.btrim(coalesce(p_device_label, ''))) > 120 then
    raise exception 'Guest registration details are too long' using errcode = '22023';
  end if;

  select
    t.id,
    t.owner_id,
    t.event_id,
    t.link_kind,
    t.guest_access_mode,
    t.expires_at,
    e.title,
    e.slug,
    e.event_date,
    e.venue,
    e.client_name,
    e.welcome_message,
    e.guest_registration_required,
    e.guest_require_name,
    e.guest_require_phone,
    e.guest_require_email,
    e.guest_downloads_enabled,
    e.download_mode,
    e.screenshot_watermark
  into
    v_event_token_id,
    v_owner_id,
    v_event_id,
    v_link_kind,
    v_guest_access_mode,
    v_parent_expires_at,
    v_event_title,
    v_event_slug,
    v_event_date,
    v_venue,
    v_client_name,
    v_welcome_message,
    v_guest_registration_required,
    v_guest_require_name,
    v_guest_require_phone,
    v_guest_require_email,
    v_guest_downloads_enabled,
    v_download_mode,
    v_screenshot_watermark
  from private.gallery_access_tokens t
  join public.events e
    on e.id = t.event_id
   and e.owner_id = t.owner_id
  where t.token_hash = p_event_token_hash
    and t.access_type = 'guest'
    and t.guest_access_id is null
    and t.revoked_at is null
    and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
    and e.published = true
    and e.guest_discovery_enabled = true
    and t.link_kind in ('guest','full-guest')
  for update of t;

  if not found then
    raise exception 'This event guest link is unavailable' using errcode = 'P0002';
  end if;

  v_guest_name := nullif(pg_catalog.btrim(coalesce(p_guest_name, '')), '');
  if v_guest_registration_required and v_guest_require_name and v_guest_name is null then
    raise exception 'Please enter your name to continue' using errcode = '22023';
  end if;
  if v_guest_registration_required and v_guest_require_phone and nullif(pg_catalog.btrim(coalesce(p_mobile, '')), '') is null then
    raise exception 'Please enter your mobile number to continue' using errcode = '22023';
  end if;
  if v_guest_registration_required and v_guest_require_email and nullif(pg_catalog.btrim(coalesce(p_email, '')), '') is null then
    raise exception 'Please enter your email address to continue' using errcode = '22023';
  end if;

  insert into public.event_guest_access (
    owner_id,
    event_id,
    guest_name,
    mobile,
    email,
    role,
    admin_access,
    screenshot_allowed,
    download_allowed,
    all_photos_allowed,
    blocked,
    access_mode,
    registered_at,
    last_seen_at,
    device_label
  ) values (
    v_owner_id,
    v_event_id,
    coalesce(v_guest_name, 'Guest'),
    nullif(pg_catalog.btrim(coalesce(p_mobile, '')), ''),
    nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, ''))), ''),
    'guest',
    false,
    false,
    v_guest_downloads_enabled and v_download_mode = 'free',
    (v_guest_access_mode = 'all-photos'),
    false,
    v_guest_access_mode,
    pg_catalog.clock_timestamp(),
    pg_catalog.clock_timestamp(),
    nullif(pg_catalog.btrim(coalesce(p_device_label, '')), '')
  )
  returning id into v_guest_id;

  insert into private.gallery_access_tokens (
    owner_id,
    event_id,
    guest_access_id,
    access_type,
    link_kind,
    guest_access_mode,
    parent_token_id,
    token_hash,
    created_by,
    label,
    expires_at
  ) values (
    v_owner_id,
    v_event_id,
    v_guest_id,
    'individual',
    v_link_kind,
    v_guest_access_mode,
    v_event_token_id,
    p_individual_token_hash,
    v_owner_id,
    'Guest access · ' || coalesce(v_guest_name, 'Guest'),
    least(
      pg_catalog.clock_timestamp() + interval '90 days',
      coalesce(v_parent_expires_at, pg_catalog.clock_timestamp() + interval '90 days')
    )
  )
  returning id into v_individual_token_id;

  update private.gallery_access_tokens
     set last_used_at = pg_catalog.clock_timestamp()
   where id = v_event_token_id;

  insert into public.activity_events (
    owner_id,
    event_id,
    actor_label,
    action,
    details,
    metadata
  ) values (
    v_owner_id,
    v_event_id,
    coalesce(v_guest_name, 'Guest'),
    'guest_registered',
    'Guest registered for private event photo discovery',
    pg_catalog.jsonb_build_object('guest_access_id', v_guest_id)
  );

  return pg_catalog.jsonb_build_object(
    'guest_access_id', v_guest_id,
    'token_id', v_individual_token_id,
    'access_type', 'individual',
    'event', pg_catalog.jsonb_build_object(
      'id', v_event_id,
      'slug', v_event_slug,
      'title', v_event_title,
      'event_date', v_event_date,
      'venue', v_venue,
      'client_name', v_client_name,
      'welcome_message', v_welcome_message,
      'screenshot_watermark', v_screenshot_watermark,
      'guest_downloads_enabled', v_guest_downloads_enabled and v_download_mode = 'free',
      'cover_media_id', coalesce(
        (select e.cover_media_id from public.events e where e.id = v_event_id),
        (select m.id from public.media_assets m
          where m.owner_id = v_owner_id and m.event_id = v_event_id
            and m.media_type = 'photo' and m.storage_provider = 'google_drive'
            and m.is_hidden = false and m.drive_file_id is not null
          order by m.sort_order asc, m.uploaded_at asc
          limit 1)
      )
    ),
    'permissions', pg_catalog.jsonb_build_object(
      'download_allowed', v_guest_downloads_enabled and v_download_mode = 'free',
      'screenshot_allowed', false,
      'all_photos_allowed', (v_guest_access_mode = 'all-photos'),
      'access_mode', v_guest_access_mode,
      'screenshot_watermark', v_screenshot_watermark
    )
  );
end;
$function$;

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
  v_link_kind text;
  v_guest_access_mode text := 'selfie-only';
  v_guest_name text;
  v_event jsonb;
  v_permissions jsonb;
  v_client_downloads_enabled boolean;
  v_guest_downloads_enabled boolean;
  v_screenshot_watermark boolean;
  v_download_mode text;
  v_guest_download_allowed boolean := false;
  v_guest_screenshot_allowed boolean := false;
  v_guest_all_photos_allowed boolean := false;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;
  select t.id,t.owner_id,t.event_id,t.access_type,t.guest_access_id,t.link_kind,t.guest_access_mode,
    e.client_downloads_enabled,e.guest_downloads_enabled,e.screenshot_watermark,e.download_mode,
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
      'cover_media_id',coalesce(
        e.cover_media_id,
        (select m.id from public.media_assets m
          where m.owner_id=e.owner_id and m.event_id=e.id
            and m.media_type='photo' and m.storage_provider='google_drive'
            and m.is_hidden=false and m.drive_file_id is not null
          order by m.sort_order asc,m.uploaded_at asc
          limit 1)
      ),
      'guest_registration_required',e.guest_registration_required,
      'guest_require_name',e.guest_require_name,
      'guest_require_phone',e.guest_require_phone,
      'guest_require_email',e.guest_require_email,
      'instagram_follow_required',e.instagram_follow_required,
      'instagram_profile_url',nullif(e.custom_settings->>'instagramProfileUrl','')
    )
  into v_token_id,v_owner_id,v_event_id,v_access_type,v_guest_access_id,v_link_kind,v_guest_access_mode,
    v_client_downloads_enabled,v_guest_downloads_enabled,v_screenshot_watermark,v_download_mode,v_event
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
    select g.guest_name,g.download_allowed,g.screenshot_allowed,g.all_photos_allowed,g.access_mode
    into v_guest_name,v_guest_download_allowed,v_guest_screenshot_allowed,v_guest_all_photos_allowed,v_guest_access_mode
    from public.event_guest_access g
    where g.id=v_guest_access_id and g.owner_id=v_owner_id and g.event_id=v_event_id and g.blocked=false;
    if not found then return null; end if;
  elsif v_access_type in ('guest','individual') then
    v_guest_download_allowed:=v_guest_downloads_enabled and (v_download_mode = 'free');
    v_guest_all_photos_allowed := (v_guest_access_mode = 'all-photos');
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
    'access_type',v_access_type,'guest_access_id',v_guest_access_id,'guest_name',v_guest_name,'link_kind',v_link_kind,
    'event',v_event,'permissions',v_permissions
  );
end;
$function$;
