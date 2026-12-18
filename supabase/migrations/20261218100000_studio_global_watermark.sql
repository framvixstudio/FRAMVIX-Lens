-- One studio-level watermark logo, independent of event folders and Google Drive.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'lens-brand-assets',
  'lens-brand-assets',
  false,
  5242880,
  array['image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Lens studio members read private brand assets" on storage.objects;
create policy "Lens studio members read private brand assets"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'lens-brand-assets'
    and private.lens_has_studio_access(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "Lens studio editors insert private brand assets" on storage.objects;
create policy "Lens studio editors insert private brand assets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'lens-brand-assets'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "Lens studio editors update private brand assets" on storage.objects;
create policy "Lens studio editors update private brand assets"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'lens-brand-assets'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'lens-brand-assets'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "Lens studio editors delete private brand assets" on storage.objects;
create policy "Lens studio editors delete private brand assets"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'lens-brand-assets'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
  );

comment on bucket is 'Private FRAMVIX Lens studio brand assets (watermark logos only). Event photos and videos remain in Google Drive.';
