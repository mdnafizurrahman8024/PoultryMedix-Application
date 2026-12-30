/**
 * The medicine list for the three vet roles (Home card `formulary`): one entry per generic with its
 * label dose, withdrawal and trade names, from the offline drug knowledge base (the same data the
 * prescription check and the calculator use). Farmers do not get this list.
 * Same rules as the Android lib/features/rxscan/medicine_list.dart. Unit-tested: tests/medicineList.test.js.
 */
import { MEDICINE_NAMES_BN } from './medicineNamesBn.js'
import { isBanned, parseLabelDose } from './doseWithdrawal.js'

export const MEDICINE_CATEGORIES = Object.freeze(['antibiotic', 'anticoccidial', 'antipyretic_anti_inflammatory', 'respiratory_support', 'antiviral_immune_support', 'vitamin_mineral_gut_health'])

const VET_ROLES = new Set(['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET'])
export function showsMedicineList(role) {
  return VET_ROLES.has(String(role || '').toUpperCase())
}

const low = (value) => String(value || '').toLowerCase()
const bnNames = (name) => MEDICINE_NAMES_BN[low(name)] || []

/** True when two dose texts cannot both be right: another way of giving it, or ranges that do not meet (notes in brackets left out). */
export function dosesDiffer(a, b) {
  const [x, y] = [a, b].map((text) => parseLabelDose(String(text || '').replace(/\([^)]*\)/g, '')))
  if (!x.usable || !y.usable) return false
  return x.kind !== y.kind || x.perUnitMin > y.perUnitMax + 1e-9 || y.perUnitMin > x.perUnitMax + 1e-9
}

/** Every medicine as { key, name, sub, category, status, dose, use, brands, differ, antimicrobial }, by name, banned last. */
export function buildMedicineList(kb) {
  const products = (kb?.products || []).filter((p) => p.record_status !== 'retired')
  const brandOf = (p) => ({ names: p.trade_names || [], companies: p.companies || [], pack: p.pack_size || '', price: p.approx_mrp_bdt || '', dose: p.standard_dose || '', label: p.generic_label || '', pending: p.record_status === 'pending_review' })
  const out = []
  const known = new Set()
  for (const a of kb?.antimicrobials || []) {
    known.add(a.slug)
    const own = products.filter((p) => p.antimicrobial_slug === a.slug)
    const banned = isBanned(a)
    const dose = banned ? '' : a.standard_dose || own.find((p) => p.standard_dose)?.standard_dose || ''
    out.push({
      key: a.slug, name: a.generic_name, sub: a.drug_class || '', status: a.bd_status || 'unknown', dose, use: a.indications || '',
      category: /^anticoccidial/i.test(a.drug_class || '') ? 'anticoccidial' : 'antibiotic',
      brands: banned ? [] : own.map(brandOf), differ: own.some((p) => dosesDiffer(dose, p.standard_dose)), antimicrobial: a, synonyms: a.synonyms || [],
    })
  }
  for (const p of products) {
    if (known.has(p.antimicrobial_slug)) continue
    const unnamed = /^not stated/i.test(p.generic_label || '')
    out.push({
      key: p.slug, name: unnamed ? (p.trade_names || [])[0] || p.slug : p.generic_label, sub: '', status: '', dose: p.standard_dose || '', use: '',
      category: p.category, brands: [brandOf(p)], differ: false, antimicrobial: null, synonyms: [],
    })
  }
  return out.sort((a, b) => (a.status === 'banned') - (b.status === 'banned') || (low(a.name) < low(b.name) ? -1 : 1))
}

/** Filters by category ('' = all, 'banned' = only banned) and by generic, trade, company, class or Bangla name. */
export function filterMedicineList(list, query = '', category = '') {
  const q = low(query).trim()
  return list.filter((m) => {
    if (category === 'banned' ? m.status !== 'banned' : category && m.category !== category) return false
    if (!q) return true
    const names = [m.name, m.sub, m.use, ...m.synonyms, ...m.brands.flatMap((b) => [b.label, ...b.names, ...b.companies])]
    return [...names, ...[m.name, ...m.synonyms, ...m.brands.flatMap((b) => b.names)].flatMap(bnNames)].some((n) => low(n).includes(q))
  })
}
