-- Part 3: Supabase Storage Bucket & Revision Status Support for Community Book Contributions

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'book-contributions',
  'book-contributions',
  false,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Users upload book contribution images under own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'book-contributions'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Contributors and peer reviewers read book contribution images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'book-contributions'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer')
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role = 'reg_vet' and p.is_verified = true
      )
    )
  );

create policy "Users delete their own book contribution uploads"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'book-contributions'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

alter table public.book_contributions
  drop constraint if exists book_contributions_status_check;

alter table public.book_contributions
  add constraint book_contributions_status_check
  check (status in ('pending', 'approved', 'needs_revision', 'rejected'));

drop policy if exists "Admins or verified reg_vets review non-own contributions" on public.book_contributions;
create policy "Admins or verified reg_vets review non-own contributions"
  on public.book_contributions for update to authenticated
  using (
    auth.uid() <> user_id
    and (
      (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'dls_officer')
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role = 'reg_vet' and p.is_verified = true
      )
    )
  )
  with check (
    auth.uid() <> user_id
    and status in ('approved', 'needs_revision', 'rejected')
  );

create or replace function public.award_points_on_contribution_approval()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE'
     and old.status in ('pending', 'needs_revision')
     and new.status = 'approved'
  then
    update public.profiles
    set total_points = total_points + new.points_awarded
    where id = new.user_id;
  end if;
  return new;
end;
$$;
