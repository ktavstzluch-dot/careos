alter table public.caregiver_marketplace_profiles
  add column if not exists photo_path text;

alter table public.caregiver_marketplace_profiles
  drop constraint if exists caregiver_marketplace_profiles_photo_path_owner_check;

alter table public.caregiver_marketplace_profiles
  add constraint caregiver_marketplace_profiles_photo_path_owner_check
  check (
    photo_path is null
    or split_part(photo_path, '/', 1) = user_id::text
  );

drop policy if exists "Authenticated users can view published caregiver photos"
on storage.objects;

create policy "Authenticated users can view published caregiver photos"
on storage.objects for select to authenticated
using (
  bucket_id = 'caregiver-photos'
  and exists (
    select 1
    from public.caregiver_marketplace_profiles
    where caregiver_marketplace_profiles.photo_path = storage.objects.name
      and caregiver_marketplace_profiles.published
  )
);
