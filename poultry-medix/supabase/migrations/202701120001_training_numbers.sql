-- The record of a training after it is over: how many registered, came and got a certificate, and a short note.
--   * null means "not written yet" and is never shown as 0
--   * written by the organiser or the PoultryMedix team (the panel on pranimedix.app/admin); everyone reads it through list_training_events
--   * how many came and the certificates only after the start; every change is kept in admin_log like the rest of the event
-- Safe to re-run.

alter table public.training_events
  add column if not exists record_registered integer,
  add column if not exists record_attended integer,
  add column if not exists record_certificates integer,
  add column if not exists record_note_bn text not null default '',
  add column if not exists record_note_en text not null default '';
alter table public.training_events drop constraint if exists training_events_record_check;
alter table public.training_events add constraint training_events_record_check check (
  coalesce(record_registered, 0) between 0 and 1000000 and coalesce(record_attended, 0) between 0 and 1000000
  and coalesce(record_certificates, 0) between 0 and coalesce(record_attended, 1000000)
  and char_length(record_note_bn) <= 1000 and char_length(record_note_en) <= 1000);

create or replace function public.save_training_record(p_id uuid, p_record jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  e public.training_events;
  n public.training_events;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'code', 'sign_in'); end if;
  select * into e from public.training_events where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  if not public.can_manage_training(e.created_by) then return jsonb_build_object('ok', false, 'code', 'not_allowed'); end if;
  begin
    n := jsonb_populate_record(null::public.training_events, p_record);
    if e.starts_at > now() and (n.record_attended is not null or n.record_certificates is not null) then
      return jsonb_build_object('ok', false, 'code', 'too_early');
    end if;
    update public.training_events set record_registered = n.record_registered, record_attended = n.record_attended,
      record_certificates = n.record_certificates, record_note_bn = coalesce(btrim(n.record_note_bn), ''),
      record_note_en = coalesce(btrim(n.record_note_en), ''), updated_at = now()
    where id = p_id;
  exception when check_violation or data_exception then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.save_training_record(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_training_record(uuid, jsonb) to authenticated;
