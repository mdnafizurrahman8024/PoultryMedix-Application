/**
 * Strict 4-Role Access Control, Landing Mode Definitions, Sign-Up Validation & Supabase Profile Sync
 */

import { isValidBvcRegistration } from './rxSecurityHelper.js'
import {
  BD_VET_UNIVERSITIES,
  getDistrictOptions,
  getUnionOptions,
  getUnionsForUpazila,
  getUpazilaOptions,
  getUpazilasForDistrict,
  matchBangladeshLocationFromGeocode,
} from '../data/bangladeshLocations.js'
import { isFiniteCoordinatePair, resolveAdminCentroid } from './geoLocation.js'

export {
  BD_VET_UNIVERSITIES,
  getDistrictOptions,
  getUnionOptions,
  getUnionsForUpazila,
  getUpazilaOptions,
  getUpazilasForDistrict,
  matchBangladeshLocationFromGeocode,
}

export const DB_USER_ROLES = ['farmer', 'vet_student', 'intern_vet', 'reg_vet']
export const PENDING_OAUTH_ROLE_KEY = 'poultry-medix-pending-auth-role'

export const FARMER_FARM_TYPES = ['Broiler', 'Layer', 'Sonali', 'Duck', 'Mixed']
export const FARMER_SHED_TYPES = ['Open', 'Controlled']

export const VET_STUDENT_YEARS = [
  '1st Year / Sem 1-2',
  '2nd Year / Sem 3-4',
  '3rd Year / Sem 5-6',
  '4th Year / Sem 7-8',
  '5th Year / Final',
]

export const STUDENT_INTEREST_TAGS = [
  'Broiler Medicine',
  'Layer Management',
  'Necropsy & Pathology',
  'Pharmacology & AMR',
  'Biosecurity & Vaccines',
  'Waterfowl / Duck',
]

export const AUTH_MODE_CARDS = [
  {
    appRole: 'FARMER',
    dbRole: 'farmer',
    icon: 'bird',
    badgeKey: 'authModeFarmerBadge',
    titleKey: 'roleOptions.FARMER',
    summaryKey: 'authModeFarmerSummary',
  },
  {
    appRole: 'VET_STUDENT',
    dbRole: 'vet_student',
    icon: 'graduationCap',
    badgeKey: 'authModeStudentBadge',
    titleKey: 'roleOptions.VET_STUDENT',
    summaryKey: 'authModeStudentSummary',
  },
  {
    appRole: 'INTERN_VET',
    dbRole: 'intern_vet',
    icon: 'userCheck',
    badgeKey: 'authModeInternBadge',
    titleKey: 'roleOptions.INTERN_VET',
    summaryKey: 'authModeInternSummary',
  },
  {
    appRole: 'REGISTERED_VET',
    dbRole: 'reg_vet',
    icon: 'stethoscope',
    badgeKey: 'authModeVetBadge',
    titleKey: 'roleOptions.REGISTERED_VET',
    summaryKey: 'authModeVetSummary',
  },
]

const APP_TO_DB_ROLE = {
  FARMER: 'farmer',
  VET_STUDENT: 'vet_student',
  INTERN_VET: 'intern_vet',
  REGISTERED_VET: 'reg_vet',
  DOCTOR: 'reg_vet',
}

const DB_TO_APP_ROLE = {
  farmer: 'FARMER',
  vet_student: 'VET_STUDENT',
  intern_vet: 'INTERN_VET',
  reg_vet: 'REGISTERED_VET',
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_REGEX = /^[+]?[0-9][\d\s()-]{7,17}$/

const PROFILE_SELECT_COLUMN_LIST = [
  'id',
  'full_name',
  'email',
  'backup_email',
  'phone',
  'role',
  'preferred_language',
  'district',
  'upazila',
  'union_name',
  'latitude',
  'longitude',
  'location_source',
  'location_updated_at',
  'precise_location_consent',
  'contribution_points',
  'clinic_phone_public',
  'avatar_url',
  'research_consent',
  'farm_type',
  'farm_name',
  'approx_flock_size',
  'shed_type',
  'farm_location',
  'university_name',
  'student_id',
  'academic_year_semester',
  'student_id_card_url',
  'clinical_interest_tags',
  'intern_id',
  'supervisor_id',
  'manual_supervisor',
  'manual_supervisor_name',
  'manual_supervisor_designation_org',
  'manual_supervisor_bvc_no',
  'manual_supervisor_contact',
  'intern_placement_location',
  'bvc_reg_no',
  'academic_degrees',
  'designation',
  'clinic_details',
  'bvc_certificate_url',
  'digital_signature_url',
  'consultation_fee_bdt',
  'consultation_schedule_note',
  'verification_status',
  'is_verified',
  'total_points',
  'onboarding_completed',
]

// Columns added by recent migrations; if a database has not been migrated yet, queries retry without them
const PROFILE_LOCATION_COLUMNS = [
  'latitude',
  'longitude',
  'location_source',
  'location_updated_at',
  'precise_location_consent',
  'contribution_points',
  'clinic_phone_public',
]

const PROFILE_SELECT_COLUMNS = PROFILE_SELECT_COLUMN_LIST.join(', ')
const PROFILE_SELECT_COLUMNS_WITHOUT_LOCATION = PROFILE_SELECT_COLUMN_LIST
  .filter((col) => !PROFILE_LOCATION_COLUMNS.includes(col))
  .join(', ')

function isMissingLocationColumnError(error) {
  const text = `${error?.code || ''} ${error?.message || ''} ${error?.details || ''}`
  return /42703|PGRST204|column/i.test(text) && PROFILE_LOCATION_COLUMNS.some((col) => text.includes(col))
}

function stripLocationColumns(row = {}) {
  const copy = { ...row }
  for (const col of PROFILE_LOCATION_COLUMNS) delete copy[col]
  return copy
}

/**
 * Runs a profiles query; if the precise-coordinate migration has not been applied yet, retries
 * once without the location columns so sign-in and profile saves keep working.
 */
async function runProfileQueryWithLocationFallback(buildQuery) {
  const first = await buildQuery(PROFILE_SELECT_COLUMNS, (row) => row)
  if (!first.error || !isMissingLocationColumnError(first.error)) return first
  console.warn('[auth-profile] Location columns missing; apply migration 202612010001_profile_precise_coordinates.sql')
  return buildQuery(PROFILE_SELECT_COLUMNS_WITHOUT_LOCATION, stripLocationColumns)
}

export function toDbUserRole(role = 'FARMER') {
  const key = String(role || '').trim()
  if (APP_TO_DB_ROLE[key.toUpperCase()]) return APP_TO_DB_ROLE[key.toUpperCase()]
  const lower = key.toLowerCase()
  return DB_USER_ROLES.includes(lower) ? lower : 'farmer'
}

export function toAppUserRole(role = 'farmer') {
  const key = String(role || '').trim()
  const lower = key.toLowerCase()
  if (DB_TO_APP_ROLE[lower]) return DB_TO_APP_ROLE[lower]
  const upper = key.toUpperCase()
  if (upper === 'DOCTOR') return 'REGISTERED_VET'
  return APP_TO_DB_ROLE[upper] ? upper : 'FARMER'
}

export function cleanMetadataText(value, maxLen = 160) {
  return String(value ?? '')
    .replace(/[<>`"'\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

export function getAuthDistricts() {
  return getDistrictOptions().map((d) => d.id)
}

export function normalizeBangladeshPhone(raw = '') {
  const trimmed = String(raw || '').trim()
  const digits = trimmed.replace(/[^\d+]/g, '')
  if (/^01[3-9]\d{8}$/.test(digits)) return `+88${digits}`
  if (/^8801[3-9]\d{8}$/.test(digits)) return `+${digits}`
  return digits
}

export function isPhoneAuthEmailAlias(value = '') {
  return /^phone_\d+@poultrymedix\.app$/i.test(String(value || '').trim())
}

export function toPhoneAuthEmailAlias(phone = '') {
  const normalized = normalizeBangladeshPhone(phone)
  const digitsOnly = normalized.replace(/\D/g, '')
  if (digitsOnly.length < 8) return ''
  return `phone_${digitsOnly}@poultrymedix.app`
}

export function parsePhoneOrEmailIdentity(identity = '') {
  const trimmed = String(identity || '').trim()
  if (!trimmed) return { mode: 'invalid', value: '', errorKey: 'authIdentityRequired' }
  if (EMAIL_REGEX.test(trimmed)) {
    return { mode: 'email', value: trimmed.toLowerCase(), errorKey: null }
  }
  if (PHONE_REGEX.test(trimmed)) {
    const normalized = normalizeBangladeshPhone(trimmed)
    return { mode: 'phone', value: normalized, errorKey: null }
  }
  return { mode: 'invalid', value: '', errorKey: 'authInvalidEmailOrPhone' }
}

export function resolveAuthCredentialsFromIdentity(identity = '') {
  const parsed = parsePhoneOrEmailIdentity(identity)
  if (parsed.mode === 'email') {
    return {
      mode: 'email',
      authEmail: parsed.value,
      realEmail: parsed.value,
      realPhone: '',
      errorKey: null,
    }
  }
  if (parsed.mode === 'phone') {
    const authEmail = toPhoneAuthEmailAlias(parsed.value)
    if (!authEmail) {
      return { mode: 'invalid', authEmail: '', realEmail: '', realPhone: '', errorKey: 'authInvalidEmailOrPhone' }
    }
    return {
      mode: 'phone',
      authEmail,
      realEmail: '',
      realPhone: parsed.value,
      errorKey: null,
    }
  }
  return { mode: 'invalid', authEmail: '', realEmail: '', realPhone: '', errorKey: parsed.errorKey }
}

export function validatePasswordStrengthAndMatch({
  password = '',
  confirmPassword = '',
  minLength = 6,
  requireConfirm = true,
} = {}) {
  const pwd = String(password ?? '')
  const confirm = String(confirmPassword ?? '')
  if (pwd.length < minLength) {
    return { ok: false, errorKey: 'authWeakPassword' }
  }
  if (requireConfirm && pwd !== confirm) {
    return { ok: false, errorKey: 'authPasswordMismatch' }
  }
  return { ok: true, errorKey: null }
}

export function sanitizeSixDigitOtp(raw = '') {
  return String(raw ?? '').replace(/\D/g, '').slice(0, 6)
}

export function isValidSixDigitOtp(raw = '') {
  return /^\d{6}$/.test(String(raw ?? '').trim())
}

export function classifyAuthError(error) {
  const code = String(error?.code || '').toLowerCase()
  const message = String(error?.message || '').toLowerCase()
  if (
    message.includes('failed to fetch') ||
    message.includes('network') ||
    message.includes('timeout') ||
    message.includes('502') ||
    message.includes('503') ||
    message.includes('econnrefused')
  ) {
    return 'authSupabaseWakingRetry'
  }
  if (
    message.includes('provider is not enabled') ||
    message.includes('unsupported provider') ||
    message.includes('redirect_uri') ||
    message.includes('unauthorized_client') ||
    message.includes('oauth')
  ) {
    return 'authGoogleOAuthUnavailable'
  }
  if (
    code === 'phone_provider_disabled' ||
    message.includes('unsupported phone provider') ||
    message.includes('phone logins are disabled') ||
    message.includes('signups not allowed for otp') ||
    message.includes('sms')
  ) {
    return 'authPhoneRecoverySmsUnavailable'
  }
  if (
    code === 'otp_expired' ||
    message.includes('token has expired') ||
    message.includes('invalid otp') ||
    message.includes('expired or is invalid') ||
    message.includes('otp')
  ) {
    return 'authOtpInvalidOrExpired'
  }
  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) return 'authIncorrectPassword'
  if (code === 'user_already_exists' || message.includes('already registered') || message.includes('already been registered')) return 'authEmailExists'
  if (code === 'weak_password' || message.includes('password should be')) return 'authWeakPassword'
  if (message.includes('rate limit')) return 'authRateLimit'
  return 'authError'
}

export function savePendingOAuthRole(role = 'FARMER') {
  try {
    localStorage.setItem(PENDING_OAUTH_ROLE_KEY, toAppUserRole(role))
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function readPendingOAuthRole() {
  try {
    const raw = localStorage.getItem(PENDING_OAUTH_ROLE_KEY)
    return raw ? toAppUserRole(raw) : null
  } catch {
    return null
  }
}

export function clearPendingOAuthRole() {
  try {
    localStorage.removeItem(PENDING_OAUTH_ROLE_KEY)
  } catch {
    // ignore
  }
}

export function validateRoleSignupMetadata({
  role = 'FARMER',
  fullName = '',
  identity = '',
  backupEmail = '',
  phone = '',
  preferredLanguage = 'en',
  district = '',
  upazila = '',
  unionName = '',
  latitude = null,
  longitude = null,
  locationSource = '',
  preciseLocationConsent = false,
  clinicPhonePublic = false,
  farmLocation = '',
  researchConsent = false,
  farmType = '',
  farmName = '',
  approxFlockSize = '',
  shedType = '',
  universityName = '',
  studentId = '',
  academicYearSemester = '',
  clinicalInterestTags = [],
  internId = '',
  supervisorId = '',
  manualSupervisor = false,
  manualSupervisorName = '',
  manualSupervisorDesignationOrg = '',
  manualSupervisorBvcNo = '',
  manualSupervisorContact = '',
  internPlacementLocation = '',
  bvcRegNo = '',
  academicDegrees = '',
  designation = '',
  clinicDetails = '',
  consultationFeeBdt = 500,
  consultationScheduleNote = '',
  avatarUrl = '',
  studentIdCardUrl = '',
  bvcCertificateUrl = '',
  digitalSignatureUrl = '',
  enforceExtendedRequired = false,
  requireIdentity = false,
} = {}) {
  const dbRole = toDbUserRole(role)
  const cleanName = cleanMetadataText(fullName, 120)
  if (!cleanName) {
    return { ok: false, errorKey: 'authFullNameRequired' }
  }

  let resolvedEmail = ''
  let resolvedPhone = cleanMetadataText(phone, 32)
  const cleanBackupEmail = cleanMetadataText(backupEmail, 160).toLowerCase()
  if (cleanBackupEmail && !EMAIL_REGEX.test(cleanBackupEmail)) {
    return { ok: false, errorKey: 'authInvalidEmail' }
  }
  if (requireIdentity) {
    const parsedCreds = resolveAuthCredentialsFromIdentity(identity)
    if (parsedCreds.mode === 'invalid') {
      return { ok: false, errorKey: parsedCreds.errorKey }
    }
    if (parsedCreds.mode === 'email') resolvedEmail = parsedCreds.realEmail
    if (parsedCreds.mode === 'phone' && !resolvedPhone) resolvedPhone = parsedCreds.realPhone
  }

  const cleanLanguage = String(preferredLanguage || '').toLowerCase() === 'bn' ? 'bn' : 'en'
  const cleanDistrict = cleanMetadataText(district, 80)
  const cleanUpazila = cleanMetadataText(upazila, 80)
  const cleanUnion = cleanMetadataText(unionName, 80)
  const derivedLocation = [cleanUnion, cleanUpazila, cleanDistrict].filter(Boolean).join(', ')
  const cleanFarmLoc = cleanMetadataText(farmLocation || derivedLocation, 160)

  // Precise pin / GPS point wins; otherwise fall back to the upazila or district centroid.
  let cleanLat = null
  let cleanLng = null
  let cleanLocSource = null
  if (isFiniteCoordinatePair(latitude, longitude)) {
    cleanLat = Math.round(Number(latitude) * 1e6) / 1e6
    cleanLng = Math.round(Number(longitude) * 1e6) / 1e6
    cleanLocSource = ['map_pin', 'gps'].includes(locationSource) ? locationSource : 'map_pin'
  } else {
    const centroid = resolveAdminCentroid(cleanDistrict, cleanUpazila)
    if (centroid) {
      cleanLat = centroid.lat
      cleanLng = centroid.lng
      cleanLocSource = 'admin_centroid'
    }
  }

  if (enforceExtendedRequired && (!cleanDistrict || !cleanUpazila)) {
    return { ok: false, errorKey: 'authDistrictUpazilaRequired' }
  }
  if (enforceExtendedRequired && !cleanUnion) {
    return { ok: false, errorKey: 'authUnionRequired' }
  }

  const cleanFarmType = FARMER_FARM_TYPES.includes(farmType) ? farmType : cleanMetadataText(farmType, 40)
  const cleanFarmName = cleanMetadataText(farmName, 120)
  const parsedFlockRaw = String(approxFlockSize ?? '').trim()
  const cleanFlockSize = /^\d+$/.test(parsedFlockRaw) ? Math.min(2000000, Math.max(0, Number(parsedFlockRaw))) : null
  const cleanShedType = FARMER_SHED_TYPES.includes(shedType) ? shedType : ''

  const cleanUni = cleanMetadataText(universityName, 140)
  const cleanStudentId = cleanMetadataText(studentId, 60)
  const cleanYearSem = cleanMetadataText(academicYearSemester, 60)
  const cleanTags = Array.isArray(clinicalInterestTags)
    ? clinicalInterestTags.map((tag) => cleanMetadataText(tag, 50)).filter(Boolean).slice(0, 8)
    : []

  const cleanInternId = cleanMetadataText(internId, 60)
  const isManualSup = Boolean(manualSupervisor)
  const cleanSupId = isManualSup ? '' : cleanMetadataText(supervisorId, 64)
  const cleanManualSupName = cleanMetadataText(manualSupervisorName, 120)
  const cleanManualSupDesig = cleanMetadataText(manualSupervisorDesignationOrg, 180)
  const cleanManualSupBvc = cleanMetadataText(manualSupervisorBvcNo, 60).toUpperCase()
  const cleanManualSupContact = cleanMetadataText(manualSupervisorContact, 80)
  const cleanPlacement = cleanMetadataText(internPlacementLocation, 140)

  const cleanBvc = cleanMetadataText(bvcRegNo, 60).toUpperCase()
  const cleanDegrees = cleanMetadataText(academicDegrees, 120)
  const cleanDesignation = cleanMetadataText(designation, 120)
  const cleanClinic = cleanMetadataText(clinicDetails, 160)
  const parsedFee = Number(consultationFeeBdt)
  const cleanFee = Number.isFinite(parsedFee) && parsedFee >= 0 ? Math.min(20000, Math.round(parsedFee)) : 500
  const cleanScheduleNote = cleanMetadataText(consultationScheduleNote, 160)

  if (dbRole === 'farmer' && enforceExtendedRequired && !cleanFarmType) {
    return { ok: false, errorKey: 'authFarmTypeRequired' }
  }

  if (dbRole === 'vet_student') {
    if (!cleanUni) return { ok: false, errorKey: 'authUniversityRequired' }
    if (!cleanStudentId) return { ok: false, errorKey: 'authStudentIdRequired' }
    if (enforceExtendedRequired && !cleanYearSem) {
      return { ok: false, errorKey: 'authStudentYearRequired' }
    }
  }

  if (dbRole === 'intern_vet') {
    if (!cleanUni) return { ok: false, errorKey: 'authUniversityRequired' }
    if (!cleanInternId) return { ok: false, errorKey: 'authInternIdRequired' }
    if (isManualSup) {
      if (!cleanManualSupName) return { ok: false, errorKey: 'authManualSupNameRequired' }
      if (!cleanManualSupDesig) return { ok: false, errorKey: 'authManualSupDesigRequired' }
    } else if (!UUID_REGEX.test(cleanSupId)) {
      return { ok: false, errorKey: 'authSupervisorRequired' }
    }
  }

  if (dbRole === 'reg_vet') {
    if (!isValidBvcRegistration(cleanBvc)) return { ok: false, errorKey: 'authBvcRequired' }
    if (enforceExtendedRequired && !cleanDegrees) return { ok: false, errorKey: 'authDegreesRequired' }
    if (enforceExtendedRequired && !cleanDesignation) return { ok: false, errorKey: 'authDesignationRequired' }
    if (!cleanClinic) return { ok: false, errorKey: 'authClinicDetailsRequired' }
  }

  return {
    ok: true,
    dbRole,
    appRole: toAppUserRole(dbRole),
    identityMode: resolvedPhone && !resolvedEmail ? 'phone' : 'email',
    resolvedEmail,
    resolvedPhone,
    metadata: {
      full_name: cleanName,
      role: dbRole,
      backup_email: cleanBackupEmail,
      phone: resolvedPhone,
      preferred_language: cleanLanguage,
      district: cleanDistrict,
      upazila: cleanUpazila,
      union_name: cleanUnion,
      latitude: cleanLat,
      longitude: cleanLng,
      location_source: cleanLocSource,
      location_updated_at: cleanLat !== null ? new Date().toISOString() : null,
      precise_location_consent: cleanLocSource !== 'admin_centroid' && cleanLat !== null && Boolean(preciseLocationConsent),
      avatar_url: cleanMetadataText(avatarUrl, 300),
      research_consent: Boolean(researchConsent),
      farm_type: dbRole === 'farmer' ? cleanFarmType : '',
      farm_name: dbRole === 'farmer' ? cleanFarmName : '',
      approx_flock_size: dbRole === 'farmer' ? cleanFlockSize : null,
      shed_type: dbRole === 'farmer' ? cleanShedType : '',
      farm_location: dbRole === 'farmer' ? cleanFarmLoc : '',
      university_name: dbRole === 'vet_student' || dbRole === 'intern_vet' ? cleanUni : '',
      student_id: dbRole === 'vet_student' ? cleanStudentId : '',
      academic_year_semester: dbRole === 'vet_student' ? cleanYearSem : '',
      // Student ID card, or an intern's ID / institution letter: the proof an administrator checks.
      student_id_card_url: dbRole === 'vet_student' || dbRole === 'intern_vet' ? cleanMetadataText(studentIdCardUrl, 300) : '',
      clinical_interest_tags: dbRole === 'vet_student' ? cleanTags : [],
      intern_id: dbRole === 'intern_vet' ? cleanInternId : '',
      supervisor_id: dbRole === 'intern_vet' && !isManualSup ? cleanSupId : null,
      manual_supervisor: dbRole === 'intern_vet' ? isManualSup : false,
      manual_supervisor_name: dbRole === 'intern_vet' && isManualSup ? cleanManualSupName : '',
      manual_supervisor_designation_org: dbRole === 'intern_vet' && isManualSup ? cleanManualSupDesig : '',
      manual_supervisor_bvc_no: dbRole === 'intern_vet' && isManualSup ? cleanManualSupBvc : '',
      manual_supervisor_contact: dbRole === 'intern_vet' && isManualSup ? cleanManualSupContact : '',
      intern_placement_location: dbRole === 'intern_vet' ? cleanPlacement : '',
      bvc_reg_no: dbRole === 'reg_vet' ? cleanBvc : '',
      academic_degrees: dbRole === 'reg_vet' ? cleanDegrees : '',
      designation: dbRole === 'reg_vet' ? cleanDesignation : '',
      clinic_details: dbRole === 'reg_vet' ? cleanClinic : '',
      bvc_certificate_url: dbRole === 'reg_vet' ? cleanMetadataText(bvcCertificateUrl, 300) : '',
      digital_signature_url: dbRole === 'reg_vet' ? cleanMetadataText(digitalSignatureUrl, 300) : '',
      consultation_fee_bdt: dbRole === 'reg_vet' ? cleanFee : 500,
      consultation_schedule_note: dbRole === 'reg_vet' ? cleanScheduleNote : '',
      clinic_phone_public: dbRole === 'reg_vet' && Boolean(clinicPhonePublic),
      verification_status: 'pending',
      onboarding_completed: true,
    },
  }
}

export async function uploadProfileMediaAsset(supabaseClient, userId, kind, file) {
  if (!supabaseClient || !userId || !file) return ''
  try {
    const safeKind = cleanMetadataText(kind, 32).replace(/[^a-zA-Z0-9_-]/g, '') || 'asset'
    const ext = (file.name?.split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'png'
    const objectPath = `${userId}/${safeKind}-${Date.now()}.${ext}`
    const { error } = await supabaseClient.storage
      .from('profile-verification-media')
      .upload(objectPath, file, { upsert: true })
    if (error) {
      console.warn('[auth-media] Upload note:', error.message)
      return ''
    }
    return objectPath
  } catch (err) {
    console.warn('[auth-media] Upload exception:', err?.message)
    return ''
  }
}

export async function fetchVerifiedSupervisors(supabaseClient, searchQuery = '') {
  if (!supabaseClient) return { ok: false, supervisors: [] }
  try {
    const { data, error } = await supabaseClient.rpc('list_verified_supervisors', {
      search_query: cleanMetadataText(searchQuery, 80),
    })
    if (!error && Array.isArray(data)) {
      return { ok: true, supervisors: data }
    }
    return { ok: false, supervisors: [], error: error?.message || '' }
  } catch (err) {
    return { ok: false, supervisors: [], error: err?.message || '' }
  }
}

export async function fetchAuthenticatedProfile(supabaseClient, user) {
  if (!supabaseClient || !user?.id) return null
  try {
    const { data, error } = await runProfileQueryWithLocationFallback((cols) => supabaseClient
      .from('profiles')
      .select(cols)
      .eq('id', user.id)
      .maybeSingle())

    if (error) {
      console.warn('[auth-profile] Failed loading profile row from Supabase:', error.message)
      return null
    }

    if (data) {
      return {
        ...data,
        appRole: toAppUserRole(data.role),
      }
    }
    return null
  } catch (err) {
    console.warn('[auth-profile] Profile lookup exception:', err?.message)
    return null
  }
}

export async function syncProfileAfterSignup(supabaseClient, user, signupMetadata) {
  if (!supabaseClient || !user?.id || !signupMetadata) return null
  try {
    const existing = await fetchAuthenticatedProfile(supabaseClient, user)
    if (existing) return existing

    const cleanEmail = isPhoneAuthEmailAlias(user.email) ? '' : (user.email || '')
    const { data, error } = await runProfileQueryWithLocationFallback((cols, shape) => supabaseClient
      .from('profiles')
      .insert(shape({
        id: user.id,
        email: cleanEmail,
        ...signupMetadata,
      }))
      .select(cols)
      .single())

    if (error) {
      console.warn('[auth-profile] Fallback profile insert note:', error.message)
      return null
    }
    return data ? { ...data, appRole: toAppUserRole(data.role) } : null
  } catch {
    return null
  }
}

export async function resolveProfileAvatarDisplayUrl(supabaseClient, avatarUrl = '') {
  const clean = String(avatarUrl || '').trim()
  if (!clean) return ''
  if (clean.startsWith('data:') || clean.startsWith('http://') || clean.startsWith('https://')) {
    return clean
  }
  if (!supabaseClient) return ''
  try {
    const { data, error } = await supabaseClient.storage
      .from('profile-verification-media')
      .createSignedUrl(clean, 3600)
    if (!error && data?.signedUrl) return data.signedUrl
    return ''
  } catch {
    return ''
  }
}

// The form never carries the paths of files sent earlier, so an empty one means "unchanged". Writing it
// would erase the ID card, BVC certificate or signature already waiting for the administrator.
function dropEmptyProof(body) {
  for (const key of ['student_id_card_url', 'bvc_certificate_url', 'digital_signature_url']) {
    if (!body[key]) delete body[key]
  }
}

export async function savePostLoginOnboardingProfile(supabaseClient, user, payload = {}) {
  if (!supabaseClient || !user?.id) return { ok: false, errorKey: 'authError' }
  const validation = validateRoleSignupMetadata({
    ...payload,
    enforceExtendedRequired: true,
    requireIdentity: false,
  })
  if (!validation.ok) return validation

  const meta = { ...validation.metadata }
  if (payload.avatarFile) {
    const p = await uploadProfileMediaAsset(supabaseClient, user.id, 'avatar', payload.avatarFile)
    if (p) meta.avatar_url = p
  }
  if (payload.studentIdCardFile && ['vet_student', 'intern_vet'].includes(validation.dbRole)) {
    const p = await uploadProfileMediaAsset(supabaseClient, user.id, 'student-id', payload.studentIdCardFile)
    if (p) meta.student_id_card_url = p
  }
  if (payload.bvcCertificateFile && validation.dbRole === 'reg_vet') {
    const p = await uploadProfileMediaAsset(supabaseClient, user.id, 'bvc-cert', payload.bvcCertificateFile)
    if (p) meta.bvc_certificate_url = p
  }
  if (payload.digitalSignatureFile && validation.dbRole === 'reg_vet') {
    const p = await uploadProfileMediaAsset(supabaseClient, user.id, 'rx-signature', payload.digitalSignatureFile)
    if (p) meta.digital_signature_url = p
  }

  try {
    const existing = await fetchAuthenticatedProfile(supabaseClient, user)
    if (existing) {
      const updateBody = { ...meta }
      delete updateBody.total_points
      delete updateBody.is_verified
      dropEmptyProof(updateBody)
      const { data, error } = await runProfileQueryWithLocationFallback((cols, shape) => supabaseClient
        .from('profiles')
        .update(shape(updateBody))
        .eq('id', user.id)
        .select(cols)
        .single())
      if (error) {
        console.warn('[auth-profile] Onboarding update note:', error.message)
        return { ok: false, errorKey: 'authError' }
      }
      await supabaseClient.auth.updateUser({ data: meta }).catch(() => null)
      clearPendingOAuthRole()
      return { ok: true, profile: { ...data, appRole: toAppUserRole(data.role) }, dbRole: validation.dbRole }
    }

    const cleanEmail = isPhoneAuthEmailAlias(user.email) ? '' : (user.email || '')
    const { data, error } = await runProfileQueryWithLocationFallback((cols, shape) => supabaseClient
      .from('profiles')
      .insert(shape({
        id: user.id,
        email: cleanEmail,
        ...meta,
      }))
      .select(cols)
      .single())
    if (error) {
      console.warn('[auth-profile] Onboarding insert note:', error.message)
      return { ok: false, errorKey: 'authError' }
    }
    await supabaseClient.auth.updateUser({ data: meta }).catch(() => null)
    clearPendingOAuthRole()
    return { ok: true, profile: { ...data, appRole: toAppUserRole(data.role) }, dbRole: validation.dbRole }
  } catch (err) {
    console.warn('[auth-profile] Onboarding exception:', err?.message)
    return { ok: false, errorKey: 'authError' }
  }
}

/** Saves only the profile photo (or removes it with file = null). Returns { ok, avatarUrl }. */
export async function saveProfileAvatar(supabaseClient, userId, file) {
  if (!supabaseClient || !userId) return { ok: false }
  try {
    const avatarUrl = file ? await uploadProfileMediaAsset(supabaseClient, userId, 'avatar', file) : ''
    if (file && !avatarUrl) return { ok: false }
    const { data, error } = await supabaseClient.from('profiles').update({ avatar_url: avatarUrl }).eq('id', userId).select('id').maybeSingle()
    return error || !data ? { ok: false } : { ok: true, avatarUrl }
  } catch {
    return { ok: false }
  }
}

export async function saveEditedProfile(supabaseClient, existingProfile, payload = {}) {
  const userId = existingProfile?.id || ''
  const role = existingProfile?.appRole || existingProfile?.role || payload.role || 'FARMER'
  const validation = validateRoleSignupMetadata({
    ...payload,
    role,
    enforceExtendedRequired: Boolean(payload.enforceExtendedRequired),
    requireIdentity: false,
  })
  if (!validation.ok) return validation

  const meta = { ...validation.metadata }
  if (payload.avatarFile && userId && supabaseClient) {
    const p = await uploadProfileMediaAsset(supabaseClient, userId, 'avatar', payload.avatarFile)
    if (p) meta.avatar_url = p
  } else if (existingProfile?.avatar_url && !meta.avatar_url) {
    meta.avatar_url = existingProfile.avatar_url
  }
  if (payload.studentIdCardFile && ['vet_student', 'intern_vet'].includes(validation.dbRole) && userId && supabaseClient) {
    const p = await uploadProfileMediaAsset(supabaseClient, userId, 'student-id', payload.studentIdCardFile)
    if (p) meta.student_id_card_url = p
  }
  if (payload.bvcCertificateFile && validation.dbRole === 'reg_vet' && userId && supabaseClient) {
    const p = await uploadProfileMediaAsset(supabaseClient, userId, 'bvc-cert', payload.bvcCertificateFile)
    if (p) meta.bvc_certificate_url = p
  }
  if (payload.digitalSignatureFile && validation.dbRole === 'reg_vet' && userId && supabaseClient) {
    const p = await uploadProfileMediaAsset(supabaseClient, userId, 'rx-signature', payload.digitalSignatureFile)
    if (p) meta.digital_signature_url = p
  }

  const editableFields = { ...meta }
  delete editableFields.role
  delete editableFields.verification_status
  delete editableFields.is_verified
  delete editableFields.total_points
  delete editableFields.onboarding_completed
  dropEmptyProof(editableFields)
  if (existingProfile?.is_verified) {
    delete editableFields.bvc_reg_no
  }

  if (!supabaseClient || !UUID_REGEX.test(String(userId))) {
    return {
      ok: true,
      offline: true,
      profile: {
        ...(existingProfile || {}),
        ...editableFields,
        appRole: toAppUserRole(role),
      },
    }
  }

  try {
    const { data, error } = await runProfileQueryWithLocationFallback((cols, shape) => supabaseClient
      .from('profiles')
      .update(shape(editableFields))
      .eq('id', userId)
      .select(cols)
      .single())
    if (error) {
      console.warn('[auth-profile] Save profile update note:', error.message)
      return { ok: false, errorKey: 'authError' }
    }
    return { ok: true, profile: { ...data, appRole: toAppUserRole(data.role) } }
  } catch (err) {
    console.warn('[auth-profile] Save profile exception:', err?.message)
    return { ok: false, errorKey: 'authError' }
  }
}
