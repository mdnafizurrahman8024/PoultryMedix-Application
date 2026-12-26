/**
 * Medicine-use research graphs: turns the reply of the database function rx_use_summary into what the
 * page shows. Pure (no network). The Android app has the same rules (lib/features/outbreak/medicine_use.dart).
 *
 * The database counts medicines that app users said were given, medicines in approved prescriptions and
 * verified contributions (lib/dataSources.js), only from people who agreed to share data for research,
 * and leaves out every group with fewer than 3 people.
 */
import { MIA_TIERS, miaTier } from './stewardship.js'

export const USE_SECTIONS = ['antibiotic', 'banned', 'district', 'month', 'disease', 'sign', 'source', 'prescriber', 'bird', 'kind', 'total', 'answer']
export const USE_PERIODS = [30, 90, 365]
export const USE_TOP = 8

/** Columns of the team's medicine-use file (rx_use_export). */
export const USE_EXPORT_COLUMNS = ['month_start', 'district', 'source', 'medicine_kind', 'generic', 'prescribed_by', 'banned', 'treatments', 'users', 'median_days', 'birds_treated']

const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0)
const sum = (rows) => rows.reduce((total, row) => total + row.count, 0)

function cells(raw) {
  return (Array.isArray(raw) ? raw : [])
    .map((row) => ({ key: String(row?.key ?? '').trim(), count: Math.floor(Number(row?.count)) }))
    .filter((row) => row.key && row.count > 0)
    .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
}

/** Every month from the first to the last shown one; a month that was left out has count null (not zero). */
export function fillMonths(rows) {
  const known = new Map(rows.filter((row) => /^\d{4}-(0[1-9]|1[0-2])$/.test(row.key)).map((row) => [row.key, row.count]))
  const keys = [...known.keys()].sort()
  if (!keys.length) return []
  const out = []
  let [year, month] = keys[0].split('-').map(Number)
  for (let i = 0; i < 36; i += 1) {
    const key = `${year}-${String(month).padStart(2, '0')}`
    out.push({ key, count: known.get(key) ?? null })
    if (key === keys[keys.length - 1]) break
    month += 1
    if (month > 12) { month = 1; year += 1 }
  }
  return out
}

/** The largest rows; the rest are added up under the key 'rest'. */
export function topRows(rows, limit = USE_TOP) {
  if (rows.length <= limit + 1) return rows
  return [...rows.slice(0, limit), { key: 'rest', count: sum(rows.slice(limit)) }]
}

export function readMedicineUse(raw) {
  const s = Object.fromEntries(USE_SECTIONS.map((name) => [name, cells(raw?.[name])]))
  const total = (key) => s.total.find((row) => row.key === key)?.count || 0
  const antibiotics = total('antibiotic')
  const unknown = s.prescriber.find((row) => row.key === 'unknown')?.count || 0
  const noVet = sum(s.prescriber.filter((row) => !['registered_vet', 'unknown'].includes(row.key)))
  const named = s.antibiotic.filter((row) => row.key !== 'banned_other')
  const uses = sum(named)
  const atLeast = sum(s.prescriber) < antibiotics
  return {
    hasData: antibiotics > 0,
    antibiotics,
    medicines: total('all'),
    // Groups below 3 users are missing from the reply, so the share without a vet can be higher.
    withoutVet: {
      count: noVet,
      percentage: percent(noVet, antibiotics - unknown),
      atLeast,
      // Unknown when nobody said who gave it, or when every group without a vet may be a hidden one.
      known: antibiotics - unknown > 0 && s.prescriber.some((row) => row.key !== 'unknown') && !(noVet === 0 && atLeast),
    },
    banned: sum(s.banned),
    bannedNames: s.banned.map((row) => row.key),
    tiers: [...MIA_TIERS, 'none'].map((tier) => {
      const count = sum(named.filter((row) => (miaTier(row.key) || 'none') === tier))
      return { key: tier, count, percentage: percent(count, uses) }
    }),
    byAntibiotic: topRows(s.antibiotic),
    byMonth: fillMonths(s.month),
    byDisease: topRows(s.disease),
    bySign: topRows(s.sign),
    byDistrict: topRows(s.district),
    districts: s.district.map((row) => row.key).sort(),
    bySource: s.source,
    byPrescriber: s.prescriber,
    byBird: s.bird,
    byKind: s.kind,
    answers: s.answer,
  }
}
