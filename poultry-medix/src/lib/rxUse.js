/**
 * "Was the medicine given?" after a check made to treat birds: one answer per record, with the days
 * for each medicine and the number of birds. Same rules as Android rx_use.dart and the database
 * function rx_record_use.
 */
export const RX_USE_STATUSES = ['given', 'not_yet', 'not_given']
export const RX_MAX_DAYS = 60
export const RX_MAX_BIRDS = 10_000_000

/** Whole number from typed text (Bangla or English digits, spaces and commas allowed). '' → null, bad → NaN. */
export function readCount(value) {
  const text = String(value ?? '').replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6)).replace(/[\s,]/g, '')
  if (!text) return null
  return /^\d{1,9}$/.test(text) ? Number(text) : NaN
}

const inRange = (value, max) => value === null || (Number.isInteger(value) && value >= 1 && value <= max)

/** Valid answer { status, birds, medicines: [{ index, days }] }, or null. */
export function parseRxUse(raw) {
  if (!RX_USE_STATUSES.includes(raw?.status)) return null
  if (raw.status !== 'given') return { status: raw.status, birds: null, medicines: [] }
  const birds = readCount(raw.birds)
  const medicines = (Array.isArray(raw.medicines) ? raw.medicines : []).slice(0, 12).map((item) => ({ index: Number(item?.index), days: readCount(item?.days) }))
  const ok = medicines.length > 0 && inRange(birds, RX_MAX_BIRDS)
    && medicines.every((item) => Number.isInteger(item.index) && item.index >= 0 && item.index < 12 && inRange(item.days, RX_MAX_DAYS))
  return ok ? { status: 'given', birds, medicines } : null
}

/** Label key for a medicine's kind in the database, or '' when it has none. */
export function rxCategoryKey(category) {
  return ['antibiotic', 'anticoccidial', 'antipyretic_anti_inflammatory', 'respiratory_support', 'antiviral_immune_support', 'vitamin_mineral_gut_health'].includes(category) ? `rxCat_${category}` : ''
}
