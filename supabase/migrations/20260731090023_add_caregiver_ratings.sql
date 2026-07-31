do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.care_sessions'::regclass
      and conname = 'care_sessions_id_family_key'
  ) then
    alter table public.care_sessions
      add constraint care_sessions_id_family_key unique (id, family_id);
  end if;
end
$$;

create table if not exists public.caregiver_ratings (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  care_session_id uuid not null,
  caregiver_id uuid not null,
  rating smallint not null check (rating between 1 and 5),
  rated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (care_session_id, family_id),
  constraint caregiver_ratings_session_family_fkey
    foreign key (care_session_id, family_id)
    references public.care_sessions (id, family_id)
    on delete cascade,
  constraint caregiver_ratings_caregiver_family_fkey
    foreign key (caregiver_id, family_id)
    references public.caregivers (id, family_id)
    on delete cascade
);

create index if not exists caregiver_ratings_caregiver_family_idx
on public.caregiver_ratings (caregiver_id, family_id);

create index if not exists caregiver_ratings_rated_by_idx
on public.caregiver_ratings (rated_by);

alter table public.caregiver_ratings enable row level security;

revoke all on table public.caregiver_ratings from anon, authenticated;
grant select, insert, update on table public.caregiver_ratings to authenticated;

drop policy if exists "Users can view own family caregiver ratings"
on public.caregiver_ratings;

create policy "Users can view own family caregiver ratings"
on public.caregiver_ratings
for select
to authenticated
using (
  exists (
    select 1
    from public.families
    where families.id = caregiver_ratings.family_id
      and families.owner_id = (select auth.uid())
  )
);

drop policy if exists "Users can rate completed own family sessions"
on public.caregiver_ratings;

create policy "Users can rate completed own family sessions"
on public.caregiver_ratings
for insert
to authenticated
with check (
  rated_by = (select auth.uid())
  and exists (
    select 1
    from public.families
    where families.id = caregiver_ratings.family_id
      and families.owner_id = (select auth.uid())
  )
  and exists (
    select 1
    from public.care_sessions
    where care_sessions.id = caregiver_ratings.care_session_id
      and care_sessions.family_id = caregiver_ratings.family_id
      and care_sessions.caregiver_id = caregiver_ratings.caregiver_id
      and (
        care_sessions.status = 'completed'
        or care_sessions.actual_ended_at is not null
      )
  )
);

drop policy if exists "Users can update own family caregiver ratings"
on public.caregiver_ratings;

create policy "Users can update own family caregiver ratings"
on public.caregiver_ratings
for update
to authenticated
using (
  rated_by = (select auth.uid())
  and exists (
    select 1
    from public.families
    where families.id = caregiver_ratings.family_id
      and families.owner_id = (select auth.uid())
  )
)
with check (
  rated_by = (select auth.uid())
  and exists (
    select 1
    from public.families
    where families.id = caregiver_ratings.family_id
      and families.owner_id = (select auth.uid())
  )
  and exists (
    select 1
    from public.care_sessions
    where care_sessions.id = caregiver_ratings.care_session_id
      and care_sessions.family_id = caregiver_ratings.family_id
      and care_sessions.caregiver_id = caregiver_ratings.caregiver_id
      and (
        care_sessions.status = 'completed'
        or care_sessions.actual_ended_at is not null
      )
  )
);
