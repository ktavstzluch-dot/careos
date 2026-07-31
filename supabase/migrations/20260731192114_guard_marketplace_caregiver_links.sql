create or replace function private.guard_marketplace_caregiver_link_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.auth_user_id is distinct from old.auth_user_id
    and new.auth_user_id is not null
    and not exists (
      select 1
      from public.caregiver_marketplace_profiles
      where caregiver_marketplace_profiles.user_id = new.auth_user_id
        and caregiver_marketplace_profiles.published
    ) then
    raise exception 'Only published marketplace caregivers can be linked';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_marketplace_caregiver_link_update()
from public, anon, authenticated;

drop trigger if exists guard_marketplace_caregiver_link_update on public.caregivers;
create trigger guard_marketplace_caregiver_link_update
before update of auth_user_id on public.caregivers
for each row execute function private.guard_marketplace_caregiver_link_update();

drop policy if exists "Clients can update family caregivers" on public.caregivers;
create policy "Clients can update family caregivers"
on public.caregivers for update to authenticated
using (private.is_family_owner(family_id))
with check (private.is_family_owner(family_id));
