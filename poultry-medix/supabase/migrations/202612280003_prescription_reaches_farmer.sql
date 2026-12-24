-- The farmer can open the prescription written for their consultation.
--
-- RLS already lets a farmer read an approved prescription whose patient_flock_data.farmer_user_id
-- is their own id (202611290001), but the apps cannot fill that id: a doctor does not see the
-- farmer's account id. The server knows it from the booking, so it fills it here, and only when the
-- prescription is written or co-signed by the doctor of that booking.
-- No table or policy changes. Safe to re-run.

create or replace function public.prescriptions_set_booking_farmer()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  farmer uuid;
begin
  if new.booking_id is null then
    return new;
  end if;

  select b.user_id into farmer
  from public.consult_bookings b
  join public.vet_directory d on d.id = b.vet_directory_id
  where b.booking_ref = new.booking_id
    and d.profile_id is not null
    and d.profile_id in (new.created_by_id, new.supervisor_id)
  limit 1;

  if farmer is not null then
    new.patient_flock_data := jsonb_set(coalesce(new.patient_flock_data, '{}'::jsonb), '{farmer_user_id}', to_jsonb(farmer::text), true);
  end if;
  return new;
end;
$$;

revoke all on function public.prescriptions_set_booking_farmer() from public, anon, authenticated;

drop trigger if exists trg_prescriptions_set_booking_farmer on public.prescriptions;
create trigger trg_prescriptions_set_booking_farmer
  before insert or update of booking_id, status, patient_flock_data on public.prescriptions
  for each row execute function public.prescriptions_set_booking_farmer();

create index if not exists prescriptions_farmer_idx
  on public.prescriptions ((patient_flock_data ->> 'farmer_user_id'), created_at desc)
  where status = 'approved';
