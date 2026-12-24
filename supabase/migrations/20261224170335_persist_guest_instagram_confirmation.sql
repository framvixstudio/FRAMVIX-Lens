-- Keep Instagram follow confirmation on the event guest identity, not a browser session/token.
alter table public.event_guest_access
  add column if not exists instagram_confirmed_at timestamptz;

create or replace function public.lens_confirm_guest_instagram(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_confirmed_at timestamptz;
begin
  if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid guest gallery token' using errcode = '22023';
  end if;

  update public.event_guest_access g
     set instagram_confirmed_at = coalesce(g.instagram_confirmed_at, pg_catalog.clock_timestamp()),
         updated_at = pg_catalog.clock_timestamp()
    from private.gallery_access_tokens t
    join public.events e
      on e.id = t.event_id
     and e.owner_id = t.owner_id
   where t.token_hash = p_token_hash
     and t.access_type = 'individual'
     and t.guest_access_id = g.id
     and t.owner_id = g.owner_id
     and t.event_id = g.event_id
     and t.revoked_at is null
     and (t.expires_at is null or t.expires_at > pg_catalog.clock_timestamp())
     and e.published = true
     and e.guest_discovery_enabled = true
     and g.blocked = false
  returning g.instagram_confirmed_at into v_confirmed_at;

  if not found then
    raise exception 'This registered guest gallery is unavailable. Reopen the latest event link and register again.' using errcode = 'P0002';
  end if;

  return pg_catalog.jsonb_build_object(
    'confirmed', true,
    'confirmed_at', v_confirmed_at
  );
end;
$function$;

revoke all on function public.lens_confirm_guest_instagram(text) from public, anon, authenticated;
grant execute on function public.lens_confirm_guest_instagram(text) to service_role;

comment on column public.event_guest_access.instagram_confirmed_at is
  'Guest manual confirmation that the event Instagram profile was opened; persists across reissued guest tokens and browsers.';
