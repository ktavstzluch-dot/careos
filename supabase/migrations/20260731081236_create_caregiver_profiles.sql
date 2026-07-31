create table if not exists public.caregivers (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  full_name text not null check (
    char_length(trim(full_name)) between 1 and 160
  ),
  role text not null default 'Caregiver' check (
    char_length(trim(role)) between 1 and 80
  ),
  phone text,
  email text,
  notes text,
  status text not null default 'active'
    check (status in ('active', 'inactive')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, family_id)
);

create index if not exists caregivers_family_status_name_idx
on public.caregivers (family_id, status, full_name);

alter table public.caregivers enable row level security;

grant select, insert, update, delete
on table public.caregivers
to authenticated;

drop policy if exists "Users can view own family caregivers"
on public.caregivers;

create policy "Users can view own family caregivers"
on public.caregivers
for select
to authenticated
using (
  exists (
    select 1
    from public.families
    where families.id = caregivers.family_id
      and families.owner_id = (select auth.uid())
  )
);

drop policy if exists "Users can create own family caregivers"
on public.caregivers;

create policy "Users can create own family caregivers"
on public.caregivers
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and exists (
    select 1
    from public.families
    where families.id = caregivers.family_id
      and families.owner_id = (select auth.uid())
  )
);

drop policy if exists "Users can update own family caregivers"
on public.caregivers;

create policy "Users can update own family caregivers"
on public.caregivers
for update
to authenticated
using (
  exists (
    select 1
    from public.families
    where families.id = caregivers.family_id
      and families.owner_id = (select auth.uid())
  )
)
with check (
  created_by = (select auth.uid())
  and exists (
    select 1
    from public.families
    where families.id = caregivers.family_id
      and families.owner_id = (select auth.uid())
  )
);

drop policy if exists "Users can delete own family caregivers"
on public.caregivers;

create policy "Users can delete own family caregivers"
on public.caregivers
for delete
to authenticated
using (
  exists (
    select 1
    from public.families
    where families.id = caregivers.family_id
      and families.owner_id = (select auth.uid())
  )
);

alter table public.care_sessions
  add column if not exists caregiver_id uuid;

alter table public.care_sessions
  drop constraint if exists care_sessions_caregiver_family_fkey;

alter table public.care_sessions
  add constraint care_sessions_caregiver_family_fkey
  foreign key (caregiver_id, family_id)
  references public.caregivers (id, family_id)
  on delete set null (caregiver_id);

create index if not exists care_sessions_caregiver_idx
on public.care_sessions (caregiver_id);
