/**
 * Interactive Poultry Reference & Treatment Handbook Store
 *
 * Aligns 1:1 with Supabase `disease_chapters` schema and enforces strict
 * AMR role filtering so Farmers see Overview, Clinical Signs, and Biosecurity
 * Guidance (no antibiotic names/dosages/Rx), while Vet Students, Intern Doctors,
 * and Registered Veterinarians unlock pathogenesis, PM lesions, protocols & Rx.
 */

import { toDbUserRole } from './roleAccessControl.js'

export const HANDBOOK_CATEGORIES = [
  { id: 'Bacterial', labelEn: 'Bacterial Diseases', labelBn: 'ব্যাকটেরিয়াজনিত রোগ' },
  { id: 'Viral', labelEn: 'Viral Diseases', labelBn: 'ভাইরাসজনিত রোগ' },
  { id: 'Parasitic', labelEn: 'Parasitic & Protozoal', labelBn: 'পরজীবী ও প্রোটোজোয়াজনিত রোগ' },
  { id: 'Fungal', labelEn: 'Fungal & Mycotoxins', labelBn: 'ছত্রাক ও মাইকোটক্সিন' },
  { id: 'Nutritional', labelEn: 'Nutritional & Metabolic', labelBn: 'পুষ্টি ও বিপাকীয় রোগ' },
]

function makeAtlasPlateDataUri({ badge, title, subtitle, bg, accent, callouts = [] }) {
  const safe = (str) => String(str || '').replace(/[<>&"']/g, '')
  const lines = callouts.slice(0, 3).map((txt, idx) => (
    `<g transform="translate(26,${126 + idx * 34})">`
    + `<circle cx="10" cy="10" r="8" fill="${accent}"/>`
    + `<text x="10" y="14" text-anchor="middle" font-size="10" font-weight="800" fill="#ffffff">${idx + 1}</text>`
    + `<text x="28" y="14" font-size="13" font-weight="600" fill="#1e293b">${safe(txt)}</text>`
    + `</g>`
  )).join('')

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="260" viewBox="0 0 520 260">`
    + `<rect width="520" height="260" rx="14" fill="${bg}"/>`
    + `<rect x="12" y="12" width="496" height="236" rx="10" fill="#ffffff" stroke="${accent}" stroke-width="1.5" stroke-opacity="0.35"/>`
    + `<rect x="26" y="26" width="150" height="22" rx="11" fill="${accent}"/>`
    + `<text x="101" y="41" text-anchor="middle" font-family="system-ui,sans-serif" font-size="10" font-weight="800" fill="#ffffff">${safe(badge)}</text>`
    + `<text x="26" y="74" font-family="system-ui,sans-serif" font-size="18" font-weight="800" fill="#0f172a">${safe(title)}</text>`
    + `<text x="26" y="96" font-family="system-ui,sans-serif" font-size="12" font-weight="600" fill="#475569">${safe(subtitle)}</text>`
    + `<line x1="26" y1="110" x2="494" y2="110" stroke="#e2e8f0" stroke-width="1"/>`
    + `<g font-family="system-ui,sans-serif">${lines}</g>`
    + `</svg>`

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export const BASELINE_DISEASE_CHAPTERS = [
  // 1. BACTERIAL DISEASES
  {
    id: 'a1000001-0001-4000-8000-000000000001',
    slug: 'crd',
    category: 'Bacterial',
    title_en: 'Chronic Respiratory Disease (CRD / Mycoplasmosis)',
    title_bn: 'ক্রনিক রেসপিরেটরি ডিজিজ (সিআরডি / মাইকোপ্লাজমোসিস)',
    overview_en: 'Caused primarily by Mycoplasma gallisepticum (MG), often complicated by E. coli leading to severe airsacculitis in broilers, layers, and breeders.',
    overview_bn: 'মূলত মাইকোপ্লাজমা গ্যালিসেপটিকাম দ্বারা সৃষ্ট; প্রায়শই ই. কোলাই জটিলতায় মারাত্মক এয়ারস্যাকুলাইটিস তৈরি করে।',
    pathogenesis_en: 'Vertical egg transmission or aerosol spread colonizes tracheal cilia, paralyzing mucociliary clearance and inviting secondary colibacillosis.',
    pathogenesis_bn: 'ডিমের মাধ্যমে বা শ্বাসপ্রশ্বাসের মাধ্যমে ট্রাকিয়ায় প্রবেশ করে সিলিয়া অকার্যকর করে এবং সেকেন্ডারি ব্যাকটেরিয়াল সংক্রমণের পথ খোলে।',
    clinical_signs_en: 'Tracheal rales, moist coughing, sneezing, frothy ocular/nasal discharge, swollen infraorbital sinuses, reduced feed intake, and dropped egg production.',
    clinical_signs_bn: 'শ্বাসনালীতে ঘড়ঘড় শব্দ, কাশি-হাঁচি, চোখ ও নাক দিয়ে ফেনাযুক্ত স্রাব, চোখের নিচে ফোলা, খাদ্য গ্রহণ ও ডিম উৎপাদন কমে যাওয়া।',
    pm_lesions_en: 'Catarrhal exudate in trachea and bronchi, cloudy thickened air sacs (airsacculitis) with caseous yellowish exudates; pericarditis & perihepatitis in complicated CRD.',
    pm_lesions_bn: 'ট্রাকিয়ায় শ্লেষ্মা, এয়ার স্যাক ঘোলা ও পুরু হয়ে পনিরের মতো হলুদ এক্সুডেট জমা; জটিল অবস্থায় পেরিকার্ডাইটিস ও পেরিহেপাটাইটিস।',
    farmer_guidelines_en: 'Reduce ammonia and dust, maintain 24/7 cross-ventilation without cold drafts, isolate wheezing birds immediately, sanitize drinker lines daily, and consult a registered veterinarian before giving any medication.',
    farmer_guidelines_bn: 'শেডের অ্যামোনিয়া ও ধুলা কমান, ঠান্ডা বাতাস ছাড়া পর্যাপ্ত বায়ু চলাচল নিশ্চিত করুন, অসুস্থ পাখি আলাদা করুন, পানির লাইন জীবাণুমুক্ত রাখুন এবং ওষুধের জন্য নিবন্ধিত ভেটের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Tylvalosin Tartrate', doseMgKg: '25 mg/kg B.W (0.5 gm / 1 L D.W)', route: 'Drinking Water', duration: '3-5 days', withdrawal: '3 days (Meat) · Check layer label' },
      { generic: 'Doxycycline Hyclate Plain', doseMgKg: '20 mg/kg B.W (1 gm / 2 L D.W)', route: 'Drinking Water', duration: '5 days', withdrawal: '5 days (Meat) · Not for table layers' },
      { generic: 'Bromhexine HCl + Menthol', doseMgKg: '1 ml / 2 L D.W (Mucolytic)', route: 'Drinking Water', duration: '3-5 days', withdrawal: '0 days' },
    ],
    example_rx_en: 'Rx (Complicated CRD): Doxycycline 20 mg/kg PO in D.W q24h x 5 days + Bromhexine mucolytic support.',
    example_rx_bn: 'Rx (জটিল সিআরডি): ডক্সিসাইক্লিন ২০ মি.গ্রা./কেজি পানিতে ৫ দিন + ব্রোমহেক্সিন সাপোর্ট।',
    gallery_images: [
      {
        diseaseId: 'a1000001-0001-4000-8000-000000000001',
        type: 'clinical',
        url: makeAtlasPlateDataUri({
          badge: 'CLINICAL SIGN',
          title: 'CRD — Sinus Swelling & Nasal Froth',
          subtitle: 'Mycoplasma gallisepticum respiratory distress profile',
          bg: '#ecfdf5',
          accent: '#15803d',
          callouts: ['Periorbital sinus puffiness & watery eye', 'Open-mouth tracheal rales at rest', 'Reduced flock uniformity'],
        }),
        caption_en: 'Typical facial/sinus swelling and serous-to-frothy oculonasal discharge in CRD.',
        caption_bn: 'সিআরডি আক্রান্ত পাখির চোখের নিচে ফোলা ও ফেনাযুক্ত স্রাব।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
      {
        diseaseId: 'a1000001-0001-4000-8000-000000000001',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'CRD — Cloudy & Caseous Airsacculitis',
          subtitle: 'Gross necropsy hallmarks on thoracic & abdominal air sacs',
          bg: '#fffbeb',
          accent: '#b45309',
          callouts: ['Opaque, thickened abdominal air sac membranes', 'Yellow fibrino-caseous plaques', 'Fibrinous perihepatitis if E. coli concurrent'],
        }),
        caption_en: 'Post-mortem schematic: cloudy thickened air sacs with caseous plaques.',
        caption_bn: 'পোস্ট-মর্টেম চিত্র: পুরু ও ঘোলা এয়ার স্যাকে হলুদ কেজিয়াস এক্সুডেট।',
        contributor_name: 'Dr. Md Nafizur Rahman (BVC-REG-11842)',
      },
    ],
  },
  {
    id: 'a1000001-0001-4000-8000-000000000002',
    slug: 'colibacillosis',
    category: 'Bacterial',
    title_en: 'Avian Colibacillosis (E. coli Septicaemia)',
    title_bn: 'এভিয়ান কোলিব্যাসিলোসিস (ই. কোলাই সংক্রমণ)',
    overview_en: 'Opportunistic systemic infection by Avian Pathogenic Escherichia coli (APEC) causing omphalitis in chicks and fibrinous polyserositis in growing broilers/layers.',
    overview_bn: 'এপেক (APEC) দ্বারা সৃষ্ট সিস্টেমিক সংক্রমণ যা বাচ্চায় নাভি পচা এবং বড় পাখিতে পেরিকার্ডাইটিস ও পেরিহেপাটাইটিস ঘটায়।',
    pathogenesis_en: 'Invasion occurs through contaminated yolk sac, unhealed navel, or damaged respiratory epithelium following MG/NDV/heat stress.',
    pathogenesis_bn: 'দূষিত কুসুমথলি, নাভি অথবা শ্বাসনালীর ক্ষত দিয়ে রক্তপ্রবাহে প্রবেশ করে সিস্টেমিক সেপ্টিসেমিয়া সৃষ্টি করে।',
    clinical_signs_en: 'Pot-bellied chicks with mushy wet navels, huddling, panting, ruffled plumage, greenish-white diarrhea, and sudden spikes in mortality.',
    clinical_signs_bn: 'বাচ্চার পেট ফোলা ও ভেজা নাভি, জড়ো হয়ে থাকা, শ্বাসকষ্ট, সবুজ-সাদা ডায়রিয়া ও আকস্মিক মৃত্যু বৃদ্ধি।',
    pm_lesions_en: 'Classic triad: fibrinous pericarditis, perihepatitis (white fibrin capsule over liver), and severe airsacculitis; unabsorbed dark-green foul yolk sac in chicks.',
    pm_lesions_bn: 'তিনটি প্রধান ক্ষত: পেরিকার্ডাইটিস, পেরিহেপাটাইটিস (লিভারের উপর সাদা আবরণ) এবং এয়ারস্যাকুলাইটিস; বাচ্চায় পচা কুসুমথলি।',
    farmer_guidelines_en: 'Chlorinate/acidify drinking water cleanly, keep litter bone-dry, cull severely stunted navel-infected chicks hygienically, and request AST-guided therapy from your registered vet.',
    farmer_guidelines_bn: 'খাবার পানি সঠিকভাবে জীবাণুমুক্ত রাখুন, লিটার শুষ্ক রাখুন, নাভি-আক্রান্ত বাচ্চা আলাদা করুন এবং নিবন্ধিত ভেটের মাধ্যমে সঠিক চিকিৎসা নিশ্চিত করুন।',
    clinical_protocol_json: [
      { generic: 'Florfenicol', doseMgKg: '20 mg/kg B.W (1 ml / 2-3 L D.W)', route: 'Drinking Water', duration: '3-5 days', withdrawal: '5 days (Meat) · Not for layers' },
      { generic: 'Amoxicillin + Clavulanic Acid', doseMgKg: '15 mg/kg B.W (1 gm / 2 L D.W)', route: 'Drinking Water', duration: '4-5 days', withdrawal: '4 days (Meat) · Check label' },
      { generic: 'Enrofloxacin 10%', doseMgKg: '10 mg/kg B.W (1 ml / 2 L D.W)', route: 'Drinking Water', duration: '3-5 days', withdrawal: '7 days (Meat) · Restricted fluoroquinolone' },
    ],
    example_rx_en: 'Rx: Perform bacterial culture/AST if recurrent. Florfenicol 20 mg/kg in D.W x 4 days + organic acidifier.',
    example_rx_bn: 'Rx: সম্ভব হলে AST পরীক্ষা করুন। ফ্লোরফেনিকল ২০ মি.গ্রা./কেজি ৪ দিন + ওয়াটার অ্যাসিডিফায়ার।',
    gallery_images: [
      {
        diseaseId: 'a1000001-0001-4000-8000-000000000002',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'Colibacillosis — Polyserositis Triad',
          subtitle: 'Pathognomonic fibrinous covering on heart and liver',
          bg: '#fef2f2',
          accent: '#b91c1c',
          callouts: ['Pericarditis: white-yellow fibrin casing around heart', 'Perihepatitis: gelatinous capsule sheathing liver lobes', 'Airsacculitis & retained inflamed yolk sac'],
        }),
        caption_en: 'Pathognomonic fibrinous pericarditis and perihepatitis lesion profile in APEC.',
        caption_bn: 'ই. কোলাই পোষ্ট-মর্টেম: হৃৎপিণ্ড ও কলিজার ওপর পুরু সাদা ফাইব্রিনের আস্তরণ।',
        contributor_name: 'Dr. Sarah Ahmed, DVM',
      },
    ],
  },
  {
    id: 'a1000001-0001-4000-8000-000000000003',
    slug: 'salmonellosis',
    category: 'Bacterial',
    title_en: 'Salmonellosis & Fowl Typhoid (S. gallinarum / pullorum)',
    title_bn: 'সালমোনেলোসিস ও ফাউল টাইফয়েড',
    overview_en: 'Bacterial septicemic diseases caused by Salmonella enterica serovar Gallinarum (Fowl Typhoid) or Pullorum causing severe white/green diarrhea and layer mortality.',
    overview_bn: 'সালমোনেলা গ্যালিনারাম বা পুলোরাম দ্বারা সৃষ্ট সংক্রমণ, যা বাচ্চা ও লেয়ার মুরগিতে সাদা-সবুজ পাতলা পায়খানা ও উচ্চ মৃত্যু ঘটায়।',
    pathogenesis_en: 'Egg-transmitted (ovarian) and fecal-oral spread infecting liver, spleen, and ovarian follicles, turning carriers into persistent flock reservoirs.',
    pathogenesis_bn: 'সংক্রমিত ডিম এবং মল-মুখের মাধ্যমে লিভার, প্লীহা ও ডিম্বাশয়ে ছড়ায়।',
    clinical_signs_en: 'Chalky white pasted vents in chicks (Pullorum), sulfur-green diarrhea, shrunken pale combs, drooping wings, and sharp egg-production crash in layers.',
    clinical_signs_bn: 'বাচ্চার পায়ুপথে সাদা চুনের মতো মল লেগে থাকা, সবুজাভ-হলুদ ডায়রিয়া, ঝুঁটি ফ্যাকাশে হওয়া এবং লেয়ারে ডিম কমে যাওয়া।',
    pm_lesions_en: 'Enlarged bronze-green friable liver with pinpoint white necrotic foci, splenomegaly, misshapen discolored ova (pedunculated green-brown follicles), and pericarditis.',
    pm_lesions_bn: 'বড় হয়ে যাওয়া ব্রোঞ্জ-সবুজ বর্ণের কলিজা (সাদা নেক্রোটিক দাগসহ), বড় প্লীহা ও বিকৃত ডিম্বকোষ।',
    farmer_guidelines_en: 'Source day-old chicks strictly from Salmonella-free certified hatcheries, control rodents and wild birds strictly, burn/deep-bury carcasses safely, and never self-medicate.',
    farmer_guidelines_bn: 'সালমোনেলা-মুক্ত হ্যাচারি থেকে বাচ্চা সংগ্রহ করুন, ইঁদুর ও বন্য পাখি নিয়ন্ত্রণ করুন, মৃত পাখি নিরাপদে মাটির নিচে পুঁতে দিন এবং ভেটের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Sulphadiazine + Trimethoprim', doseMgKg: '30 mg/kg B.W (1 ml / 2 L D.W)', route: 'Drinking Water', duration: '5 days', withdrawal: '7 days (Meat) · Check egg withdrawal' },
      { generic: 'Amoxicillin Trihydrate', doseMgKg: '15-20 mg/kg B.W (1 gm / 1-2 L D.W)', route: 'Drinking Water', duration: '5 days', withdrawal: '4 days (Meat)' },
    ],
    example_rx_en: 'Rx (Culture Verified): Potentiated Sulfonamide 30 mg/kg D.W x 5 days; screen breeder flock serology.',
    example_rx_bn: 'Rx: সালফা-ট্রাইমেথোপ্রিম ৩০ মি.গ্রা./কেজি ৫ দিন এবং খামার জীবাণুমুক্তকরণ।',
    gallery_images: [
      {
        diseaseId: 'a1000001-0001-4000-8000-000000000003',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'Fowl Typhoid — Bronze Liver & Ovarian Follicles',
          subtitle: 'Hallmark Salmonella gallinarum gross visceral pathology',
          bg: '#f0fdf4',
          accent: '#166534',
          callouts: ['Copper/bronze discolored swollen hepatomegaly', 'Multifocal miliary white necrotic liver spots', 'Caseous stalked dark-green ovarian follicles'],
        }),
        caption_en: 'Bronze liver coloration with necrotic foci and regressed ovarian follicles.',
        caption_bn: 'ফাউল টাইফয়েড: ব্রোঞ্জ রঙের বড় কলিজা ও বিকৃত ডিম্বকোষ।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
    ],
  },
  {
    id: 'a1000001-0001-4000-8000-000000000004',
    slug: 'coryza',
    category: 'Bacterial',
    title_en: 'Infectious Coryza (Avibacterium paragallinarum)',
    title_bn: 'ইনফেকশাস করাইজা (চোখ-মুখ ফোলা রোগ)',
    overview_en: 'Acute contagious upper respiratory disease characterized by foul-smelling nasal discharge and dramatic unilateral or bilateral facial swelling.',
    overview_bn: 'উর্ধ্ব শ্বাসতন্ত্রের তীব্র ছোঁয়াচে ব্যাকটেরিয়াল রোগ, যাতে মুখ ফুলে যায় এবং নাক দিয়ে দুর্গন্ধযুক্ত স্রাব বের হয়।',
    pathogenesis_en: 'Chronically infected carrier birds shed bacteria via respiratory aerosols and drinking water troughs, rapidly spreading across multi-age layer farms.',
    pathogenesis_bn: 'বহু বয়সী খামারের বাহক মুরগি হতে পানি ও বাতাসের মাধ্যমে দ্রুত ছড়ায়।',
    clinical_signs_en: 'Putrid sticky nasal exudate, dramatic periorbital edema closing the eyes, swollen wattles, open-mouth breathing, and up to 40% egg drop.',
    clinical_signs_bn: 'নাক দিয়ে তীব্র দুর্গন্ধযুক্ত আঠালো স্রাব, চোখ বন্ধ হয়ে যাওয়া মুখ ফোলা, গলার লতি ফোলা ও ডিম কমে যাওয়া।',
    pm_lesions_en: 'Acute catarrhal to fibrinopurulent inflammation of nasal passages, infraorbital sinuses filled with cheesy exudate, and conjunctivitis without lower air-sac involvement unless complicated.',
    pm_lesions_bn: 'নাসারন্ধ্র ও সাইনাসে দুর্গন্ধযুক্ত ঘন কফ/পনিরের মতো বস্তু জমা এবং কনজাংটিভাইটিস।',
    farmer_guidelines_en: 'Avoid mixing new pullets with older flocks (all-in all-out), isolate swollen-face birds promptly, scrub waterers with sanitizer, and seek vet confirmation.',
    farmer_guidelines_bn: 'একই শেডে বিভিন্ন বয়সের মুরগি একসাথে পালবেন না, মুখ ফোলা মুরগি আলাদা করুন, পাত্র জীবাণুমুক্ত করুন এবং ভেটের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Oxytetracycline', doseMgKg: '25 mg/kg B.W', route: 'Drinking Water', duration: '5 days', withdrawal: '5 days (Meat) · Check layer guidelines' },
      { generic: 'Sulphadiazine + Trimethoprim', doseMgKg: '30 mg/kg B.W', route: 'Drinking Water', duration: '5 days', withdrawal: '7 days' },
    ],
    example_rx_en: 'Rx: Potentiated Sulfa or Oxytetracycline (Vet directed) + Vitamin A supportive + Coryza vaccination for replacement pullets.',
    example_rx_bn: 'Rx: ভেটের তত্ত্বাবধানে সালফা/অক্সিটেট্রাসাইক্লিন + ভিটামিন এ সাপোর্ট ও পরবর্তী ব্যাচে টিকা নিশ্চিতকরণ।',
    gallery_images: [
      {
        diseaseId: 'a1000001-0001-4000-8000-000000000004',
        type: 'clinical',
        url: makeAtlasPlateDataUri({
          badge: 'CLINICAL SIGN',
          title: 'Infectious Coryza — Unilateral Facial Edema',
          subtitle: 'Infraorbital sinus distension & purulent rhinitis',
          bg: '#ecfdf5',
          accent: '#047857',
          callouts: ['Marked soft facial & wattle swelling ("owl face")', 'Foul-smelling mucopurulent nasal exudate', 'Conjunctival crusting shutting eyelids'],
        }),
        caption_en: 'Marked infraorbital sinus swelling and nasal exudate typical of Coryza.',
        caption_bn: 'করাইজার প্রধান লক্ষণ: মুখ ও সাইনাস ফুলে চোখ বন্ধ হয়ে যাওয়া।',
        contributor_name: 'PoultryMedix Clinical Archive',
      },
    ],
  },

  // 2. VIRAL DISEASES
  {
    id: 'b2000001-0001-4000-8000-000000000001',
    slug: 'newcastle',
    category: 'Viral',
    title_en: 'Newcastle Disease (Ranikhet / NDV)',
    title_bn: 'নিউক্যাসল ডিজিজ (রানীক্ষেত রোগ)',
    overview_en: 'Highly contagious paramyxovirus infection (APMV-1) capable of wiping out unvaccinated flocks with respiratory, digestive, and severe neurological collapse.',
    overview_bn: 'প্যারামিক্সোভাইরাস দ্বারা সৃষ্ট অতি মারাত্মক ছোঁয়াচে রোগ, যা টিকা না দেওয়া খামারে ৯০-১০০% পর্যন্ত মৃত্যু ঘটাতে পারে।',
    pathogenesis_en: 'Velogenic viscerotropic strains cause widespread vascular endothelial necrosis, severe hemorrhagic gut ulcers, and CNS demyelination/encephalitis.',
    pathogenesis_bn: 'ভেলোজেনিক ভাইরাস অন্ত্রের রক্তনালীতে ক্ষত তৈরি করে এবং মস্তিষ্কের স্নায়ু আক্রান্ত করে ঘাড় বাঁকা সৃষ্টি করে।',
    clinical_signs_en: 'Gasping, emerald-green watery diarrhea, twisted neck (torticollis), wing/leg paralysis, circling, soft-shelled eggs, and sudden massive flock mortality.',
    clinical_signs_bn: 'তীব্র শ্বাসকষ্ট, গাঢ় সবুজ পাতলা পায়খানা, ঘাড় বাঁকা হয়ে যাওয়া, ডানা ও পা অবশ হওয়া, খোসাবিহীন ডিম ও ব্যাপক মৃত্যু।',
    pm_lesions_en: 'Pinpoint petechial hemorrhages on the tips of proventricular glands, hemorrhagic button ulcers in cecal tonsils & small intestine, and tracheal congestion.',
    pm_lesions_bn: 'প্রোভেন্ট্রিকুলাসের গ্রন্থির মাথায় পিনের মতো রক্তক্ষরণ, সিক্যাল টনসিলে রক্তাক্ত আলসার ও অন্ত্রের প্রাচীরে রক্তপাত।',
    farmer_guidelines_en: 'Vaccinate strictly on schedule (Day 4-5 BCRDV, Day 21 Booster, Month 2 RDV). When suspected: quarantine farm, stop poultry movement/sales, disinfect footbaths, and call ULO or a Registered Vet immediately. Antibiotics DO NOT cure Newcastle virus.',
    farmer_guidelines_bn: 'নিয়মিত BCRDV ও RDV টিকা দিন। সন্দেহ হলে খামার কোয়ারেন্টাইন করুন, পাখি বিক্রি বন্ধ রাখুন ও জীবাণুনাশক স্প্রে করে দ্রুত ULO বা নিবন্ধিত ভেটকে জানান। ভাইরাসে অ্যান্টিবায়োটিক কাজ করে না।',
    clinical_protocol_json: [
      { generic: 'No Antiviral Cure (Strict Biosecurity + Support)', doseMgKg: 'Emergency Vaccination (Lasota in healthy sheds only)', route: 'Ocular / D.W', duration: 'Single emergency dose', withdrawal: '0 days' },
      { generic: 'Electrolytes + Vitamin AD3E + C', doseMgKg: '1 gm / 1-2 L D.W', route: 'Drinking Water', duration: '5-7 days', withdrawal: '0 days' },
      { generic: 'Paracetamol (Fever/Pain Support)', doseMgKg: '10-15 mg/kg B.W', route: 'Drinking Water', duration: '3 days', withdrawal: '1 day' },
    ],
    example_rx_en: 'Rx (Viral Containment): Isolate shed + Vitamin AD3E/Electrolytes D.W + Disinfect twice daily; NO blind antibiotics.',
    example_rx_bn: 'Rx: শেড আইসোলেশন + ইলেক্ট্রোলাইট ও ভিটামিন সাপোর্ট + অহেতুক অ্যান্টিবায়োটিক পরিহার।',
    gallery_images: [
      {
        diseaseId: 'b2000001-0001-4000-8000-000000000001',
        type: 'clinical',
        url: makeAtlasPlateDataUri({
          badge: 'CLINICAL SIGN',
          title: 'Newcastle Disease — Torticollis & Green Diarrhea',
          subtitle: 'Neurotropic & velogenic field presentation',
          bg: '#fef2f2',
          accent: '#dc2626',
          callouts: ['Severe twisted neck (torticollis) & ataxia', 'Emerald-green watery diarrhea staining vent', 'Acute respiratory gasping & sudden deaths'],
        }),
        caption_en: 'Neurological torticollis and bright green droppings in velogenic NDV.',
        caption_bn: 'রানীক্ষেত রোগের প্রধান লক্ষণ: ঘাড় বাঁকা ও সবুজ রঙের পাতলা পায়খানা।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
      {
        diseaseId: 'b2000001-0001-4000-8000-000000000001',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'NDV — Proventricular Petechiae & Cecal Tonsil Ulcers',
          subtitle: 'Pathognomonic hemorrhagic digestive tract lesions',
          bg: '#fffbeb',
          accent: '#b91c1c',
          callouts: ['Bright pinpoint hemorrhages at proventriculus gland tips', 'Necrotic-hemorrhagic button ulcers in Peyer patches', 'Bilateral swollen hemorrhagic cecal tonsils'],
        }),
        caption_en: 'Classic proventriculus glandular tip petechiae & cecal tonsil hemorrhages.',
        caption_bn: 'পোস্ট-মর্টেম: প্রোভেন্ট্রিকুলাসে আলপিনের মাথার মতো রক্তক্ষরণ ও সিক্যাল টনসিলে ক্ষত।',
        contributor_name: 'Dr. Sarah Ahmed, DVM',
      },
    ],
  },
  {
    id: 'b2000001-0001-4000-8000-000000000002',
    slug: 'gumboro',
    category: 'Viral',
    title_en: 'Infectious Bursal Disease (Gumboro / IBD)',
    title_bn: 'গামবোরো রোগ (ইনফেকশাস বার্সাল ডিজিজ)',
    overview_en: 'Acute immunosuppressive Birnavirus infection targeting the Bursa of Fabricius in young chickens (3-6 weeks), ruining future vaccine immunity.',
    overview_bn: '৩-৬ সপ্তাহ বয়সী মুরগির বার্সা অব ফ্যাব্রিসিয়াস ধ্বংসকারী মারাত্মক ভাইরাস রোগ, যা রোগ প্রতিরোধ ক্ষমতা নষ্ট করে দেয়।',
    pathogenesis_en: 'Destroys actively dividing IgM+ B-lymphocytes inside bursal follicles, triggering nephrosis, coagulation hemorrhage, and permanent immunosuppression.',
    pathogenesis_bn: 'বার্সার বি-লিম্ফোসাইট ধ্বংস করে রোগ প্রতিরোধ ক্ষমতা কমিয়ে দেয় এবং কিডনিতে ইউরেট জমায়।',
    clinical_signs_en: 'Sudden depression in 3-5 week birds, white watery diarrhea, soiled vent feathers, vent pecking, trembling, and severe dehydration.',
    clinical_signs_bn: '৩-৫ সপ্তাহের বাচ্চা ঝিমানো, সাদা পানির মতো ডায়রিয়া, পায়ুপথের পালক ভেজা, কাঁপুনি ও পানিশূন্যতা।',
    pm_lesions_en: 'Swollen edematous Bursa of Fabricius covered in gelatinous film (early) turning hemorrhagic or atrophied; paintbrush hemorrhages on thigh & breast muscles; swollen urate-filled kidneys.',
    pm_lesions_bn: 'বার্সা ফুলে জেলির মতো আবরণ বা ভেতরে রক্তপাত; উরু ও বুকের মাংসে তুলির আঁচড়ের মতো রক্তক্ষরণ ও ফোলা কিডনি।',
    farmer_guidelines_en: 'Ensure timely IBD vaccination (Day 10-12 & Day 18-20) matched to maternal antibody timing. Keep brooding warm and stress-free, provide clean electrolyte water, and call your vet immediately.',
    farmer_guidelines_bn: 'সময়মতো গামবোরো টিকা দিন, শেড উষ্ণ রাখুন, পরিষ্কার ইলেক্ট্রোলাইট পানি দিন এবং দ্রুত ভেটেরিনারি চিকিৎসকের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Electrolytes + Renal Flusher (Oral Rehydration)', doseMgKg: '1-2 gm / 1 L D.W', route: 'Drinking Water', duration: '5 days', withdrawal: '0 days' },
      { generic: 'Vitamin AD3E + Immuno-Booster', doseMgKg: '1 ml / 2 L D.W', route: 'Drinking Water', duration: '5-7 days', withdrawal: '0 days' },
    ],
    example_rx_en: 'Rx: Kidney flush + balanced oral electrolytes + stress prevention; NO nephrotoxic drugs during active IBD nephrosis.',
    example_rx_bn: 'Rx: কিডনি ফ্লাশ + ইলেক্ট্রোলাইট ও ভিটামিন সাপোর্ট; কিডনির ক্ষত অবস্থায় সালফা জাতীয় ওষুধ পরিহার করুন।',
    gallery_images: [
      {
        diseaseId: 'b2000001-0001-4000-8000-000000000002',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'Gumboro (IBD) — Thigh Hemorrhage & Bursal Edema',
          subtitle: 'Hallmark 3-5 week necropsy lesions',
          bg: '#fff7ed',
          accent: '#c2410c',
          callouts: ['Edematous or hemorrhagic swollen Bursa of Fabricius', 'Linear paintbrush hemorrhages on pectoral/thigh muscle', 'Pale mottled kidneys distended with white urates'],
        }),
        caption_en: 'Characteristic thigh muscle ecchymoses, gelatinous bursa, and renal urates.',
        caption_bn: 'গামবোরো পোস্ট-মর্টেম: উরুর মাংসে রক্তক্ষরণ এবং ফোলা ও রক্তাক্ত বার্সা।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
    ],
  },
  {
    id: 'b2000001-0001-4000-8000-000000000003',
    slug: 'avian_influenza',
    category: 'Viral',
    title_en: 'Avian Influenza (HPAI / Bird Flu)',
    title_bn: 'এভিয়ান ইনফ্লুয়েঞ্জা (বার্ড ফ্লু)',
    overview_en: 'Zoonotic Orthomyxovirus emergency causing explosive peracute flock mortality and rapid multisystem hemorrhagic collapse; strictly reportable to DLS authorities.',
    overview_bn: 'মানুষে সংক্রমণযোগ্য (জুনোটিক) অতি মারাত্মক ভাইরাস রোগ যা হঠাৎ ব্যাপক মৃত্যু ঘটায়; অবিলম্বে সরকারি প্রাণিসম্পদ দপ্তরে জানানো বাধ্যতামূলক।',
    pathogenesis_en: 'Highly Pathogenic strains replicate systemically across vascular endothelium, myocardium, and CNS, triggering fatal multiorgan hemorrhage and disseminated intravascular coagulation.',
    pathogenesis_bn: 'উচ্চ রোগসৃষ্টিকারী স্ট্রেইন রক্তনালী, হৃৎপিণ্ড ও মস্তিষ্কে দ্রুত বংশবৃদ্ধি করে বহু-অঙ্গ বিকল করে।',
    clinical_signs_en: 'Explosive overnight deaths without premonitory signs, cyanotic purple/blue combs & wattles, facial edema, blood-tinged oral/nasal fluid, and severe lethargy.',
    clinical_signs_bn: 'পূর্বলক্ষণ ছাড়াই ব্যাপক আকস্মিক মৃত্যু, ঝুঁটি ও লতি নীলচে-বেগুনি হয়ে যাওয়া, মুখ ফোলা ও নাক-মুখ দিয়ে রক্তাভ স্রাব।',
    pm_lesions_en: 'Cyanotic comb, subcutaneous edema of head/neck, hemorrhagic petechiae on proventriculus, pancreatic necrosis, and shank ecchymoses.',
    pm_lesions_bn: 'মাথা ও গলায় তরল জমা, প্রোভেন্ট্রিকুলাস ও অগ্ন্যাশয়ে রক্তক্ষরণ এবং পায়ের আঁইশে লালচে দাগ।',
    farmer_guidelines_en: 'ZOONOTIC ALERT: Wear N95 mask & gloves before handling sick birds. Do NOT transport birds or eggs off-farm, do NOT perform open necropsy unprotected, and immediately notify your Upazila Livestock Office (ULO) & Registered Vet.',
    farmer_guidelines_bn: 'জুনোটিক সতর্কতা: মাস্ক ও গ্লাভস ছাড়া অসুস্থ মুরগি ধরবেন না। খামার থেকে মুরগি বা ডিম বাইরে নেবেন না এবং অবিলম্বে উপজেলা প্রাণিসম্পদ দপ্তর (ULO)-তে রিপোর্ট করুন।',
    clinical_protocol_json: [
      { generic: 'Statutory Quarantine & DLS Containment (No Treatment)', doseMgKg: 'Mandatory culling / biosecurity containment under DLS', route: 'Regulatory Protocol', duration: 'Immediate', withdrawal: 'Do not enter food chain' },
    ],
    example_rx_en: 'NOT FOR TREATMENT: Report immediately to Upazila Livestock Officer (ULO) & isolate personnel with PPE.',
    example_rx_bn: 'চিকিৎসা নিষিদ্ধ: তাৎক্ষণিকভাবে ULO অফিসে রিপোর্ট করুন ও সম্পূর্ণ জৈব-নিরাপত্তা লকডাউন বজায় রাখুন।',
    gallery_images: [
      {
        diseaseId: 'b2000001-0001-4000-8000-000000000003',
        type: 'clinical',
        url: makeAtlasPlateDataUri({
          badge: 'ZOONOTIC ALERT',
          title: 'HPAI — Cyanotic Comb & Hock Petechiae',
          subtitle: 'High-consequence notifiable emergency visual markers',
          bg: '#fef2f2',
          accent: '#991b1b',
          callouts: ['Deep purplish-blue cyanotic swollen comb/wattles', 'Subcutaneous shank & hock vascular petechiae', 'Acute explosive flock mortality (>50% in 48h)'],
        }),
        caption_en: 'Cyanosis of comb/wattles and shank hemorrhages warrant immediate ULO reporting.',
        caption_bn: 'বার্ড ফ্লু সতর্কতা: নীলচে ঝুঁটি ও পায়ের নলায় লালচে রক্তবিন্দু দেখলে দ্রুত ULO-কে জানান।',
        contributor_name: 'One-Health Surveillance Registry',
      },
    ],
  },
  {
    id: 'b2000001-0001-4000-8000-000000000004',
    slug: 'fowlpox',
    category: 'Viral',
    title_en: 'Fowlpox (Avian Pox)',
    title_bn: 'ফাউলপক্স (মুরগির বসন্ত)',
    overview_en: 'Slow-spreading Avipoxvirus transmitted heavily by biting mosquitoes in humid weather, presenting in dry (skin) or wet (diphtheritic throat) forms.',
    overview_bn: 'মশা ও ক্ষতস্থানের মাধ্যমে ছড়ানো ভাইরাসজনিত রোগ, যা চামড়ায় গুটি (শুকনো পক্স) বা গলার ভেতরে হলুদ আস্তরণ (ভেজা পক্স) সৃষ্টি করে।',
    pathogenesis_en: 'Virus infects epidermal or oral-tracheal mucosal epithelium via mosquito bites or abrasions, inducing characteristic proliferative Bollinger body inclusions.',
    pathogenesis_bn: 'মশার কামড়ে ত্বকে ও শ্বাস-খাদ্যনালীর মিউকোসায় প্রবেশ করে গুটি ও ঘা তৈরি করে।',
    clinical_signs_en: 'Wart-like dark scabs on comb, wattles, and eyelids; yellow cheesy plaques lining mouth and larynx (wet pox) causing suffocation and feed refusal.',
    clinical_signs_bn: 'ঝুঁটি, লতি ও চোখের পাতায় আঁচিলের মতো কালো খোসা; ভেজা পক্সে মুখ ও গলার ভেতরে হলুদ ঘা ও শ্বাসকষ্ট।',
    pm_lesions_en: 'Firm proliferative cutaneous nodules; firmly adherent diphtheritic yellow pseudomembranes over oral, esophageal, and laryngeal mucosa.',
    pm_lesions_bn: 'মুখগহ্বর ও ল্যারিংসে লেগে থাকা হলুদ সিউডোমেমব্রেন এবং ত্বকের কর্কশ নডিউল।',
    farmer_guidelines_en: 'Control mosquitoes around poultry sheds cleanly (netting/clearing stagnant water), vaccinate growing pullets via wing-web stab, keep feed dust-free, and consult a veterinarian.',
    farmer_guidelines_bn: 'শেডের আশেপাশে মশা নিয়ন্ত্রণ করুন ও মশারি/নেট ব্যবহার করুন, নিয়ম অনুযায়ী ডানায় পক্স টিকা দিন এবং অসুস্থ পাখির জন্য ভেটের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Vitamin AD3E + C (Mucosal Healing)', doseMgKg: '1 ml / 2 L D.W', route: 'Drinking Water', duration: '7 days', withdrawal: '0 days' },
      { generic: 'Supportive Symptomatic Care (Vet Evaluated)', doseMgKg: 'Gentle povidone-iodine oral care for diphtheritic cases', route: 'Topical / Supportive', duration: '5 days', withdrawal: '0 days' },
    ],
    example_rx_en: 'Rx: Mosquito vector barrier + Vitamin AD3E D.W x 7 days; emergency wing-web vaccination in unaffected adjoining sheds.',
    example_rx_bn: 'Rx: মশা নিয়ন্ত্রণ + ভিটামিন AD3E সাপোর্ট; আক্রান্ত না হওয়া পাশের শেডে জরুরি পক্স টিকা।',
    gallery_images: [
      {
        diseaseId: 'b2000001-0001-4000-8000-000000000004',
        type: 'clinical',
        url: makeAtlasPlateDataUri({
          badge: 'CLINICAL SIGN',
          title: 'Fowlpox — Cutaneous Scabs & Oral Plaques',
          subtitle: 'Dry vs Wet (Diphtheritic) poultry pox visual guide',
          bg: '#f8fafc',
          accent: '#334155',
          callouts: ['Raised brown-black proliferative nodules on comb/wattles', 'Eyelid scabs causing mechanical blindness', 'Firm yellow oral/pharyngeal plaques in wet form'],
        }),
        caption_en: 'Typical dry nodular comb scabs and diphtheritic oral mucosa plaques.',
        caption_bn: 'ফাউলপক্স: ঝুঁটিতে কালো গুটি এবং মুখগহ্বরে হলুদ প্লেক।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
    ],
  },

  // 3. PARASITIC & PROTOZOAL
  {
    id: 'c3000001-0001-4000-8000-000000000001',
    slug: 'coccidiosis',
    category: 'Parasitic',
    title_en: 'Poultry Coccidiosis (Eimeria tenella / acervulina)',
    title_bn: 'পোল্ট্রি কক্সিডিওসিস (রক্ত আমাশয়)',
    overview_en: 'Protozoal intestinal disease caused by host-specific Eimeria species thriving in damp, warm litter, causing bloody droppings and severe poor FCR.',
    overview_bn: 'ভেজা লিটারে বেড়ে ওঠা আইমেরিয়া প্রোটোজোয়া দ্বারা সৃষ্ট অন্ত্রের রোগ, যা রক্ত মিশ্রিত পায়খানা ও ওজন হ্রাস ঘটায়।',
    pathogenesis_en: 'Ingestion of sporulated oocysts triggers massive intracellular merozoite schizogony inside intestinal/cecal epithelial cells, sloughing gut lining and causing hemorrhage.',
    pathogenesis_bn: 'স্পোরুলেটেড উসিস্ট অন্ত্রের কোষ ধ্বংস করে সিকামে ও অন্ত্রে মারাত্মক রক্তপাত সৃষ্টি করে।',
    clinical_signs_en: 'Fresh blood or dark reddish mucus in droppings, huddling with ruffled feathers, pale comb/wattles, watery diarrhea, and poor body weight.',
    clinical_signs_bn: 'পায়খানার সাথে তাজা বা কালচে রক্ত, পালক ফুলিয়ে জড়ো হওয়া, ঝুঁটি ফ্যাকাশে হওয়া ও ওজন কমে যাওয়া।',
    pm_lesions_en: 'Ballooned dark blood-filled ceca (E. tenella), petechiae & white ladder-like plaques in duodenal mucosa (E. acervulina), thickened hemorrhagic jejunum (E. necatrix).',
    pm_lesions_bn: 'রক্তে ফুলে থাকা সিকাম (বেলুনের মতো), ডিওডেনামে সাদা মইয়ের মতো দাগ ও ক্ষুদ্রান্ত্রে রক্তক্ষরণ।',
    farmer_guidelines_en: 'Fix leaking nipple/bell drinkers immediately! Keep litter dry and loose (turn regularly), avoid overcrowded stocking, clean caked litter pockets, and seek a vet Rx immediately on spotting bloody droppings.',
    farmer_guidelines_bn: 'পানির লাইনের লিক অবিলম্বে বন্ধ করুন, লিটার সবসময় শুষ্ক রাখুন, জমাট বাঁধা ভেজা লিটার সরিয়ে ফেলুন এবং রক্ত পায়খানা দেখামাত্র ভেটের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Toltrazuril 2.5%', doseMgKg: '7 mg/kg B.W (1 ml / 1 L D.W)', route: 'Drinking Water', duration: '2 consecutive days', withdrawal: '16 days (Meat) · Not for laying hens' },
      { generic: 'Amprolium HCl', doseMgKg: '20-25 mg/kg B.W (1 gm / 1-2 L D.W)', route: 'Drinking Water', duration: '5-7 days', withdrawal: '3 days (Meat) · Check layer status' },
      { generic: 'Vitamin K3 + B-Complex Support', doseMgKg: 'Follow recovery pack label', route: 'Drinking Water', duration: '3-5 days post-Rx', withdrawal: '0 days' },
    ],
    example_rx_en: 'Rx (Acute Cecal Coccidiosis): Toltrazuril 2.5% (1 ml/L D.W x 48h) followed by Vitamin K + Probiotic gut recovery; avoid high-dose Thiamine during Amprolium course.',
    example_rx_bn: 'Rx: টলট্রাজুরিল ২.৫% (১ মি.লি./লিটার ৪৮ ঘণ্টা) + ভিটামিন-কে ও প্রোবায়োটিক; অ্যাম্প্রোলিয়াম চলাকালীন উচ্চ ভিটামিন-বি১ দেবেন না।',
    gallery_images: [
      {
        diseaseId: 'c3000001-0001-4000-8000-000000000001',
        type: 'clinical',
        url: makeAtlasPlateDataUri({
          badge: 'CLINICAL SIGN',
          title: 'Coccidiosis — Bloody Droppings & Pale Comb',
          subtitle: 'Hemorrhagic enteritis field presentation in 3-5 wk flocks',
          bg: '#fef2f2',
          accent: '#dc2626',
          callouts: ['Frank red bloody droppings on litter surface', 'Severe comb & mucous membrane anemia', 'Chilled, hunched posture around feeders'],
        }),
        caption_en: 'Fresh hemorrhagic cecal droppings on wet litter.',
        caption_bn: 'ভেজা লিটারে কক্সিডিওসিস আক্রান্ত পাখির তাজা রক্ত মিশ্রিত পায়খানা।',
        contributor_name: 'PoultryMedix Clinical Archive',
      },
      {
        diseaseId: 'c3000001-0001-4000-8000-000000000001',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'E. tenella — Distended Blood-Filled Ceca',
          subtitle: 'Pathognomonic cecal ballooning and core formation',
          bg: '#fff1f2',
          accent: '#9f1239',
          callouts: ['Paired ceca markedly distended like dark sausages', 'Lumens packed with fresh clotted blood / caseous cores', 'Pinpoint serosal petechiae visible from outside'],
        }),
        caption_en: 'Paired ceca ballooned with frank blood clots in Eimeria tenella.',
        caption_bn: 'পোস্ট-মর্টেম: আইমেরিয়া টেনেলা সংক্রমণে রক্তে ফুলে থাকা সিকাম।',
        contributor_name: 'Dr. Md Nafizur Rahman (BVC-REG-11842)',
      },
    ],
  },
  {
    id: 'c3000001-0001-4000-8000-000000000002',
    slug: 'helminthiasis',
    category: 'Parasitic',
    title_en: 'Avian Helminthiasis (Ascaridia & Tapeworms)',
    title_bn: 'পোল্ট্রির কৃমি রোগ (গোলকৃমি ও ফিতাকৃমি)',
    overview_en: 'Internal intestinal roundworm (Ascaridia galli) and tapeworm (Raillietina) infestations common in free-range, Sonali, native, and deep-litter layer flocks.',
    overview_bn: 'মুক্ত বা ডিপ-লিটারের সোনালী, দেশি ও লেয়ার মুরগির অন্ত্রে গোলকৃমি ও ফিতাকৃমির সংক্রমণ।',
    pathogenesis_en: 'Worms compete for luminal nutrients, block intestinal lumen, erode villi causing enteritis, and predispose birds to secondary necrotic enteritis.',
    pathogenesis_bn: 'অন্ত্রের পুষ্টি শোষণ করে নেয়, মিউকোসা ক্ষত করে এবং অন্ত্রনালী বন্ধ করে দিতে পারে।',
    clinical_signs_en: 'Visible white cylindrical roundworms or flat segmented tapeworms in feces, weight stagnation despite normal feed intake, diarrhea, and pale shanks.',
    clinical_signs_bn: 'বিষ্ঠায় সাদা গোল বা ফিতা কৃমি দেখা যাওয়া, স্বাভাবিক খাবার খেয়েও ওজন না বাড়া এবং রক্তস্বল্পতা।',
    pm_lesions_en: 'Numerous long white adult nematodes occluding small intestinal lumen or segmented tapeworms anchored via scolices with mucosal nodules.',
    pm_lesions_bn: 'ক্ষুদ্রান্ত্রের ভেতর অসংখ্য লম্বা সাদা কৃমি বা প্রাচীরে লেগে থাকা ফিতাকৃমি ও ক্ষত।',
    farmer_guidelines_en: 'Keep free-range soil rotated, control beetles/snails/flies (tapeworm intermediate hosts), clean litter thoroughly between batches, and request vet-scheduled deworming.',
    farmer_guidelines_bn: 'খামারের মাটি/লিটার পরিষ্কার রাখুন, বিটল ও মাছি নিয়ন্ত্রণ করুন (ফিতাকৃমির বাহক) এবং ভেটের নির্দেশমতো নিয়মিত কৃমিনাশক দিন।',
    clinical_protocol_json: [
      { generic: 'Vet-Prescribed Anthelmintic (Piperazine / Levamisole / Albendazole)', doseMgKg: 'Per B.W veterinary label schedule', route: 'Drinking Water / Feed Mix', duration: 'Single dose, repeat 14d', withdrawal: 'Check egg/meat label (3-7d)' },
    ],
    example_rx_en: 'Rx: Scheduled layer/grower anthelmintic per fecal egg exam + Vitamin B-complex & litter change post-deworming.',
    example_rx_bn: 'Rx: মল পরীক্ষার ওপর ভিত্তি করে নির্দিষ্ট কৃমিনাশক + পরবর্তীতে লিটার পরিবর্তন ও ভিটামিন সাপোর্ট।',
    gallery_images: [
      {
        diseaseId: 'c3000001-0001-4000-8000-000000000002',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'Helminthiasis — Intestinal Lumen Obstruction',
          subtitle: 'Adult Ascaridia galli & Raillietina gut pathology',
          bg: '#f8fafc',
          accent: '#0f766e',
          callouts: ['Masses of white roundworms (5-10 cm) blocking lumen', 'Catarrhal enteritis & mucosal thickening', 'Small granulomatous nodules at tapeworm attachment'],
        }),
        caption_en: 'Adult roundworm mass within small intestine on necropsy.',
        caption_bn: 'অন্ত্রে গোলকৃমির জট ও মিউকোসাল ক্ষত।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
    ],
  },

  // 4. FUNGAL & MYCOTOXINS
  {
    id: 'd4000001-0001-4000-8000-000000000001',
    slug: 'aspergillosis',
    category: 'Fungal',
    title_en: 'Aspergillosis (Brooder Pneumonia)',
    title_bn: 'অ্যাসপারগিলোসিস (ব্রুডার নিউমোনিয়া)',
    overview_en: 'Acute respiratory mycosis in day-old to 2-week chicks caused by inhaling Aspergillus fumigatus spores from moldy rice husk litter or contaminated hatchers.',
    overview_bn: 'ছত্রাকযুক্ত ভেজা তুষ/লিটার বা হ্যাচারি থেকে অ্যাসপারগিলাস স্পোর শ্বাসে ঢুকে বাচ্চা মুরগিতে সৃষ্ট ফুসফুসের মারাত্মক রোগ।',
    pathogenesis_en: 'Fungal conidia lodge deep in pulmonary alveoli and air sacs, germinating into invasive hyphae encased by firm granulomatous nodules.',
    pathogenesis_bn: 'ছত্রাকের স্পোর ফুসফুস ও এয়ার স্যাকে গিয়ে হলুদ-সবুজ শক্ত গুটি (গ্রানুলোমা) তৈরি করে।',
    clinical_signs_en: 'Silent gasping ("duck-bill panting") WITHOUT rattling nasal exudate, stretched neck, stunted chicks, closed eyes, and neurological wobbling if brain affected.',
    clinical_signs_bn: 'নাক দিয়ে স্রাব বা ঘড়ঘড় শব্দ ছাড়াই গলা বাড়িয়ে নিঃশব্দে হাঁপানো, বাড়ন্ত কমে যাওয়া এবং ব্রুডিংয়ে মৃত্যু।',
    pm_lesions_en: 'Discrete firm yellow-white pinhead to pea-sized caseous granulomatous nodules scattered throughout lung parenchyma and air sac linings; moldy plaques.',
    pm_lesions_bn: 'ফুসফুস ও এয়ার স্যাকে শক্ত হলুদ-সাদা দানা/গুটি (গ্রানুলোমা) ছড়িয়ে থাকা।',
    farmer_guidelines_en: 'NEVER use damp, caked, or foul-smelling rice husk litter! Sun-dry or discard moldy bedding immediately, store feed off damp concrete floors on wooden pallets, and contact a vet.',
    farmer_guidelines_bn: 'ভেজা বা গন্ধযুক্ত তুষ/লিটার একদমই ব্যবহার করবেন না! সন্দেহ হলে অবিলম্বে লিটার বদলে শুকনো লিটার দিন, কাঠের মাচার উপর খাদ্য রাখুন এবং ভেটের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Menthol + Eucalyptus + Bromhexine', doseMgKg: '1 ml / 2-4 L D.W (Airway Soothing)', route: 'Drinking Water', duration: '5 days', withdrawal: '0 days' },
      { generic: 'Toxin Binder + Copper Sulfate Safe Protocol', doseMgKg: 'Per vet supervision & bedding replacement', route: 'Management + D.W', duration: 'Immediate', withdrawal: '0 days' },
    ],
    example_rx_en: 'Rx: Immediate wet litter removal + Copper-safe water sanitization + airway soothing support; DO NOT treat primary fungal pneumonia with antibiotics.',
    example_rx_bn: 'Rx: তাৎক্ষণিক ভেজা লিটার অপসারণ + বায়ু চলাচল ও সাপোর্টিভ চিকিৎসা; ছত্রাকজনিত রোগে অহেতুক অ্যান্টিবায়োটিক দেবেন না।',
    gallery_images: [
      {
        diseaseId: 'd4000001-0001-4000-8000-000000000001',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'Aspergillosis — Pulmonary Miliary Nodules',
          subtitle: 'Yellow-grey fungal granulomas across chick lungs & air sacs',
          bg: '#f0fdfa',
          accent: '#0f766e',
          callouts: ['Firm yellow-white caseous spheres in lung tissue', 'Fuzzy greenish-grey mold plaques in thoracic air sacs', 'Normal clean trachea without bloody mucus'],
        }),
        caption_en: 'Caseous yellow-white pulmonary nodules typical of Brooder Pneumonia.',
        caption_bn: 'ব্রুডার নিউমোনিয়া: ফুসফুসে অসংখ্য হলুদ-সাদা ছত্রাকের গুটি।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
    ],
  },
  {
    id: 'd4000001-0001-4000-8000-000000000002',
    slug: 'mycotoxicosis',
    category: 'Fungal',
    title_en: 'Mycotoxicosis (Aflatoxicosis & Ochratoxicosis)',
    title_bn: 'মাইকোটক্সিকোসিস (খাদ্যে বিষক্রিয়া)',
    overview_en: 'Metabolic poisoning caused by fungal toxins (Aflatoxin, Ochratoxin, T-2) contaminating improperly stored maize/feed in monsoon humidity, damaging liver & kidneys.',
    overview_bn: 'বর্ষায় আর্দ্র পরিবেশে নষ্ট হওয়া ভুট্টা বা ফিডের ছত্রাক-বিষ (অ্যাফ্লাটক্সিন/ওক্রাটক্সিন) দ্বারা সৃষ্ট কলিজা ও কিডনির মারাত্মক ক্ষতি।',
    pathogenesis_en: 'Toxins inhibit hepatic protein synthesis & lipid transport, triggering fatty degeneration, mucosal bleeding, oral ulcers (T-2), and vaccine failure.',
    pathogenesis_bn: 'টক্সিন কলিজায় চর্বি জমায়, প্রোটিন তৈরি বন্ধ করে এবং টিকার কার্যকারিতা নষ্ট করে।',
    clinical_signs_en: 'Poor FCR, wet droppings with undigested feed particles, pale legs/combs, bruising under wing skin, oral necrotic sores (T-2), and uneven growth.',
    clinical_signs_bn: 'খাদ্য রূপান্তর হার (FCR) নষ্ট হওয়া, বিষ্ঠায় আধভাঙা দানাদার খাদ্য যাওয়া, পা ফ্যাকাশে হওয়া ও মুখের ভেতরে ক্ষত।',
    pm_lesions_en: 'Enlarged, yellow, friable fatty liver with swollen gallbladder; swollen pale kidneys; gizzard erosion & sloughed proventriculus lining.',
    pm_lesions_bn: 'বড়, হলুদ ও ভঙ্গুর চর্বিযুক্ত কলিজা; গিজার্ডের ভেতরের স্তরে কালো ক্ষত/ক্ষয় এবং কিডনি ফোলা।',
    farmer_guidelines_en: 'Discard clumped, hot, or musty feed immediately. Store feed bags on raised wooden pallets away from roof leaks/walls in cool dry room, and consult a vet.',
    farmer_guidelines_bn: 'দলা বাঁধা বা ছত্রাকের গন্ধযুক্ত ফিড দেবেন না। দেয়াল ও মেঝে থেকে দূরে কাঠের পাটাতনের ওপর শুকনো জায়গায় ফিড রাখুন এবং ভেটের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Toxin Binder (HSCAS + MOS Yeast Cell Wall)', doseMgKg: '1-2 ml/gm per L D.W or 1 kg/ton feed', route: 'Drinking Water / Feed Mix', duration: '7 days', withdrawal: '0 days' },
      { generic: 'Liver Tonic (Sorbitol + Choline + Herbal Hepatic)', doseMgKg: '1 ml / 2 L D.W', route: 'Drinking Water', duration: '5-7 days', withdrawal: '0 days' },
    ],
    example_rx_en: 'Rx: Switch suspect feed lot + Liquid Toxin Binder + Hepatic Toner (Liver Tonic) + Vitamin AD3E recovery.',
    example_rx_bn: 'Rx: সন্দেহজনক ফিড বদলান + লিকুইড টক্সিন বাইন্ডার + লিভার টনিক ও ভিটামিন AD3E।',
    gallery_images: [
      {
        diseaseId: 'd4000001-0001-4000-8000-000000000002',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'Aflatoxicosis — Pale Friable Fatty Liver',
          subtitle: 'Hepatic steatosis and gizzard erosion lesions',
          bg: '#fffbeb',
          accent: '#d97706',
          callouts: ['Markedly enlarged yellow-ochre friable liver', 'Distended emerald gallbladder from bile stasis', 'Erosive ulcers along koilin gizzard lining'],
        }),
        caption_en: 'Swollen ochre-yellow friable hepatomegaly and gizzard erosion.',
        caption_bn: 'মাইকোটক্সিকোসিস: হলুদাভ চর্বিযুক্ত ভঙ্গুর কলিজা ও গিজার্ডে ক্ষত।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
    ],
  },

  // 5. NUTRITIONAL & METABOLIC
  {
    id: 'e5000001-0001-4000-8000-000000000001',
    slug: 'ascites',
    category: 'Nutritional',
    title_en: 'Ascites Syndrome (Water Belly / Pulmonary Hypertension)',
    title_bn: 'অ্যাসাইটিস (পেটে পানি জমা রোগ)',
    overview_en: 'Non-infectious metabolic heart failure in fast-growing commercial broilers triggered by oxygen demand exceeding heart-lung capacity during cold stress or poor ventilation.',
    overview_bn: 'দ্রুত বর্ধনশীল ব্রয়লারে শীতল আবহাওয়া বা শেডে অক্সিজেন ঘাটতির কারণে হৃৎপিণ্ড বিকল হয়ে পেটে তরল জমার বিপাকীয় সমস্যা।',
    pathogenesis_en: 'Hypoxia/high metabolic rate causes pulmonary vasoconstriction -> pulmonary hypertension -> right ventricular dilation & failure -> venous hydrostatic portal transudate leaking into abdomen.',
    pathogenesis_bn: 'অক্সিজেন স্বল্পতায় ফুসফুসের রক্তচাপ বেড়ে হৃৎপিণ্ডের ডান প্রকোষ্ঠ প্রসারিত হয় এবং পেটে হলুদ তরল জমে।',
    clinical_signs_en: 'Swollen fluid-filled heavy abdomen ("ping-pong water belly"), bluish-cyanotic comb & skin around vent, panting while resting, reluctance to walk, and late-grower mortality.',
    clinical_signs_bn: 'পেট ভারী ও পানি জমে বেলুনের মতো ফোলা, ঝুঁটি নীলচে হওয়া, বসা অবস্থায় হাঁপানো ও ২-৩ সপ্তাহ পর মৃত্যু।',
    pm_lesions_en: 'Abdominal cavity distended with clear amber/straw-colored fluid (plus gelatinous fibrin clots), enlarged flabby dilated right heart ventricle, and shrunken cirrhotic-looking liver.',
    pm_lesions_bn: 'পেট খুললেই পরিষ্কার হলুদ তরল ও জেলির মতো জমাট বস্তু, প্রসারিত ডান হৃৎপ্রকোষ্ঠ এবং ঘন লিভার।',
    farmer_guidelines_en: 'Maintain fresh oxygen exchange without chilling day-old chicks, avoid excess cold brooding drops, offer 4-6 hours dark period / mash feed temporarily to slow oxygen demand, and check salt levels in water.',
    farmer_guidelines_bn: 'ব্রুডিংয়ে তাপমাত্রার পাশাপাশি পর্যাপ্ত বিশুদ্ধ বাতাস দিন, পানিতে অতিরিক্ত লবণ পরিহার করুন এবং পরামর্শের জন্য ভেটের সাথে যোগাযোগ করুন।',
    clinical_protocol_json: [
      { generic: 'Electrolytes (Low-Sodium Potassium Support) + Vit C', doseMgKg: '1 gm / 2 L D.W', route: 'Drinking Water', duration: '5 days', withdrawal: '0 days' },
      { generic: 'Liver Tonic + L-Carnitine Support', doseMgKg: '1 ml / 2 L D.W', route: 'Drinking Water', duration: '5 days', withdrawal: '0 days' },
    ],
    example_rx_en: 'Rx (Metabolic Control): Improve minimum ventilation airflow + darkness schedule + Liver Tonic / Vit E-Se; avoid unnecessary antibiotics.',
    example_rx_bn: 'Rx: শেডের ভেন্টিলেশন উন্নতি + আলো-আঁধার নিয়ন্ত্রণ + লিভার টনিক ও ভিটামিন ই-সেলেনিয়াম।',
    gallery_images: [
      {
        diseaseId: 'e5000001-0001-4000-8000-000000000001',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'Ascites — Straw Peritoneal Fluid & Right Ventricle',
          subtitle: 'Broiler metabolic pulmonary hypertension hallmarks',
          bg: '#eff6ff',
          accent: '#1d4ed8',
          callouts: ['150-300 ml clear amber fluid & fibrin clots in abdomen', 'Severe right ventricular hypertrophy & dilation', 'Hydropericardium & congested firm liver'],
        }),
        caption_en: 'Amber-colored ascitic fluid and dilated right heart ventricle on necropsy.',
        caption_bn: 'অ্যাসাইটিস: পেটে হলুদ তরল জমা ও ফোলা হৃৎপিণ্ড।',
        contributor_name: 'PoultryMedix Veterinary Atlas',
      },
    ],
  },
  {
    id: 'e5000001-0001-4000-8000-000000000002',
    slug: 'rickets_clf',
    category: 'Nutritional',
    title_en: 'Rickets & Cage Layer Fatigue (Ca / P / Vitamin D3)',
    title_bn: 'রিকেটস ও কেজ লেয়ার ফ্যাটিগ (ক্যালসিয়াম-ভিটামিন D3 ঘাটতি)',
    overview_en: 'Metabolic bone mineralization disorders caused by calcium, phosphorus, or Vitamin D3 imbalance in starter chicks (Rickets) or peak-production layers (Osteomalacia/CLF).',
    overview_bn: 'ক্যালসিয়াম, ফসফরাস বা ভিটামিন ডি৩-এর ঘাটতিতে বাচ্চার হাড় নরম হয়ে যাওয়া (রিকেটস) বা ডিমপাড়া মুরগির প্যারালাইসিস (কেজ লেয়ার ফ্যাটিগ)।',
    pathogenesis_en: 'Insufficient absorbed calcium or Ca:P imbalance forces parathyroid hormone to demineralize medullary & cortical bone to maintain blood Ca and eggshell formation.',
    pathogenesis_bn: 'খাদ্যে ক্যালসিয়াম বা ভিটামিন D3 কম থাকলে ডিমের খোসা তৈরির জন্য হাড় থেকে ক্যালসিয়াম ক্ষয় হয়ে মুরগি পঙ্গু হয়ে যায়।',
    clinical_signs_en: 'Soft rubbery beaks & legs in chicks sitting on hocks; high-laying hens suddenly paralyzed inside cages, thin-shelled or soft eggs, yet alert when removed to floor.',
    clinical_signs_bn: 'বাচ্চার ঠোঁট ও পায়ের হাড় নরম হয়ে বেঁকে যাওয়া; লেয়ার খাঁচায় বসে পড়া ও পাতলা খোসার ডিম।',
    pm_lesions_en: 'Pliable ribs bending easily with beaded costochondral junctions ("rachitic rosary"), flexible femur/tibia snapping cleanly like rubber, depleted medullary bone.',
    pm_lesions_bn: 'পাঁজরের হাড়ের জয়েন্টে পুঁতির দানার মতো ফোলা (রিকেটস রোজারি) এবং নরম বাঁকা হাড়।',
    farmer_guidelines_en: 'Move paralyzed layer hens to soft littered floor pens with feed/water nearby, check premix expiry & limestone particle size, balance grower-to-layer diet transition, and consult a vet.',
    farmer_guidelines_bn: 'বসে পড়া লেয়ার মুরগিকে খাঁচা থেকে মেঝেতে নরম লিটারে নামিয়ে পানি ও খাবার কাছে দিন, ফিডে ক্যালসিয়াম ও ভিটামিন ডি৩-এর মান যাচাই করুন এবং ভেটের পরামর্শ নিন।',
    clinical_protocol_json: [
      { generic: 'Ionic Calcium + Phosphorus + Vitamin D3', doseMgKg: '1-2 ml / 1 L D.W', route: 'Drinking Water', duration: '5-7 days', withdrawal: '0 days' },
      { generic: 'Vitamin AD3E', doseMgKg: '1 ml / 2 L D.W', route: 'Drinking Water', duration: '5 days', withdrawal: '0 days' },
    ],
    example_rx_en: 'Rx: Ionic Calcium + Vit D3 soluble supplement x 5-7 days + inspect limestone grit sizing (2-4 mm) in layer ration.',
    example_rx_bn: 'Rx: আয়নিক ক্যালসিয়াম + ভিটামিন D3 ৫-৭ দিন ও খাবারের ক্যালসিয়াম-ফসফরাস অনুপাত (২:১ বা লেয়ারে ৪% Ca) সমন্বয়।',
    gallery_images: [
      {
        diseaseId: 'e5000001-0001-4000-8000-000000000002',
        type: 'pm',
        url: makeAtlasPlateDataUri({
          badge: 'POST-MORTEM',
          title: 'Rickets / Osteomalacia — Beaded Ribs & Soft Beak',
          subtitle: 'Calcium, Phosphorus & Cholecalciferol deficiency profile',
          bg: '#f8fafc',
          accent: '#475569',
          callouts: ['Enlarged beaded costochondral rib junctions', 'Rubbery pliable tibia & beak bending without snap', 'Enlarged pale parathyroid glands'],
        }),
        caption_en: 'Beaded costochondral junctions (rachitic rosary) and flexible tibia.',
        caption_bn: 'রিকেটস: পাঁজরের হাড়ে পুঁতির মতো স্ফীতি ও নরম ঠোঁট।',
        contributor_name: 'PoultryMedix Clinical Archive',
      },
    ],
  },
]

export function isClinicalHandbookUnlocked(role = 'FARMER') {
  const dbRole = toDbUserRole(role)
  return dbRole === 'vet_student' || dbRole === 'intern_vet' || dbRole === 'reg_vet'
}

export function getVisibleSectionsForRole(role = 'FARMER') {
  if (!isClinicalHandbookUnlocked(role)) {
    return ['overview', 'clinical_signs', 'biosecurity']
  }
  return ['overview', 'clinical_signs', 'gallery', 'treatment']
}

export function filterGalleryImagesForChapter(chapter, role = 'FARMER') {
  const images = Array.isArray(chapter?.gallery_images) ? chapter.gallery_images : []
  const clinicalUnlocked = isClinicalHandbookUnlocked(role)
  return images.filter((img) => {
    if (!img || typeof img !== 'object' || !img.url) return false
    if (img.diseaseId && img.diseaseId !== chapter.id) return false
    if (!clinicalUnlocked && img.type === 'pm') return false
    return true
  })
}

export function sanitizeHandbookChapterForRole(chapter, role = 'FARMER') {
  if (!chapter || typeof chapter !== 'object') return null
  const clinicalUnlocked = isClinicalHandbookUnlocked(role)
  const gallery = filterGalleryImagesForChapter(chapter, role)

  if (!clinicalUnlocked) {
    // Strictly strip antimicrobial drugs, dosages, Rx examples, and PM necropsy text for Farmer role
    return {
      ...chapter,
      pathogenesis_en: '',
      pathogenesis_bn: '',
      pm_lesions_en: '',
      pm_lesions_bn: '',
      clinical_protocol_json: [],
      example_rx_en: '',
      example_rx_bn: '',
      gallery_images: gallery,
      clinicalUnlocked: false,
    }
  }

  return {
    ...chapter,
    gallery_images: gallery,
    clinicalUnlocked: true,
  }
}

export function filterHandbookChapters(chapters = BASELINE_DISEASE_CHAPTERS, query = '', role = 'FARMER') {
  const q = String(query || '').trim().toLowerCase()
  const clinicalUnlocked = isClinicalHandbookUnlocked(role)

  return (Array.isArray(chapters) ? chapters : [])
    .filter((ch) => {
      if (!q) return true
      const publicFields = [
        ch.title_en,
        ch.title_bn,
        ch.category,
        ch.overview_en,
        ch.overview_bn,
        ch.clinical_signs_en,
        ch.clinical_signs_bn,
        ch.farmer_guidelines_en,
        ch.farmer_guidelines_bn,
      ]
      const protectedFields = clinicalUnlocked
        ? [
            ch.pm_lesions_en,
            ch.pm_lesions_bn,
            ch.pathogenesis_en,
            ch.pathogenesis_bn,
            ...(Array.isArray(ch.clinical_protocol_json)
              ? ch.clinical_protocol_json.map((p) => `${p.generic || ''} ${p.route || ''}`)
              : []),
          ]
        : []

      return [...publicFields, ...protectedFields]
        .filter(Boolean)
        .some((txt) => String(txt).toLowerCase().includes(q))
    })
    .map((ch) => sanitizeHandbookChapterForRole(ch, role))
}

export async function fetchDiseaseChaptersWithFallback(supabaseClient) {
  if (!supabaseClient) return BASELINE_DISEASE_CHAPTERS
  try {
    const { data, error } = await supabaseClient
      .from('disease_chapters')
      .select('*')
      .order('created_at', { ascending: true })

    if (error || !Array.isArray(data) || data.length === 0) {
      return BASELINE_DISEASE_CHAPTERS
    }

    const baseByTitle = new Map(BASELINE_DISEASE_CHAPTERS.map((b) => [b.title_en.toLowerCase(), b]))
    const merged = data.map((row) => {
      const base = baseByTitle.get(String(row.title_en || '').toLowerCase())
      return {
        ...(base || {}),
        ...row,
        clinical_protocol_json:
          Array.isArray(row.clinical_protocol_json) && row.clinical_protocol_json.length > 0
            ? row.clinical_protocol_json
            : base?.clinical_protocol_json || [],
        gallery_images:
          Array.isArray(row.gallery_images) && row.gallery_images.length > 0
            ? row.gallery_images.map((g) => ({ ...g, diseaseId: g.diseaseId || row.id }))
            : base?.gallery_images || [],
      }
    })

    const dbTitles = new Set(merged.map((m) => String(m.title_en || '').toLowerCase()))
    const remainingBaseline = BASELINE_DISEASE_CHAPTERS.filter(
      (b) => !dbTitles.has(b.title_en.toLowerCase())
    )
    return [...merged, ...remainingBaseline]
  } catch {
    return BASELINE_DISEASE_CHAPTERS
  }
}
