-- FRAMVIX Lens — guest registration, consent-based CatEye and client actions.
-- All public writes are exposed only through service-role Edge Function RPCs.
-- Guest selfies are never stored. Only studio-indexed face descriptors are retained
-- in the private schema after the studio confirms notice/consent from event attendees.

create table if not exists public.client_favorites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  media_asset_id uuid not null,
  access_token_id uuid not null,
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

create index if not exists client_favorites_event_idx
  on public.client_favorites(event_id, created_at desc);

alter table public.client_favorites enable row level security;
revoke all on public.client_favorites from public, anon, authenticated;
grant select on public.client_favorites to authenticated;
grant all on public.client_favorites to service_role;

drop policy if exists "Studio members read client favorites" on public.client_favorites;
create policy "Studio members read client favorites"
  on public.client_favorites for select to authenticated
  using (private.lens_has_studio_access(owner_id));

-- New guest registrations are tied to the event-level guest bearer link.
-- Every registration receives a distinct individual bearer token.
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
  v_owner_id uuid;
  v_event_id uuid;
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
    false,
    false,
    'selfie-only',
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
    token_hash,
    created_by,
    label,
    expires_at
  ) values (
    v_owner_id,
    v_event_id,
    v_guest_id,
    'individual',
    p_individual_token_hash,
    v_owner_id,
    'Guest access · ' || coalesce(v_guest_name, 'Guest'),
    pg_catalog.clock_timestamp() + interval '90 days'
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
      'guest_downloads_enabled', v_guest_downloads_enabled and v_download_mode = 'free'
    ),
    'permissions', pg_catalog.jsonb_build_object(
      'download_allowed', v_guest_downloads_enabled and v_download_mode = 'free',
      'screenshot_allowed', false,
      'all_photos_allowed', false,
      'access_mode', 'selfie-only',
      'screenshot_watermark', v_screenshot_watermark
    )
  );
end;
$function$;

-- Consent is per individual guest token, browser session and notice revision.
create or replace function public.lens_set_guest_search_consent(
  p_token_hash text,
  p_session_hash text,
  p_notice_version text,
  p_accepted boolean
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
  v_consent_id uuid;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_session_hash is null or p_session_hash !~ '^[a-f0-9]{64}$'
     or p_notice_version is null
     or pg_catalog.length(pg_catalog.btrim(p_notice_version)) < 3
     or pg_catalog.length(pg_catalog.btrim(p_notice_version)) > 40
     or p_accepted is null then
    raise exception 'Invalid consent request' using errcode = '22023';
  end if;

  select t.owner_id, t.event_id, t.id, g.id, g.guest_name
    into v_owner_id, v_event_id, v_token_id, v_guest_id, v_guest_name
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
   for update of t, g;

  if not found then
    raise exception 'This guest access link is unavailable' using errcode = 'P0002';
  end if;

  insert into private.guest_search_consents (
    owner_id, event_id, access_token_id, guest_session_hash, notice_version,
    accepted_at, revoked_at
  ) values (
    v_owner_id, v_event_id, v_token_id, p_session_hash, p_notice_version,
    pg_catalog.clock_timestamp(),
    case when p_accepted then null else pg_catalog.clock_timestamp() end
  )
  on conflict (access_token_id, guest_session_hash, notice_version)
  do update set
    accepted_at = case when excluded.revoked_at is null then pg_catalog.clock_timestamp()
                       else private.guest_search_consents.accepted_at end,
    revoked_at = excluded.revoked_at
  returning id into v_consent_id;

  if not p_accepted then
    delete from public.guest_favorites
     where access_token_id = v_token_id;
    delete from private.guest_face_search_matches
     where access_token_id = v_token_id
       and guest_session_hash = p_session_hash;
  end if;

  insert into public.activity_events (
    owner_id, event_id, actor_label, action, details, metadata
  ) values (
    v_owner_id, v_event_id, v_guest_name,
    case when p_accepted then 'guest_face_search_consent_granted' else 'guest_face_search_consent_revoked' end,
    case when p_accepted then 'Guest opted in to event-specific selfie matching'
         else 'Guest withdrew consent for event-specific selfie matching' end,
    pg_catalog.jsonb_build_object('notice_version', p_notice_version, 'consent_id', v_consent_id)
  );

  return pg_catalog.jsonb_build_object(
    'accepted', p_accepted,
    'consent_id', v_consent_id,
    'notice_version', p_notice_version
  );
end;
$function$;

-- Store the descriptors produced by the pinned browser model after the studio
-- confirms that people in the event photos received notice and agreed to indexing.

-- Studio-side notice/consent acknowledgement before storing event face embeddings.
create table if not exists private.event_face_index_consents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  actor_id uuid not null references auth.users(id) on delete cascade,
  notice_version text not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, actor_id, notice_version),
  foreign key (owner_id, event_id)
    references public.events(owner_id, id) on delete cascade
);

create index if not exists event_face_index_consents_event_idx
  on private.event_face_index_consents(event_id, actor_id, revoked_at);

revoke all on private.event_face_index_consents from public, anon, authenticated;
grant all on private.event_face_index_consents to service_role;

create or replace function public.lens_set_event_face_index_consent(
  p_event_id uuid,
  p_actor_id uuid,
  p_notice_version text,
  p_accepted boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_consent_id uuid;
begin
  if p_event_id is null or p_actor_id is null
     or p_notice_version is null
     or pg_catalog.length(pg_catalog.btrim(p_notice_version)) < 3
     or pg_catalog.length(pg_catalog.btrim(p_notice_version)) > 40
     or p_accepted is null then
    raise exception 'Invalid event face-index consent request' using errcode = '22023';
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
    select 1 from public.team_members tm
     where tm.owner_id = v_owner_id
       and tm.user_id = p_actor_id
       and tm.status = 'active'
       and tm.role in ('admin','editor','photographer')
  ) then
    raise exception 'Not authorized to manage this event face index' using errcode = '42501';
  end if;

  insert into private.event_face_index_consents (
    owner_id,event_id,actor_id,notice_version,accepted_at,revoked_at
  ) values (
    v_owner_id,p_event_id,p_actor_id,p_notice_version,
    case when p_accepted then pg_catalog.clock_timestamp() else null end,
    case when p_accepted then null else pg_catalog.clock_timestamp() end
  )
  on conflict (event_id,actor_id,notice_version)
  do update set
    accepted_at = case when excluded.revoked_at is null then pg_catalog.clock_timestamp()
                       else private.event_face_index_consents.accepted_at end,
    revoked_at = excluded.revoked_at,
    updated_at = pg_catalog.clock_timestamp()
  returning id into v_consent_id;

  if not p_accepted then
    delete from private.face_embeddings
     where owner_id = v_owner_id and event_id = p_event_id;
  end if;

  insert into public.activity_events (
    owner_id,event_id,actor_user_id,actor_label,action,details,metadata
  ) values (
    v_owner_id,p_event_id,p_actor_id,'FRAMVIX Studio',
    case when p_accepted then 'face_index_consent_confirmed' else 'face_index_consent_withdrawn' end,
    case when p_accepted
      then 'Studio confirmed event attendees received notice and agreed to event-specific face indexing'
      else 'Studio withdrew face-index consent and removed this event face index' end,
    pg_catalog.jsonb_build_object('consent_id',v_consent_id,'notice_version',p_notice_version)
  );

  return pg_catalog.jsonb_build_object('accepted',p_accepted,'consent_id',v_consent_id);
end;
$function$;

revoke all on function public.lens_set_event_face_index_consent(uuid,uuid,text,boolean)
  from public, anon, authenticated;
grant execute on function public.lens_set_event_face_index_consent(uuid,uuid,text,boolean)
  to service_role;

create or replace function public.lens_upsert_event_face_embeddings(
  p_event_id uuid,
  p_media_asset_id uuid,
  p_actor_id uuid,
  p_model_name text,
  p_model_version text,
  p_embeddings jsonb
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_count integer;
  v_invalid boolean;
begin
  if p_event_id is null or p_media_asset_id is null or p_actor_id is null
     or p_model_name is null or p_model_version is null
     or p_embeddings is null or pg_catalog.jsonb_typeof(p_embeddings) <> 'array'
     or pg_catalog.jsonb_array_length(p_embeddings) > 100 then
    raise exception 'Invalid face-index request' using errcode = '22023';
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
       and tm.role in ('admin','editor','photographer')
  ) then
    raise exception 'Not authorized to index this event' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from private.event_face_index_consents c
     where c.owner_id = v_owner_id
       and c.event_id = p_event_id
       and c.actor_id = p_actor_id
       and c.notice_version = 'cateye-studio-event-index-v1'
       and c.accepted_at is not null
       and c.revoked_at is null
  ) then
    raise exception 'Studio event face-index notice must be acknowledged before indexing' using errcode = '42501';
  end if;

  if not exists (
    select 1
      from public.media_assets m
     where m.id = p_media_asset_id
       and m.event_id = p_event_id
       and m.owner_id = v_owner_id
       and m.media_type = 'photo'
       and m.is_hidden = false
  ) then
    raise exception 'Photo is not available for this event' using errcode = 'P0002';
  end if;

  select exists (
    select 1
      from pg_catalog.jsonb_array_elements(p_embeddings) face(value)
     where pg_catalog.jsonb_typeof(face.value) <> 'array'
        or pg_catalog.jsonb_array_length(face.value) <> 128
        or exists (
          select 1
            from pg_catalog.jsonb_array_elements(face.value) dimension(value)
           where pg_catalog.jsonb_typeof(dimension.value) <> 'number'
              or (dimension.value #>> '{}')::numeric < -2
              or (dimension.value #>> '{}')::numeric > 2
        )
  ) into v_invalid;

  if v_invalid then
    raise exception 'Face embeddings must contain 128 numeric dimensions' using errcode = '22023';
  end if;

  delete from private.face_embeddings
   where media_asset_id = p_media_asset_id
     and model_name = p_model_name
     and model_version = p_model_version;

  insert into private.face_embeddings (
    owner_id, event_id, media_asset_id, face_index, model_name, model_version, embedding
  )
  select
    v_owner_id,
    p_event_id,
    p_media_asset_id,
    (face.ordinality - 1)::integer,
    p_model_name,
    p_model_version,
    face.value
  from pg_catalog.jsonb_array_elements(p_embeddings) with ordinality as face(value, ordinality);

  get diagnostics v_count = row_count;

  insert into public.activity_events (
    owner_id, event_id, actor_user_id, actor_label, action, details, metadata
  ) values (
    v_owner_id, p_event_id, p_actor_id, 'FRAMVIX Studio',
    'face_index_synced',
    'Event photo face descriptors synced to the private search index',
    pg_catalog.jsonb_build_object('media_asset_id', p_media_asset_id, 'face_count', v_count, 'model', p_model_name, 'version', p_model_version)
  );

  return v_count;
end;
$function$;

create or replace function public.lens_clear_event_face_index(
  p_event_id uuid,
  p_actor_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_owner_id uuid;
  v_count integer;
begin
  if p_event_id is null or p_actor_id is null then
    raise exception 'Invalid face-index request' using errcode = '22023';
  end if;

  select e.owner_id into v_owner_id
    from public.events e
   where e.id = p_event_id
   for update;

  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;

  if v_owner_id <> p_actor_id and not exists (
    select 1 from public.team_members tm
     where tm.owner_id = v_owner_id
       and tm.user_id = p_actor_id
       and tm.status = 'active'
       and tm.role in ('admin','editor','photographer')
  ) then
    raise exception 'Not authorized to clear this face index' using errcode = '42501';
  end if;

  delete from private.face_embeddings where owner_id = v_owner_id and event_id = p_event_id;
  update private.event_face_index_consents
     set revoked_at = pg_catalog.clock_timestamp(),
         updated_at = pg_catalog.clock_timestamp()
   where owner_id = v_owner_id
     and event_id = p_event_id
     and revoked_at is null;
  get diagnostics v_count = row_count;

  insert into public.activity_events (
    owner_id, event_id, actor_user_id, actor_label, action, details, metadata
  ) values (
    v_owner_id, p_event_id, p_actor_id, 'FRAMVIX Studio',
    'face_index_cleared',
    'Event face descriptors were removed from the private search index',
    pg_catalog.jsonb_build_object('deleted_descriptors', v_count)
  );

  return v_count;
end;
$function$;

-- Search stays in the database boundary. The guest's descriptor is transient;
-- only signed URLs for matched private previews leave the Edge Function.
create table if not exists private.guest_search_attempts (
  id uuid primary key default gen_random_uuid(),
  access_token_id uuid not null references private.gallery_access_tokens(id) on delete cascade,
  guest_session_hash char(64) not null,
  created_at timestamptz not null default now()
);

create index if not exists guest_search_attempts_session_time_idx
  on private.guest_search_attempts(access_token_id, guest_session_hash, created_at desc);

revoke all on private.guest_search_attempts from public, anon, authenticated;
grant all on private.guest_search_attempts to service_role;

create table if not exists private.guest_face_search_matches (
  id uuid primary key default gen_random_uuid(),
  access_token_id uuid not null,
  event_id uuid not null,
  guest_session_hash char(64) not null,
  media_asset_id uuid not null,
  match_distance double precision not null,
  matched_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  unique (access_token_id, guest_session_hash, media_asset_id),
  foreign key (event_id, access_token_id)
    references private.gallery_access_tokens(event_id, id) on delete cascade,
  foreign key (event_id, media_asset_id)
    references public.media_assets(event_id, id) on delete cascade
);
create index if not exists guest_face_search_matches_recent_idx
  on private.guest_face_search_matches(access_token_id, guest_session_hash, expires_at desc);
revoke all on private.guest_face_search_matches from public, anon, authenticated;
grant all on private.guest_face_search_matches to service_role;

create or replace function public.lens_search_guest_faces(
  p_token_hash text,
  p_session_hash text,
  p_notice_version text,
  p_descriptor jsonb,
  p_threshold double precision default 0.55,
  p_limit integer default 50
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
  v_query double precision[];
  v_results jsonb;
  v_minute_attempts integer;
  v_hour_attempts integer;
  v_token_hour_attempts integer;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_session_hash is null or p_session_hash !~ '^[a-f0-9]{64}$'
     or p_notice_version is null
     or p_descriptor is null
     or pg_catalog.jsonb_typeof(p_descriptor) <> 'array'
     or pg_catalog.jsonb_array_length(p_descriptor) <> 128
     or p_threshold is null or p_threshold < 0.40 or p_threshold > 0.70 then
    raise exception 'Invalid face-search request' using errcode = '22023';
  end if;

  select t.owner_id, t.event_id, t.id, g.id, g.guest_name
    into v_owner_id, v_event_id, v_token_id, v_guest_id, v_guest_name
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
     and g.access_mode = 'selfie-only'
   for update of t, g;

  if not found then
    raise exception 'This guest photo discovery link is unavailable' using errcode = 'P0002';
  end if;

  if not exists (
    select 1
      from private.guest_search_consents c
     where c.owner_id = v_owner_id
       and c.event_id = v_event_id
       and c.access_token_id = v_token_id
       and c.guest_session_hash = p_session_hash
       and c.notice_version = p_notice_version
       and c.revoked_at is null
  ) then
    raise exception 'Explicit selfie-search consent is required' using errcode = '42501';
  end if;

  delete from private.guest_search_attempts
   where created_at < pg_catalog.clock_timestamp() - interval '7 days';

  select
    count(*) filter (
      where guest_session_hash = p_session_hash
        and created_at >= pg_catalog.clock_timestamp() - interval '1 minute'
    )::integer,
    count(*) filter (
      where guest_session_hash = p_session_hash
        and created_at >= pg_catalog.clock_timestamp() - interval '1 hour'
    )::integer,
    count(*) filter (
      where created_at >= pg_catalog.clock_timestamp() - interval '1 hour'
    )::integer
  into v_minute_attempts, v_hour_attempts, v_token_hour_attempts
  from private.guest_search_attempts
  where access_token_id = v_token_id;

  if v_minute_attempts >= 5 or v_hour_attempts >= 30 or v_token_hour_attempts >= 120 then
    raise exception 'Too many selfie searches. Please wait before trying again.'
      using errcode = 'P0001';
  end if;

  insert into private.guest_search_attempts(access_token_id, guest_session_hash)
  values (v_token_id, p_session_hash);

  select pg_catalog.array_agg((value #>> '{}')::double precision order by ordinality)
    into v_query
    from pg_catalog.jsonb_array_elements(p_descriptor) with ordinality as item(value, ordinality);

  if v_query is null or pg_catalog.array_length(v_query, 1) <> 128 then
    raise exception 'Invalid face descriptor' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'media_asset_id', result.media_asset_id,
      'name', result.file_name,
      'mime_type', result.mime_type,
      'width', result.width,
      'height', result.height,
      'distance', result.distance,
      'preview_bucket', result.preview_bucket,
      'preview_path', result.preview_path,
      'thumbnail_bucket', result.thumbnail_bucket,
      'thumbnail_path', result.thumbnail_path,
      'download_allowed', result.download_allowed,
      'screenshot_watermark', result.screenshot_watermark,
      'favorited', result.favorited
    ) order by result.distance), '[]'::jsonb)
    into v_results
    from (
      select matched.*
        from (
          select distinct on (fe.media_asset_id)
            m.id as media_asset_id,
            m.file_name,
            m.mime_type,
            m.width,
            m.height,
            distance.distance,
            m.preview_bucket,
            m.preview_path,
            m.thumbnail_bucket,
            m.thumbnail_path,
            (g.download_allowed and e.guest_downloads_enabled and e.download_mode = 'free') as download_allowed,
            e.screenshot_watermark,
            exists (select 1 from public.guest_favorites gf where gf.access_token_id = v_token_id and gf.media_asset_id = m.id) as favorited
          from private.face_embeddings fe
          join public.media_assets m
            on m.id = fe.media_asset_id
           and m.event_id = fe.event_id
           and m.owner_id = fe.owner_id
          join public.event_guest_access g
            on g.id = v_guest_id
           and g.event_id = v_event_id
           and g.owner_id = v_owner_id
          join public.events e
            on e.id = v_event_id
           and e.owner_id = v_owner_id
          cross join lateral (
            select pg_catalog.array_agg((dimension.value #>> '{}')::double precision order by dimension.ordinality) as vector
              from pg_catalog.jsonb_array_elements(fe.embedding) with ordinality as dimension(value, ordinality)
          ) embedded
          cross join lateral (
            select pg_catalog.sqrt(pg_catalog.sum(pg_catalog.power(query_value.value - reference_value.value, 2))) as distance
              from pg_catalog.unnest(v_query) with ordinality as query_value(value, ordinality)
              join pg_catalog.unnest(embedded.vector) with ordinality as reference_value(value, ordinality)
                using (ordinality)
          ) distance
          where fe.owner_id = v_owner_id
            and fe.event_id = v_event_id
            and fe.model_name = 'vladmandic-face-api'
            and fe.model_version = '1.7.15'
            and pg_catalog.jsonb_typeof(fe.embedding) = 'array'
            and pg_catalog.jsonb_array_length(fe.embedding) = 128
            and m.media_type = 'photo'
            and m.is_hidden = false
            and m.preview_bucket = 'lens-previews'
            and m.preview_path is not null
          order by fe.media_asset_id, distance.distance
        ) matched
       where matched.distance <= p_threshold
       order by matched.distance
       limit greatest(1, least(coalesce(p_limit, 50), 50))
    ) result;

  insert into private.guest_face_search_matches (
    access_token_id, event_id, guest_session_hash, media_asset_id, match_distance, matched_at, expires_at
  )
  select v_token_id, v_event_id, p_session_hash,
         (match_item.value->>'media_asset_id')::uuid,
         (match_item.value->>'distance')::double precision,
         pg_catalog.clock_timestamp(),
         pg_catalog.clock_timestamp() + interval '15 minutes'
    from pg_catalog.jsonb_array_elements(v_results) as match_item(value)
  on conflict (access_token_id, guest_session_hash, media_asset_id)
  do update set
    match_distance = excluded.match_distance,
    matched_at = excluded.matched_at,
    expires_at = excluded.expires_at;

  update private.gallery_access_tokens
     set last_used_at = pg_catalog.clock_timestamp()
   where id = v_token_id;

  update public.event_guest_access
     set last_seen_at = pg_catalog.clock_timestamp()
   where id = v_guest_id;

  update public.events
     set guest_searches = guest_searches + 1
   where id = v_event_id
     and owner_id = v_owner_id;

  insert into public.activity_events (
    owner_id, event_id, actor_label, action, details, metadata
  ) values (
    v_owner_id,
    v_event_id,
    v_guest_name,
    'guest_face_search',
    'Guest completed an event-scoped selfie search',
    pg_catalog.jsonb_build_object('match_count', pg_catalog.jsonb_array_length(v_results))
  );

  return v_results;
end;
$function$;

-- Client favourites and final selections are token scoped, event scoped and deadline aware.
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
       and m.preview_bucket = 'lens-previews'
       and m.preview_path is not null
  ) then
    raise exception 'This photo is not available for selection' using errcode = 'P0002';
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
       and m.preview_bucket = 'lens-previews'
       and m.preview_path is not null
  ) then
    raise exception 'This photo is not available in the gallery' using errcode = 'P0002';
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
  v_download_mode text;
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
    e.download_mode,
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
      'guest_registration_required', e.guest_registration_required,
      'guest_require_name', e.guest_require_name,
      'guest_require_phone', e.guest_require_phone,
      'guest_require_email', e.guest_require_email
    )
  into
    v_token_id,
    v_owner_id,
    v_event_id,
    v_access_type,
    v_guest_access_id,
    v_client_downloads_enabled,
    v_guest_downloads_enabled,
    v_download_mode,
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
      (g.download_allowed and v_guest_downloads_enabled and v_download_mode = 'free'),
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
    v_guest_download_allowed := v_guest_downloads_enabled and v_download_mode = 'free';
  else
    v_guest_download_allowed := v_client_downloads_enabled and v_download_mode in ('free','client-only');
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



-- Guest token rotation also revokes every individual token issued from the old event link.
create or replace function public.lens_create_gallery_access_token(
  p_event_id uuid, p_access_type text, p_token_hash text, p_actor_id uuid,
  p_label text default null, p_expires_at timestamptz default null
)
returns uuid language plpgsql security definer set search_path = pg_catalog
as $function$
declare v_owner_id uuid; v_client_enabled boolean; v_guest_enabled boolean; v_token_id uuid;
begin
  if p_event_id is null or p_actor_id is null
     or p_access_type is null or p_access_type not in ('client', 'guest')
     or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or (p_expires_at is not null and p_expires_at <= pg_catalog.clock_timestamp()) then
    raise exception 'Invalid gallery access request' using errcode = '22023';
  end if;
  select e.owner_id, e.client_gallery_enabled, e.guest_discovery_enabled
    into v_owner_id, v_client_enabled, v_guest_enabled
    from public.events e where e.id = p_event_id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if v_owner_id <> p_actor_id and not exists (
    select 1 from public.team_members tm where tm.owner_id = v_owner_id
      and tm.user_id = p_actor_id and tm.status = 'active' and tm.role = 'admin'
  ) then raise exception 'Not authorized to manage gallery links' using errcode = '42501'; end if;
  if p_access_type = 'client' and not v_client_enabled then
    raise exception 'Enable the client gallery before generating its link' using errcode = '22023'; end if;
  if p_access_type = 'guest' and not v_guest_enabled then
    raise exception 'Enable guest discovery before generating its link' using errcode = '22023'; end if;
  update private.gallery_access_tokens set revoked_at = pg_catalog.clock_timestamp()
   where event_id = p_event_id and revoked_at is null
     and (access_type = p_access_type or (p_access_type = 'guest' and access_type = 'individual'));
  insert into private.gallery_access_tokens(owner_id,event_id,access_type,token_hash,created_by,label,expires_at)
  values(v_owner_id,p_event_id,p_access_type,p_token_hash,p_actor_id,
    nullif(pg_catalog.btrim(coalesce(p_label,'')),''),p_expires_at)
  returning id into v_token_id;
  return v_token_id;
end;
$function$;

create or replace function public.lens_revoke_gallery_access_tokens(
  p_event_id uuid, p_access_type text, p_actor_id uuid
)
returns integer language plpgsql security definer set search_path = pg_catalog
as $function$
declare v_owner_id uuid; v_revoked_count integer;
begin
  if p_event_id is null or p_actor_id is null or p_access_type is null
     or p_access_type not in ('client','guest') then
    raise exception 'Invalid gallery access request' using errcode = '22023';
  end if;
  select e.owner_id into v_owner_id from public.events e where e.id = p_event_id for update;
  if not found then raise exception 'Event not found' using errcode = 'P0002'; end if;
  if v_owner_id <> p_actor_id and not exists (
    select 1 from public.team_members tm where tm.owner_id = v_owner_id
      and tm.user_id = p_actor_id and tm.status = 'active' and tm.role = 'admin'
  ) then raise exception 'Not authorized to manage gallery links' using errcode = '42501'; end if;
  update private.gallery_access_tokens set revoked_at = pg_catalog.clock_timestamp()
   where event_id = p_event_id and revoked_at is null
     and (access_type = p_access_type or (p_access_type = 'guest' and access_type = 'individual'));
  get diagnostics v_revoked_count = row_count;
  return v_revoked_count;
end;
$function$;

revoke all on function public.lens_create_gallery_access_token(uuid,text,text,uuid,text,timestamptz) from public,anon,authenticated;
revoke all on function public.lens_revoke_gallery_access_tokens(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.lens_create_gallery_access_token(uuid,text,text,uuid,text,timestamptz) to service_role;
grant execute on function public.lens_revoke_gallery_access_tokens(uuid,text,uuid) to service_role;

-- Edge Function only: no browser role may execute these RPCs directly.
revoke all on function public.lens_set_event_face_index_consent(uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.lens_set_event_face_index_consent(uuid,uuid,text,boolean) to service_role;
revoke all on function public.lens_register_guest_access(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.lens_set_guest_search_consent(text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.lens_upsert_event_face_embeddings(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.lens_clear_event_face_index(uuid, uuid) from public, anon, authenticated;
revoke all on function public.lens_search_guest_faces(text, text, text, jsonb, double precision, integer) from public, anon, authenticated;
revoke all on function public.lens_update_client_selection(text, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.lens_update_client_favorite(text, uuid, boolean) from public, anon, authenticated;

grant execute on function public.lens_register_guest_access(text, text, text, text, text, text) to service_role;
grant execute on function public.lens_set_guest_search_consent(text, text, text, boolean) to service_role;
grant execute on function public.lens_upsert_event_face_embeddings(uuid, uuid, uuid, text, text, jsonb) to service_role;
grant execute on function public.lens_clear_event_face_index(uuid, uuid) to service_role;
grant execute on function public.lens_search_guest_faces(text, text, text, jsonb, double precision, integer) to service_role;
grant execute on function public.lens_update_client_selection(text, uuid, boolean, text) to service_role;
grant execute on function public.lens_update_client_favorite(text, uuid, boolean) to service_role;

comment on table public.client_favorites is 'Client-token-scoped gallery favourites; studio visible only.';
comment on function public.lens_search_guest_faces(text, text, text, jsonb, double precision, integer)
  is 'Event-scoped face similarity search. Requires an active individual guest token and a matching consent record. Selfie descriptor is transient.';



-- Record client views and authorized downloads without trusting browser-supplied owner/event IDs.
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
         and m.preview_bucket = 'lens-previews'
         and m.preview_path is not null
    ) then
      raise exception 'This photo is not available for download' using errcode = 'P0002';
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

revoke all on function public.lens_record_client_gallery_activity(text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.lens_record_client_gallery_activity(text,text,uuid)
  to service_role;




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

-- Authenticated studio feed for client favourites, selections and guest favourites.
create or replace function public.lens_get_studio_gallery_actions(
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_selections jsonb;
  v_favorites jsonb;
  v_guest_favorites jsonb;
begin
  if p_actor_id is null or not exists (
    select 1 from auth.users u where u.id = p_actor_id
  ) then
    raise exception 'Invalid studio identity' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'event_id', cs.event_id,
    'media_asset_id', cs.media_asset_id,
    'selection_phase', cs.selection_phase,
    'note', cs.note,
    'selected_at', cs.selected_at
  ) order by cs.selected_at desc), '[]'::jsonb)
  into v_selections
  from public.client_selections cs
  join public.events e on e.id = cs.event_id and e.owner_id = cs.owner_id
  where e.owner_id = p_actor_id
     or exists (
       select 1 from public.team_members tm
        where tm.owner_id = e.owner_id
          and tm.user_id = p_actor_id
          and tm.status = 'active'
     );

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'event_id', cf.event_id,
    'media_asset_id', cf.media_asset_id,
    'created_at', cf.created_at
  ) order by cf.created_at desc), '[]'::jsonb)
  into v_favorites
  from public.client_favorites cf
  join public.events e on e.id = cf.event_id and e.owner_id = cf.owner_id
  where e.owner_id = p_actor_id
     or exists (
       select 1 from public.team_members tm
        where tm.owner_id = e.owner_id
          and tm.user_id = p_actor_id
          and tm.status = 'active'
     );

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'event_id', gf.event_id,
    'media_asset_id', gf.media_asset_id,
    'created_at', gf.created_at
  ) order by gf.created_at desc), '[]'::jsonb)
  into v_guest_favorites
  from public.guest_favorites gf
  join public.events e on e.id = gf.event_id and e.owner_id = gf.owner_id
  where e.owner_id = p_actor_id
     or exists (
       select 1 from public.team_members tm
        where tm.owner_id = e.owner_id
          and tm.user_id = p_actor_id
          and tm.status = 'active'
     );

  return pg_catalog.jsonb_build_object(
    'selections', v_selections,
    'favorites', v_favorites,
    'guest_favorites', v_guest_favorites
  );
end;
$function$;

revoke all on function public.lens_get_studio_gallery_actions(uuid)
  from public, anon, authenticated;
revoke all on function public.lens_update_guest_favorite(text,text,text,uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.lens_get_studio_gallery_actions(uuid)
  to service_role;
grant execute on function public.lens_update_guest_favorite(text,text,text,uuid,boolean)
  to service_role;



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
       and m.preview_bucket = 'lens-previews'
       and m.preview_path is not null
  ) then
    raise exception 'This private photo preview is unavailable' using errcode = 'P0002';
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

revoke all on function public.lens_record_guest_download(text,text,text,uuid)
  from public, anon, authenticated;
grant execute on function public.lens_record_guest_download(text,text,text,uuid)
  to service_role;
