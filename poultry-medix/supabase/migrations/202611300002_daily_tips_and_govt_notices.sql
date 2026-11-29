-- Automated Daily Tips & Manual Govt. Notices System

create table if not exists public.daily_tips (
  id uuid primary key default gen_random_uuid(),
  title_en text not null check (char_length(trim(title_en)) between 1 and 200),
  title_bn text not null default '',
  body_en text not null check (char_length(trim(body_en)) between 1 and 2000),
  body_bn text not null default '',
  tag text not null default 'general' check (tag in ('general', 'heat_stress', 'brooding', 'biosecurity')),
  created_at timestamptz not null default now()
);

create index if not exists daily_tips_tag_created_idx
  on public.daily_tips (tag, created_at asc);

alter table public.daily_tips enable row level security;

create policy "Anyone can read daily tips"
  on public.daily_tips for select to anon, authenticated
  using (true);

create policy "Admins manage daily tips"
  on public.daily_tips for all to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

grant select on public.daily_tips to anon, authenticated;
grant insert, update, delete on public.daily_tips to authenticated;

insert into public.daily_tips (title_en, title_bn, body_en, body_bn, tag)
values
  ('Midday Electrolyte & Vitamin C Boost', 'দুপুরে ইলেক্ট্রোলাইট ও ভিটামিন-সি সহায়তা', 'When ambient shed temperature rises above 32C, offer cool drinking water enriched with oral electrolytes and Vitamin C during 11 AM - 4 PM to prevent respiratory alkalosis.', 'শেডের তাপমাত্রা ৩২°সে-এর উপরে গেলে সকাল ১১টা থেকে বিকাল ৪টা পর্যন্ত ঠান্ডা পানিতে ইলেক্ট্রোলাইট ও ভিটামিন-সি মিশিয়ে খাওয়ান।', 'heat_stress'),
  ('Feed Withdrawal During Peak Afternoon Heat', 'দুপুরের অতিরিক্ত গরমে খাদ্য বিরতি', 'Lift or pause hanging feeders for 3-4 hours during extreme afternoon heat spikes above 32C to avoid metabolic thermogenesis, resuming feeding after sunset.', '৩২°সে-এর বেশি গরমে দুপুরে ৩-৪ ঘণ্টা খাবার পাত্র তুলে রাখুন এবং সন্ধ্যায় তাপ কমলে পুনরায় খাবার দিন।', 'heat_stress'),
  ('Roof Mist & Exhaust Airflow Alignment', 'ছাদে পানি স্প্রে ও বাতাস প্রবাহ সমন্বয়', 'Increase air velocity over bird level with exhaust or tunnel fans and sprinkle shed roofs with water at noon without saturating floor litter.', 'দুপুরে টিনের চালে পানি ছিটিয়ে ও পাখার বাতাস চালিয়ে পাখির শরীর ঠান্ডা রাখুন, তবে লিটার যেন ভিজে না যায় সেদিকে খেয়াল রাখুন।', 'heat_stress'),
  ('Early Morning Cool Water Line Flush', 'সকালে ঠান্ডা পানির লাইন ফ্লাশ করা', 'Flush overhead sun-heated water tanks and nipple pipes early in the afternoon so flock drinking water remains below 25C throughout heat waves.', 'দুপুরে রোদে গরম হওয়া পানির ট্যাংক ও পাইপ ফ্লাশ করে ঠান্ডা পানি সরবরাহ করুন যেন পানির তাপমাত্রা ২৫°সে-এর নিচে থাকে।', 'heat_stress'),
  ('Week-1 Hover Floor Temperature Target', 'প্রথম সপ্তাহে ব্রুডার তাপমাত্রা নিয়ন্ত্রণ', 'Maintain 32-34C directly at chick height during days 1-7 and observe chick spread: huddling means cold drafts, pressing against walls means overheating.', 'প্রথম সপ্তাহে বাচ্চার উচ্চতায় ৩২-৩৪°সে তাপমাত্রা রাখুন; বাচ্চা জড়ো হলে ঠান্ডা এবং দূরে সরে গেলে অতিরিক্ত গরম বুঝতে হবে।', 'brooding'),
  ('Crop Fill Check 24 Hours Post-Placement', 'বাচ্চা ওঠানোর ২৪ ঘণ্টায় ক্রপ যাচাই', 'Check at least 100 chicks 24 hours after placement; over 95% should have soft, pliable, full crops indicating timely warm water and pre-starter feed intake.', 'বাচ্চা ব্রুডারে দেওয়ার ২৪ ঘণ্টা পর কমপক্ষে ১০০টি বাচ্চার থলি পরীক্ষা করুন—৯৫%-এর বেশি বাচ্চার ক্রপ নরম ও পূর্ণ হওয়া উচিত।', 'brooding'),
  ('Gradual Litter Guard Expansion', 'চিক-গার্ড ধাপে ধাপে প্রশস্ত করা', 'Begin expanding brooding guards from day 3 onward before crowding stresses chicks or triggers smothering in shed corners.', 'তৃতীয় দিন থেকে ধাপে ধাপে চিক-গার্ডের জায়গা বাড়ান যেন বাচ্চা গাদাগাদি না হয় ও কোণায় চাপা না পড়ে।', 'brooding'),
  ('Smokeless Charcoal & Gas Brooder Ventilation', 'ধোঁয়াবিহীন ব্রুডার ও বায়ু চলাচল', 'Always leave an upper ridge opening for carbon monoxide and moisture exhaust when operating gas or charcoal chick brooders on winter nights.', 'শীতের রাতে গ্যাস বা তুষ/কয়লার ব্রুডার চালানোর সময় বিষাক্ত গ্যাস ও আর্দ্রতা বের হওয়ার জন্য উপরে হালকা ভেন্টিলেশন খোলা রাখুন।', 'brooding'),
  ('Mandatory 3-Percent Footbath Disinfection', 'শেডের প্রবেশমুখে ফুটবাথ বাধ্যতামূলক', 'Maintain fresh disinfectant solution inside every shed entrance footbath and change it every 48 hours or immediately when soiled with organic litter.', 'প্রতিটি শেডের দরজায় জীবাণুনাশক ফুটবাথ রাখুন এবং ময়লা হলেই বা প্রতি ৪৮ ঘণ্টা পরপর পরিবর্তন করুন।', 'biosecurity'),
  ('Dedicated Boot & Visitor Logbook Control', 'আলাদা জুতা ও দর্শনার্থী নিয়ন্ত্রণ', 'Restrict live bird traders, egg trays from outside farms, and neighboring vehicles from entering biosecurity perimeter fences.', 'বাইরের ডিমের ট্রে, মুরগির খাঁচা ও অপ্রয়োজনীয় যানবাহন বা দর্শনার্থীকে খামারের বেড়ার ভিতরে প্রবেশ করতে দেবেন না।', 'biosecurity'),
  ('All-In All-Out Down-Time Rest Period', 'অল-ইন অল-আউট ও শেড বিরতি', 'Dry-clean, pressure-wash, lime-wash floors, and leave emptied sheds vacant for at least 10-14 days before housing the next chick batch.', 'পুরনো ব্যাচ বিক্রির পর শেড ভালোভাবে ধুয়ে চুনকাম ও জীবাণুমুক্ত করে নতুন বাচ্চা ওঠানোর আগে অন্তত ১০-১৪ দিন ফাঁকা রাখুন।', 'biosecurity'),
  ('Hygienic Dead Bird Disposal Pit', 'মৃত পাখি নিরাপদভাবে মাটিচাপা দেওয়া', 'Dispose of daily mortalities promptly in a covered disposal pit away from water wells rather than open fields or canals where stray dogs scavenge.', 'মৃত মুরগি খোলা জায়গায় বা খালে না ফেলে পানির উৎস থেকে দূরে ঢাকনাযুক্ত গর্তে চুন দিয়ে মাটিচাপা দিন।', 'biosecurity'),
  ('Twice-Daily Drinker Height & Pressure Check', 'সকাল-বিকাল পানির পাত্র ও উচ্চতা পরীক্ষা', 'Adjust bell or nipple drinkers to match bird eye/back height weekly; low drinkers wet the litter while high drinkers cut FCR.', 'সপ্তাহে অন্তত একবার পাখির উচ্চতা অনুযায়ী ড্রিঙ্কার উঁচু-নিচু করুন; নিচু হলে লিটার ভিজবে এবং উঁচু হলে পানি পান কমে যাবে।', 'general'),
  ('Clean Nipple Line Descaling Between Cycles', 'ব্যাচ শেষে পানির পাইপ স্কেল পরিষ্কার', 'Flush waterline biofilm with approved hydrogen peroxide or organic acid sanitizer between flocks so vaccine titers and oral therapies remain potent.', 'ব্যাচ শেষে পানির পাইপের ভেতরের ময়লা ও বায়োফিল্ম পরিষ্কার করুন, এতে টিকা ও ওষুধের কার্যকারিতা বজায় থাকে।', 'general'),
  ('Morning & Evening Recordkeeping Discipline', 'সকাল-সন্ধ্যা খামারের হিসাব লিপিবদ্ধ করা', 'Log daily mortality, feed bag count, shed humidity, and water intake consistently to catch subtle drops 48 hours before outbreaks spread.', 'প্রতিদিন মৃতের সংখ্যা, খাদ্যের পরিমাণ ও পানি গ্রহণের হিসাব রাখলে প্রাদুর্ভাব ছড়ানোর ৪৮ ঘণ্টা আগেই ঝুঁকি ধরা পড়ে।', 'general'),
  ('Dry Friable Litter Moisture Check', 'লিটারের আর্দ্রতা পরীক্ষা', 'Squeeze a handful of litter: good dry bedding should hold loosely and crumble when dropped rather than sticking into a wet clump.', 'হাতে এক মুঠো লিটার চেপে ছেড়ে দিন; ভালো লিটার ঝুরঝুরে হয়ে ভেঙে যাবে, দলা পাকিয়ে থাকলে তা দ্রুত শুকান বা পাল্টান।', 'general');

create table if not exists public.govt_notices (
  id uuid primary key default gen_random_uuid(),
  title_en text not null check (char_length(trim(title_en)) between 1 and 240),
  title_bn text not null default '',
  body_en text not null check (char_length(trim(body_en)) between 1 and 3000),
  body_bn text not null default '',
  severity text not null default 'regulatory' check (severity in ('critical', 'regulatory', 'advisory')),
  authority text not null default 'DLS / DGDA',
  circular_url text default '' check (char_length(circular_url) <= 600),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists govt_notices_active_created_idx
  on public.govt_notices (is_active, created_at desc);

alter table public.govt_notices enable row level security;

create policy "Anyone can read active govt notices"
  on public.govt_notices for select to anon, authenticated
  using (
    is_active = true
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "Admins manage govt notices"
  on public.govt_notices for all to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

grant select on public.govt_notices to anon, authenticated;
grant insert, update, delete on public.govt_notices to authenticated;

insert into public.govt_notices (title_en, title_bn, body_en, body_bn, severity, authority, circular_url, is_active)
values
  (
    'Colistin Sulfate Complete Prohibition in Poultry Feed & Medicine',
    'পোল্ট্রি খাদ্য ও ওষুধে কোলিস্টিন সালফেট সম্পূর্ণ নিষিদ্ধ',
    'Under Directorate General of Drug Administration (DGDA) & DLS antimicrobial stewardship orders, manufacturing, stocking, or administering Colistin formulations for poultry is strictly prohibited across Bangladesh.',
    'ঔষধ প্রশাসন অধিদপ্তর (DGDA) ও প্রাণিসম্পদ অধিদপ্তরের (DLS) নির্দেশনা অনুযায়ী বাংলাদেশে পোল্ট্রিতে কোলিস্টিন উৎপাদন, সংরক্ষণ ও ব্যবহার সম্পূর্ণভাবে নিষিদ্ধ।',
    'regulatory',
    'DGDA / DLS Bangladesh',
    'https://dls.gov.bd',
    true
  ),
  (
    'High-Risk Notifiable Disease (HPAI / ND) Rapid ULO Reporting Advisory',
    'উচ্চ ঝুঁকিপূর্ণ রোগ (বার্ড ফ্লু / রানীক্ষেত) দ্রুত ULO অবহিতকরণ',
    'Sudden >3% flock mortality, cyanotic comb/wattles, or nervous signs must be reported immediately to the local Upazila Livestock Officer (ULO) / FDIL before moving carcasses or birds off-farm.',
    'খামারে হঠাৎ ৩%-এর বেশি মৃত্যু বা বার্ড ফ্লু/রানীক্ষেতের লক্ষণ দেখা দিলে মুরগি বা মৃতদেহ স্থানান্তর না করে অবিলম্বে স্থানীয় উপজেলা প্রাণিসম্পদ কর্মকর্তাকে (ULO) জানান।',
    'critical',
    'DLS Surveillance Wing',
    'https://dls.gov.bd',
    true
  );
