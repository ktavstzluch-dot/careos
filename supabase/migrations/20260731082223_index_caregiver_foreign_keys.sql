drop index if exists public.care_sessions_caregiver_idx;

create index if not exists care_sessions_caregiver_family_idx
on public.care_sessions (caregiver_id, family_id);

create index if not exists caregivers_created_by_idx
on public.caregivers (created_by);
