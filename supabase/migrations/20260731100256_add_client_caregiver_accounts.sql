create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.account_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_type text not null check (account_type in ('client', 'caregiver')),
  display_name text not null default '',
  phone text,
  avatar_url text,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.account_profiles enable row level security;

revoke all on table public.account_profiles from anon, authenticated;
grant select, insert on table public.account_profiles to authenticated;
grant update (display_name, phone, avatar_url, onboarding_completed, updated_at)
on table public.account_profiles to authenticated;

drop policy if exists "Users can view own account profile" on public.account_profiles;
create policy "Users can view own account profile"
on public.account_profiles for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Users can create own account profile" on public.account_profiles;
create policy "Users can create own account profile"
on public.account_profiles for insert to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "Users can update own account profile" on public.account_profiles;
create policy "Users can update own account profile"
on public.account_profiles for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

alter table public.caregivers
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;

create index if not exists caregivers_auth_user_idx
on public.caregivers (auth_user_id)
where auth_user_id is not null;

create unique index if not exists caregivers_family_auth_user_key
on public.caregivers (family_id, auth_user_id)
where auth_user_id is not null;

insert into public.account_profiles (
  user_id,
  account_type,
  display_name,
  phone,
  avatar_url,
  onboarding_completed
)
select
  users.id,
  case
    when exists (
      select 1 from public.families where families.owner_id = users.id
    ) then 'client'
    when exists (
      select 1
      from public.caregivers
      where lower(caregivers.email) = lower(users.email)
    ) then 'caregiver'
    else 'client'
  end,
  coalesce(
    nullif(trim(users.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(users.email, '@', 1), ''),
    'CareOS User'
  ),
  nullif(trim(users.raw_user_meta_data ->> 'phone'), ''),
  nullif(trim(users.raw_user_meta_data ->> 'avatar_url'), ''),
  exists (select 1 from public.families where families.owner_id = users.id)
from auth.users
on conflict (user_id) do nothing;

create or replace function private.handle_careos_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_account_type text;
begin
  selected_account_type := case
    when new.raw_user_meta_data ->> 'account_type' = 'caregiver' then 'caregiver'
    else 'client'
  end;

  insert into public.account_profiles (
    user_id,
    account_type,
    display_name,
    phone,
    avatar_url
  )
  values (
    new.id,
    selected_account_type,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(new.email, '@', 1), ''),
      'CareOS User'
    ),
    nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'avatar_url'), '')
  )
  on conflict (user_id) do update
  set
    display_name = case
      when public.account_profiles.display_name = ''
        then excluded.display_name
      else public.account_profiles.display_name
    end,
    phone = coalesce(public.account_profiles.phone, excluded.phone),
    avatar_url = coalesce(public.account_profiles.avatar_url, excluded.avatar_url),
    updated_at = now();

  select account_type
  into selected_account_type
  from public.account_profiles
  where user_id = new.id;

  if selected_account_type = 'caregiver'
    and new.email is not null
    and new.email_confirmed_at is not null then
    update public.caregivers
    set auth_user_id = new.id,
        updated_at = now()
    where auth_user_id is null
      and email is not null
      and lower(email) = lower(new.email);
  end if;

  return new;
end;
$$;

drop trigger if exists on_careos_auth_user_changed on auth.users;
create trigger on_careos_auth_user_changed
after insert or update of email_confirmed_at on auth.users
for each row execute function private.handle_careos_auth_user();

create or replace function public.claim_caregiver_account()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  current_email text;
  claimed_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  select email
  into current_email
  from auth.users
  where id = current_user_id
    and email_confirmed_at is not null;

  if current_email is null then
    raise exception 'A confirmed email is required';
  end if;

  if not exists (
    select 1
    from public.account_profiles
    where user_id = current_user_id
      and account_type = 'caregiver'
  ) then
    raise exception 'A caregiver account is required';
  end if;

  update public.caregivers
  set auth_user_id = current_user_id,
      updated_at = now()
  where auth_user_id is null
    and email is not null
    and lower(email) = lower(current_email);

  get diagnostics claimed_count = row_count;
  return claimed_count;
end;
$$;

revoke all on function public.claim_caregiver_account() from public, anon;
grant execute on function public.claim_caregiver_account() to authenticated;

create or replace function private.is_family_owner(target_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.families
    where families.id = target_family_id
      and families.owner_id = auth.uid()
  );
$$;

create or replace function private.is_family_caregiver(target_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.caregivers
    where caregivers.family_id = target_family_id
      and caregivers.auth_user_id = auth.uid()
      and caregivers.status = 'active'
  );
$$;

create or replace function private.is_assigned_caregiver(
  target_session_id uuid,
  target_family_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.care_sessions
    join public.caregivers
      on caregivers.id = care_sessions.caregiver_id
      and caregivers.family_id = care_sessions.family_id
    where care_sessions.id = target_session_id
      and care_sessions.family_id = target_family_id
      and caregivers.auth_user_id = auth.uid()
      and caregivers.status = 'active'
  );
$$;

revoke all on function private.is_family_owner(uuid) from public, anon;
revoke all on function private.is_family_caregiver(uuid) from public, anon;
revoke all on function private.is_assigned_caregiver(uuid, uuid) from public, anon;
grant execute on function private.is_family_owner(uuid) to authenticated;
grant execute on function private.is_family_caregiver(uuid) to authenticated;
grant execute on function private.is_assigned_caregiver(uuid, uuid) to authenticated;

create or replace function private.guard_caregiver_session_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_family_owner(old.family_id) then
    return new;
  end if;

  if not private.is_assigned_caregiver(old.id, old.family_id) then
    raise exception 'This care session is not assigned to this caregiver';
  end if;

  if new.id is distinct from old.id
    or new.family_id is distinct from old.family_id
    or new.dependent_id is distinct from old.dependent_id
    or new.caregiver_id is distinct from old.caregiver_id
    or new.caregiver_name is distinct from old.caregiver_name
    or new.title is distinct from old.title
    or new.care_type is distinct from old.care_type
    or new.starts_at is distinct from old.starts_at
    or new.ends_at is distinct from old.ends_at
    or new.instructions is distinct from old.instructions
    or new.notes is distinct from old.notes
    or new.planned_actions is distinct from old.planned_actions
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at then
    raise exception 'Caregivers can only update care progress';
  end if;

  if new.status not in ('active', 'completed') then
    raise exception 'Caregivers can only start or complete care';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_caregiver_session_update on public.care_sessions;
create trigger guard_caregiver_session_update
before update on public.care_sessions
for each row execute function private.guard_caregiver_session_update();

do $$
declare
  policy_record record;
begin
  for policy_record in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'families',
        'caregivers',
        'care_sessions',
        'dependents',
        'care_events',
        'caregiver_ratings',
        'care_chats',
        'care_messages'
      )
  loop
    execute format(
      'drop policy if exists %I on %I.%I',
      policy_record.policyname,
      policy_record.schemaname,
      policy_record.tablename
    );
  end loop;
end
$$;

revoke all on table public.families from anon, authenticated;
grant select, insert, update on table public.families to authenticated;

create policy "Clients and linked caregivers can view families"
on public.families for select to authenticated
using (
  private.is_family_owner(id)
  or private.is_family_caregiver(id)
);

create policy "Clients can create families"
on public.families for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and exists (
    select 1 from public.account_profiles
    where user_id = (select auth.uid()) and account_type = 'client'
  )
);

create policy "Clients can update own families"
on public.families for update to authenticated
using (private.is_family_owner(id))
with check (owner_id = (select auth.uid()));

revoke all on table public.caregivers from anon, authenticated;
grant select, insert, update, delete on table public.caregivers to authenticated;

create policy "Clients and caregivers can view linked caregiver profiles"
on public.caregivers for select to authenticated
using (
  private.is_family_owner(family_id)
  or auth_user_id = (select auth.uid())
);

create policy "Clients can create family caregivers"
on public.caregivers for insert to authenticated
with check (
  private.is_family_owner(family_id)
  and created_by = (select auth.uid())
);

create policy "Clients can update family caregivers"
on public.caregivers for update to authenticated
using (private.is_family_owner(family_id))
with check (private.is_family_owner(family_id));

create policy "Clients can delete family caregivers"
on public.caregivers for delete to authenticated
using (private.is_family_owner(family_id));

revoke all on table public.care_sessions from anon, authenticated;
grant select, insert, update, delete on table public.care_sessions to authenticated;

create policy "Clients and assigned caregivers can view care sessions"
on public.care_sessions for select to authenticated
using (
  private.is_family_owner(family_id)
  or private.is_assigned_caregiver(id, family_id)
);

create policy "Clients can create care sessions"
on public.care_sessions for insert to authenticated
with check (private.is_family_owner(family_id));

create policy "Clients and assigned caregivers can update care sessions"
on public.care_sessions for update to authenticated
using (
  private.is_family_owner(family_id)
  or private.is_assigned_caregiver(id, family_id)
)
with check (
  private.is_family_owner(family_id)
  or private.is_assigned_caregiver(id, family_id)
);

create policy "Clients can delete care sessions"
on public.care_sessions for delete to authenticated
using (private.is_family_owner(family_id));

revoke all on table public.dependents from anon, authenticated;
grant select, insert, update, delete on table public.dependents to authenticated;

create policy "Clients and assigned caregivers can view dependents"
on public.dependents for select to authenticated
using (
  private.is_family_owner(family_id)
  or exists (
    select 1
    from public.care_sessions
    where care_sessions.dependent_id = dependents.id
      and care_sessions.family_id = dependents.family_id
      and private.is_assigned_caregiver(care_sessions.id, care_sessions.family_id)
  )
);

create policy "Clients can create dependents"
on public.dependents for insert to authenticated
with check (private.is_family_owner(family_id));

create policy "Clients can update dependents"
on public.dependents for update to authenticated
using (private.is_family_owner(family_id))
with check (private.is_family_owner(family_id));

create policy "Clients can delete dependents"
on public.dependents for delete to authenticated
using (private.is_family_owner(family_id));

revoke all on table public.care_events from anon, authenticated;
grant select, insert, update, delete on table public.care_events to authenticated;

create policy "Clients and assigned caregivers can view care events"
on public.care_events for select to authenticated
using (
  private.is_family_owner(family_id)
  or private.is_assigned_caregiver(session_id, family_id)
);

create policy "Clients and assigned caregivers can create care events"
on public.care_events for insert to authenticated
with check (
  private.is_family_owner(family_id)
  or private.is_assigned_caregiver(session_id, family_id)
);

create policy "Clients and assigned caregivers can update care events"
on public.care_events for update to authenticated
using (
  private.is_family_owner(family_id)
  or private.is_assigned_caregiver(session_id, family_id)
)
with check (
  private.is_family_owner(family_id)
  or private.is_assigned_caregiver(session_id, family_id)
);

create policy "Clients and assigned caregivers can delete care events"
on public.care_events for delete to authenticated
using (
  private.is_family_owner(family_id)
  or private.is_assigned_caregiver(session_id, family_id)
);

revoke all on table public.caregiver_ratings from anon, authenticated;
grant select, insert on table public.caregiver_ratings to authenticated;

create policy "Clients and rated caregivers can view caregiver ratings"
on public.caregiver_ratings for select to authenticated
using (
  private.is_family_owner(family_id)
  or exists (
    select 1
    from public.caregivers
    where caregivers.id = caregiver_ratings.caregiver_id
      and caregivers.family_id = caregiver_ratings.family_id
      and caregivers.auth_user_id = (select auth.uid())
  )
);

create policy "Clients can rate completed sessions"
on public.caregiver_ratings for insert to authenticated
with check (
  rated_by = (select auth.uid())
  and private.is_family_owner(family_id)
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

revoke all on table public.care_chats from anon, authenticated;
grant select, insert, update on table public.care_chats to authenticated;

create policy "Clients and assigned caregivers can view care chats"
on public.care_chats for select to authenticated
using (
  private.is_family_owner(family_id)
  or (
    care_session_id is not null
    and private.is_assigned_caregiver(care_session_id, family_id)
  )
);

create policy "Clients can create care chats"
on public.care_chats for insert to authenticated
with check (
  private.is_family_owner(family_id)
  and created_by = (select auth.uid())
);

create policy "Chat participants can update care chats"
on public.care_chats for update to authenticated
using (
  private.is_family_owner(family_id)
  or (
    care_session_id is not null
    and private.is_assigned_caregiver(care_session_id, family_id)
  )
)
with check (
  private.is_family_owner(family_id)
  or (
    care_session_id is not null
    and private.is_assigned_caregiver(care_session_id, family_id)
  )
);

revoke all on table public.care_messages from anon, authenticated;
grant select, insert on table public.care_messages to authenticated;

create policy "Clients and assigned caregivers can view care messages"
on public.care_messages for select to authenticated
using (
  private.is_family_owner(family_id)
  or (
    care_session_id is not null
    and private.is_assigned_caregiver(care_session_id, family_id)
  )
);

create policy "Chat participants can create care messages"
on public.care_messages for insert to authenticated
with check (
  created_by = (select auth.uid())
  and (
    private.is_family_owner(family_id)
    or (
      care_session_id is not null
      and private.is_assigned_caregiver(care_session_id, family_id)
    )
  )
);

create or replace function private.can_manage_care_photo(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.care_sessions
    join public.families on families.id = care_sessions.family_id
    left join public.caregivers on caregivers.id = care_sessions.caregiver_id
    where families.id::text = (storage.foldername(object_name))[1]
      and care_sessions.dependent_id::text = (storage.foldername(object_name))[2]
      and care_sessions.id::text = (storage.foldername(object_name))[3]
      and (
        families.owner_id = (select auth.uid())
        or caregivers.auth_user_id = (select auth.uid())
      )
  );
$$;

revoke all on function private.can_manage_care_photo(text) from public;
grant execute on function private.can_manage_care_photo(text) to authenticated;

drop policy if exists "Authenticated users can upload care photos" on storage.objects;
drop policy if exists "Authenticated users can delete care photos" on storage.objects;

create policy "Session participants can upload care photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'care-photos'
  and private.can_manage_care_photo(name)
);

create policy "Session participants can delete care photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'care-photos'
  and private.can_manage_care_photo(name)
);

create policy "Connected caregivers can view their profile photo"
on storage.objects for select to authenticated
using (
  bucket_id = 'caregiver-photos'
  and exists (
    select 1
    from public.caregivers
    where caregivers.photo_path = storage.objects.name
      and caregivers.auth_user_id = (select auth.uid())
  )
);
