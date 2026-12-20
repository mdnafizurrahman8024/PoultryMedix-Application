/**
 * Every housing / hygiene figure taken from the local vet lecture notes
 * (D:\A.Technical Skill\AI Navigator\POULTRY BOOKS\Vet note — Dr. K. M. Mozaffor Hossain, RU), kept
 * in ONE place so nothing is scattered across widgets. Mirrored by Flutter
 * lib/features/farm/planner/provisional_lecture_standards.dart.
 *
 * status:
 *   'verified'          — confirmed against a current authoritative source (named in source_label)
 *   'provisional'       — lecture-note value; no current authoritative source confirmed it
 *   'needs_vet_review'  — conflicts with current sources, unit missing, or a likely typo:
 *                         NEVER shown to farmers as a recommendation
 *
 * The UI shows status 'provisional' with the label "Provisional — Verify with Vet / Official Label".
 * Only figures used in the UI today: AIR_SPACE_PER_BIRD_CFT (air-space badge) and VENTILATION_MODES.
 */

export const STANDARD_STATUS = Object.freeze({
  verified: 'verified',
  provisional: 'provisional',
  needsVetReview: 'needs_vet_review',
})

const P = 'provisional'
const V = 'verified'
const R = 'needs_vet_review'

const LECTURE = (file) => `Vet lecture notes — ${file} (Dr. K. M. Mozaffor Hossain, RU)`

export const LECTURE_STANDARDS = Object.freeze({
  // ------------------------------------------------------------------ Ventilation.pdf
  airSpacePerBird: Object.freeze({
    value: { min: 15, max: 40 }, unit: 'cft/bird', status: P, source_label: LECTURE('Ventilation.pdf'),
    note: 'Fowl air space. No current FAO / WOAH / DLS figure in cft per bird was found; modern guides use stocking density (kg/m²) and ventilation rate instead.',
  }),
  hourlyAirExchangeFowl: Object.freeze({
    value: null, unit: 'air changes/hr', status: R, source_label: LECTURE('Ventilation.pdf'),
    note: 'The lecture table lists horse, cattle and sheep/goat only — no fowl figure. Do not invent one.',
  }),
  extractionMoreEfficient: Object.freeze({
    value: true, unit: null, status: P, source_label: LECTURE('Ventilation.pdf'),
    note: 'Lecture: extraction (exhaust) ventilation is generally more efficient under varying conditions.',
  }),

  // ------------------------------------------------------------------ Biosecurity.pdf
  allInAllOut: Object.freeze({
    value: true, unit: null, status: V, source_label: 'WOAH Terrestrial Animal Health Code, ch. 6.5 (biosecurity in poultry production)',
    note: 'WOAH: use the all-in all-out single age group principle whenever possible.',
  }),
  downtimeBetweenBatches: Object.freeze({
    value: { min: 7, max: 12 }, unit: 'days', status: P, source_label: LECTURE('Biosecurity.pdf'),
    note: 'Aviagen Ross Best Practice (industry, not FAO/WOAH) gives a minimum of 7 days, longer after disease. No FAO/WOAH day count found.',
  }),
  appendix12ChecklistItems: Object.freeze({ value: 14, unit: 'items', status: P, source_label: LECTURE('Biosecurity.pdf'), note: 'Appendix 12 biosecurity checklist.' }),
  eastWestAxis: Object.freeze({
    value: true, unit: null, status: V, source_label: 'FAO housing guidance (hot climates): east–west long axis limits direct sun',
    note: 'FAO adds that cross-flow ventilation may need the side to face the prevailing wind.',
  }),
  farmToFarmDistance: Object.freeze({ value: { min: 0.5, max: 1, km: '0.8–1.6' }, unit: 'mile', status: P, source_label: LECTURE('Biosecurity.pdf'), note: 'Lecture rule of thumb; not an FAO / WOAH or DLS figure. Shown only as BD Lecture — Provisional.' }),
  parentStockDistance: Object.freeze({ value: { value: 5, km: '≈8' }, unit: 'mile', status: P, source_label: LECTURE('Biosecurity.pdf'), note: 'Parent stock from commercial farms. Lecture figure; not confirmed against DLS rules.' }),
  grandParentStockDistance: Object.freeze({ value: { value: 30, km: '≈48' }, unit: 'mile', status: P, source_label: LECTURE('Biosecurity.pdf'), note: 'Grand parent stock from commercial farms. Lecture figure; not confirmed against DLS rules.' }),
  southGate: Object.freeze({ value: true, unit: null, status: P, source_label: LECTURE('Biosecurity.pdf'), note: 'Gate on the south side.' }),
  roomWidthMax: Object.freeze({
    value: 30, unit: 'ft', status: R, source_label: LECTURE('Biosecurity.pdf'),
    note: 'FAO recommends naturally ventilated buildings not exceed 8 m (≈26 ft) wide — stricter than the lecture figure.',
  }),
  naturalVentWidthMax: Object.freeze({
    value: 8, unit: 'm', status: V, source_label: 'FAO housing guidance: buildings relying on natural airflow ≤ 8 m wide',
    note: '≈26 ft.',
  }),
  shedToShedSpacing: Object.freeze({ value: 2, unit: '× shed width', status: P, source_label: LECTURE('Biosecurity.pdf'), note: 'Space between sheds.' }),
  shedHeight: Object.freeze({
    value: null, unit: 'ft', status: R, source_label: LECTURE('Biosecurity.pdf'),
    note: 'The PDF prints "> 30 ft" — a likely typo for a single-storey poultry shed. Never displayed.',
  }),
  youngBirdsUpwind: Object.freeze({ value: true, unit: null, status: P, source_label: LECTURE('Biosecurity.pdf'), note: 'Young birds upwind / on the upper floor.' }),

  // ------------------------------------------------------------------ Air hygiene.pdf
  freshAirO2: Object.freeze({ value: 20.98, unit: '%', status: P, source_label: LECTURE('Air hygiene.pdf'), note: 'Lecture value; not checked against a current source here.' }),
  freshAirCO2: Object.freeze({
    value: 0.03, unit: '%', status: R, source_label: LECTURE('Air hygiene.pdf'),
    note: 'Outdated: NOAA global annual mean CO2 for 2024 ≈ 422.8 ppm (≈0.042%).',
  }),
  fowlO2Use: Object.freeze({ value: 759, unit: 'c.c./kg BW/hr', status: P, source_label: LECTURE('Air hygiene.pdf'), note: 'Fowl O2 consumption.' }),
  fowlCO2Output: Object.freeze({ value: 714, unit: 'c.c./kg BW/hr', status: P, source_label: LECTURE('Air hygiene.pdf'), note: 'Fowl CO2 output.' }),
  coHaemoglobinAffinity: Object.freeze({
    value: { approx: 200 }, unit: '× O2', status: V, source_label: 'US National Academies (NRC) 200–250×; UK Government CO toxicology ≈245×; CDC/ATSDR > 200×',
    note: 'Lecture "~200×" agrees.',
  }),
  coFatalExposure: Object.freeze({ value: { pct: 4, hours: 1 }, unit: '% for 1 hr', status: R, source_label: LECTURE('Air hygiene.pdf'), note: 'Not confirmed; check before quoting any CO limit.' }),

  // ------------------------------------------------------------------ Hygiene 2 .pdf
  carcassBurialDepth: Object.freeze({ value: 6, unit: 'ft (min earth cover)', status: P, source_label: LECTURE('Hygiene 2 .pdf'), note: 'With quicklime, away from water and dwellings; caution for spore-formers.' }),
  fumigationSingleStrength: Object.freeze({
    value: { formalinMl: 40, kmno4G: 20, per: '100 ft³ (2.83 m³)' }, unit: 'per 100 ft³', status: R, source_label: LECTURE('Hygiene 2 .pdf'),
    note: 'Historical single-strength dose; Mississippi State Extension gives higher doses (≈4 fl oz formalin + 2 oz KMnO4 per 100 ft³). Vet / label check needed.',
  }),
  fumigationSealHours: Object.freeze({ value: 24, unit: 'hr', status: P, source_label: LECTURE('Hygiene 2 .pdf'), note: 'Sealed 24 hr, then aerate.' }),
  formaldehydeSafetyPpm: Object.freeze({
    value: 5, unit: 'ppm', status: R, source_label: LECTURE('Hygiene 2 .pdf'),
    note: 'Do not quote. OSHA 29 CFR 1910.1048: PEL 0.75 ppm (8-hr TWA), STEL 2 ppm (15 min), action level 0.5 ppm.',
  }),

  // ------------------------------------------------------------------ Soil.pdf
  soilBacteriaFreeDepth: Object.freeze({ value: { min: 3, max: 10 }, unit: 'ft', status: P, source_label: LECTURE('Soil.pdf'), note: 'Typical bacteria-free depth.' }),
  yardRotationYears: Object.freeze({ value: 3, unit: 'years', status: P, source_label: LECTURE('Soil.pdf'), note: 'Poultry yard rotation against soil-borne spores.' }),

  // ------------------------------------------------------------------ WATER HYGIENE.pdf
  waterSampleMicro: Object.freeze({ value: { min: 200, max: 500 }, unit: 'ml', status: P, source_label: LECTURE('WATER HYGIENE.pdf'), note: 'Microbiology sample; sterile glass ¾ full, on ice, within 12 hr.' }),
  waterSampleChemical: Object.freeze({ value: { min: 1, max: 2 }, unit: 'L', status: P, source_label: LECTURE('WATER HYGIENE.pdf'), note: 'Chemical sample.' }),
  dailyWaterTable: Object.freeze({
    value: ['3.4–4.5', '7–10', '14', '18'], unit: null, status: R, source_label: LECTURE('WATER HYGIENE.pdf'),
    note: 'Units missing in the PDF (likely litres per 100 birds per day, not per bird). Do not use.',
  }),
  leadLimit: Object.freeze({
    value: 0.01, unit: 'parts per 100,000 (= 0.1 mg/L)', status: R, source_label: LECTURE('WATER HYGIENE.pdf'),
    note: 'WHO drinking-water guideline value for lead is 0.01 mg/L (provisional, keep as low as practical); Canada / Australia 0.005 mg/L.',
  }),
  boilOneHour: Object.freeze({ value: 1, unit: 'hr', status: R, source_label: LECTURE('WATER HYGIENE.pdf'), note: '"Boil 1 hour" looks outdated; check current guidance.' }),
})

/** Not yet inspected: kept for the later local-DB unification. */
export const UNREAD_LECTURE_FILES = Object.freeze(['Hygiene.pdf', 'mozaffor Hossain.pdf'])

/**
 * The six ventilation modes from Ventilation.pdf (classification = lecture, status provisional).
 * Extraction is the default for a controlled (EC) shed, natural for an open-sided one.
 */
export const VENTILATION_MODES = Object.freeze(['natural', 'horizontal', 'vertical', 'kings', 'plenum', 'extraction'])
export const VENTILATION_MODES_STATUS = P
export const VENTILATION_MODES_SOURCE = LECTURE('Ventilation.pdf')

/** Air-space threshold for the badge (lower end of the provisional lecture range). */
export const AIR_SPACE_PER_BIRD_CFT = LECTURE_STANDARDS.airSpacePerBird

/** Figures that may be shown in the UI (anything 'needs_vet_review' is never shown). */
export function isDisplayable(entry) {
  return Boolean(entry) && entry.status !== R
}

// ------------------------------------------------------------------ Biosecurity radar: separation standards
// Verified 2026-12-21: WOAH Terrestrial Code ch. 6.5 asks for a 'suitably isolated' site (other poultry
// and livestock establishments, wild birds, poultry-transport roads) but gives NO distance. No FAO km
// figure was found. So the 0.5 / 1.0 / 2–3 km figures the planner showed under an 'FAO / WOAH' label are
// kept as the 'Planner guide' with status needs_vet_review — they are not FAO / WOAH numbers.

const MILE_M = 1609.344
const WOAH_SITE = 'WOAH Terrestrial Animal Health Code, ch. 6.5 (location of poultry establishments)'
const BD_POLICY_2026 = 'Bangladesh National Poultry Development Policy 2026 — as reported by The Daily Star / BSS (official text not seen)'
const PLANNER_GUIDE = 'Planner guide (earlier shown as FAO / WOAH — no FAO / WOAH source found)'

export const MILE_IN_METERS = MILE_M

/** Verified principle shown on every standard: isolation matters, but WOAH sets no number. */
export const WOAH_SITE_PRINCIPLE = Object.freeze({
  value: null, unit: null, status: V, source_label: WOAH_SITE,
  note: 'Choose a suitably isolated site: consider other poultry and livestock establishments, wild-bird concentrations and roads used to move poultry. No fixed distance is set.',
})

/**
 * Rings per standard, inner → outer after the shed zones. meters: { min, max? } (null = no figure).
 * appliesTo: neighbour farm types the ring is the minimum for ('cross' = broiler ↔ layer).
 */
export const SEPARATION_STANDARDS = Object.freeze({
  guide: Object.freeze({
    id: 'guide',
    rings: Object.freeze([
      Object.freeze({ id: 'gate', kind: 'gate', meters: { min: 100, max: 200 }, appliesTo: [], status: R, source_label: PLANNER_GUIDE, note: 'Setback from public roads, live-bird markets and houses. Source not identified.' }),
      Object.freeze({ id: 'commercial', kind: 'commercial', meters: { min: 500 }, appliesTo: ['broiler', 'layer', 'mixed'], status: R, source_label: PLANNER_GUIDE, note: 'Any other poultry farm.' }),
      Object.freeze({ id: 'cross', kind: 'commercial', meters: { min: 1000 }, appliesTo: ['cross'], status: R, source_label: PLANNER_GUIDE, note: 'Broiler ↔ layer / multi-age.' }),
      Object.freeze({ id: 'breeder', kind: 'breeder', meters: { min: 2000, max: 3000 }, appliesTo: ['breeder', 'hatchery'], status: R, source_label: PLANNER_GUIDE, note: 'Breeder farms and hatcheries. The 2008 BD poultry policy reportedly used 2 km for hatchery / parent-stock sites.' }),
    ]),
  }),
  policy: Object.freeze({
    id: 'policy',
    rings: Object.freeze([
      Object.freeze({ id: 'populated', kind: 'gate', meters: { min: 300 }, appliesTo: [], status: P, source_label: BD_POLICY_2026, note: 'Commercial farms ≥ 300 m from schools, homes and other populated areas (two news reports).' }),
      Object.freeze({ id: 'farms', kind: 'commercial', meters: { min: 200 }, appliesTo: ['broiler', 'layer', 'mixed', 'cross'], status: P, source_label: BD_POLICY_2026, note: '≥ 200 m between farms (one news report).' }),
      Object.freeze({ id: 'breeder', kind: 'breeder', meters: { min: 2000 }, appliesTo: ['breeder'], status: R, source_label: 'Earlier draft poultry policy, reported by The Daily Star', note: 'No farm within 2 km of grandparent / parent-stock farms — draft wording; the 2026 text was not seen.' }),
    ]),
  }),
  lecture: Object.freeze({
    id: 'lecture',
    rings: Object.freeze([
      Object.freeze({ id: 'gate', kind: 'gate', meters: null, appliesTo: [], status: P, source_label: LECTURE('Biosecurity.pdf'), note: 'Gate on the south side; no distance given.' }),
      Object.freeze({ id: 'commercial', kind: 'commercial', meters: { min: 0.5 * MILE_M, max: 1 * MILE_M }, appliesTo: ['broiler', 'layer', 'mixed', 'cross'], status: P, source_label: LECTURE('Biosecurity.pdf'), note: '0.5–1 mile (≈0.8–1.6 km) between commercial farms.' }),
      Object.freeze({ id: 'ps', kind: 'breeder', meters: { min: 5 * MILE_M }, appliesTo: ['breeder'], status: P, source_label: LECTURE('Biosecurity.pdf'), note: '5 miles (≈8 km) — Parent Stock.' }),
      Object.freeze({ id: 'gps', kind: 'breeder', meters: { min: 30 * MILE_M }, appliesTo: [], status: P, source_label: LECTURE('Biosecurity.pdf'), note: '30 miles (≈48 km) — Grand Parent Stock.' }),
    ]),
  }),
})

export const SEPARATION_STANDARD_IDS = Object.freeze(['guide', 'policy', 'lecture'])
