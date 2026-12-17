/**
 * Contribute screen rules (docs/ROLE_NAVIGATION_SPEC.md): three steps (Flock & signs → Photos & audio →
 * Location), location is mandatory (District + Upazila, or a GPS / map pin), the description is
 * optional, and a report needs a flock identifier OR at least one photo / sound clip. Photos and clips
 * are counted separately (max 4 photos, max 3 clips, 15 MB for every attachment together).
 * Pure helpers, unit-tested in tests/contributeForm.test.js.
 */

import { calculateCurrentAgeDays } from './shedManager.js'

export const EMPTY_CONTRIBUTION_LOCATION = Object.freeze({ district: '', upazila: '', latitude: null, longitude: null, source: '' })

export const CONTRIBUTE_LIMITS = Object.freeze({
  maxPhotos: 4,
  maxClips: 3,
  maxOtherFiles: 4,
  maxFileBytes: 8 * 1024 * 1024,
  maxTotalBytes: 15 * 1024 * 1024,
})

/** Last fingerprints of sent reports, per user: { [userId]: string[] } (newest first, at most 20). */
export const CONTRIBUTE_FINGERPRINTS_KEY = 'poultrymedix_contribute_fingerprints_v1'
export const CONTRIBUTE_FINGERPRINT_LIMIT = 20

const finite = (v) => v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v))

/** True when the contributor gave District + Upazila, or a GPS / map-pin point. */
export function hasContributionLocation(location) {
  if (!location) return false
  if (finite(location.latitude) && finite(location.longitude)) return true
  return Boolean(String(location.district || '').trim() && String(location.upazila || '').trim())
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

/** 'photo' (image/*), 'clip' (audio/*) or 'other' (PDF / video). */
export function contributionFileKind(file) {
  const type = String(file?.type || '')
  if (type.startsWith('image/')) return 'photo'
  if (type.startsWith('audio/')) return 'clip'
  return 'other'
}

/**
 * A report needs a flock identifier OR at least one photo / sound clip (same rule as the Android
 * contributeBlocker). Other files (PDF / video) do not stand in for the flock identifier.
 */
export function needsFlockLabel({ flockLabel = '', files = [] } = {}) {
  if (String(flockLabel || '').trim()) return false
  return !(Array.isArray(files) ? files : []).some((file) => contributionFileKind(file) !== 'other')
}

/** Splits picked files into photos, sounds and other files (PDF / video), keeping each file's index. */
export function groupContributionFiles(files = []) {
  const groups = { photos: [], sounds: [], others: [] }
  files.forEach((file, index) => {
    const kind = contributionFileKind(file)
    const group = kind === 'photo' ? 'photos' : kind === 'clip' ? 'sounds' : 'others'
    groups[group].push({ file, index })
  })
  return groups
}

/** Counts and bytes per kind: the photo card counts photos only, the sound card clips only. */
export function summarizeContributionMedia(files = []) {
  const out = {
    photos: { count: 0, bytes: 0 },
    clips: { count: 0, bytes: 0 },
    others: { count: 0, bytes: 0 },
    totalBytes: 0,
  }
  for (const file of Array.isArray(files) ? files : []) {
    const size = Math.max(0, Number(file?.size) || 0)
    const bucket = { photo: out.photos, clip: out.clips, other: out.others }[contributionFileKind(file)]
    bucket.count += 1
    bucket.bytes += size
    out.totalBytes += size
  }
  return out
}

/** Bytes → MB with one decimal ("0.2"). */
export function bytesToMb(bytes) {
  return (Math.max(0, Number(bytes) || 0) / (1024 * 1024)).toFixed(1)
}

/**
 * Can this file be added to the current list? '' when yes, otherwise the reason:
 * 'unsupported' | 'fileTooLarge' | 'duplicate' | 'maxPhotos' | 'maxClips' | 'maxFiles' | 'totalTooLarge'.
 * New photos / clips are appended; the 15 MB limit covers every attachment together.
 */
export function checkContributionFile(files, file, { isSupported = () => true, limits = CONTRIBUTE_LIMITS } = {}) {
  const list = Array.isArray(files) ? files : []
  if (!file || !isSupported(file)) return 'unsupported'
  const size = Math.max(0, Number(file.size) || 0)
  if (size > limits.maxFileBytes) return 'fileTooLarge'
  if (list.some((item) => item.name === file.name && item.size === file.size)) return 'duplicate'
  const summary = summarizeContributionMedia(list)
  const kind = contributionFileKind(file)
  if (kind === 'photo' && summary.photos.count >= limits.maxPhotos) return 'maxPhotos'
  if (kind === 'clip' && summary.clips.count >= limits.maxClips) return 'maxClips'
  if (kind === 'other' && summary.others.count >= limits.maxOtherFiles) return 'maxFiles'
  if (summary.totalBytes + size > limits.maxTotalBytes) return 'totalTooLarge'
  return ''
}

/** Clip length as mm:ss, or "—" when unknown (picked files whose length the browser can't read). */
export function formatClipDuration(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value < 0) return '—'
  const whole = Math.round(value)
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------------------------------
// Saved shed → flock fields (step 1 "Select saved shed").

/** Shed species → the form's bird type (meat / egg / dual-purpose); unknown species leave it alone. */
export const SHED_SPECIES_BIRD_TYPE = Object.freeze({
  Broiler: 'meat',
  Layer: 'egg',
  Sonali: 'dual-purpose',
  'Desi / Native': 'dual-purpose',
})

/** The shed's current age in days, or null when it can't be known. */
export function shedAgeDays(shed) {
  if (!shed) return null
  if (finite(shed.currentAgeDays) && Number(shed.currentAgeDays) >= 0) return Math.floor(Number(shed.currentAgeDays))
  if (finite(shed.placementTimestamp) || finite(shed.initialAgeDays)) return calculateCurrentAgeDays(shed)
  return null
}

/** "<Shed name> - <species>" plus " · Day {age}" when the age is known. */
export function shedFlockIdentifier(shed, { speciesLabel, dayWord = 'Day' } = {}) {
  if (!shed) return ''
  const name = String(shed.name || '').trim()
  const species = String(speciesLabel || shed.species || '').trim()
  const base = [name, species].filter(Boolean).join(' - ')
  const age = shedAgeDays(shed)
  return (age != null ? `${base} · ${dayWord} ${age}` : base).slice(0, 120)
}

/**
 * Only fields that exist on the Contribute form: flockLabel, speciesBreed, birdType, age (+ ageUnit
 * 'days'), flockSize. Missing shed attributes are left out (the current values stay).
 */
export function shedToFlockFields(shed, { speciesLabel, dayWord = 'Day' } = {}) {
  if (!shed) return {}
  const out = { flockLabel: shedFlockIdentifier(shed, { speciesLabel, dayWord }) }
  const species = String(speciesLabel || shed.species || '').trim()
  if (species) out.speciesBreed = species
  const birdType = SHED_SPECIES_BIRD_TYPE[shed.species]
  if (birdType) out.birdType = birdType
  const age = shedAgeDays(shed)
  if (age != null) {
    out.age = String(age)
    out.ageUnit = 'days'
  }
  const birds = Math.floor(Number(shed.birdCount))
  if (Number.isFinite(birds) && birds > 0) out.flockSize = String(birds)
  return out
}

// ---------------------------------------------------------------------------------------------------
// Identical-duplicate guard: a fingerprint of the text fields, topic, location and each attachment's
// name + size. Only an exact repeat is blocked; any change makes a new report.

const normText = (value) => String(value ?? '').toLocaleLowerCase().replace(/\s+/g, ' ').trim()

function normValue(value) {
  if (Array.isArray(value)) return value.map(normText).sort().join('|')
  if (typeof value === 'boolean') return value ? '1' : '0'
  return normText(value)
}

/** cyrb53 — a short, stable 53-bit string hash (not for security, only to compare reports). */
function hashString(text) {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

export function contributionFingerprint({ topic = '', fields = {}, location = {}, files = [] } = {}) {
  const fieldPart = Object.keys(fields || {}).sort().map((key) => `${key}=${normValue(fields[key])}`).join(';')
  const point = (value) => (finite(value) ? Number(value).toFixed(3) : '')
  const locationPart = [normText(location?.district), normText(location?.upazila), point(location?.latitude), point(location?.longitude)].join(',')
  const filePart = (Array.isArray(files) ? files : [])
    .map((file) => `${normText(file?.name)}:${Math.max(0, Number(file?.size) || 0)}`)
    .sort()
    .join('|')
  return `fp-${hashString([normText(topic), fieldPart, locationPart, filePart].join('#'))}`
}

/** Newest first, no repeats, at most `limit`. */
export function rememberFingerprint(list, fingerprint, limit = CONTRIBUTE_FINGERPRINT_LIMIT) {
  const current = Array.isArray(list) ? list.filter((item) => item && item !== fingerprint) : []
  return fingerprint ? [fingerprint, ...current].slice(0, limit) : current.slice(0, limit)
}

export function isDuplicateFingerprint(list, fingerprint) {
  return Boolean(fingerprint) && Array.isArray(list) && list.includes(fingerprint)
}

function fingerprintMap(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(CONTRIBUTE_FINGERPRINTS_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** The user's last sent fingerprints (storage = window.localStorage or a test double). */
export function readContributeFingerprints(storage, userId = '') {
  const list = fingerprintMap(storage)[String(userId || 'local-device')]
  return Array.isArray(list) ? list.filter((item) => typeof item === 'string') : []
}

export function saveContributeFingerprint(storage, userId = '', fingerprint = '') {
  const key = String(userId || 'local-device')
  const map = fingerprintMap(storage)
  map[key] = rememberFingerprint(map[key], fingerprint)
  try {
    storage?.setItem(CONTRIBUTE_FINGERPRINTS_KEY, JSON.stringify(map))
  } catch {
    // Storage full: the server still accepts the report; only the duplicate guard is skipped.
  }
  return map[key]
}
