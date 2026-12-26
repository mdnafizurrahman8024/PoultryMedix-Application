/**
 * Flock context for prescription OCR and "used on a flock" antibiotic searches (state helpers for
 * RxContextSheet). Required: who gave the medicine and the bird type. Optional: clinical signs,
 * suspected disease, location (auto-filled), a saved shed. Same rules as Android RxContext.
 */
import { BD_DIVISIONS, resolveDistrictRecord } from '../data/bangladeshLocations.js'
import { PRESCRIBER_TYPES, PRODUCTION_TYPES } from './rxAudit.js'

export const EMPTY_RX_LOCATION = { source: 'none', latitude: null, longitude: null, district: '', upazila: '', unionName: '' }

export const EMPTY_RX_CONTEXT = {
  prescribedBy: '',
  productionType: '',
  clinicalSigns: '',
  suspectedDisease: '',
  shedId: '',
  // "Use same flock details for this session": later scans / flock searches skip the sheet.
  sameForSession: false,
  location: EMPTY_RX_LOCATION,
}

const STORAGE_KEY = 'poultrymedix:rx-context'

/** The last context is kept for this browser session so repeat checks for one flock are quick. */
export function loadRxContext() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null')
    if (!saved || typeof saved !== 'object') return EMPTY_RX_CONTEXT
    // Older sessions kept one "targetDisease" text: carry it over as the clinical signs.
    const legacySigns = typeof saved.targetDisease === 'string' && !saved.clinicalSigns ? saved.targetDisease : ''
    const rest = { ...saved }
    delete rest.targetDisease
    return { ...EMPTY_RX_CONTEXT, ...rest, clinicalSigns: rest.clinicalSigns || legacySigns, location: { ...EMPTY_RX_LOCATION, ...saved.location } }
  } catch {
    return EMPTY_RX_CONTEXT
  }
}

export function saveRxContext(value) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value)) } catch { /* private mode */ }
}

/** Required answers only: who gave the medicine and the bird type (signs / disease are optional). */
export function isRxContextComplete(value) {
  return PRESCRIBER_TYPES.includes(value?.prescribedBy) && PRODUCTION_TYPES.includes(value?.productionType)
}

/** Skip the sheet: "same details for this session" is ticked and the required answers are there. */
export function isRxContextReusable(value) {
  return Boolean(value?.sameForSession) && isRxContextComplete(value)
}

/** One text for the server's targetDisease (suspected disease first, then the signs), ≤ 300 chars. */
export function rxTargetDisease(value) {
  return [value?.suspectedDisease, value?.clinicalSigns]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(' — ')
    .slice(0, 300)
}

/** Short place text ("Union, Upazila, District" or the pinned point); '' when not set. */
export function rxLocationLabel(location, language) {
  if (!location) return ''
  const district = resolveDistrictRecord(location.district)
  const parts = [
    location.unionName,
    location.upazila,
    district ? (language === 'bn' ? district.nameBn : district.nameEn) : location.district,
  ].filter(Boolean)
  if (parts.length) return parts.join(', ')
  if (location.latitude != null && location.longitude != null) return `${Number(location.latitude).toFixed(3)}, ${Number(location.longitude).toFixed(3)}`
  return ''
}

export function hasRxLocation(location) {
  return Boolean(location?.district || location?.latitude != null)
}

/** The signed-in profile's area as a location, or null when the profile has none. */
export function profileRxLocation(profile) {
  if (!profile?.district) return null
  const lat = Number(profile.latitude)
  const lng = Number(profile.longitude)
  const hasPoint = profile.latitude != null && Number.isFinite(lat) && Number.isFinite(lng)
  return {
    source: 'profile',
    latitude: hasPoint ? lat : null,
    longitude: hasPoint ? lng : null,
    district: profile.district || '',
    upazila: profile.upazila || '',
    unionName: profile.union_name || '',
  }
}

/**
 * Saved-shed species → Rx bird type. Only exact equivalents: a Layer shed does not say whether the
 * hens are laying (egg withdrawal depends on it), and Desi / Pigeon have no Rx bird type.
 */
export function productionTypeForShedSpecies(species) {
  return { Broiler: 'broiler', Sonali: 'sonali', Duck: 'duck' }[species] || null
}

/** Shape sent to /api/rx/extract, /api/rx/confirm and /api/rx/withdrawal. */
export function toRxContextPayload(value, language) {
  const location = value.location || {}
  const district = resolveDistrictRecord(location.district)
  const division = district ? BD_DIVISIONS.find((item) => item.id === district.divisionId) : null
  const hasArea = Boolean(district || location.latitude != null)
  return {
    // The flock form is only opened for a check made to treat birds.
    purpose: 'treatment',
    prescribedBy: value.prescribedBy,
    productionType: value.productionType,
    targetDisease: rxTargetDisease(value),
    platform: 'web',
    appLanguage: language === 'bn' ? 'bn' : 'en',
    location: hasArea ? {
      source: location.source || 'ulo_select',
      latitude: location.latitude,
      longitude: location.longitude,
      division: division?.nameEn || '',
      district: district?.nameEn || '',
      upazila: location.upazila || '',
      unionName: location.unionName || '',
      uloName: location.upazila ? `${location.upazila} Upazila Livestock Office` : '',
    } : { source: 'none' },
  }
}
