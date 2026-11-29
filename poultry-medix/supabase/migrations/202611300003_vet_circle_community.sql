-- Part 1: Vet Circle Point-Free Clinical Community Feed, Handbook Linking & Pinned Expert Opinion

create table if not exists public.vet_circle_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (
    category in (
      'Case Discussion',
      'Pharmacology & Drug Mechanism',
      'Necropsy & Pathology',
      'Field Experience',
      'Resource Share'
    )
  ),
  title text not null check (char_length(trim(title)) between 3 and 240),
  content text not null check (char_length(trim(content)) between 8 and 8000),
  image_urls jsonb not null default '[]'::jsonb check (jsonb_typeof(image_urls) = 'array'),
  linked_disease_id uuid references public.disease_chapters(id) on delete set null,
  pinned_comment_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists vet_circle_posts_category_created_idx
  on public.vet_circle_posts (category, created_at desc);
create index if not exists vet_circle_posts_disease_idx
  on public.vet_circle_posts (linked_disease_id)
  where linked_disease_id is not null;

create table if not exists public.vet_circle_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.vet_circle_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists vet_circle_comments_post_created_idx
  on public.vet_circle_comments (post_id, created_at asc);

alter table public.vet_circle_posts
  drop constraint if exists vet_circle_posts_pinned_comment_fkey;

alter table public.vet_circle_posts
  add constraint vet_circle_posts_pinned_comment_fkey
  foreign key (pinned_comment_id) references public.vet_circle_comments(id) on delete set null;

create or replace function public.enforce_vet_circle_expert_pin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  comment_post_id uuid;
  comment_author_role public.user_role;
begin
  if new.pinned_comment_id is distinct from old.pinned_comment_id and new.pinned_comment_id is not null then
    select c.post_id, p.role
      into comment_post_id, comment_author_role
      from public.vet_circle_comments c
      join public.profiles p on p.id = c.author_id
     where c.id = new.pinned_comment_id;

    if comment_post_id is null or comment_post_id is distinct from new.id then
      raise exception 'Pinned comment must belong to the target Vet Circle post.';
    end if;

    if comment_author_role <> 'reg_vet' then
      raise exception 'Only a Registered Veterinarian comment may be pinned as an Expert Solution.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_vet_circle_expert_pin on public.vet_circle_posts;
create trigger trg_enforce_vet_circle_expert_pin
  before update on public.vet_circle_posts
  for each row execute function public.enforce_vet_circle_expert_pin();

alter table public.vet_circle_posts enable row level security;
alter table public.vet_circle_comments enable row level security;

create policy "Academic and clinical roles read Vet Circle posts"
  on public.vet_circle_posts for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')
    )
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "Academic and clinical roles create Vet Circle posts"
  on public.vet_circle_posts for insert to authenticated
  with check (
    auth.uid() = author_id
    and pinned_comment_id is null
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')
    )
  );

create policy "Authors or moderators update or pin expert solutions"
  on public.vet_circle_posts for update to authenticated
  using (
    auth.uid() = author_id
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'reg_vet' and p.is_verified = true
    )
  )
  with check (
    auth.uid() = author_id
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'reg_vet' and p.is_verified = true
    )
  );

create policy "Authors or admins delete own Vet Circle posts"
  on public.vet_circle_posts for delete to authenticated
  using (
    auth.uid() = author_id
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "Academic and clinical roles read Vet Circle comments"
  on public.vet_circle_comments for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')
    )
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "Academic and clinical roles add Vet Circle comments"
  on public.vet_circle_comments for insert to authenticated
  with check (
    auth.uid() = author_id
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')
    )
  );

create policy "Authors or admins delete own Vet Circle comments"
  on public.vet_circle_comments for delete to authenticated
  using (
    auth.uid() = author_id
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

grant select, insert, update, delete on public.vet_circle_posts to authenticated;
grant select, insert, delete on public.vet_circle_comments to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vet-circle-media',
  'vet-circle-media',
  false,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Academic roles upload Vet Circle case images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'vet-circle-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')
    )
  );

create policy "Academic roles view Vet Circle case images"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'vet-circle-media'
    and (
      exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role in ('vet_student', 'intern_vet', 'reg_vet')
      )
      or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    )
  );
