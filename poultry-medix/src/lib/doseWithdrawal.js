/**
 * Pure maths for the Dose & Withdrawal Calculator (docs/ROLE_NAVIGATION_SPEC.md). Mirrors the
 * Android app's lib/features/rxscan/dose_withdrawal.dart rule for rule, so both apps give the same
 * numbers and dates. No React or browser imports: unit-tested directly (tests/doseWithdrawal.test.js).
 */

const NUM = String.raw`(\d+(?:\.\d+)?)`
const RANGE = String.raw`${NUM}(?:\s*[–-]\s*${NUM})?`
const WATER_RE = new RegExp(String.raw`${RANGE}\s*(gm|g|ml|mg)(?:\s*or\s*ml)?\s*/\s*(?:${RANGE}\s*)?L\b`, 'i')
const BW_RE = new RegExp(String.raw`${RANGE}\s*(gm|g|ml|mg)\s*/\s*kg`, 'i')
const DAYS_RE = new RegExp(String.raw`${RANGE}\s*days?`, 'i')

export const DEFAULT_WATER_PER_BIRD_L = 0.25
export const DEFAULT_TREATMENT_DAYS = 5

const unitOf = (u) => (String(u).toLowerCase() === 'g' ? 'gm' : String(u).toLowerCase())

/**
 * Reads a `standard_dose` text: "1 gm / 3–5 L drinking water for 3–5 days", "2–5 gm / L",
 * "0.05–0.1 ml / kg Body Weight", "1 ml / 1 L D.W (2 Days)", "100–200 gm / ton feed".
 * kind: 'water' (amount per litre), 'bodyWeight' (per kg), 'feed' (per ton, text only) or 'unknown'.
 */
export function parseLabelDose(text) {
  const raw = String(text ?? '').trim()
  if (!raw || raw === 'null') return { kind: 'unknown', unit: '', perUnitMin: 0, perUnitMax: 0, days: null, raw: '', usable: false }
  let days = null
  const dm = DAYS_RE.exec(raw)
  if (dm) days = Math.round(Number(dm[2] ?? dm[1]))
  const base = { unit: '', perUnitMin: 0, perUnitMax: 0, days, raw }
  if (/\/\s*ton/i.test(raw)) return { ...base, kind: 'feed', usable: false }
  const bw = BW_RE.exec(raw)
  if (bw) {
    const a = Number(bw[1])
    const b = bw[2] == null ? a : Number(bw[2])
    return { ...base, kind: 'bodyWeight', unit: unitOf(bw[3]), perUnitMin: a, perUnitMax: b, usable: true }
  }
  const w = WATER_RE.exec(raw)
  if (w) {
    const a = Number(w[1])
    const b = w[2] == null ? a : Number(w[2])
    const l1 = w[4] == null ? 1 : Number(w[4])
    const l2 = w[5] == null ? l1 : Number(w[5])
    // Weakest: smallest amount in the most water; strongest: largest amount in the least water.
    return { ...base, kind: 'water', unit: unitOf(w[3]), perUnitMin: a / l2, perUnitMax: b / l1, usable: true }
  }
  return { ...base, kind: 'unknown', usable: false }
}

const BLOCKING = new Set(['not_recommended', 'prohibited', 'banned'])

/** Withdrawal for one tissue ('meat' | 'egg'): { status, days, blocksUse }. */
export function withdrawalFor(antimicrobial, tissue) {
  const rows = Array.isArray(antimicrobial?.withdrawal) ? antimicrobial.withdrawal : []
  for (const w of rows) {
    if (!w || w.tissue !== tissue) continue
    const status = String(w.status ?? 'unknown')
    if (status === 'zero') return { status: 'zero', days: 0, blocksUse: false }
    const d = w.days_max ?? w.days_min
    return { status, days: d == null ? null : Math.round(Number(d)), blocksUse: BLOCKING.has(status) }
  }
  return { status: 'unknown', days: null, blocksUse: false }
}

/** True when DGDA lists the antimicrobial as banned. */
export function isBanned(antimicrobial) {
  return antimicrobial?.bd_status === 'banned'
}

/** Local calendar day (time dropped). Accepts a Date or 'YYYY-MM-DD'. */
export function toDay(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const d = value instanceof Date ? value : new Date(value)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export function addDays(date, n) {
  const d = toDay(date)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
}

/** 'YYYY-MM-DD' of a local day. */
export function isoDay(date) {
  if (!date) return ''
  const d = toDay(date)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Days for the course: what the user typed, else the label's upper day count, else 5. */
export function defaultTreatmentDays(label) {
  return label?.days && label.days > 0 ? label.days : DEFAULT_TREATMENT_DAYS
}

/**
 * production: 'meat' | 'eggs' | 'both'. mgPerKg (number) switches to body-weight dosing of the active
 * ingredient in mg; otherwise the label dose is used (water: per litre of the flock's water;
 * bodyWeight: per kg of the flock's weight). Banned → amounts 0 and no sale dates.
 */
export function calculateDose({
  antimicrobial = null,
  label = parseLabelDose(''),
  birds = 0,
  avgWeightKg = 0,
  waterPerBirdL = DEFAULT_WATER_PER_BIRD_L,
  start = new Date(),
  days = DEFAULT_TREATMENT_DAYS,
  production = 'meat',
  mgPerKg = null,
} = {}) {
  const banned = isBanned(antimicrobial)
  const nBirds = Math.max(0, Number(birds) || 0)
  const water = nBirds * (Number(waterPerBirdL) || 0)
  const flockKg = nBirds * (Number(avgWeightKg) || 0)
  let min = 0
  let max = 0
  let unit = label?.unit || ''
  if (mgPerKg != null && mgPerKg !== '') {
    min = max = Number(mgPerKg) * flockKg
    unit = 'mg'
  } else if (label?.kind === 'water') {
    min = label.perUnitMin * water
    max = label.perUnitMax * water
  } else if (label?.kind === 'bodyWeight') {
    min = label.perUnitMin * flockKg
    max = label.perUnitMax * flockKg
  }
  if (banned) min = max = 0
  const courseDays = Math.max(1, Math.round(Number(days) || 1))
  const lastDay = addDays(start, courseDays - 1)
  const meat = withdrawalFor(antimicrobial, 'meat')
  const egg = withdrawalFor(antimicrobial, 'egg')
  const clear = (w) => (banned || w.blocksUse || w.days == null ? null : addDays(lastDay, w.days + 1))
  const meatClear = clear(meat)
  const eggClear = clear(egg)
  let safeFrom
  if (production === 'meat') safeFrom = meatClear
  else if (production === 'eggs') safeFrom = eggClear
  else safeFrom = meatClear == null || eggClear == null ? null : (meatClear > eggClear ? meatClear : eggClear)
  return {
    banned,
    waterLitres: water,
    flockKg,
    amountMin: min,
    amountMax: max,
    unit,
    lastDay,
    meat,
    egg,
    meatClear,
    eggClear,
    safeFrom,
  }
}

/** The generic with this slug as a picked row of the calculator, or null. */
export function pickedMedicine(kb, slug) {
  const a = (kb?.antimicrobials || []).find((x) => x.slug === slug)
  return a ? { key: `a:${a.slug}`, kind: 'antimicrobial', label: a.generic_name, sub: a.drug_class || '', standardDose: a.standard_dose || '', antimicrobial: a, product: null } : null
}

/** Antimicrobial + product rows matching a generic or trade name (case-insensitive, max `limit`). */
export function searchMedicines(kb, query, limit = 12) {
  const q = String(query || '').trim().toLowerCase()
  if (!kb || q.length < 2) return []
  const out = []
  const seen = new Set()
  for (const a of kb.antimicrobials || []) {
    const names = [a.generic_name, a.slug, ...(a.synonyms || [])].filter(Boolean).map((n) => String(n).toLowerCase())
    if (names.some((n) => n.includes(q))) {
      const key = `a:${a.slug}`
      if (!seen.has(key)) { seen.add(key); out.push({ key, kind: 'antimicrobial', label: a.generic_name, sub: a.drug_class || '', standardDose: a.standard_dose || '', antimicrobial: a, product: null }) }
    }
  }
  for (const p of kb.products || []) {
    const names = [p.generic_label, ...(p.trade_names || [])].filter(Boolean).map((n) => String(n).toLowerCase())
    if (!names.some((n) => n.includes(q))) continue
    const key = `p:${p.slug}`
    if (seen.has(key)) continue
    seen.add(key)
    const a = (kb.antimicrobials || []).find((x) => x.slug === p.antimicrobial_slug) || null
    out.push({
      key,
      kind: 'product',
      label: (p.trade_names || []).join(', ') || p.generic_label,
      sub: p.generic_label || '',
      standardDose: p.standard_dose || a?.standard_dose || '',
      antimicrobial: a,
      product: p,
    })
  }
  return out.slice(0, limit)
}

/** Amount text: '1.25' style (≤2 decimals), range 'a–b' when they differ. */
export function formatAmountRange(min, max) {
  const f = (n) => (Math.round(n * 100) / 100).toString()
  return Math.abs(min - max) < 1e-9 ? f(min) : `${f(min)}–${f(max)}`
}
