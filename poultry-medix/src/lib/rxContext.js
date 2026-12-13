/**
 * Flock context for prescription OCR and manual drug search (state helpers for RxContextForm).
 */
import { BD_DIVISIONS, resolveDistrictRecord } from '../data/bangladeshLocations.js'
import { PRESCRIBER_TYPES, PRODUCTION_TYPES } from './rxAudit.js'

export const EMPTY_RX_CONTEXT = {
  prescribedBy: '',
  productionType: '',
  targetDisease: '',
  location: { source: 'none', latitude: null, longitude: null, district: '', upazila: '', unionName: '' },
}

const STORAGE_KEY = 'poultrymedix:rx-context'

/** The last context is kept for this browser session so repeat checks for one flock are quick. */
export function loadRxContext() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null')
    return saved && typeof saved === 'object' ? { ...EMPTY_RX_CONTEXT, ...saved, location: { ...EMPTY_RX_CONTEXT.location, ...saved.location } } : EMPTY_RX_CONTEXT
  } catch {
    return EMPTY_RX_CONTEXT
  }
}

export function saveRxContext(value) {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value)) } catch { /* private mode */ }
}

export function isRxContextComplete(value) {
  return PRESCRIBER_TYPES.includes(value?.prescribedBy) && PRODUCTION_TYPES.includes(value?.productionType) && String(value?.targetDisease || '').trim().length >= 2
}

/** Shape sent to /api/rx/extract and /api/rx/withdrawal. */
export function toRxContextPayload(value, language) {
  const location = value.location || {}
  const district = resolveDistrictRecord(location.district)
  const division = district ? BD_DIVISIONS.find((item) => item.id === district.divisionId) : null
  const hasArea = Boolean(district || location.latitude != null)
  return {
    prescribedBy: value.prescribedBy,
    productionType: value.productionType,
    targetDisease: String(value.targetDisease || '').trim(),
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

