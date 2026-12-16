-- FRAMVIX Lens — one active CatEye result set per guest session.
-- Only the latest successful search can be favourited/downloaded.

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

  -- A new search invalidates the previous result set for this token/session.
  update private.guest_face_search_matches
     set expires_at = pg_catalog.clock_timestamp()
   where access_token_id = v_token_id
     and guest_session_hash = p_session_hash
     and expires_at > pg_catalog.clock_timestamp();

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
