create table public.caregiver_marketplace_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 160),
  headline text not null default '' check (char_length(headline) <= 160),
  bio text not null default '' check (char_length(bio) <= 2000),
  primary_role text not null default 'Caregiver' check (char_length(trim(primary_role)) between 1 and 80),
  services text[] not null default '{}',
  hourly_rate numeric(10, 2) check (hourly_rate is null or hourly_rate between 0 and 10000),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  years_experience integer not null default 0 check (years_experience between 0 and 80),
  city text not null default '' check (char_length(city) <= 120),
  state text not null default '' check (char_length(state) <= 120),
  availability_text text not null default '' check (char_length(availability_text) <= 500),
  photo_url text check (photo_url is null or char_length(photo_url) <= 2000),
  accepting_clients boolean not null default true,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.caregiver_marketplace_profiles enable row level security;

revoke all on table public.caregiver_marketplace_profiles from anon, authenticated;
grant select, insert, update, delete on table public.caregiver_marketplace_profiles to authenticated;

create policy "Published marketplace profiles and own profile are visible"
on public.caregiver_marketplace_profiles for select to authenticated
using (published or user_id = (select auth.uid()));

create policy "Caregivers can create own marketplace profile"
on public.caregiver_marketplace_profiles for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.account_profiles
    where account_profiles.user_id = (select auth.uid())
      and account_profiles.account_type = 'caregiver'
  )
);

create policy "Caregivers can update own marketplace profile"
on public.caregiver_marketplace_profiles for update to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.account_profiles
    where account_profiles.user_id = (select auth.uid())
      and account_profiles.account_type = 'caregiver'
  )
);

create policy "Caregivers can delete own marketplace profile"
on public.caregiver_marketplace_profiles for delete to authenticated
using (user_id = (select auth.uid()));

create index caregiver_marketplace_discovery_idx
on public.caregiver_marketplace_profiles (published, accepting_clients, hourly_rate)
where published;

create index caregiver_marketplace_location_idx
on public.caregiver_marketplace_profiles (city, state)
where published;

alter table public.caregivers
  add column marketplace_photo_url text;

alter table public.caregivers
  add constraint caregivers_marketplace_photo_url_check
  check (marketplace_photo_url is null or char_length(marketplace_photo_url) <= 2000);

drop policy if exists "Clients can create family caregivers" on public.caregivers;
create policy "Clients can create family caregivers"
on public.caregivers for insert to authenticated
with check (
  private.is_family_owner(family_id)
  and created_by = (select auth.uid())
  and (
    auth_user_id is null
    or exists (
      select 1
      from public.caregiver_marketplace_profiles
      where caregiver_marketplace_profiles.user_id = caregivers.auth_user_id
        and caregiver_marketplace_profiles.published
        and caregiver_marketplace_profiles.accepting_clients
    )
  )
);

drop policy if exists "Clients can update family caregivers" on public.caregivers;
create policy "Clients can update family caregivers"
on public.caregivers for update to authenticated
using (private.is_family_owner(family_id))
with check (
  private.is_family_owner(family_id)
  and (
    auth_user_id is null
    or exists (
      select 1
      from public.caregiver_marketplace_profiles
      where caregiver_marketplace_profiles.user_id = caregivers.auth_user_id
        and caregiver_marketplace_profiles.published
    )
  )
);

alter table public.caregiver_ratings
  add column caregiver_user_id uuid references auth.users(id) on delete set null,
  add column review_text text;

alter table public.caregiver_ratings
  add constraint caregiver_ratings_review_text_check
  check (review_text is null or char_length(review_text) <= 1200);

create index caregiver_ratings_marketplace_idx
on public.caregiver_ratings (caregiver_user_id, created_at desc)
where caregiver_user_id is not null;

create or replace function private.set_caregiver_rating_marketplace_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select caregivers.auth_user_id
  into new.caregiver_user_id
  from public.caregivers
  where caregivers.id = new.caregiver_id
    and caregivers.family_id = new.family_id;

  new.review_text := nullif(trim(new.review_text), '');
  return new;
end;
$$;

revoke all on function private.set_caregiver_rating_marketplace_fields()
from public, anon, authenticated;

drop trigger if exists set_caregiver_rating_marketplace_fields on public.caregiver_ratings;
create trigger set_caregiver_rating_marketplace_fields
before insert on public.caregiver_ratings
for each row execute function private.set_caregiver_rating_marketplace_fields();

update public.caregiver_ratings
set caregiver_user_id = caregivers.auth_user_id
from public.caregivers
where caregivers.id = caregiver_ratings.caregiver_id
  and caregivers.family_id = caregiver_ratings.family_id
  and caregiver_ratings.caregiver_user_id is null;

create policy "Published marketplace ratings are visible"
on public.caregiver_ratings for select to authenticated
using (
  caregiver_user_id is not null
  and exists (
    select 1
    from public.caregiver_marketplace_profiles
    where caregiver_marketplace_profiles.user_id = caregiver_ratings.caregiver_user_id
      and caregiver_marketplace_profiles.published
  )
);

revoke all on table public.caregiver_ratings from anon, authenticated;
grant select (
  id,
  caregiver_id,
  caregiver_user_id,
  rating,
  review_text,
  created_at
) on public.caregiver_ratings to authenticated;
grant insert (
  family_id,
  care_session_id,
  caregiver_id,
  rating,
  rated_by,
  review_text
) on public.caregiver_ratings to authenticated;
