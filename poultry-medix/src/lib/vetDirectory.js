/**
 * PoultryMedix veterinarian directory: the real doctors farmers can book.
 *
 * Server: public.vet_directory, read through the list_vet_directory() RPC
 * (supabase/migrations/202612240001_real_vet_directory_and_case_counts.sql).
 * REAL_VETS is the same list bundled with the app; it is used offline, for the Dev Guest and while the
 * RPC is not deployed. Server rows win (merge by id; the server case count wins). No demo doctors,
 * no invented case counts and no invented field experience.
 * Keep in step with the Flutter app (lib/features/care/vet_directory.dart).
 */

export const VET_DIRECTORY_CACHE_KEY = 'poultrymedix_vet_directory_v1'
export const COUNTED_CASE_BOOKINGS_KEY = 'poultrymedix_counted_case_bookings_v1'
export const VET_DIRECTORY_REFRESH_MS = 60_000
export const VET_IMAGE_EXTENSIONS = Object.freeze(['jpg', 'png', 'webp'])
export const BOOKING_ID_RE = /^[A-Za-z0-9-]{4,80}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ID_RE = /^[a-z0-9_]{3,60}$/

// PostgREST / Postgres codes for "this RPC / table / column is not deployed yet".
const SERVER_NOT_READY_CODES = new Set(['PGRST202', 'PGRST205', 'PGRST204', '42P01', '42883', '42703'])

const vet = (row) => Object.freeze({
  field_experience: '',
  field_experience_bn: '',
  is_available: true,
  completed_cases_count: 0,
  linked: false,
  is_me: false,
  ...row,
})

/** The four PoultryMedix veterinarians, exactly as seeded on the server. Cases start at 0. */
export const REAL_VETS = Object.freeze([
  vet({
    id: 'dr_raj_kumar_kundu',
    full_name: 'Dr. Raj Kumar Kundu',
    full_name_bn: 'ডা. রাজ কুমার কুণ্ডু',
    bvc_reg_no: '10809',
    qualification: 'MS in Gynaecology (Fellow), DVM (RU)',
    qualification_bn: 'এমএস (গাইনোকোলজি) (ফেলো), ডিভিএম (রাবি)',
    image_key: 'dr_raj_kumar_kundu',
    gender: 'male',
  }),
  vet({
    id: 'dr_md_niamot_ali',
    full_name: 'Dr. Md. Niamot Ali',
    full_name_bn: 'ডা. মো. নিয়ামত আলী',
    bvc_reg_no: '10033',
    qualification: 'DVM (RU), MS in Surgery (Fellow)',
    qualification_bn: 'ডিভিএম (রাবি), এমএস (সার্জারি) (ফেলো)',
    image_key: 'dr_md_niamot_ali',
    gender: 'male',
  }),
  vet({
    id: 'dr_md_arafat_hossain',
    full_name: 'Dr. Md. Arafat Hossain',
    full_name_bn: 'ডা. মো. আরাফাত হোসেন',
    bvc_reg_no: '10036',
    qualification: 'DVM (RU), MS in Surgery (Fellow)',
    qualification_bn: 'ডিভিএম (রাবি), এমএস (সার্জারি) (ফেলো)',
    image_key: 'dr_md_arafat_hossain',
    gender: 'male',
  }),
  vet({
    id: 'dr_mst_farjana_aktar',
    full_name: 'Dr. Mst. Farjana Aktar',
    full_name_bn: 'ডা. মোছা. ফারজানা আক্তার',
    bvc_reg_no: '10035',
    qualification: 'DVM (RU), MS in Pharmacology (Fellow)',
    qualification_bn: 'ডিভিএম (রাবি), এমএস (ফার্মাকোলজি) (ফেলো)',
    image_key: 'dr_mst_farjana_aktar',
    gender: 'female',
  }),
])

/**
 * Photos that exist in public/images/doctors (image_key → file extension). Only these are requested,
 * so a doctor without a photo never causes 404 requests. Add a line here with a new photo file.
 */
export const VET_PHOTO_FILES = Object.freeze({
  dr_raj_kumar_kundu: 'jpg',
  dr_md_niamot_ali: 'jpg',
  dr_md_arafat_hossain: 'jpg',
})

/** 'female' | 'male' | '' (unknown). */
export function normalizeVetGender(value) {
  const g = String(value || '').trim().toLowerCase()
  return g === 'female' || g === 'male' ? g : ''
}

/**
 * Avatar of a doctor: 'photo' when a photo file exists, otherwise the original default doctor
 * avatar by gender ('female-default' / 'male-default', never initials), and 'initials' only when
 * the gender is unknown.
 */
export function vetAvatarKind({ imageKey = '', gender = '', hasPhoto = null } = {}) {
  const photo = hasPhoto === null ? Boolean(VET_PHOTO_FILES[String(imageKey || '')]) : Boolean(hasPhoto)
  if (photo) return 'photo'
  const g = normalizeVetGender(gender)
  return g ? `${g}-default` : 'initials'
}

export function isUuid(value) {
  return UUID_RE.test(String(value || ''))
}

const BN_SCRIPT_RE = /[ঀ-৿]/
// Leading "Dr" / "Dr." / "Doctor" / "ডা." / "ডাঃ" / "ডাক্তার" (any number of times).
const LEADING_DR_RE = /^(?:(?:dr|doctor)\.?\s+|dr\.\s*|ডাক্তার\s+|ডা(?:\.|ঃ|:)\s*|ডা\s+)/i
const LEADING_PROF_RE = /^(?:prof(?:essor)?\.?\s+|prof\.\s*|অধ্যাপক\s+|প্রফেসর\s+)/i
// "(RU)", "(DVM)", "(BAU)": acronyms belong to the qualification, never the name.
const ACRONYM_GROUP_RE = /\(\s*[A-Z.\s]{1,12}\)/g

function titleCaseWord(word) {
  if (!word) return ''
  if (/^m[dD]\.?$/i.test(word)) return 'Md.'
  if (/^mst\.?$/i.test(word)) return 'Mst.'
  if (/^(?:[a-z]\.)+$/i.test(word)) return word.toUpperCase()
  return word
    .split('-')
    .map((part) => {
      const lower = part.toLowerCase()
      const idx = lower.search(/[a-z]/)
      if (idx < 0) return part
      return lower.slice(0, idx) + lower.charAt(idx).toUpperCase() + lower.slice(idx + 1)
    })
    .join('-')
}

/**
 * One display form for every doctor / vet name: "Dr. First Last" (Title Case, "MD." → "Md.").
 * Strips any leading Dr / Dr. / ডা. variant and parenthesised acronyms, then prefixes "Dr. "
 * ("ডা. " for a Bengali name). Keeps a leading "Prof.". Empty input → ''.
 */
export function formatDoctorName(raw) {
  let rest = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!rest) return ''
  let isProf = false
  for (let guard = 0; guard < 6; guard += 1) {
    const before = rest
    if (LEADING_PROF_RE.test(rest)) {
      isProf = true
      rest = rest.replace(LEADING_PROF_RE, '')
    }
    rest = rest.replace(LEADING_DR_RE, '').trim()
    if (rest === before) break
  }
  rest = rest.replace(ACRONYM_GROUP_RE, ' ').split(',')[0].replace(/\s+/g, ' ').trim()
  if (!rest) return ''
  const isBn = BN_SCRIPT_RE.test(rest.charAt(0))
  const name = isBn ? rest : rest.split(' ').map(titleCaseWord).join(' ')
  const prefix = isBn ? 'ডা. ' : 'Dr. '
  return `${isProf ? (isBn ? 'অধ্যাপক ' : 'Prof. ') : ''}${prefix}${name}`
}

/** Initials for the avatar fallback, e.g. "Dr. Raj Kumar Kundu" → "RK", "Dr. Md. Niamot Ali" → "NA". */
export function vetInitials(name) {
  const words = formatDoctorName(name)
    .replace(/^(?:Prof\.\s+|অধ্যাপক\s+)?(?:Dr\.\s+|ডা\.\s+)/, '')
    .split(' ')
    .filter((w) => w && !/^(?:Md\.|Mst\.|মো\.|মোছা\.)$/.test(w))
  const letters = words.slice(0, 2).map((w) => w.charAt(0)).join('').toUpperCase()
  return letters || 'DR'
}

/**
 * Photo URL of a doctor (public/images/doctors/<image_key>.<ext>), only for a photo known to exist
 * (VET_PHOTO_FILES); [] otherwise, so no request is made for a doctor without a photo.
 */
export function vetImageCandidates(imageKey, baseUrl = '/') {
  const key = String(imageKey || '').trim()
  if (!ID_RE.test(key)) return []
  const ext = VET_PHOTO_FILES[key]
  if (!ext || !VET_IMAGE_EXTENSIONS.includes(ext)) return []
  const base = String(baseUrl || '/').endsWith('/') ? String(baseUrl || '/') : `${baseUrl}/`
  return [`${base}images/doctors/${key}.${ext}`]
}

function toCount(value) {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** One RPC / bundled row in a safe shape, or null. */
export function normalizeVetRow(row) {
  if (!row || typeof row !== 'object') return null
  const id = String(row.id || '').trim()
  const fullName = String(row.full_name || '').trim()
  if (!ID_RE.test(id) || !fullName) return null
  return Object.freeze({
    id,
    full_name: fullName,
    full_name_bn: String(row.full_name_bn || '').trim(),
    bvc_reg_no: String(row.bvc_reg_no || '').trim(),
    qualification: String(row.qualification || '').trim(),
    qualification_bn: String(row.qualification_bn || '').trim(),
    field_experience: String(row.field_experience || '').trim(),
    field_experience_bn: String(row.field_experience_bn || '').trim(),
    image_key: ID_RE.test(String(row.image_key || '')) ? String(row.image_key) : id,
    is_available: row.is_available !== false,
    completed_cases_count: toCount(row.completed_cases_count),
    linked: Boolean(row.linked),
    is_me: Boolean(row.is_me),
    // Slot fields (202612250001): free slots in the next 14 days, the first one, and whether the
    // viewer holds a live booking with this doctor. Bundled rows have none → Not Available.
    open_slots: toCount(row.open_slots),
    next_free_at: typeof row.next_free_at === 'string' && row.next_free_at ? row.next_free_at : null,
    my_upcoming_booking: Boolean(row.my_upcoming_booking),
    // Dev Guest test card only (local-test bypass); never set by the server.
    is_test: row.is_test === true,
    // 202612260001: 'female' | 'male' | '' — a female doctor without a photo gets the default avatar.
    gender: normalizeVetGender(row.gender),
  })
}

/**
 * Directory to show: the server rows (they win: the server count, availability and is_me), plus any
 * bundled doctor the server did not return. No server rows → the bundled list.
 */
export function mergeVetDirectory(serverRows, bundled = REAL_VETS) {
  const out = []
  const seen = new Set()
  const bundledGender = new Map((Array.isArray(bundled) ? bundled : []).map((b) => [b?.id, normalizeVetGender(b?.gender)]))
  for (const raw of Array.isArray(serverRows) ? serverRows : []) {
    const row = normalizeVetRow(raw)
    if (!row || seen.has(row.id)) continue
    seen.add(row.id)
    // A server without the gender column (before 202612260001) keeps the bundled value.
    out.push(row.gender || !bundledGender.get(row.id) ? row : Object.freeze({ ...row, gender: bundledGender.get(row.id) }))
  }
  for (const raw of Array.isArray(bundled) ? bundled : []) {
    const row = normalizeVetRow(raw)
    if (!row || seen.has(row.id)) continue
    seen.add(row.id)
    out.push(row)
  }
  return out
}

/** A directory row in the doctor shape the telemedicine screens use. */
export function vetRowToDoctor(row) {
  const r = normalizeVetRow(row)
  if (!r) return null
  const name = formatDoctorName(r.full_name)
  return {
    id: r.id,
    name,
    nameBn: formatDoctorName(r.full_name_bn) || name,
    degrees: r.qualification,
    degreesBn: r.qualification_bn || r.qualification,
    regNo: r.bvc_reg_no,
    clinic: '',
    location: '',
    fieldExperience: r.field_experience,
    fieldExperienceBn: r.field_experience_bn || r.field_experience,
    imageKey: r.image_key,
    isAvailable: r.is_available,
    completedCasesCount: r.completed_cases_count,
    linked: r.linked,
    isMe: r.is_me,
    openSlots: r.open_slots,
    nextFreeAt: r.next_free_at,
    myUpcomingBooking: r.my_upcoming_booking,
    isTest: r.is_test,
    gender: r.gender,
    avatarInitials: vetInitials(name),
    avatarTone: 'emerald',
    isDirectoryVet: true,
  }
}

export function isServerNotReadyError(error) {
  if (!error) return false
  if (SERVER_NOT_READY_CODES.has(String(error.code || ''))) return true
  return /does not exist|could not find the (function|table)|schema cache/i.test(String(error.message || ''))
}

function getStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

/** Last directory rows received from the server (offline start). */
export function readCachedVetDirectory() {
  const storage = getStorage()
  if (!storage) return []
  try {
    const parsed = JSON.parse(storage.getItem(VET_DIRECTORY_CACHE_KEY) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeCachedVetDirectory(rows) {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.setItem(VET_DIRECTORY_CACHE_KEY, JSON.stringify(rows))
  } catch {
    // Cache is optional
  }
}

/**
 * Loads the directory. Dev Guest / no client / RPC missing / offline → bundled (or last cached) rows.
 * Never throws. Returns { rows, source: 'server' | 'cache' | 'bundled' }.
 */
export async function fetchVetDirectory(supabaseClient, { isDevGuest = false } = {}) {
  const fallback = () => {
    const cached = isDevGuest ? [] : readCachedVetDirectory()
    return { rows: mergeVetDirectory(cached), source: cached.length ? 'cache' : 'bundled' }
  }
  if (isDevGuest || typeof supabaseClient?.rpc !== 'function') return fallback()
  try {
    const { data, error } = await supabaseClient.rpc('list_vet_directory')
    if (error || !Array.isArray(data)) {
      if (error && !isServerNotReadyError(error)) console.warn('[vet-directory] Using the bundled list:', error.message || error)
      return fallback()
    }
    const rows = data.map(normalizeVetRow).filter(Boolean)
    // is_me / my_upcoming_booking are per account: never cache them for the next user of this browser.
    writeCachedVetDirectory(rows.map((row) => ({ ...row, is_me: false, my_upcoming_booking: false })))
    return { rows: mergeVetDirectory(rows), source: 'server' }
  } catch {
    return fallback()
  }
}

/** A verified reg_vet links their directory card (matched by BVC number). Errors are ignored. */
export async function claimVetDirectoryEntry(supabaseClient) {
  if (typeof supabaseClient?.rpc !== 'function') return null
  try {
    const { data, error } = await supabaseClient.rpc('claim_vet_directory_entry')
    return error ? null : (data || null)
  } catch {
    return null
  }
}

/** A linked doctor turns bookings on or off. Returns { ok, notReady }. */
export async function setMyVetAvailability(supabaseClient, available) {
  if (typeof supabaseClient?.rpc !== 'function') return { ok: false, notReady: true }
  try {
    const { data, error } = await supabaseClient.rpc('set_my_vet_availability', { p_available: Boolean(available) })
    if (error) return { ok: false, notReady: isServerNotReadyError(error) }
    return { ok: data !== false, notReady: false }
  } catch {
    return { ok: false, notReady: false }
  }
}

/* ---------------------------------------------------------------------------------------------
 * Availability badge
 * ------------------------------------------------------------------------------------------- */

export const VET_BADGE = Object.freeze({
  free: Object.freeze({ id: 'free', labelKey: 'vetBadgeFreeSlot', tone: 'green' }),
  booked: Object.freeze({ id: 'booked', labelKey: 'vetBadgeSlotBooked', tone: 'blue' }),
  unavailable: Object.freeze({ id: 'unavailable', labelKey: 'vetBadgeNotAvailable', tone: 'grey' }),
})

/**
 * Spec order (202612250001): "unavailable" when the doctor is off or has no open slot; else
 * "booked" when the viewing user holds an upcoming booking with this doctor; otherwise "free".
 */
export function getVetBadgeStatus({ isAvailable = true, openSlots = 0, hasUpcomingBooking = false } = {}) {
  if (isAvailable === false || !(Number(openSlots) > 0)) return 'unavailable'
  if (hasUpcomingBooking) return 'booked'
  return 'free'
}

/** Badge straight from a list_vet_directory() row (or its doctor shape). */
export function badgeFromDirectoryRow(row) {
  if (!row || typeof row !== 'object') return 'unavailable'
  return getVetBadgeStatus({
    isAvailable: row.is_available ?? row.isAvailable,
    openSlots: row.open_slots ?? row.openSlots,
    hasUpcomingBooking: Boolean(row.my_upcoming_booking ?? row.myUpcomingBooking),
  })
}

const ENDED_PAYMENT_RE = /fail|reject|expire|cancel|refund/i

/** Does the viewing user hold a booking with this doctor today or later? */
export function hasUpcomingBookingWithDoctor(bookings, doctorId, todayStr) {
  const id = String(doctorId || '')
  if (!id) return false
  return (Array.isArray(bookings) ? bookings : []).some((b) => (
    b
    && String(b.doctorId || '') === id
    && (!b.bookingDate || String(b.bookingDate) >= String(todayStr || ''))
    && !ENDED_PAYMENT_RE.test(String(b.paymentStatus || b.status || ''))
  ))
}

/* ---------------------------------------------------------------------------------------------
 * Completed cases
 * ------------------------------------------------------------------------------------------- */

export function isValidBookingId(value) {
  return BOOKING_ID_RE.test(String(value || '').trim())
}

/**
 * Local (Dev Guest) simulation of the server rule: a booking counts once. Pure.
 * Returns { countedIds, added }.
 */
export function applyCompletedCase(countedIds, bookingId) {
  const list = Array.isArray(countedIds) ? countedIds.map(String) : []
  const id = String(bookingId || '').trim()
  if (!isValidBookingId(id) || list.includes(id)) return { countedIds: list, added: false }
  return { countedIds: [...list, id].slice(-500), added: true }
}

/**
 * Runs a prescriptions write; when the server has no booking_id column yet (migration not applied),
 * runs it once more without booking_id so the prescription itself is still saved.
 */
export async function writeWithBookingIdFallback(run, row) {
  const first = await run(row)
  if (first?.error && row && 'booking_id' in row && isServerNotReadyError(first.error)) {
    const rest = { ...row }
    delete rest.booking_id
    return run(rest)
  }
  return first
}

/**
 * Row for public.prescriptions when a registered vet sends a final prescription. The server counts
 * the booking once (vet_completed_cases). Null when there is no real vet account (Dev Guest / local).
 */
export function buildVetPrescriptionInsert({
  rxCode,
  vetUserId,
  bookingId = '',
  farmerUserId = '',
  record = {},
  medications = [],
} = {}) {
  const code = String(rxCode || '').trim()
  if (!isUuid(vetUserId) || code.length < 4 || code.length > 64) return null
  const cleanBooking = String(bookingId || '').trim()
  const flock = {
    farmerName: record.farmerName || '',
    farmName: record.farmName || '',
    district: record.district || '',
    upazila: record.upazila || '',
    birdType: record.flockType || record.birdType || '',
    flockSize: record.flockSize || '',
    averageWeight: record.averageWeight || '',
    age: record.age || '',
    clinicalSigns: record.clinicalSigns || '',
    advice: record.advice || '',
    tests: record.tests || '',
    followUpDate: record.followUpDate || '',
    roomCode: record.roomCode || '',
  }
  if (isUuid(farmerUserId)) flock.farmer_user_id = String(farmerUserId)
  return {
    rx_code: code,
    created_by_id: String(vetUserId),
    creator_role: 'reg_vet',
    status: 'approved',
    booking_id: isValidBookingId(cleanBooking) ? cleanBooking : null,
    patient_flock_data: flock,
    diagnosis: String(record.diagnosis || '').slice(0, 2000),
    medications: Array.isArray(medications) ? medications : [],
  }
}
