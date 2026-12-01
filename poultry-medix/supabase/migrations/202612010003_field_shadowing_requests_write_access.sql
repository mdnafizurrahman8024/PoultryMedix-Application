-- Field-shadowing slot requests could be read but never created or resolved by any client:
-- public.field_shadowing_requests only had a select policy. This adds
--   1. an insert policy so vet students / interns can request a slot on an open visit, and
--   2. a security-definer RPC so the hosting registered vet can approve / reject atomically
--      (approval takes a slot and closes the visit when none remain).
-- Requests stay immutable for students (no update / delete policy).

drop policy if exists "Students request open field shadowing slots" on public.field_shadowing_requests;
create policy "Students request open field shadowing slots"
  on public.field_shadowing_requests for insert to authenticated
  with check (
    auth.uid() = student_id
    and status = 'pending'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet')
    )
    and exists (
      select 1 from public.field_shadowing_visits v
      where v.id = visit_id
        and v.status = 'open'
        and v.remaining_slots > 0
        and v.visit_date >= current_date
        and v.doctor_id <> auth.uid()
    )
  );

grant insert on public.field_shadowing_requests to authenticated;

create or replace function public.resolve_field_shadowing_request(
  p_request_id uuid,
  p_decision text
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  req_rec public.field_shadowing_requests%rowtype;
  visit_rec public.field_shadowing_visits%rowtype;
begin
  if caller_id is null then
    raise exception 'Authentication required.';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid decision: must be approved or rejected.';
  end if;

  select * into req_rec
    from public.field_shadowing_requests
   where id = p_request_id
   for update;

  if req_rec.id is null or req_rec.status <> 'pending' then
    raise exception 'Pending field shadowing request not found.';
  end if;

  select * into visit_rec
    from public.field_shadowing_visits
   where id = req_rec.visit_id
   for update;

  if visit_rec.doctor_id <> caller_id then
    raise exception 'Unauthorized: only the hosting Registered Veterinarian can resolve this request.';
  end if;

  if p_decision = 'rejected' then
    update public.field_shadowing_requests set status = 'rejected' where id = req_rec.id;
    return visit_rec.remaining_slots;
  end if;

  if visit_rec.status <> 'open' or visit_rec.remaining_slots <= 0 then
    raise exception 'This field visit has no remaining slots.';
  end if;

  update public.field_shadowing_requests set status = 'approved' where id = req_rec.id;

  update public.field_shadowing_visits
     set remaining_slots = remaining_slots - 1,
         status = case when remaining_slots - 1 <= 0 then 'closed' else status end
   where id = visit_rec.id
  returning remaining_slots into visit_rec.remaining_slots;

  return visit_rec.remaining_slots;
end;
$$;

revoke all on function public.resolve_field_shadowing_request(uuid, text) from public;
grant execute on function public.resolve_field_shadowing_request(uuid, text) to authenticated;
