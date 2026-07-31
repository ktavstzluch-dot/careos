drop policy if exists "Users can update own family caregiver ratings"
on public.caregiver_ratings;

revoke update on table public.caregiver_ratings from authenticated;
