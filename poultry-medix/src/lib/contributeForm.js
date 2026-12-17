/**
 * Contribute screen rules (docs/ROLE_NAVIGATION_SPEC.md): location is mandatory (District + Upazila,
 * or a GPS / map pin), the description is optional, and a contribution needs at least one of photo /
 * sound / file, book correction or description. Pure helpers, unit-tested in tests/contributeForm.test.js.
 */

export const EMPTY_CONTRIBUTION_LOCATION = Object.freeze({ district: '', upazila: '', latitude: null, longitude: null, source: '' })
export const EMPTY_BOOK_REFERENCE = Object.freeze({ title: '', edition: '', page: '', correctedText: '' })

const finite = (v) => v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v))

/** True when the contributor gave District + Upazila, or a GPS / map-pin point. */
export function hasContributionLocation(location) {
  if (!location) return false
  if (finite(location.latitude) && finite(location.longitude)) return true
  return Boolean(String(location.district || '').trim() && String(location.upazila || '').trim())
}

/** Vet roles see the book reference & errata fields first. */
export function showBookFieldsFirst(role) {
  return ['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET'].includes(String(role || '').toUpperCase())
}

/** Trimmed book reference, or null when nothing was filled in. */
export function normalizeBookReference(book) {
  const out = {
    title: String(book?.title || '').trim(),
    edition: String(book?.edition || '').trim(),
    page: String(book?.page || '').trim(),
    correctedText: String(book?.correctedText || '').trim(),
  }
  return Object.values(out).some(Boolean) ? out : null
}

/** At least one of: a file (photo / sound / video / document), a book correction, or a description. */
export function hasContributionContent({ files = [], book = null, description = '' } = {}) {
  return files.length > 0 || Boolean(normalizeBookReference(book)?.correctedText) || Boolean(String(description || '').trim())
}

/** Approximate (2-decimal) point stored with the submission, from the pin / GPS or the area centroid. */
export function approximatePoint(location, centroid = null) {
  if (finite(location?.latitude) && finite(location?.longitude)) {
    return { latitude: Number(Number(location.latitude).toFixed(2)), longitude: Number(Number(location.longitude).toFixed(2)) }
  }
  if (centroid && finite(centroid.lat) && finite(centroid.lng)) {
    return { latitude: Number(Number(centroid.lat).toFixed(2)), longitude: Number(Number(centroid.lng).toFixed(2)) }
  }
  return { latitude: null, longitude: null }
}

/** A book fix with some fields filled but not both the book title and the corrected text. */
export function isBookReferenceIncomplete(book) {
  const ref = normalizeBookReference(book)
  return Boolean(ref) && !(ref.title && ref.correctedText)
}

/**
 * A clinical-signs report needs a flock name only when it is text-only: a photo, a sound or a
 * complete book fix stands in for it (same rule as the Android contributeBlocker).
 */
export function needsFlockLabel({ clinicalSignsTopic = false, flockLabel = '', files = [], book = null } = {}) {
  if (!clinicalSignsTopic || String(flockLabel || '').trim()) return false
  if (files.length > 0) return false
  const ref = normalizeBookReference(book)
  return !(ref?.title && ref?.correctedText)
}

/** Splits picked files into photos, sounds and other files (PDF / video), keeping each file's index. */
export function groupContributionFiles(files = []) {
  const groups = { photos: [], sounds: [], others: [] }
  files.forEach((file, index) => {
    const type = String(file?.type || '')
    const group = type.startsWith('image/') ? 'photos' : type.startsWith('audio/') ? 'sounds' : 'others'
    groups[group].push({ file, index })
  })
  return groups
}
