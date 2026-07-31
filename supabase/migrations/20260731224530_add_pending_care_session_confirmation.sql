alter table public.care_sessions
  drop constraint if exists care_sessions_status_check;

alter table public.care_sessions
  alter column status set default 'pending',
  add constraint care_sessions_status_check
    check (status in ('pending', 'scheduled', 'active', 'completed', 'cancelled'));

drop policy if exists "Clients can create care sessions" on public.care_sessions;

create policy "Clients can create pending care sessions"
on public.care_sessions for insert to authenticated
with check (
  private.is_family_owner(family_id)
  and status = 'pending'
);

create or replace function private.guard_caregiver_session_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_family_owner(old.family_id) then
    if old.status = 'pending' and new.status not in ('pending', 'cancelled') then
      raise exception 'Pending care sessions must be confirmed by the assigned caregiver';
    end if;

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

  if old.status = 'pending' and new.status not in ('scheduled', 'cancelled') then
    raise exception 'Caregivers must confirm or decline pending care requests';
  elsif old.status = 'scheduled' and new.status not in ('active', 'cancelled') then
    raise exception 'Confirmed care can only be started or cancelled';
  elsif old.status = 'active' and new.status not in ('active', 'completed') then
    raise exception 'Active care can only stay active or be completed';
  elsif old.status = 'completed' and new.status <> 'completed' then
    raise exception 'Completed care cannot be reopened';
  elsif old.status = 'cancelled' then
    raise exception 'Cancelled care cannot be changed';
  end if;

  return new;
end;
$$;
