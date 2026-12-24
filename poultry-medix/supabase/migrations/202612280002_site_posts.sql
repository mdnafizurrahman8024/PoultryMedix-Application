-- News, activities and app updates for the PraniMedix website (pranimedix.app), edited at /admin/.
--   * anyone can read published posts; drafts are visible to the editor only
--   * only the confirmed account pranimedix@gmail.com can add, change or delete posts and pictures
--   * the rule is enforced here, in the database, not in the page
-- Safe to re-run.

create or replace function public.is_site_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and lower(u.email) = 'pranimedix@gmail.com'
      and u.email_confirmed_at is not null
  );
$$;
revoke all on function public.is_site_editor() from public, anon;
grant execute on function public.is_site_editor() to authenticated;

create table if not exists public.site_posts (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('activity', 'update')),
  event_date date not null,
  month_only boolean not null default false,
  label_bn text not null default '' check (length(label_bn) <= 40),
  label_en text not null default '' check (length(label_en) <= 40),
  title_bn text not null check (length(trim(title_bn)) between 1 and 160),
  title_en text not null default '' check (length(title_en) <= 160),
  body_bn text not null default '' check (length(body_bn) <= 4000),
  body_en text not null default '' check (length(body_en) <= 4000),
  link_url text not null default '' check (link_url = '' or (link_url ~ '^(https://|/([^/\\]|$))' and length(link_url) <= 500)),
  link_bn text not null default '' check (length(link_bn) <= 60),
  link_en text not null default '' check (length(link_en) <= 60),
  image text not null default '' check (image = '' or image ~ '^(/img/[a-z0-9-]+\.webp|[0-9a-f-]{36}\.(webp|jpg))$'),
  image_alt text not null default '' check (length(image_alt) <= 200),
  published boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists site_posts_list_idx on public.site_posts (section, event_date desc, created_at desc) where published;

alter table public.site_posts enable row level security;
revoke all on public.site_posts from anon, authenticated;
grant select on public.site_posts to anon, authenticated;
grant insert, update, delete on public.site_posts to authenticated;

drop policy if exists "Anyone reads published site posts" on public.site_posts;
create policy "Anyone reads published site posts" on public.site_posts for select to anon, authenticated using (published);
drop policy if exists "Site editor manages posts" on public.site_posts;
create policy "Site editor manages posts" on public.site_posts for all to authenticated
  using ((select public.is_site_editor())) with check ((select public.is_site_editor()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-media', 'site-media', true, 3145728, array['image/webp', 'image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Site editor manages site pictures" on storage.objects;
create policy "Site editor manages site pictures" on storage.objects for all to authenticated
  using (bucket_id = 'site-media' and (select public.is_site_editor()))
  with check (bucket_id = 'site-media' and (select public.is_site_editor()));

-- What the website already shows, so the editor can change it too. Only into an empty table.
insert into public.site_posts (section, event_date, month_only, label_bn, label_en, title_bn, title_en, body_bn, body_en, link_url, link_bn, link_en, image, image_alt, published)
select v.section, v.event_date::date, v.month_only, v.label_bn, v.label_en, v.title_bn, v.title_en, v.body_bn, v.body_en, v.link_url, v.link_bn, v.link_en, v.image, v.image_alt, v.published
from (values
('activity', '2026-12-24', false, 'সেমিনার', 'Seminar', 'লেয়ার খামার নিয়ে ফ্রি সেমিনারের ঘোষণা', 'Free layer farming seminar announced', 'Zun Synthesis Academy-র সঙ্গে "Layer Farming Excellence" সেমিনারের প্রথম পর্ব। বিষয়: মাঠের প্রধান রোগ, অ্যান্টিবায়োটিক ছাড়া ব্রুডিং ও PoultryMedix-এর সরাসরি প্রদর্শনী।', 'Part 1 of “Layer Farming Excellence”, with Zun Synthesis Academy. Topics: key field diseases, brooding without antibiotics and a live PoultryMedix demo.', '/learn/', 'সেমিনার দেখুন', 'See the seminar', '', '', true),
('activity', '2026-11-29', false, 'প্রশিক্ষণ', 'Training', 'AI Navigator 2026 প্রশিক্ষণ সম্পন্ন', 'AI Navigator 2026 training completed', 'প্রতিষ্ঠাতা মো. নাফিজুর রহমান AI Navigator 2026 প্রোগ্রামের সার্টিফিকেট পেয়েছেন। আয়োজক: Send a Little Hope ও AI for ALL। PoultryMedix এই প্রোগ্রামেই গড়ে উঠছে।', 'Our founder, Md. Nafizur Rahman, received the AI Navigator 2026 certificate from Send a Little Hope and AI for ALL. PoultryMedix is being built in this programme.', '', '', '', '', '', true),
('activity', '2026-11-20', false, 'প্রতিযোগিতা', 'Competition', 'AI Battle 2026–2027-এ সেরা ২৫', 'Top 25 in AI Battle 2026–2027', '১৪৫টি টিমের মধ্যে PoultryMedix (টিম T07) সেরা ২৫-এ জায়গা পেয়ে Build পর্বে উঠেছে। আয়োজক: Send a Little Hope ও AI for ALL।', 'Out of 145 teams, PoultryMedix (team T07) reached the top 25 and moved on to the Build phase. Organised by Send a Little Hope and AI for ALL.', 'https://aibattle.littlehope.org.uk', 'AI Battle-এর সাইট', 'AI Battle site', '/img/activity-ai-battle.webp', 'AI Battle: PoultryMedix, T07, Top 25', true),
('activity', '2026-11-01', true, 'গবেষণা', 'Research', 'পোষা প্রাণীর স্বাস্থ্যসেবা নিয়ে গবেষণাপত্র গৃহীত', 'Paper on pet healthcare accepted', 'বাংলাদেশে পোষা প্রাণীর মালিকেরা কীভাবে চিকিৎসার সিদ্ধান্ত নেন, তা নিয়ে আমাদের প্রতিষ্ঠাতার সহ-লেখা গবেষণাপত্র Journal of Advanced Veterinary and Animal Research (JAVAR) গ্রহণ করেছে।', 'A paper co-authored by our founder, on how pet owners in Bangladesh make healthcare decisions, was accepted by the Journal of Advanced Veterinary and Animal Research (JAVAR).', 'https://scholar.google.com/citations?user=bImpEzMAAAAJ&hl=en', 'Google Scholar', 'Google Scholar', '', '', true),
('activity', '2026-07-01', true, 'গবেষণা', 'Research', 'জলাতঙ্কের ন্যানো-টিকা নিয়ে গবেষণার প্রোটোকল নিবন্ধন', 'Rabies nanovaccine review registered', 'ইঁদুরের ওপর করা পরীক্ষাগুলোতে ন্যানো-কণাভিত্তিক জলাতঙ্ক টিকা কতটা কার্যকর ও নিরাপদ, তা পর্যালোচনার প্রোটোকল Open Science Framework-এ নিবন্ধিত। গবেষণাটি চলছে।', 'The protocol for a review of how well nanoparticle rabies vaccines work in mice, and how safe they are, is registered on the Open Science Framework. The work is in progress.', 'https://doi.org/10.17605/OSF.IO/9AQS3', 'প্রোটোকল দেখুন', 'See the protocol', '', '', true),
('activity', '2025-11-01', true, 'গবেষণা', 'Research', 'রাজশাহী বিশ্ববিদ্যালয়ের সম্মেলনে উপস্থাপনা', 'Presentation at the University of Rajshahi', 'বাংলাদেশে পোষা প্রাণীর যত্ন, নৈতিকতা ও সেবা পাওয়ার সুযোগ নিয়ে সহ-লেখা গবেষণাপত্র ভেটেরিনারি ও অ্যানিমেল সায়েন্সেসের প্রথম বৈজ্ঞানিক সম্মেলনে উপস্থাপন করা হয়।', 'A co-authored paper on pet ownership, ethics and access to services in Bangladesh was presented at the 1st Scientific Conference of Veterinary and Animal Sciences.', '', '', '', '', '', true),
('update', '2026-12-24', false, 'PoultryMedix', 'PoultryMedix', 'রোগ যাচাই চার ধাপে', 'Disease check in four steps', 'ছবি আগে যাচাই হয়: মুরগির ছবি না হলে বা ঝাপসা হলে ব্যবহার করা হয় না
বাংলা, ইংরেজি, বাংলিশ বা আঞ্চলিক ভাষায় লেখা লক্ষণ বোঝে
লক্ষণ যথেষ্ট না হলে রোগের নাম না বলে প্রশ্ন করে
নিজেদের বইয়ে না পেলে PubMed-এর গবেষণা লিংকসহ দেখায়', 'Photos are checked first: one that is not poultry or is blurred is not used
Understands signs written in Bangla, English, a mix of both or a dialect
Asks questions instead of naming a disease when there are too few signs
Shows linked PubMed studies when our own book has no match', '', '', '', '', '', true),
('update', '2026-12-21', false, 'PoultryMedix', 'PoultryMedix', 'জৈব-নিরাপত্তা ও খামারের নকশা', 'Biosecurity and farm design', 'খামারের নিরাপদ দূরত্ব ও ১৩ দফার জৈব-নিরাপত্তা চেকলিস্ট
আশপাশের খামারের ম্যাপ, সঠিক অবস্থান আড়াল রেখে
3D শেডে বাতাস চলাচলের ধরন দেখা যায়
ওষুধের নাম লেখার সময় যাচাই করা তালিকা থেকে পরামর্শ', 'Safe farm distances and a 13-point biosecurity checklist
Map of nearby farms with exact locations hidden
The 3D shed shows how air moves through it
Medicine names suggested from a verified list while typing', '', '', '', '', '', true),
('update', '2026-12-18', false, 'PoultryMedix', 'PoultryMedix', 'ভেটের সঙ্গে পরামর্শ', 'Consulting a vet', 'ভেটের তালিকা ও তাঁদের দেওয়া সময় থেকে বুকিং
ভিডিও কল শুরু করেন ভেট, আগে ১৫ ও ৫ মিনিটের রিমাইন্ডার আসে', 'Vet directory with booking from the times they set
The vet starts the video call, with reminders 15 and 5 minutes before', '', '', '', '', '', true),
('update', '2026-12-17', false, 'PoultryMedix', 'PoultryMedix', 'সবাই মিলে হ্যান্ডবুক', 'A handbook people can improve', 'হ্যান্ডবুকের যেকোনো অংশে সংশোধনের প্রস্তাব পাঠানো যায়
গৃহীত হলে অবদানকারীর নাম দেখায়', 'Suggest an edit to any part of the handbook
Accepted edits show the contributor’s name', '', '', '', '', '', true),
('update', '2026-12-15', false, 'PoultryMedix', 'PoultryMedix', 'ফি ও ডোজের হিসাব', 'Fees and dose calculation', 'bKash, Nagad, Rocket বা ব্যাংকে দেওয়া ফি TrxID দিয়ে যাচাই
ডোজ ও উইথড্রয়াল ক্যালকুলেটর: বিক্রির নিরাপদ তারিখসহ', 'Fees paid by bKash, Nagad, Rocket or bank are verified by TrxID
Dose and withdrawal calculator with the safe selling date', '', '', '', '', '', true),
('update', '2026-12-14', false, 'PoultryMedix', 'PoultryMedix', 'প্রেসক্রিপশন স্ক্যান ও রোগের রেফারেন্স', 'Prescription scan and disease reference', 'প্রেসক্রিপশনের ছবি থেকে ওষুধের নাম পড়া ও উইথড্রয়াল সময় দেখানো
সূত্রসহ রোগের রেফারেন্স, Android-এ ইন্টারনেট ছাড়াও', 'Reads medicine names from a prescription photo and shows withdrawal times
Disease reference with sources, also offline on Android', '', '', '', '', '', true),
('update', '2026-12-01', false, 'PoultryMedix', 'PoultryMedix', 'কাছের হাসপাতাল ও ঠিকানা', 'Nearby hospitals and addresses', 'কাছের প্রাণী হাসপাতাল ও যাওয়ার পথ
৬৪ জেলার উপজেলা ও ইউনিয়ন বাছাই', 'Nearest animal hospitals with directions
Upazila and union selection for all 64 districts', '', '', '', '', '', true),
('update', '2026-11-30', false, 'PoultryMedix', 'PoultryMedix', 'চার ভূমিকা ও Vet Circle', 'Four roles and Vet Circle', 'খামারি, শিক্ষার্থী, ইন্টার্ন ও রেজিস্টার্ড ভেটের আলাদা পর্দা
ভেট ও শিক্ষার্থীদের কেস আলোচনা', 'Separate screens for farmers, students, interns and registered vets
Case discussions for vets and students', '', '', '', '', '', true),
('update', '2026-11-25', false, 'PoultryMedix', 'PoultryMedix', 'টিকা, শেড ও গরমের সতর্কতা', 'Vaccines, sheds and heat alerts', 'টিকার সময়সূচি ও আগের দিনের রিমাইন্ডার
একাধিক শেড ও বয়স অনুযায়ী তাপমাত্রার পরামর্শ', 'Vaccine schedule with a reminder the day before
Several sheds, with temperature advice by age', '', '', '', '', '', true),
('update', '2026-10-10', false, 'PoultryMedix', 'PoultryMedix', 'প্রথম সংস্করণ', 'First version', 'খামারের স্বাস্থ্য লগ, প্রাদুর্ভাব ম্যাপ ও দূর থেকে ভেটের পরামর্শের শুরু', 'The first health log, outbreak map and remote vet consultations', '', '', '', '', '', true)
) as v (section, event_date, month_only, label_bn, label_en, title_bn, title_en, body_bn, body_en, link_url, link_bn, link_en, image, image_alt, published)
where not exists (select 1 from public.site_posts);
