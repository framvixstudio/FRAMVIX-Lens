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

-- Correct the service-role grant for the replaced CatEye signature.
revoke all on function public.lens_search_guest_faces_drive_native(text, text, text, jsonb, double precision, integer)
  from public, anon, authenticated;
grant execute on function public.lens_search_guest_faces_drive_native(text, text, text, jsonb, double precision, integer)
  to service_role;
