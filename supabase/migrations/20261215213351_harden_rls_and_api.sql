-- FRAMVIX Lens — security hardening after initial schema
-- Moves RLS helper functions out of the exposed public schema and separates
-- SELECT from write policies to avoid permissive-policy overlap.

-- 1) Private helper functions used internally by RLS policies.
create or replace function private.lens_has_studio_access(studio_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $lens_access$
  select studio_owner = auth.uid()
    or exists (
      select 1
      from public.team_members tm
      where tm.owner_id = studio_owner
        and tm.user_id = auth.uid()
        and tm.status = 'active'
    );
$lens_access$;

create or replace function private.lens_can_edit_studio(studio_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $lens_edit$
  select studio_owner = auth.uid()
    or exists (
      select 1
      from public.team_members tm
      where tm.owner_id = studio_owner
        and tm.user_id = auth.uid()
        and tm.status = 'active'
        and tm.role in ('admin','editor','photographer')
    );
$lens_edit$;

create or replace function private.lens_is_studio_admin(studio_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $lens_admin$
  select studio_owner = auth.uid()
    or exists (
      select 1
      from public.team_members tm
      where tm.owner_id = studio_owner
        and tm.user_id = auth.uid()
        and tm.status = 'active'
        and tm.role = 'admin'
    );
$lens_admin$;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, service_role;

revoke all on function private.lens_has_studio_access(uuid) from public, anon;
revoke all on function private.lens_can_edit_studio(uuid) from public, anon;
revoke all on function private.lens_is_studio_admin(uuid) from public, anon;

grant execute on function private.lens_has_studio_access(uuid) to authenticated, service_role;
grant execute on function private.lens_can_edit_studio(uuid) to authenticated, service_role;
grant execute on function private.lens_is_studio_admin(uuid) to authenticated, service_role;

-- The updated_at trigger uses only built-ins. Pin its search_path.
alter function public.lens_set_updated_at() set search_path = pg_catalog;

-- The Supabase project has an automatic RLS event trigger. It must remain
-- installed for dashboard behavior, but must not be invokable through RPC.
revoke all on function public.rls_auto_enable() from public, anon, authenticated;

-- 3) Events: members can read; owner/admin/editor/photographer can write.
drop policy if exists "Studio editors manage events" on public.events;
drop policy if exists "Studio members read events" on public.events;
create policy "Studio members read events"
  on public.events for select to authenticated
  using (private.lens_has_studio_access(owner_id));
create policy "Studio editors insert events"
  on public.events for insert to authenticated
  with check (private.lens_can_edit_studio(owner_id));
create policy "Studio editors update events"
  on public.events for update to authenticated
  using (private.lens_can_edit_studio(owner_id))
  with check (private.lens_can_edit_studio(owner_id));
create policy "Studio editors delete events"
  on public.events for delete to authenticated
  using (private.lens_can_edit_studio(owner_id));

-- 4) Event folders.
drop policy if exists "Studio editors manage event folders" on public.event_folders;
drop policy if exists "Studio members read event folders" on public.event_folders;
create policy "Studio members read event folders"
  on public.event_folders for select to authenticated
  using (
    private.lens_has_studio_access(owner_id)
    and exists (
      select 1 from public.events e
      where e.id = event_id and e.owner_id = event_folders.owner_id
    )
  );
create policy "Studio editors insert event folders"
  on public.event_folders for insert to authenticated
  with check (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_folders.owner_id)
  );
create policy "Studio editors update event folders"
  on public.event_folders for update to authenticated
  using (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_folders.owner_id)
  )
  with check (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_folders.owner_id)
  );
create policy "Studio editors delete event folders"
  on public.event_folders for delete to authenticated
  using (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_folders.owner_id)
  );

-- 5) Media assets.
drop policy if exists "Studio editors manage media assets" on public.media_assets;
drop policy if exists "Studio members read media assets" on public.media_assets;
create policy "Studio members read media assets"
  on public.media_assets for select to authenticated
  using (
    private.lens_has_studio_access(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = media_assets.owner_id)
  );
create policy "Studio editors insert media assets"
  on public.media_assets for insert to authenticated
  with check (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = media_assets.owner_id)
  );
create policy "Studio editors update media assets"
  on public.media_assets for update to authenticated
  using (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = media_assets.owner_id)
  )
  with check (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = media_assets.owner_id)
  );
create policy "Studio editors delete media assets"
  on public.media_assets for delete to authenticated
  using (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = media_assets.owner_id)
  );

-- 6) Guest profiles.
drop policy if exists "Studio editors manage guest profiles" on public.guest_profiles;
drop policy if exists "Studio members read guest profiles" on public.guest_profiles;
create policy "Studio members read guest profiles"
  on public.guest_profiles for select to authenticated
  using (private.lens_has_studio_access(owner_id));
create policy "Studio editors insert guest profiles"
  on public.guest_profiles for insert to authenticated
  with check (private.lens_can_edit_studio(owner_id));
create policy "Studio editors update guest profiles"
  on public.guest_profiles for update to authenticated
  using (private.lens_can_edit_studio(owner_id))
  with check (private.lens_can_edit_studio(owner_id));
create policy "Studio editors delete guest profiles"
  on public.guest_profiles for delete to authenticated
  using (private.lens_can_edit_studio(owner_id));

-- 7) Per-event guest permissions.
drop policy if exists "Studio editors manage event guest access" on public.event_guest_access;
drop policy if exists "Studio members read event guest access" on public.event_guest_access;
create policy "Studio members read event guest access"
  on public.event_guest_access for select to authenticated
  using (
    private.lens_has_studio_access(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_guest_access.owner_id)
  );
create policy "Studio editors insert event guest access"
  on public.event_guest_access for insert to authenticated
  with check (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_guest_access.owner_id)
  );
create policy "Studio editors update event guest access"
  on public.event_guest_access for update to authenticated
  using (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_guest_access.owner_id)
  )
  with check (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_guest_access.owner_id)
  );
create policy "Studio editors delete event guest access"
  on public.event_guest_access for delete to authenticated
  using (
    private.lens_can_edit_studio(owner_id)
    and exists (select 1 from public.events e where e.id = event_id and e.owner_id = event_guest_access.owner_id)
  );

-- 8) Media jobs.
drop policy if exists "Studio editors manage media jobs" on public.media_jobs;
drop policy if exists "Studio members read media jobs" on public.media_jobs;
create policy "Studio members read media jobs"
  on public.media_jobs for select to authenticated
  using (private.lens_has_studio_access(owner_id));
create policy "Studio editors insert media jobs"
  on public.media_jobs for insert to authenticated
  with check (private.lens_can_edit_studio(owner_id));
create policy "Studio editors update media jobs"
  on public.media_jobs for update to authenticated
  using (private.lens_can_edit_studio(owner_id))
  with check (private.lens_can_edit_studio(owner_id));
create policy "Studio editors delete media jobs"
  on public.media_jobs for delete to authenticated
  using (private.lens_can_edit_studio(owner_id));

-- 9) Remaining profile/team/activity policies use private helper functions.
drop policy if exists "Studio members read profile" on public.studio_profiles;
create policy "Studio members read profile"
  on public.studio_profiles for select to authenticated
  using (private.lens_has_studio_access(owner_id));

drop policy if exists "Studio members read team" on public.team_members;
drop policy if exists "Studio owner manages team" on public.team_members;
create policy "Studio members read team"
  on public.team_members for select to authenticated
  using (private.lens_has_studio_access(owner_id));
create policy "Studio owner inserts team members"
  on public.team_members for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Studio owner updates team members"
  on public.team_members for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy "Studio owner deletes team members"
  on public.team_members for delete to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "Studio members read client selections" on public.client_selections;
create policy "Studio members read client selections"
  on public.client_selections for select to authenticated
  using (private.lens_has_studio_access(owner_id));

drop policy if exists "Studio members read guest favorites" on public.guest_favorites;
create policy "Studio members read guest favorites"
  on public.guest_favorites for select to authenticated
  using (private.lens_has_studio_access(owner_id));

drop policy if exists "Studio members read activity events" on public.activity_events;
create policy "Studio members read activity events"
  on public.activity_events for select to authenticated
  using (private.lens_has_studio_access(owner_id));
drop policy if exists "Studio members insert activity events" on public.activity_events;
create policy "Studio members insert activity events"
  on public.activity_events for insert to authenticated
  with check (private.lens_can_edit_studio(owner_id));

-- 10) Storage: SELECT for all studio members; writes for editors only.
drop policy if exists "Lens studio editors manage private previews" on storage.objects;
drop policy if exists "Lens studio members read private previews" on storage.objects;
create policy "Lens studio members read private previews"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'lens-previews'
    and private.lens_has_studio_access(((storage.foldername(name))[1])::uuid)
  );
create policy "Lens studio editors insert private previews"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'lens-previews'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  );
create policy "Lens studio editors update private previews"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'lens-previews'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'lens-previews'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  );
create policy "Lens studio editors delete private previews"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'lens-previews'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  );

-- All policies have now been rewired to private helpers; public RPCs are unused.
drop function if exists public.lens_has_studio_access(uuid);
drop function if exists public.lens_can_edit_studio(uuid);
drop function if exists public.lens_is_studio_admin(uuid);
