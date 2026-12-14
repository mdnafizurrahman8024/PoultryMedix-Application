"""Builds the Phase 1 knowledge-base seed from the two Bangladesh source files.

Outputs (all generated from the same in-memory model, so they always agree):
  1. supabase/migrations/202612140002_phase1_seed_bd_medicines.sql  (idempotent upserts)
  2. src/data/knowledgeBaseSnapshot.json                            (web offline snapshot)
  3. <flutter repo>/assets/data/kb_snapshot.json                     (Flutter offline snapshot)

Usage:
  python scripts/build_phase1_seed.py --docx <Bangladesh_Valid_Poultry_Medicine_List.docx>
      --xlsx <Poultry_Antibiotics_BD_Standard_Corrected.xlsx> [--flutter <flutter repo root>]

Rules applied:
  * Colistin, nitrofurans and chloramphenicol are BANNED (DGDA). The BD standard sheet still lists
    legacy colistin withdrawal days; those are stored as status 'banned' with the raw text kept.
  * Seeded withdrawal rows are active baseline records (jurisdiction 'BD-DGDA/DLS') with
    verified_by / verified_at empty and review_due set, ready for veterinary sign-off.
  * Free-text paragraphs in the docx (premix coccidiostats, herbal products) are seeded as
    'pending_review'. Nothing is invented: unknown values stay NULL.
Requires: python-docx, openpyxl.
"""
from __future__ import annotations

import argparse
import json
import re
import uuid
from pathlib import Path

import docx
import openpyxl

ROOT = Path(__file__).resolve().parents[1]
NAMESPACE = uuid.UUID('6f1c4e0a-2b7d-4c55-9a0e-5d0c1f3b7a21')
JURISDICTION = 'BD-DGDA/DLS'
REVIEW_DUE = '2027-06-30'
GENERATED_ON = '2026-12-14'


def uid(kind: str, key: str) -> str:
    return str(uuid.uuid5(NAMESPACE, f'{kind}:{key}'))


# ------------------------------------------------------------------------------------------------
# Curated reference data (explicit and auditable)
# ------------------------------------------------------------------------------------------------
SOURCES = {
    'BD-MEDLIST-2026': dict(title='Bangladesh Valid Poultry Medicine Master Database (PoultryMedix)', publisher='PoultryMedix curation of DGDA-registered products', source_type='product_catalogue', notes='Category-wise poultry-only medicines: generic, trade name, company, pack size, approximate MRP (BDT) and standard dose. Colistin-free.'),
    'BD-ABX-STANDARD': dict(title='Poultry Antibiotics Reference (Bangladesh Standard: DIMS Vet / MedEx)', publisher='DIMS Vet / MedEx (compiled)', source_type='field_reference', notes='Water dose, meat and egg withdrawal periods for local veterinary field practice.'),
    'DGDA-BAN-NOTICE': dict(title='Regulatory & Safety Compliance Notice (DGDA / BDNVF)', publisher='Directorate General of Drug Administration, Bangladesh (as cited in the BD medicine list)', source_type='regulatory_notice', notes='Colistin (all formulations), nitrofurans and chloramphenicol are excluded as per the DGDA Bangladesh ban.'),
}

# slug: (generic_name, drug_class, synonyms, is_antimicrobial, is_class_group)
ANTIMICROBIALS = {
    'amoxicillin': ('Amoxicillin', 'Beta-lactam (Penicillin)', ['amoxycillin', 'amoxicillin trihydrate'], True, False),
    'amoxicillin_clavulanate': ('Amoxicillin + Clavulanic acid', 'Beta-lactam + beta-lactamase inhibitor', ['co-amoxiclav', 'amoxicillin clavulanic acid'], True, False),
    'ampicillin': ('Ampicillin', 'Beta-lactam (Penicillin)', ['ampicillin trihydrate'], True, False),
    'oxytetracycline': ('Oxytetracycline', 'Tetracycline', ['oxytetracycline hcl', 'otc'], True, False),
    'doxycycline': ('Doxycycline', 'Tetracycline', ['doxycycline hyclate', 'doxycycline hcl'], True, False),
    'chlortetracycline': ('Chlortetracycline', 'Tetracycline', ['ctc', 'chlortetracycline hcl'], True, False),
    'tylosin': ('Tylosin', 'Macrolide', ['tylosin tartrate'], True, False),
    'erythromycin': ('Erythromycin', 'Macrolide', ['erythromycin thiocyanate'], True, False),
    'tylvalosin': ('Tylvalosin', 'Macrolide', ['tylvalosin tartrate'], True, False),
    'tilmicosin': ('Tilmicosin', 'Macrolide', ['tilmicosin phosphate'], True, False),
    'ciprofloxacin': ('Ciprofloxacin', 'Fluoroquinolone', ['ciprofloxacin hcl'], True, False),
    'enrofloxacin': ('Enrofloxacin', 'Fluoroquinolone', [], True, False),
    'danofloxacin': ('Danofloxacin', 'Fluoroquinolone', ['danofloxacin mesylate'], True, False),
    'neomycin': ('Neomycin', 'Aminoglycoside', ['neomycin sulfate', 'neomycin sulphate'], True, False),
    'gentamicin': ('Gentamicin', 'Aminoglycoside', ['gentamicin sulfate', 'gentamicin sulphate'], True, False),
    'sulfadimidine': ('Sulfadimidine', 'Sulfonamide', ['sulfamethazine', 'sulphadimidine'], True, False),
    'sulfamethoxazole_trimethoprim': ('Sulfamethoxazole + Trimethoprim', 'Potentiated sulfonamide', ['co-trimoxazole', 'sulphamethoxazole trimethoprim'], True, False),
    'sulfadiazine_trimethoprim': ('Sulfadiazine + Trimethoprim', 'Potentiated sulfonamide', ['sulphadiazine trimethoprim'], True, False),
    'colistin': ('Colistin', 'Polymyxin', ['colistin sulfate', 'colistin sulphate', 'polymyxin e'], True, False),
    'tiamulin': ('Tiamulin', 'Pleuromutilin', ['tiamulin hydrogen fumarate'], True, False),
    'bacitracin': ('Bacitracin', 'Polypeptide', ['bacitracin methylene disalicylate', 'bmd'], True, False),
    'florfenicol': ('Florfenicol', 'Amphenicol', [], True, False),
    'chloramphenicol': ('Chloramphenicol', 'Amphenicol', [], True, False),
    'nitrofurans': ('Nitrofurans', 'Nitrofuran', ['furazolidone', 'nitrofurazone', 'nitrofurantoin', 'furaltadone', 'nifursol'], True, True),
    'toltrazuril': ('Toltrazuril', 'Anticoccidial (triazinone)', [], True, False),
    'amprolium': ('Amprolium', 'Anticoccidial (thiamine analogue)', ['amprolium hcl'], True, False),
    'diclazuril': ('Diclazuril', 'Anticoccidial (benzeneacetonitrile)', [], True, False),
    'narasin_nicarbazin': ('Narasin + Nicarbazin', 'Anticoccidial (ionophore + carbanilide)', ['narasin nicarbazine'], True, False),
    'maduramicin_nicarbazin': ('Maduramicin + Nicarbazin', 'Anticoccidial (ionophore + carbanilide)', ['maduramicin nicarbazine'], True, False),
}

BANNED = {'colistin', 'chloramphenicol', 'nitrofurans'}

# docx generic label -> antimicrobial slug
DOCX_GENERIC_MAP = [
    (r'florfenicol', 'florfenicol'), (r'tilmicosin', 'tilmicosin'), (r'amoxicillin\s*\+\s*clavulanic', 'amoxicillin_clavulanate'),
    (r'amoxicillin', 'amoxicillin'), (r'enrofloxacin', 'enrofloxacin'), (r'doxycycline', 'doxycycline'),
    (r'tylvalosin', 'tylvalosin'), (r'tylosin', 'tylosin'), (r'ciprofloxacin', 'ciprofloxacin'), (r'danofloxacin', 'danofloxacin'),
    (r'neomycin', 'neomycin'), (r'chlortetracycline', 'chlortetracycline'), (r'sulphadiazine|sulfadiazine', 'sulfadiazine_trimethoprim'),
    (r'oxytetracycline', 'oxytetracycline'), (r'gentamicin', 'gentamicin'), (r'toltrazuril', 'toltrazuril'), (r'amprolium', 'amprolium'),
]

# xlsx generic label -> antimicrobial slug
XLSX_GENERIC_MAP = [
    (r'^amoxicillin', 'amoxicillin'), (r'^ampicillin', 'ampicillin'), (r'^oxytetracycline', 'oxytetracycline'), (r'^doxycycline', 'doxycycline'),
    (r'^chlortetracycline', 'chlortetracycline'), (r'^tylosin', 'tylosin'), (r'^erythromycin', 'erythromycin'), (r'^tylvalosin', 'tylvalosin'),
    (r'^ciprofloxacin', 'ciprofloxacin'), (r'^enrofloxacin', 'enrofloxacin'), (r'^neomycin', 'neomycin'), (r'^gentamicin', 'gentamicin'),
    (r'^sulfadimidine', 'sulfadimidine'), (r'^sulfamethoxazole', 'sulfamethoxazole_trimethoprim'), (r'^colistin', 'colistin'),
    (r'^tiamulin', 'tiamulin'), (r'^bacitracin', 'bacitracin'),
]

DOCX_CATEGORIES = ['antibiotic', 'antipyretic_anti_inflammatory', 'respiratory_support', 'anticoccidial', 'antiviral_immune_support', 'vitamin_mineral_gut_health']

# slug: (name_en, name_bn, aliases, pathogen_type, causative_agent, woah_listed, ml_label)
DISEASES = {
    'coccidiosis': ('Coccidiosis', 'কক্সিডিওসিস (রক্ত আমাশয়)', ['poultry coccidiosis', 'blood dysentery'], 'protozoal', 'Eimeria spp.', None, 'Poultry coccidiosis'),
    'infectious_bursal_disease': ('Infectious Bursal Disease (Gumboro)', 'গামবোরো (আইবিডি)', ['gumboro', 'ibd'], 'viral', 'Infectious bursal disease virus', True, 'Gumboro disease Or Infectious Bursal Disease'),
    'bumblefoot': ('Bumblefoot', 'বাম্বলফুট', ['pododermatitis'], 'bacterial', 'Staphylococcus spp. (commonly)', None, 'Bumblefoot'),
    'infectious_coryza': ('Infectious Coryza', 'ইনফেকশাস করাইজা', ['coryza'], 'bacterial', 'Avibacterium paragallinarum', None, 'Infectious coryza'),
    'chronic_respiratory_disease': ('Chronic Respiratory Disease (CRD)', 'সিআরডি (ক্রনিক রেসপিরেটরি ডিজিজ)', ['crd', 'mycoplasma gallisepticum infection'], 'mycoplasmal', 'Mycoplasma gallisepticum', True, 'Chronic Respiratory Disease (CRD)'),
    'fowlpox': ('Fowlpox', 'ফাউল পক্স (বসন্ত)', ['pox'], 'viral', 'Fowlpox virus (Avipoxvirus)', None, 'Fowlpox'),
    'salmonellosis': ('Salmonellosis', 'সালমোনেলোসিস', ['paratyphoid'], 'bacterial', 'Salmonella spp.', None, 'Salmonellosis'),
    'avian_influenza': ('Avian Influenza', 'বার্ড ফ্লু (এভিয়ান ইনফ্লুয়েঞ্জা)', ['bird flu', 'hpai'], 'viral', 'Influenza A virus', True, 'Avian Influenza'),
    'infectious_bronchitis': ('Infectious Bronchitis', 'ইনফেকশাস ব্রঙ্কাইটিস', ['ib', 'avian coronavirus'], 'viral', 'Infectious bronchitis virus', True, 'Infectious bronchitis or avian coronavirus'),
    'newcastle_disease': ('Newcastle Disease (Ranikhet)', 'রানীক্ষেত (নিউক্যাসল ডিজিজ)', ['ranikhet', 'nd'], 'viral', 'Avian orthoavulavirus 1', True, 'Newcastle Disease or Ranikhet disease'),
    'duck_viral_hepatitis': ('Duck Viral Hepatitis', 'ডাক ভাইরাল হেপাটাইটিস', ['dvh'], 'viral', 'Duck hepatitis A virus', True, 'Duck Viral Hepatitis'),
    'healthy': ('Healthy (no disease detected)', 'সুস্থ', [], 'none', None, None, 'Healthy'),
    'colibacillosis': ('Colibacillosis', 'কলিব্যাসিলোসিস (ই. কোলাই)', ['e. coli infection'], 'bacterial', 'Escherichia coli (APEC)', None, 'Colibacillosis'),
    'fowl_typhoid': ('Fowl Typhoid', 'ফাউল টাইফয়েড', [], 'bacterial', 'Salmonella Gallinarum', True, 'Fowl typhoid'),
    'mycoplasmosis': ('Mycoplasmosis', 'মাইকোপ্লাজমোসিস', ['mycoplasma'], 'mycoplasmal', 'Mycoplasma gallisepticum / M. synoviae', True, 'Mycoplasmosis'),
    'pullorum_disease': ('Pullorum Disease', 'পুলোরাম রোগ', ['bacillary white diarrhoea'], 'bacterial', 'Salmonella Pullorum', True, 'Pullorum Disease'),
    'fowl_cholera': ('Fowl Cholera', 'ফাউল কলেরা', ['pasteurellosis'], 'bacterial', 'Pasteurella multocida', None, 'Fowl Cholera'),
    'helminthiasis': ('Helminthiasis (worms)', 'কৃমি রোগ', ['worm infestation'], 'parasitic', 'Ascaridia, Heterakis, tapeworms and others', None, 'Helminthiasis'),
    'necrotic_enteritis': ('Necrotic Enteritis', 'নেক্রোটিক এন্টারাইটিস', [], 'bacterial', 'Clostridium perfringens', None, None),
    'infectious_synovitis': ('Infectious Synovitis', None, ['mycoplasma synoviae infection'], 'mycoplasmal', 'Mycoplasma synoviae', True, None),
    'air_sacculitis': ('Air Sacculitis', None, [], None, 'Multifactorial (mycoplasma, E. coli and others)', None, None),
    'bacterial_enteritis': ('Bacterial Enteritis', None, [], 'bacterial', 'E. coli, Salmonella spp. and others', None, None),
    'hexamitiasis': ('Hexamitiasis', None, ['spironucleosis'], 'protozoal', 'Spironucleus meleagridis', None, None),
    'ornithobacteriosis': ('Ornithobacterium rhinotracheale infection (ORT)', None, ['ort'], 'bacterial', 'Ornithobacterium rhinotracheale', None, None),
    'pseudomonas_infection': ('Pseudomonas infection', None, [], 'bacterial', 'Pseudomonas aeruginosa', None, None),
    'early_chick_mortality': ('Early Chick Mortality', None, ['omphalitis', 'yolk sac infection'], None, 'Multifactorial', None, None),
}

INDICATION_MAP = [
    (r'infectious coryza', 'infectious_coryza'), (r'colibacillosis|e\.?\s*coli', 'colibacillosis'), (r'necrotic enteritis|clostridium', 'necrotic_enteritis'),
    (r'fowl cholera|pasteurellosis', 'fowl_cholera'), (r'salmonellosis', 'salmonellosis'), (r'fowl typhoid', 'fowl_typhoid'),
    (r'\bcrd\b|chronic respiratory|mycoplasma gallisepticum', 'chronic_respiratory_disease'), (r'mycoplasmosis|mycoplasma \(crd\)', 'mycoplasmosis'),
    (r'synovitis|m\. synoviae', 'infectious_synovitis'), (r'air sacculitis', 'air_sacculitis'), (r'bacterial enteritis|gram-negative enteritis', 'bacterial_enteritis'),
    (r'coccidiosis', 'coccidiosis'), (r'hexamitiasis', 'hexamitiasis'), (r'\bort\b', 'ornithobacteriosis'), (r'pseudomonas', 'pseudomonas_infection'),
    (r'early chick mortality', 'early_chick_mortality'),
]


# ------------------------------------------------------------------------------------------------
# Parsing helpers
# ------------------------------------------------------------------------------------------------
def clean(text: str) -> str:
    text = (text or '').replace('™', '').replace('®', '').replace(' ', ' ')
    return re.sub(r'\s+', ' ', text).strip()


def split_list(text: str) -> list[str]:
    return [part for part in (clean(p) for p in re.split(r'\s*/\s*', text or '')) if part]


def slugify(text: str) -> str:
    return re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')[:110] or 'item'


def match_slug(label: str, table) -> str | None:
    low = label.lower()
    for pattern, slug in table:
        if re.search(pattern, low):
            return slug
    return None


def parse_withdrawal(raw: str, tissue: str) -> dict:
    text = clean(raw)
    low = text.lower()
    note = None
    paren = re.search(r'\(([^)]+)\)', text)
    if paren:
        note = paren.group(1).strip()
    if 'prohibited' in low:
        return dict(status='prohibited', days_min=None, days_max=None, notes=note)
    if 'not recommended' in low:
        return dict(status='not_recommended', days_min=None, days_max=None, notes=note)
    nums = [float(n) for n in re.findall(r'\d+(?:\.\d+)?', text.split('(')[0])]
    if not nums:
        return dict(status='unknown', days_min=None, days_max=None, notes=note)
    nums = [int(n) if n.is_integer() else n for n in nums]
    lo, hi = nums[0], (nums[1] if len(nums) > 1 else None)
    if note and re.search(r'do not use|not for', note, re.I):
        return dict(status='not_recommended', days_min=lo, days_max=hi, notes=note)
    if lo == 0 and (hi is None or hi == 0):
        return dict(status='zero', days_min=0, days_max=0, notes=note)
    return dict(status='days', days_min=lo, days_max=hi, notes=note)


def route_for(dose: str) -> str | None:
    low = (dose or '').lower()
    if 'ton feed' in low or '/ton' in low or 'feed' in low:
        return 'feed'
    if 'd.w' in low or 'drinking water' in low or ' l ' in f' {low} ' or '/ l' in low or 'liter' in low:
        return 'drinking_water'
    if 'body weight' in low or '/ kg' in low:
        return 'injection'
    return None


# ------------------------------------------------------------------------------------------------
# Build the model
# ------------------------------------------------------------------------------------------------
def build(docx_path: Path, xlsx_path: Path) -> dict:
    document = docx.Document(str(docx_path))
    tables = [[[c.text.strip() for c in row.cells] for row in table.rows] for table in document.tables]
    paragraphs = [clean(p.text) for p in document.paragraphs if clean(p.text)]

    sources = []
    for code, meta in SOURCES.items():
        source_file = docx_path.name if code in ('BD-MEDLIST-2026', 'DGDA-BAN-NOTICE') else xlsx_path.name
        sources.append(dict(id=uid('source', code), code=code, jurisdiction=JURISDICTION, source_file=source_file, retrieved_on=GENERATED_ON, **meta))
    src_id = {s['code']: s['id'] for s in sources}

    indications: dict[str, set[str]] = {}
    xlsx_rows = []
    sheet = openpyxl.load_workbook(str(xlsx_path), data_only=True).worksheets[0]
    header_seen = False
    for row in sheet.iter_rows(values_only=True):
        cells = [clean(str(v)) if v is not None else '' for v in row]
        if not header_seen:
            header_seen = cells[0].lower() == 'generic name'
            continue
        if not cells[0]:
            continue
        slug = match_slug(cells[0], XLSX_GENERIC_MAP)
        if not slug:
            raise SystemExit(f'Unmapped xlsx generic: {cells[0]}')
        xlsx_rows.append(dict(slug=slug, label=cells[0], drug_class=cells[1], indication=cells[2], dose=cells[3], meat=cells[4], egg=cells[5]))
        for part in re.split(r',', cells[2]):
            disease = match_slug(part, INDICATION_MAP)
            if disease:
                indications.setdefault(slug, set()).add(disease)

    xlsx_by_slug = {r['slug']: r for r in xlsx_rows}
    docx_dose: dict[str, str] = {}

    products = []
    for category, table in zip(DOCX_CATEGORIES, tables[1:7]):
        for cells in table[1:]:
            generic, trade, company, pack, mrp, dose = (cells + [''] * 6)[:6]
            generic, trade = clean(generic), clean(trade)
            if not trade and not generic:
                continue
            slug_am = match_slug(generic, DOCX_GENERIC_MAP) if generic else None
            trades = split_list(trade)
            pending = not generic
            label = generic or f'Not stated in source ({trades[0] if trades else "unknown"})'
            if slug_am and slug_am not in docx_dose and clean(dose):
                docx_dose[slug_am] = clean(dose)
            products.append(dict(
                slug=slugify(f'{category}-{label}-{trades[0] if trades else ""}'),
                antimicrobial_slug=slug_am, generic_label=label, category=category, trade_names=trades,
                companies=split_list(company), pack_size=clean(pack) or None, approx_mrp_bdt=clean(mrp) or None,
                standard_dose=clean(dose) or None, route=route_for(dose),
                is_antimicrobial=bool(slug_am), requires_vet_prescription=category == 'antibiotic' or bool(slug_am),
                record_status='pending_review' if pending else 'active', source_code='BD-MEDLIST-2026'))

    # Free-text premix coccidiostats / herbal entries in the docx paragraphs -> pending review.
    for text in paragraphs:
        low = text.lower()
        if low.startswith('narasin'):
            products.append(dict(slug='anticoccidial-narasin-nicarbazin-coociban', antimicrobial_slug='narasin_nicarbazin', generic_label='Narasin + Nicarbazin (premix)', category='anticoccidial', trade_names=['Coociban (as written in source)'], companies=['Everest Agrogenics'], pack_size=None, approx_mrp_bdt=None, standard_dose='54–90 gm / ton feed', route='feed', is_antimicrobial=True, requires_vet_prescription=True, record_status='pending_review', source_code='BD-MEDLIST-2026'))
        elif low.startswith('maduramicin'):
            products.append(dict(slug='anticoccidial-maduramicin-nicarbazin-md-nicar', antimicrobial_slug='maduramicin_nicarbazin', generic_label='Maduramicin + Nicarbazin (premix)', category='anticoccidial', trade_names=['MD Nicar'], companies=['Everest Agrogenics'], pack_size=None, approx_mrp_bdt=None, standard_dose='250 gm / ton feed', route='feed', is_antimicrobial=True, requires_vet_prescription=True, record_status='pending_review', source_code='BD-MEDLIST-2026'))
        elif low.startswith('hinacomycin'):
            products.append(dict(slug='anticoccidial-hinacoc-premix', antimicrobial_slug=None, generic_label='Hinacomycin (as written in source; active ingredient to be confirmed)', category='anticoccidial', trade_names=['Hinacoc 1% premix'], companies=['Everest Agrogenics'], pack_size=None, approx_mrp_bdt=None, standard_dose='500–750 gm / ton feed', route='feed', is_antimicrobial=False, requires_vet_prescription=True, record_status='pending_review', source_code='BD-MEDLIST-2026'))
        elif low.startswith('kalovir'):
            products.append(dict(slug='antiviral-kalovir-andrographis', antimicrobial_slug=None, generic_label='Andrographis paniculata (herbal)', category='antiviral_immune_support', trade_names=['Kalovir'], companies=[], pack_size=None, approx_mrp_bdt=None, standard_dose=None, route=None, is_antimicrobial=False, requires_vet_prescription=False, record_status='pending_review', source_code='BD-MEDLIST-2026'))

    seen = set()
    for p in products:
        base, n = p['slug'], 2
        while p['slug'] in seen:
            p['slug'] = f'{base}-{n}'
            n += 1
        seen.add(p['slug'])
        p['id'] = uid('product', p['slug'])

    antimicrobials = []
    for slug, (name, klass, synonyms, is_am, is_group) in ANTIMICROBIALS.items():
        x = xlsx_by_slug.get(slug)
        antimicrobials.append(dict(
            id=uid('antimicrobial', slug), slug=slug, generic_name=name, drug_class=(x['drug_class'] if x else klass) or klass,
            is_antimicrobial=is_am, is_class_group=is_group, synonyms=synonyms,
            indications=x['indication'] if x else None, standard_dose=(x['dose'] if x else docx_dose.get(slug)),
            notes=('Banned by DGDA for poultry in Bangladesh.' if slug in BANNED else None)))

    regulatory = []
    listed_in_docx = {p['antimicrobial_slug'] for p in products if p['antimicrobial_slug'] and p['record_status'] == 'active'}
    for a in antimicrobials:
        if a['slug'] in BANNED:
            regulatory.append(dict(id=uid('regulatory', a['slug']), antimicrobial_slug=a['slug'], status='banned', scope='All poultry; all formulations', notice_ref='DGDA ban as cited in the BD Valid Poultry Medicine List compliance notice', source_code='DGDA-BAN-NOTICE'))
        elif a['slug'] in listed_in_docx and a['is_antimicrobial']:
            regulatory.append(dict(id=uid('regulatory', a['slug']), antimicrobial_slug=a['slug'], status='prescription_only', scope='Poultry; registered veterinarian prescription required', notice_ref=None, source_code='BD-MEDLIST-2026'))

    withdrawals = []
    for x in xlsx_rows:
        for tissue, raw, production in (('meat', x['meat'], 'all'), ('egg', x['egg'], 'layer_laying')):
            parsed = parse_withdrawal(raw, tissue)
            notes = parsed['notes']
            if x['slug'] in BANNED:
                parsed = dict(status='banned', days_min=None, days_max=None)
                notes = 'BANNED (DGDA). The source sheet lists a legacy value; it must not be used.'
            elif x['slug'] == 'gentamicin':
                notes = 'Source dose is per kg body weight (parenteral); confirm before applying to oral WSP products.'
            withdrawals.append(dict(
                id=uid('withdrawal', f"{x['slug']}:{tissue}:{production}:BD-ABX-STANDARD"), antimicrobial_slug=x['slug'], species='chicken',
                production_type=production, tissue=tissue, status=parsed['status'], days_min=parsed['days_min'], days_max=parsed['days_max'],
                raw_text=raw, dose_context=x['dose'], notes=notes, source_code='BD-ABX-STANDARD'))

    diseases = [dict(id=uid('disease', slug), slug=slug, name_en=v[0], name_bn=v[1], aliases=v[2], pathogen_type=v[3], causative_agent=v[4], woah_listed=v[5], ml_label=v[6]) for slug, v in DISEASES.items()]
    indication_rows = sorted((a, d) for a, ds in indications.items() for d in ds)

    vision_meta = json.loads((ROOT / 'public/models/vision/metadata.json').read_text(encoding='utf-8'))
    models = [
        dict(id=uid('model', 'poultry-vision:2026-10-08'), model_key='poultry-vision', version='2026-10-08', modality='image', platforms=['web', 'android'],
             architecture=f"Teachable Machine image classifier ({vision_meta.get('imageSize', 224)} px, MobileNet base)", status='active',
             class_labels=vision_meta.get('labels', []),
             thresholds=dict(min_top_confidence=0.80, min_top2_margin=0.15, max_normalized_entropy=0.60, image_gate='heuristic', enforced_on=['android']),
             metrics={}, dataset_notes='Validation metrics not yet recorded. Web enforcement of the guardrail thresholds is planned (Phase 5).',
             artifact_path='public/models/vision/model.json', released_at='2026-10-08T16:54:30Z'),
        dict(id=uid('model', 'poultry-audio:0'), model_key='poultry-audio', version='0', modality='audio', platforms=['web', 'android'],
             architecture=None, status='training', class_labels=[], thresholds={}, metrics={},
             dataset_notes='Collecting and labelling field poultry audio. Audio diagnosis is switched off in both apps (ENABLE_AUDIO_DIAGNOSIS / enableAudioDiagnosis = false).',
             artifact_path=None, released_at=None),
        dict(id=uid('model', 'gemini-gateway:gemini-3.8-flash'), model_key='gemini-gateway', version='gemini-3.8-flash', modality='multimodal', platforms=['server'],
             architecture='Google Gemini via the authenticated Express AI gateway', status='active', class_labels=[],
             thresholds=dict(temperature=0, daily_quota_per_user=60, burst_per_minute=10), metrics={},
             dataset_notes='Used for prescription OCR, generic-name resolution and RAG answers; numbers in answers must come from cited sources.',
             artifact_path=None, released_at=None),
    ]
    return dict(sources=sources, antimicrobials=antimicrobials, products=products, regulatory=regulatory, withdrawals=withdrawals,
                diseases=diseases, indications=indication_rows, models=models, src_id=src_id)


# ------------------------------------------------------------------------------------------------
# SQL rendering
# ------------------------------------------------------------------------------------------------
def q(value) -> str:
    if value is None:
        return 'null'
    if isinstance(value, bool):
        return 'true' if value else 'false'
    if isinstance(value, (int, float)):
        return format(value, 'g') if isinstance(value, float) else str(value)
    return "'" + str(value).replace("'", "''") + "'"


def arr(values) -> str:
    return "'{}'::text[]" if not values else 'array[' + ', '.join(q(v) for v in values) + ']::text[]'


def js(value) -> str:
    return q(json.dumps(value, ensure_ascii=False)) + '::jsonb'


def render_sql(m: dict) -> str:
    am_id = {a['slug']: a['id'] for a in m['antimicrobials']}
    sid = m['src_id']
    out = [
        '-- GENERATED by scripts/build_phase1_seed.py from:',
        f"--   {next(s['source_file'] for s in m['sources'] if s['code'] == 'BD-MEDLIST-2026')}",
        f"--   {next(s['source_file'] for s in m['sources'] if s['code'] == 'BD-ABX-STANDARD')}",
        '-- Do not edit by hand: change the script or the source files and regenerate.',
        '-- Idempotent: every row has a deterministic id and is upserted.',
        '',
    ]
    for s in m['sources']:
        out.append(
            'insert into public.evidence_sources (id, code, title, publisher, jurisdiction, source_type, source_file, retrieved_on, notes) values '
            f"({q(s['id'])}, {q(s['code'])}, {q(s['title'])}, {q(s['publisher'])}, {q(s['jurisdiction'])}, {q(s['source_type'])}, {q(s['source_file'])}, {q(s['retrieved_on'])}, {q(s['notes'])}) "
            'on conflict (code) do update set title = excluded.title, publisher = excluded.publisher, jurisdiction = excluded.jurisdiction, source_type = excluded.source_type, source_file = excluded.source_file, retrieved_on = excluded.retrieved_on, notes = excluded.notes;')
    out.append('')
    for a in m['antimicrobials']:
        out.append(
            'insert into public.antimicrobials (id, slug, generic_name, drug_class, is_antimicrobial, is_class_group, synonyms, indications, standard_dose, notes) values '
            f"({q(a['id'])}, {q(a['slug'])}, {q(a['generic_name'])}, {q(a['drug_class'])}, {q(a['is_antimicrobial'])}, {q(a['is_class_group'])}, {arr(a['synonyms'])}, {q(a['indications'])}, {q(a['standard_dose'])}, {q(a['notes'])}) "
            'on conflict (slug) do update set generic_name = excluded.generic_name, drug_class = excluded.drug_class, is_antimicrobial = excluded.is_antimicrobial, is_class_group = excluded.is_class_group, synonyms = excluded.synonyms, indications = excluded.indications, standard_dose = excluded.standard_dose, notes = excluded.notes;')
    out.append('')
    for p in m['products']:
        out.append(
            'insert into public.drug_products (id, slug, antimicrobial_id, generic_label, category, trade_names, companies, pack_size, approx_mrp_bdt, standard_dose, route, is_antimicrobial, requires_vet_prescription, jurisdiction, source_id, source_file, record_status, review_due) values '
            f"({q(p['id'])}, {q(p['slug'])}, {q(am_id.get(p['antimicrobial_slug']))}, {q(p['generic_label'])}, {q(p['category'])}, {arr(p['trade_names'])}, {arr(p['companies'])}, {q(p['pack_size'])}, {q(p['approx_mrp_bdt'])}, {q(p['standard_dose'])}, {q(p['route'])}, {q(p['is_antimicrobial'])}, {q(p['requires_vet_prescription'])}, {q(JURISDICTION)}, {q(sid[p['source_code']])}, {q(next(s['source_file'] for s in m['sources'] if s['code'] == p['source_code']))}, {q(p['record_status'])}, {q(REVIEW_DUE)}) "
            'on conflict (slug) do update set antimicrobial_id = excluded.antimicrobial_id, generic_label = excluded.generic_label, category = excluded.category, trade_names = excluded.trade_names, companies = excluded.companies, pack_size = excluded.pack_size, approx_mrp_bdt = excluded.approx_mrp_bdt, standard_dose = excluded.standard_dose, route = excluded.route, is_antimicrobial = excluded.is_antimicrobial, requires_vet_prescription = excluded.requires_vet_prescription, source_id = excluded.source_id, source_file = excluded.source_file, record_status = excluded.record_status;')
    out.append('')
    for r in m['regulatory']:
        out.append(
            'insert into public.regulatory_status (id, antimicrobial_id, jurisdiction, status, scope, notice_ref, source_id, review_due) values '
            f"({q(r['id'])}, {q(am_id[r['antimicrobial_slug']])}, {q(JURISDICTION)}, {q(r['status'])}, {q(r['scope'])}, {q(r['notice_ref'])}, {q(sid[r['source_code']])}, {q(REVIEW_DUE)}) "
            'on conflict (antimicrobial_id, jurisdiction) do update set status = excluded.status, scope = excluded.scope, notice_ref = excluded.notice_ref, source_id = excluded.source_id;')
    out.append('')
    for w in m['withdrawals']:
        out.append(
            'insert into public.withdrawal_periods (id, antimicrobial_id, species, production_type, tissue, status, days_min, days_max, raw_text, dose_context, notes, jurisdiction, source_id, source_file, record_status, review_due) values '
            f"({q(w['id'])}, {q(am_id[w['antimicrobial_slug']])}, {q(w['species'])}, {q(w['production_type'])}, {q(w['tissue'])}, {q(w['status'])}, {q(w['days_min'])}, {q(w['days_max'])}, {q(w['raw_text'])}, {q(w['dose_context'])}, {q(w['notes'])}, {q(JURISDICTION)}, {q(sid[w['source_code']])}, {q(next(s['source_file'] for s in m['sources'] if s['code'] == w['source_code']))}, 'active', {q(REVIEW_DUE)}) "
            'on conflict (antimicrobial_id, species, production_type, tissue, jurisdiction, source_id) do update set status = excluded.status, days_min = excluded.days_min, days_max = excluded.days_max, raw_text = excluded.raw_text, dose_context = excluded.dose_context, notes = excluded.notes, source_file = excluded.source_file;')
    out.append('')
    for d in m['diseases']:
        out.append(
            'insert into public.diseases (id, slug, name_en, name_bn, aliases, pathogen_type, causative_agent, woah_listed, ml_label) values '
            f"({q(d['id'])}, {q(d['slug'])}, {q(d['name_en'])}, {q(d['name_bn'])}, {arr(d['aliases'])}, {q(d['pathogen_type'])}, {q(d['causative_agent'])}, {q(d['woah_listed'])}, {q(d['ml_label'])}) "
            'on conflict (slug) do update set name_en = excluded.name_en, name_bn = excluded.name_bn, aliases = excluded.aliases, pathogen_type = excluded.pathogen_type, causative_agent = excluded.causative_agent, woah_listed = excluded.woah_listed, ml_label = excluded.ml_label;')
    out.append('')
    dz_id = {d['slug']: d['id'] for d in m['diseases']}
    for a, d in m['indications']:
        out.append(f"insert into public.antimicrobial_indications (antimicrobial_id, disease_id, source_id) values ({q(am_id[a])}, {q(dz_id[d])}, {q(sid['BD-ABX-STANDARD'])}) on conflict do nothing;")
    out.append('')
    for mo in m['models']:
        out.append(
            'insert into public.ml_model_registry (id, model_key, version, modality, platforms, architecture, status, class_labels, thresholds, metrics, dataset_notes, artifact_path, released_at) values '
            f"({q(mo['id'])}, {q(mo['model_key'])}, {q(mo['version'])}, {q(mo['modality'])}, {arr(mo['platforms'])}, {q(mo['architecture'])}, {q(mo['status'])}, {js(mo['class_labels'])}, {js(mo['thresholds'])}, {js(mo['metrics'])}, {q(mo['dataset_notes'])}, {q(mo['artifact_path'])}, {q(mo['released_at'])}) "
            'on conflict (model_key, version) do update set modality = excluded.modality, platforms = excluded.platforms, architecture = excluded.architecture, status = excluded.status, class_labels = excluded.class_labels, thresholds = excluded.thresholds, dataset_notes = excluded.dataset_notes, artifact_path = excluded.artifact_path, released_at = excluded.released_at;')
    return '\n'.join(out) + '\n'


# ------------------------------------------------------------------------------------------------
# Offline snapshot (same content, client-friendly shape)
# ------------------------------------------------------------------------------------------------
def render_snapshot(m: dict) -> dict:
    reg = {r['antimicrobial_slug']: r for r in m['regulatory']}
    return dict(
        schema='poultrymedix-kb-snapshot/1',
        generated_on=GENERATED_ON,
        jurisdiction_priority=['BD-DGDA/DLS', 'Codex', 'EU-EMA', 'US-FDA', 'WOAH', 'International literature (PubMed)'],
        note='Offline copy of the Supabase knowledge base. BANNED (DGDA) overrides every withdrawal value. Seeded values await veterinary sign-off (verified=false).',
        sources=[{k: s[k] for k in ('code', 'title', 'publisher', 'jurisdiction', 'source_type', 'source_file')} for s in m['sources']],
        antimicrobials=[dict(
            id=a['id'], slug=a['slug'], generic_name=a['generic_name'], drug_class=a['drug_class'], synonyms=a['synonyms'], is_class_group=a['is_class_group'],
            indications=a['indications'], standard_dose=a['standard_dose'],
            bd_status=reg.get(a['slug'], {}).get('status', 'unknown'),
            withdrawal=[dict(tissue=w['tissue'], production_type=w['production_type'], status=w['status'], days_min=w['days_min'], days_max=w['days_max'],
                             raw_text=w['raw_text'], notes=w['notes'], jurisdiction=JURISDICTION, source_code=w['source_code'], verified=False, review_due=REVIEW_DUE)
                        for w in m['withdrawals'] if w['antimicrobial_slug'] == a['slug']],
        ) for a in m['antimicrobials']],
        products=[dict(slug=p['slug'], antimicrobial_slug=p['antimicrobial_slug'], generic_label=p['generic_label'], category=p['category'],
                       trade_names=p['trade_names'], companies=p['companies'], pack_size=p['pack_size'], approx_mrp_bdt=p['approx_mrp_bdt'],
                       standard_dose=p['standard_dose'], is_antimicrobial=p['is_antimicrobial'], record_status=p['record_status'])
                  for p in m['products']],
        diseases=[{k: d[k] for k in ('slug', 'name_en', 'name_bn', 'aliases', 'pathogen_type', 'causative_agent', 'woah_listed', 'ml_label')} for d in m['diseases']],
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--docx', required=True, type=Path)
    parser.add_argument('--xlsx', required=True, type=Path)
    parser.add_argument('--flutter', type=Path)
    args = parser.parse_args()
    model = build(args.docx, args.xlsx)

    sql_path = ROOT / 'supabase/migrations/202612140002_phase1_seed_bd_medicines.sql'
    sql_path.write_text(render_sql(model), encoding='utf-8', newline='\n')
    snapshot = render_snapshot(model)
    payload = json.dumps(snapshot, ensure_ascii=False, indent=1) + '\n'
    (ROOT / 'src/data/knowledgeBaseSnapshot.json').write_text(payload, encoding='utf-8', newline='\n')
    if args.flutter:
        (args.flutter / 'assets/data/kb_snapshot.json').write_text(payload, encoding='utf-8', newline='\n')

    counts = {k: len(model[k]) for k in ('sources', 'antimicrobials', 'products', 'regulatory', 'withdrawals', 'diseases', 'indications', 'models')}
    print(json.dumps(counts))
    print('pending_review products:', [p['generic_label'] for p in model['products'] if p['record_status'] != 'active'])
    print('banned:', sorted(BANNED))


if __name__ == '__main__':
    main()
