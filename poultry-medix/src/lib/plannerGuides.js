/**
 * Farm Planner reading content for the Shed and Biosecurity "Text" views and their tick-lists
 * (EN + BN). Mirrored by Flutter lib/features/farm/planner/planner_guides.dart — keep ids in sync.
 * Sources: DLS Bangladesh, Cobb / Aviagen housing manuals, FAO / WOAH biosecurity guidance.
 */

export const SHED_GUIDELINES = Object.freeze([
  {
    id: 'orientation',
    titleEn: 'Orientation & site',
    titleBn: 'দিক ও স্থান',
    detailEn: 'Run the long axis East–West so the low morning and afternoon sun stays off the birds. Build on a plinth 1.5–2 ft above the local flood level.',
    detailBn: 'শেডের লম্বা দিক পূর্ব–পশ্চিমে রাখুন যাতে সকাল-বিকালের রোদ সরাসরি পাখির উপর না পড়ে। এলাকার বন্যার উচ্চতার চেয়ে ১.৫–২ ফুট উঁচু ভিটিতে শেড করুন।',
  },
  {
    id: 'space',
    titleEn: 'Stocking density',
    titleBn: 'পাখির ঘনত্ব',
    detailEn: 'Give each bird the space its breed needs (Broiler about 1.0–1.25 sq ft, Layer 1.2–1.5, Duck 1.8–2.25). Overcrowding raises heat, wet litter and leg problems.',
    detailBn: 'জাত অনুযায়ী প্রতিটি পাখিকে জায়গা দিন (ব্রয়লার প্রায় ১.০–১.২৫ বর্গফুট, লেয়ার ১.২–১.৫, হাঁস ১.৮–২.২৫)। গাদাগাদি করলে গরম, ভেজা লিটার ও পায়ের সমস্যা বাড়ে।',
  },
  {
    id: 'ventilation',
    titleEn: 'Ventilation & curtains',
    titleBn: 'বায়ু চলাচল ও পর্দা',
    detailEn: 'Open-sided: keep curtains up in the heat and lower them from the top (not the bottom) on cold nights. EC / tunnel: run minimum-ventilation fans even in winter and start the cooling pads above about 28 °C.',
    detailBn: 'খোলা শেড: গরমে পর্দা উঠিয়ে রাখুন, ঠান্ডা রাতে পর্দা উপর থেকে নামান (নিচ থেকে নয়)। ইসি / টানেল শেড: শীতেও ন্যূনতম ফ্যান চালান এবং প্রায় ২৮ °C-এর বেশি হলে কুলিং প্যাড চালু করুন।',
  },
  {
    id: 'temperature',
    titleEn: 'Temperature',
    titleBn: 'তাপমাত্রা',
    detailEn: 'Week 1 brooding needs 32–35 °C under the hover; grown birds (week 5+) are comfortable at 18–24 °C. Panting and wings held away from the body mean heat stress.',
    detailBn: 'ব্রুডিংয়ের ১ম সপ্তাহে হোভারের নিচে ৩২–৩৫ °C দরকার; বড় পাখির (৫ম সপ্তাহ+) জন্য ১৮–২৪ °C আরামদায়ক। হাঁপানো ও ডানা শরীর থেকে ছড়িয়ে রাখা হিট স্ট্রেসের লক্ষণ।',
  },
  {
    id: 'equipment',
    titleEn: 'Feeders & drinkers',
    titleBn: 'খাবার ও পানির পাত্র',
    detailEn: 'Plan about 1 pan feeder for every 35–40 birds and 1 bell drinker for every 60–70 birds (or 1 nipple for every 10–12). Keep the rim level with the birds’ backs.',
    detailBn: 'প্রতি ৩৫–৪০টি পাখিতে ১টি প্যান ফিডার এবং প্রতি ৬০–৭০টি পাখিতে ১টি বেল ড্রিংকার (বা ১০–১২টিতে ১টি নিপল) রাখুন। পাত্রের কিনারা পাখির পিঠ বরাবর রাখুন।',
  },
  {
    id: 'litter',
    titleEn: 'Litter & brooders',
    titleBn: 'লিটার ও ব্রুডার',
    detailEn: 'Spread 3–4 inches of dry rice-husk litter. Use one brooder guard ring for about every 500 chicks and widen or remove it after day 7–10.',
    detailBn: '৩–৪ ইঞ্চি শুকনো ধানের তুষের লিটার দিন। প্রতি প্রায় ৫০০ বাচ্চায় ১টি চিক-গার্ড রিং দিন এবং ৭–১০ দিন পর বড় করুন বা সরিয়ে নিন।',
  },
])

export const SHED_CHECKLIST = Object.freeze([
  { id: 'shed-ew', titleEn: 'Long axis runs East–West', titleBn: 'লম্বা দিক পূর্ব–পশ্চিমে' },
  { id: 'shed-plinth', titleEn: 'Plinth raised above flood level', titleBn: 'বন্যার উচ্চতার উপরে উঁচু ভিটি' },
  { id: 'shed-mesh', titleEn: 'Wild-bird-proof mesh on the open sides', titleBn: 'খোলা পাশে বন্যপাখি-রোধী জাল' },
  { id: 'shed-curtain', titleEn: 'Curtains that lower from the top', titleBn: 'উপর থেকে নামানো যায় এমন পর্দা' },
  { id: 'shed-overhang', titleEn: 'Roof overhang of 3 ft or more (open shed)', titleBn: 'চালার কার্নিশ ৩ ফুট বা বেশি (খোলা শেড)' },
  { id: 'shed-footbath', titleEn: 'Footbath at every shed door', titleBn: 'প্রতিটি শেডের দরজায় ফুটবাথ' },
  { id: 'shed-power', titleEn: 'Backup power for fans and lights', titleBn: 'ফ্যান ও বাতির জন্য বিকল্প বিদ্যুৎ' },
  { id: 'shed-thermo', titleEn: 'Thermometer and hygrometer at bird height', titleBn: 'পাখির উচ্চতায় থার্মোমিটার ও হাইগ্রোমিটার' },
])

/** Entry route from the road to the birds; `items` are the checklist ids that make each step safe. */
export const BIOSECURITY_FLOW = Object.freeze([
  {
    id: 'outer',
    tone: 'red',
    titleEn: 'Outer / dirty zone',
    titleBn: 'বাইরের / ময়লা এলাকা',
    detailEn: 'Road, parking and feed trucks stop here.',
    detailBn: 'রাস্তা, পার্কিং ও খাদ্যের গাড়ি এখানেই থামে।',
    items: ['bio-fence', 'bio-feed-outside'],
  },
  {
    id: 'gate',
    tone: 'amber',
    titleEn: 'Disinfection gate & footbath',
    titleBn: 'জীবাণুনাশক গেট ও ফুটবাথ',
    detailEn: 'Tyre dip, boot dip and hand wash.',
    detailBn: 'চাকা ডুবানো, বুট ডুবানো ও হাত ধোয়া।',
    items: ['bio-tyre-dip', 'bio-footbath'],
  },
  {
    id: 'buffer',
    tone: 'amber',
    titleEn: 'Buffer / PPE change',
    titleBn: 'বাফার / পোশাক পরিবর্তন',
    detailEn: 'Change into farm clothes and boots; sign the visitor book.',
    detailBn: 'খামারের পোশাক ও বুট পরুন; দর্শনার্থী খাতায় নাম লিখুন।',
    items: ['bio-ppe', 'bio-visitor-log'],
  },
  {
    id: 'clean',
    tone: 'green',
    titleEn: 'Clean shed zone',
    titleBn: 'পরিষ্কার শেড এলাকা',
    detailEn: 'Trained staff only; netting, pest control and daily dead-bird removal.',
    detailBn: 'শুধু প্রশিক্ষিত কর্মী; জাল, ইঁদুর দমন ও প্রতিদিন মৃত পাখি সরানো।',
    items: ['bio-net', 'bio-rodent', 'bio-carcass', 'bio-all-in'],
  },
])

/** Biosecurity tick-list; `barrier` groups the items under the entry-barrier icons. */
export const BIOSECURITY_CHECKLIST = Object.freeze([
  { id: 'bio-fence', barrier: 'vehicles', titleEn: 'Perimeter fence with one lockable gate', titleBn: 'চারপাশে বেড়া ও একটি তালাবদ্ধ গেট' },
  { id: 'bio-tyre-dip', barrier: 'vehicles', titleEn: 'Tyre dip or spray for every vehicle', titleBn: 'প্রতিটি গাড়ির চাকা ডুবানো বা স্প্রে' },
  { id: 'bio-feed-outside', barrier: 'vehicles', titleEn: 'Feed and bird trucks unload outside the fence', titleBn: 'খাদ্য ও পাখির গাড়ি বেড়ার বাইরে খালাস করে' },
  { id: 'bio-visitor-log', barrier: 'visitors', titleEn: 'Visitor book; no entry after visiting another farm that day', titleBn: 'দর্শনার্থী খাতা; একই দিনে অন্য খামার ঘুরে এলে প্রবেশ নিষেধ' },
  { id: 'bio-ppe', barrier: 'visitors', titleEn: 'Farm clothes, boots and hand wash at entry', titleBn: 'প্রবেশে খামারের পোশাক, বুট ও হাত ধোয়া' },
  { id: 'bio-footbath', barrier: 'visitors', titleEn: 'Fresh footbath at each shed door (change every 2–3 days)', titleBn: 'প্রতিটি শেডের দরজায় তাজা ফুটবাথ (২–৩ দিন পর পর বদলান)' },
  { id: 'bio-net', barrier: 'pests', titleEn: 'Wild-bird-proof netting with no gaps', titleBn: 'ফাঁকহীন বন্যপাখি-রোধী জাল' },
  { id: 'bio-rodent', barrier: 'pests', titleEn: 'Rodent bait stations and a sealed feed store', titleBn: 'ইঁদুরের টোপ ও সিল করা খাদ্য গুদাম' },
  { id: 'bio-carcass', barrier: 'pests', titleEn: 'Dead birds removed daily to a covered pit', titleBn: 'মৃত পাখি প্রতিদিন ঢাকা গর্তে ফেলা' },
  { id: 'bio-all-in', barrier: 'hygiene', titleEn: 'All-in / all-out with a 14-day clean break', titleBn: 'একসাথে তোলা-বিক্রি ও ১৪ দিনের পরিষ্কার বিরতি' },
])

export const BIOSECURITY_BARRIERS = Object.freeze(['vehicles', 'visitors', 'pests'])

/** Source label for the Appendix 12 checklist (shown in the UI). */
export const APPENDIX12_SOURCE = 'Biosecurity Lecture Note — Appendix 12 (Provisional)'

/**
 * Biosecurity Checklist for Continuous Improvement — Appendix 12 of the biosecurity lecture note
 * (13 items; the table's first column, GROWER/OWNER, is the farm name, not an item). Its own ids,
 * so the biosecurity score (BIOSECURITY_CHECKLIST only) is unchanged. Provisional.
 */
export const APPENDIX12_CHECKLIST = Object.freeze([
  { id: 'a12-visitor-quarantine', titleEn: 'Visitor/contractors quarantine record book', titleBn: 'দর্শনার্থী/ঠিকাদারদের কোয়ারেন্টাইন রেকর্ড খাতা' },
  { id: 'a12-bird-proof', titleEn: 'Sheds bird proof', titleBn: 'শেড পাখি-রোধী' },
  { id: 'a12-no-wild-entry', titleEn: 'No entry of wild birds/other animals into sheds', titleBn: 'শেডে বন্য পাখি/অন্য প্রাণীর প্রবেশ নেই' },
  { id: 'a12-footbath', titleEn: 'Disinfectant footbaths at shed doors', titleBn: 'শেডের দরজায় জীবাণুনাশক ফুটবাথ' },
  { id: 'a12-hand-sanitizer', titleEn: 'Handwash sanitizer at shed entry', titleBn: 'শেডের প্রবেশমুখে হাত ধোয়ার স্যানিটাইজার' },
  { id: 'a12-rodent', titleEn: 'Shed rodent proof / rodent baiting stations programme', titleBn: 'শেড ইঁদুর-রোধী / ইঁদুরের টোপ স্টেশন কর্মসূচি' },
  { id: 'a12-surround-clean', titleEn: 'Shed surround clean/tidy', titleBn: 'শেডের চারপাশ পরিষ্কার-পরিচ্ছন্ন' },
  { id: 'a12-water-treated', titleEn: 'Water supply treated (if other than mains water)', titleBn: 'পানি শোধন করা (সরবরাহ লাইনের পানি না হলে)' },
  { id: 'a12-no-other-avian', titleEn: 'No other avian species on property', titleBn: 'খামার এলাকায় অন্য কোনো প্রজাতির পাখি নেই' },
  { id: 'a12-pickup-equipment', titleEn: 'Pick up equipment cleaned daily', titleBn: 'পিকআপ সরঞ্জাম প্রতিদিন পরিষ্কার করা হয়' },
  { id: 'a12-pickup-clothing', titleEn: 'Pickup personnel clean protective clothing daily', titleBn: 'পিকআপ কর্মীরা প্রতিদিন পরিষ্কার সুরক্ষা পোশাক পরেন' },
  { id: 'a12-no-feed-spills', titleEn: 'No feed spills', titleBn: 'খাদ্য ছড়িয়ে পড়ে না' },
  { id: 'a12-dead-bird-disposal', titleEn: 'Secure dead bird disposal (no access to birds or animals)', titleBn: 'মৃত পাখির নিরাপদ নিষ্পত্তি (পাখি বা প্রাণী নাগাল পায় না)' },
])
