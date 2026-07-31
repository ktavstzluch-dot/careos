alter table public.caregivers
  add column if not exists photo_path text;

alter table public.caregivers
  drop constraint if exists caregivers_photo_path_owner_check;

alter table public.caregivers
  add constraint caregivers_photo_path_owner_check
  check (
    photo_path is null
    or split_part(photo_path, '/', 1) = created_by::text
  );

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'caregiver-photos',
  'caregiver-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can view own caregiver photos"
on storage.objects;

create policy "Users can view own caregiver photos"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'caregiver-photos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users can upload own caregiver photos"
on storage.objects;

create policy "Users can upload own caregiver photos"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'caregiver-photos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users can update own caregiver photos"
on storage.objects;

create policy "Users can update own caregiver photos"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'caregiver-photos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
)
with check (
  bucket_id = 'caregiver-photos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

drop policy if exists "Users can delete own caregiver photos"
on storage.objects;

create policy "Users can delete own caregiver photos"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'caregiver-photos'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);
