-- One private, studio-wide bucket for transparent watermark logos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'studio-brand-assets',
  'studio-brand-assets',
  false,
  5242880,
  array['image/png','image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Studio watermark owners read brand logos" on storage.objects;
drop policy if exists "Studio watermark editors upload brand logos" on storage.objects;
drop policy if exists "Studio watermark editors update brand logos" on storage.objects;
drop policy if exists "Studio watermark editors delete brand logos" on storage.objects;

create policy "Studio watermark owners read brand logos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'studio-brand-assets'
    and private.lens_has_studio_access(((storage.foldername(name))[1])::uuid)
  );

create policy "Studio watermark editors upload brand logos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'studio-brand-assets'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
    and (storage.foldername(name))[2] = 'watermark'
  );

create policy "Studio watermark editors update brand logos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'studio-brand-assets'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
    and (storage.foldername(name))[2] = 'watermark'
  )
  with check (
    bucket_id = 'studio-brand-assets'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
    and (storage.foldername(name))[2] = 'watermark'
  );

create policy "Studio watermark editors delete brand logos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'studio-brand-assets'
    and private.lens_can_edit_studio(((storage.foldername(name))[1])::uuid)
    and (storage.foldername(name))[2] = 'watermark'
  );
