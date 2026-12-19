-- FRAMVIX Lens — reuse event-scoped guest identities.
-- Contact matching is scoped to one studio + one event. Permissions remain on
-- the canonical event_guest_access row; individual gallery tokens stay per device.

create or replace function public.lens_normalize_guest_mobile(p_mobile text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $function$
  with digits as (
    select pg_catalog.regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g') as value
  )
  select case
    when value ~ '^0091[0-9]{10}$' then pg_catalog.substring(value from 5)
    when value ~ '^91[0-9]{10}$' then pg_catalog.substring(value from 3)
    when value ~ '^0[0-9]{10}$' then pg_catalog.substring(value from 2)
    else nullif(value, '')
  end
  from digits;
$function$;

create or replace function public.lens_normalize_guest_email(p_email text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $function$
  select nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, ''))), '');
$function$;

-- Consolidate previous duplicate registrations. Keep the earliest record ID,
-- move every individual token to it, and preserve any permissions already granted.
do $migration$
declare
  v_keep_id uuid;
  v_drop_id uuid;
begin
  loop
    select keep_row.id, drop_row.id
      into v_keep_id, v_drop_id
      from public.event_guest_access keep_row
      join public.event_guest_access drop_row
        on drop_row.owner_id = keep_row.owner_id
       and drop_row.event_id = keep_row.event_id
       and (
         keep_row.registered_at < drop_row.registered_at
         or (
           keep_row.registered_at = drop_row.registered_at
           and keep_row.id < drop_row.id
         )
       )
       and (
         (
           public.lens_normalize_guest_mobile(keep_row.mobile) is not null
           and public.lens_normalize_guest_mobile(keep_row.mobile)
               = public.lens_normalize_guest_mobile(drop_row.mobile)
         )
         or (
           public.lens_normalize_guest_email(keep_row.email) is not null
           and public.lens_normalize_guest_email(keep_row.email)
               = public.lens_normalize_guest_email(drop_row.email)
         )
       )
     order by keep_row.registered_at, keep_row.id, drop_row.registered_at, drop_row.id
     limit 1;

    exit when not found;

    update public.event_guest_access keep_row
       set guest_name = case
             when pg_catalog.lower(pg_catalog.btrim(keep_row.guest_name)) in ('', 'guest')
               then coalesce(nullif(pg_catalog.btrim(drop_row.guest_name), ''), keep_row.guest_name)
             else keep_row.guest_name
           end,
           guest_profile_id = coalesce(keep_row.guest_profile_id, drop_row.guest_profile_id),
           mobile = coalesce(nullif(pg_catalog.btrim(keep_row.mobile), ''), drop_row.mobile),
           email = coalesce(public.lens_normalize_guest_email(keep_row.email),
                            public.lens_normalize_guest_email(drop_row.email)),
           role = case
             when keep_row.role = 'admin' or drop_row.role = 'admin'
               or keep_row.admin_access or drop_row.admin_access then 'admin'
             else 'guest'
           end,
           admin_access = keep_row.admin_access or drop_row.admin_access,
           screenshot_allowed = keep_row.screenshot_allowed or drop_row.screenshot_allowed,
           download_allowed = keep_row.download_allowed or drop_row.download_allowed,
           all_photos_allowed = keep_row.all_photos_allowed or drop_row.all_photos_allowed,
           blocked = keep_row.blocked or drop_row.blocked,
           access_mode = case
             when keep_row.all_photos_allowed or drop_row.all_photos_allowed then 'all-photos'
             when keep_row.access_mode = 'selected-folders'
               or drop_row.access_mode = 'selected-folders' then 'selected-folders'
             else 'selfie-only'
           end,
           registered_at = least(keep_row.registered_at, drop_row.registered_at),
           last_seen_at = greatest(keep_row.last_seen_at, drop_row.last_seen_at),
           device_label = coalesce(drop_row.device_label, keep_row.device_label),
           updated_at = pg_catalog.clock_timestamp()
      from public.event_guest_access drop_row
     where keep_row.id = v_keep_id
       and drop_row.id = v_drop_id;

    -- Do this before deleting the duplicate guest row because the FK cascades.
    update private.gallery_access_tokens
       set guest_access_id = v_keep_id
     where guest_access_id = v_drop_id;

    update public.activity_events
       set metadata = pg_catalog.jsonb_set(metadata, '{guest_access_id}', pg_catalog.to_jsonb(v_keep_id::text), true)
     where metadata->>'guest_access_id' = v_drop_id::text;

    delete from public.event_guest_access where id = v_drop_id;
  end loop;
end;
$migration$;

-- These indexes are scoped to an event: one guest can have a separate access
-- record and different permissions in each event.
create unique index if not exists event_guest_access_owner_event_mobile_identity_uidx
  on public.event_guest_access (
    owner_id,
    event_id,
    public.lens_normalize_guest_mobile(mobile)
  )
  where public.lens_normalize_guest_mobile(mobile) is not null;

create unique index if not exists event_guest_access_owner_event_email_identity_uidx
  on public.event_guest_access (
    owner_id,
    event_id,
    public.lens_normalize_guest_email(email)
  )
  where public.lens_normalize_guest_email(email) is not null;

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
  v_mobile_normalized text;
  v_email_normalized text;
  v_existing_mobile text;
  v_existing_email text;
  v_existing_blocked boolean;
  v_match_count integer := 0;
  v_lock_id bigint;
  v_reused boolean := false;
  v_guest_download_allowed boolean := false;
  v_guest_screenshot_allowed boolean := false;
  v_guest_all_photos_allowed boolean := false;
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
  v_mobile_normalized := public.lens_normalize_guest_mobile(p_mobile);
  v_email_normalized := public.lens_normalize_guest_email(p_email);

  if v_guest_registration_required and v_guest_require_name and v_guest_name is null then
    raise exception 'Please enter your name to continue' using errcode = '22023';
  end if;
  if v_guest_registration_required and v_guest_require_phone and v_mobile_normalized is null then
    raise exception 'Please enter your mobile number to continue' using errcode = '22023';
  end if;
  if v_guest_registration_required and v_guest_require_email and v_email_normalized is null then
    raise exception 'Please enter your email address to continue' using errcode = '22023';
  end if;

  -- Lock both identities in a stable order so simultaneous registrations from
  -- different tabs/links cannot insert duplicate rows for the same event guest.
  for v_lock_id in
    select pg_catalog.hashtextextended(lock_values.lock_value, 0)
      from (
        select 'mobile:' || v_owner_id::text || ':' || v_event_id::text || ':' || v_mobile_normalized as lock_value
         where v_mobile_normalized is not null
        union
        select 'email:' || v_owner_id::text || ':' || v_event_id::text || ':' || v_email_normalized as lock_value
         where v_email_normalized is not null
      ) lock_values
     order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(v_lock_id);
  end loop;

  select count(distinct g.id)::integer
    into v_match_count
    from public.event_guest_access g
   where g.owner_id = v_owner_id
     and g.event_id = v_event_id
     and (
       (v_mobile_normalized is not null
        and public.lens_normalize_guest_mobile(g.mobile) = v_mobile_normalized)
       or
       (v_email_normalized is not null
        and public.lens_normalize_guest_email(g.email) = v_email_normalized)
     );

  if v_match_count > 1 then
    raise exception 'This phone number and email are linked to different guest records. Please contact the studio.'
      using errcode = '23505';
  end if;

  if v_match_count = 1 then
    select g.id, g.blocked, g.guest_name, g.mobile, g.email
      into v_guest_id, v_existing_blocked, v_guest_name, v_existing_mobile, v_existing_email
      from public.event_guest_access g
     where g.owner_id = v_owner_id
       and g.event_id = v_event_id
       and (
         (v_mobile_normalized is not null
          and public.lens_normalize_guest_mobile(g.mobile) = v_mobile_normalized)
         or
         (v_email_normalized is not null
          and public.lens_normalize_guest_email(g.email) = v_email_normalized)
       )
     limit 1
     for update;

    if v_existing_blocked then
      raise exception 'This guest access has been blocked. Please contact the studio.'
        using errcode = '42501';
    end if;

    if v_mobile_normalized is not null
       and v_existing_mobile is not null
       and public.lens_normalize_guest_mobile(v_existing_mobile) is distinct from v_mobile_normalized then
      raise exception 'The mobile number does not match this existing guest profile.'
        using errcode = '23505';
    end if;

    if v_email_normalized is not null
       and v_existing_email is not null
       and public.lens_normalize_guest_email(v_existing_email) is distinct from v_email_normalized then
      raise exception 'The email address does not match this existing guest profile.'
        using errcode = '23505';
    end if;

    v_reused := true;

    update public.event_guest_access g
       set guest_name = case
             when pg_catalog.lower(pg_catalog.btrim(g.guest_name)) in ('', 'guest')
               then coalesce(v_guest_name, g.guest_name)
             else g.guest_name
           end,
           mobile = coalesce(nullif(pg_catalog.btrim(g.mobile), ''), nullif(pg_catalog.btrim(p_mobile), '')),
           email = coalesce(public.lens_normalize_guest_email(g.email), v_email_normalized),
           last_seen_at = pg_catalog.clock_timestamp(),
           device_label = coalesce(nullif(pg_catalog.btrim(p_device_label), ''), g.device_label),
           updated_at = pg_catalog.clock_timestamp()
     where g.id = v_guest_id
    returning g.guest_name, g.download_allowed, g.screenshot_allowed,
              g.all_photos_allowed, g.access_mode
         into v_guest_name, v_guest_download_allowed, v_guest_screenshot_allowed,
              v_guest_all_photos_allowed, v_guest_access_mode;
  else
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
      v_email_normalized,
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
    returning id, guest_name, download_allowed, screenshot_allowed,
              all_photos_allowed, access_mode
         into v_guest_id, v_guest_name, v_guest_download_allowed,
              v_guest_screenshot_allowed, v_guest_all_photos_allowed, v_guest_access_mode;
  end if;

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
    case when v_reused then 'guest_returned' else 'guest_registered' end,
    case when v_reused
      then 'Returning guest reused the existing event identity'
      else 'Guest registered for private event photo discovery'
    end,
    pg_catalog.jsonb_build_object(
      'guest_access_id', v_guest_id,
      'reused_identity', v_reused
    )
  );

  return pg_catalog.jsonb_build_object(
    'guest_access_id', v_guest_id,
    'token_id', v_individual_token_id,
    'access_type', 'individual',
    'reused_identity', v_reused,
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
      'download_allowed', v_guest_download_allowed,
      'screenshot_allowed', v_guest_screenshot_allowed,
      'all_photos_allowed', v_guest_all_photos_allowed,
      'access_mode', v_guest_access_mode,
      'screenshot_watermark', v_screenshot_watermark
    )
  );
end;
$function$;

comment on function public.lens_register_guest_access(text,text,text,text,text,text)
is 'Registers a guest once per studio/event identity; returning registrations reuse the existing event guest row and permissions while issuing a new per-device token.';
