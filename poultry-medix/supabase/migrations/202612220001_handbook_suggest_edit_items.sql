-- PoultryMedix Handbook "Suggest Edit" (সংশোধন প্রস্তাব): one book_contributions row per passage.
--
-- A user can queue one or more passages (picked from the reader's selection toolbar or typed in) and
-- send them together. Each passage becomes its own row sharing a batch_id, so reviewers accept or
-- reject every item on its own and the existing approval trigger awards +5 per accepted item
-- (point_transactions ledger + profiles.total_points, reason 'handbook_contribution_approved').
--
-- Before: disease_id was a required link to public.disease_chapters, which is empty in production
-- (the handbook chapters ship inside the apps), so no signed-in correction could be saved.
-- Now: disease_id is optional and the chapter is identified by chapter_key / chapter_title.

alter table public.book_contributions alter column disease_id drop not null;

alter table public.book_contributions
  add column if not exists chapter_key text not null default '' check (char_length(chapter_key) <= 120),
  add column if not exists chapter_title text not null default '' check (char_length(chapter_title) <= 300),
  add column if not exists section_key text not null default '' check (char_length(section_key) <= 80),
  add column if not exists section_label text not null default '' check (char_length(section_label) <= 200),
  add column if not exists passage_text text not null default '' check (char_length(passage_text) <= 4000),
  add column if not exists start_offset integer check (start_offset is null or start_offset >= 0),
  add column if not exists end_offset integer check (end_offset is null or end_offset >= 0),
  add column if not exists suggested_text text not null default '' check (char_length(suggested_text) <= 4000),
  add column if not exists ref_title text not null default '' check (char_length(ref_title) <= 300),
  add column if not exists ref_author_edition text not null default '' check (char_length(ref_author_edition) <= 300),
  add column if not exists ref_page text not null default '' check (char_length(ref_page) <= 20),
  add column if not exists ref_para text not null default '' check (char_length(ref_para) <= 20),
  add column if not exists ref_line text not null default '' check (char_length(ref_line) <= 20),
  add column if not exists notes text not null default '' check (char_length(notes) <= 2000),
  add column if not exists batch_id uuid,
  add column if not exists lang text not null default 'en' check (lang in ('en', 'bn'));

-- Every row still names its chapter, one way or the other.
alter table public.book_contributions drop constraint if exists book_contributions_chapter_chk;
alter table public.book_contributions
  add constraint book_contributions_chapter_chk
  check (disease_id is not null or char_length(trim(chapter_key)) > 0);

create index if not exists book_contributions_user_batch_idx
  on public.book_contributions (user_id, batch_id, created_at desc);

-- Reviewers decide; they do not rewrite. On a reviewer's update only status and admin_feedback change.
create or replace function public.book_contributions_review_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and auth.uid() <> old.user_id then
    new.user_id := old.user_id;
    new.disease_id := old.disease_id;
    new.contribution_type := old.contribution_type;
    new.image_category := old.image_category;
    new.description := old.description;
    new.reference_source := old.reference_source;
    new.image_url := old.image_url;
    new.points_awarded := old.points_awarded;
    new.created_at := old.created_at;
    new.chapter_key := old.chapter_key;
    new.chapter_title := old.chapter_title;
    new.section_key := old.section_key;
    new.section_label := old.section_label;
    new.passage_text := old.passage_text;
    new.start_offset := old.start_offset;
    new.end_offset := old.end_offset;
    new.suggested_text := old.suggested_text;
    new.ref_title := old.ref_title;
    new.ref_author_edition := old.ref_author_edition;
    new.ref_page := old.ref_page;
    new.ref_para := old.ref_para;
    new.ref_line := old.ref_line;
    new.notes := old.notes;
    new.batch_id := old.batch_id;
    new.lang := old.lang;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_book_contributions_review_only on public.book_contributions;
create trigger trg_book_contributions_review_only
  before update on public.book_contributions
  for each row execute function public.book_contributions_review_only();
