// Faster prescriptions for busy vets: farmers and medicines from the vet's own earlier prescriptions,
// sign chips and disease names. UI-free, unit-tested (tests/rxQuickFill.test.js).
// Android twin: lib/features/more/rx_quick_fill.dart (same rules, same test cases).

import { normalizeServerMedication } from './prescriptionSync.js'
import { normalizeBilingualSearchText } from '../data/bangladeshLocations.js'

const text = (value) => (value === null || value === undefined ? '' : String(value).trim())
const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase()

/** The signs vets write most, as chips. Codes from dxSignLexicon.json, so both apps use one wording. */
export const RX_SIGN_CODES = [
  'dullness', 'low_feed', 'high_mortality', 'sudden_death', 'watery_diarrhoea', 'bloody_droppings', 'white_droppings', 'green_droppings',
  'gasping', 'rales', 'swollen_face', 'egg_drop', 'twisted_neck', 'paralysis', 'lameness', 'weight_loss',
]

/** Follow-up buttons: days from today. */
export const RX_FOLLOW_UP_DAYS = [3, 5, 7, 14]

/** Local date (yyyy-mm-dd) some days from now. */
export function followUpDate(days, now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
}

/** A saved prescription of either app (server row, this device's log or a draft) in one shape. */
function readRecord(raw) {
  const flock = raw?.patient_flock_data && typeof raw.patient_flock_data === 'object' ? raw.patient_flock_data : raw?.prescription || raw || {}
  return {
    at: text(raw?.created_at || raw?.createdAt || raw?.timestamp || raw?.savedAt),
    farmerName: text(flock.farmerName),
    farmName: text(flock.farmName),
    district: text(flock.district),
    upazila: text(flock.upazila),
    birdType: text(flock.birdType || flock.flockType),
    medications: (Array.isArray(raw?.medications) ? raw.medications : []).map(normalizeServerMedication).filter((m) => m.name),
  }
}

function newestFirst(records) {
  return (Array.isArray(records) ? records : []).map(readRecord).sort((a, b) => b.at.localeCompare(a.at))
}

/** Farmers of earlier prescriptions, newest first. Age, weight and bird count change, so they are not reused. */
export function recentFarmers(records, limit = 5) {
  const seen = new Set()
  const out = []
  for (const { farmerName, farmName, district, upazila, birdType } of newestFirst(records)) {
    const key = `${farmerName}|${farmName}`.toLowerCase()
    if (!farmerName || seen.has(key)) continue
    seen.add(key)
    out.push({ farmerName, farmName, district, upazila, birdType })
    if (out.length === limit) break
  }
  return out
}

/**
 * Medicines of earlier prescriptions, newest first. The dose, days and withdrawal time come along only
 * when that prescription was for the same kind of bird; for another bird the vet writes them again.
 */
export function recentMedicines(records, { birdType = '', limit = 8 } = {}) {
  const list = newestFirst(records)
  const out = new Map()
  for (const pass of ['same', 'any']) {
    for (const record of list) {
      const matches = Boolean(birdType) && same(record.birdType, birdType)
      if (pass === 'same' && !matches) continue
      for (const m of record.medications) {
        const key = m.name.toLowerCase()
        if (out.has(key)) continue
        out.set(key, {
          name: m.name,
          genericName: m.genericName,
          company: m.company,
          route: m.route,
          frequency: matches ? m.frequency : '',
          dosage: matches ? m.dosage : '',
          duration: matches ? m.duration : '',
          durationType: matches ? (m.durationType || 'Days') : 'Days',
          withdrawal: matches ? m.withdrawal : '',
          sameBird: matches,
        })
      }
    }
  }
  return [...out.values()].slice(0, limit)
}

function matchScore(names, query) {
  const list = names.map(normalizeBilingualSearchText).filter(Boolean)
  if (list.some((name) => name.startsWith(query))) return 0
  if (list.some((name) => name.split(/[\s(/-]+/).some((word) => word.startsWith(query)))) return 1
  return list.some((name) => query.length > 2 && name.includes(query)) ? 2 : -1
}

/** Diseases by English name, Bangla name or common name ("gumboro"). diseases: the reference bundle. */
export function searchDiseases(diseases, query, language = 'en', limit = 6) {
  const q = normalizeBilingualSearchText(query)
  if (!q) return []
  return Object.entries(diseases || {})
    .map(([slug, d]) => ({ slug, name: language === 'bn' ? d.name_bn || d.name_en : d.name_en, other: language === 'bn' ? d.name_en : d.name_bn, score: matchScore([d.name_en, d.name_bn, ...(d.aliases || [])], q) }))
    .filter((d) => d.score >= 0 && d.name && normalizeBilingualSearchText(d.name) !== q)
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map(({ slug, name, other }) => ({ slug, name, other }))
}

/** Medicines of the built-in list by trade or generic name. */
export function searchMedicines(entries, query, limit = 7) {
  const q = normalizeBilingualSearchText(query)
  if (!q) return []
  return (entries || [])
    .map((entry) => {
      const trade = matchScore([entry.tradeName], q)
      const generic = matchScore([entry.genericName], q)
      return { entry, score: trade >= 0 ? trade : generic >= 0 ? generic + 3 : -1 }
    })
    .filter((x) => x.score >= 0)
    .sort((a, b) => a.score - b.score || a.entry.tradeName.localeCompare(b.entry.tradeName))
    .slice(0, limit)
    .map((x) => x.entry)
}
