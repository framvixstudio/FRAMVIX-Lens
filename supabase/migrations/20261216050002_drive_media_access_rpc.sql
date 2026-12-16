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
