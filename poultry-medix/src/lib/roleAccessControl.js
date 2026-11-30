/**
 * Strict 4-Role Access Control, Landing Mode Definitions, Sign-Up Validation & Supabase Profile Sync
 */

import { isValidBvcRegistration } from './rxSecurityHelper.js'
import { DISTRICT_UPAZILAS, SURVEILLANCE_DISTRICTS } from './oneHealthSurveillance.js'

export const DB_USER_ROLES = ['farmer', 'vet_student', 'intern_vet', 'reg_vet']
export const PENDING_OAUTH_ROLE_KEY = 'poultry-medix-pending-auth-role'

export const FARMER_FARM_TYPES = ['Broiler', 'Layer', 'Sonali', 'Duck', 'Mixed']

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

const PROFILE_SELECT_COLUMNS = [
  'id',
  'full_name',
  'email',
  'phone',
  'role',
  'district',
  'upazila',
  'avatar_url',
  'research_consent',
  'farm_type',
  'farm_name',
  'approx_flock_size',
  'farm_location',
  'university_name',
  'student_id',
  'academic_year_semester',
  'student_id_card_url',
  'clinical_interest_tags',
  'intern_id',
  'supervisor_id',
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
].join(', ')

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
  return SURVEILLANCE_DISTRICTS
}

export function getUpazilasForDistrict(district = '') {
  const clean = cleanMetadataText(district, 60)
  return Array.isArray(DISTRICT_UPAZILAS[clean]) ? DISTRICT_UPAZILAS[clean] : []
}

export function normalizeBangladeshPhone(raw = '') {
  const trimmed = String(raw || '').trim()
  const digits = trimmed.replace(/[^\d+]/g, '')
  if (/^01[3-9]\d{8}$/.test(digits)) return `+88${digits}`
  return digits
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
  phone = '',
  district = '',
  upazila = '',
  farmLocation = '',
  researchConsent = false,
  farmType = '',
  farmName = '',
  approxFlockSize = '',
  universityName = '',
  studentId = '',
  academicYearSemester = '',
  clinicalInterestTags = [],
  internId = '',
  supervisorId = '',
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
  if (requireIdentity) {
    const parsedId = parsePhoneOrEmailIdentity(identity)
    if (parsedId.mode === 'invalid') {
      return { ok: false, errorKey: parsedId.errorKey }
    }
    if (parsedId.mode === 'email') resolvedEmail = parsedId.value
    if (parsedId.mode === 'phone' && !resolvedPhone) resolvedPhone = parsedId.value
  }

  const cleanDistrict = cleanMetadataText(district, 80)
  const cleanUpazila = cleanMetadataText(upazila, 80)
  const derivedLocation = cleanDistrict && cleanUpazila ? `${cleanUpazila}, ${cleanDistrict}` : cleanDistrict || cleanUpazila
  const cleanFarmLoc = cleanMetadataText(farmLocation || derivedLocation, 140)

  if (enforceExtendedRequired && (!cleanDistrict || !cleanUpazila)) {
    return { ok: false, errorKey: 'authDistrictUpazilaRequired' }
  }

  const cleanFarmType = FARMER_FARM_TYPES.includes(farmType) ? farmType : cleanMetadataText(farmType, 40)
  const cleanFarmName = cleanMetadataText(farmName, 120)
  const parsedFlockRaw = String(approxFlockSize ?? '').trim()
  const cleanFlockSize = /^\d+$/.test(parsedFlockRaw) ? Math.min(2000000, Math.max(0, Number(parsedFlockRaw))) : null

  const cleanUni = cleanMetadataText(universityName, 140)
  const cleanStudentId = cleanMetadataText(studentId, 60)
  const cleanYearSem = cleanMetadataText(academicYearSemester, 60)
  const cleanTags = Array.isArray(clinicalInterestTags)
    ? clinicalInterestTags.map((tag) => cleanMetadataText(tag, 50)).filter(Boolean).slice(0, 8)
    : []

  const cleanInternId = cleanMetadataText(internId, 60)
  const cleanSupId = cleanMetadataText(supervisorId, 64)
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
    if (!UUID_REGEX.test(cleanSupId)) return { ok: false, errorKey: 'authSupervisorRequired' }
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
      phone: resolvedPhone,
      district: cleanDistrict,
      upazila: cleanUpazila,
      avatar_url: cleanMetadataText(avatarUrl, 300),
      research_consent: Boolean(researchConsent),
      farm_type: dbRole === 'farmer' ? cleanFarmType : '',
      farm_name: dbRole === 'farmer' ? cleanFarmName : '',
      approx_flock_size: dbRole === 'farmer' ? cleanFlockSize : null,
      farm_location: dbRole === 'farmer' ? cleanFarmLoc : '',
      university_name: dbRole === 'vet_student' || dbRole === 'intern_vet' ? cleanUni : '',
      student_id: dbRole === 'vet_student' ? cleanStudentId : '',
      academic_year_semester: dbRole === 'vet_student' ? cleanYearSem : '',
      student_id_card_url: dbRole === 'vet_student' ? cleanMetadataText(studentIdCardUrl, 300) : '',
      clinical_interest_tags: dbRole === 'vet_student' ? cleanTags : [],
      intern_id: dbRole === 'intern_vet' ? cleanInternId : '',
      supervisor_id: dbRole === 'intern_vet' ? cleanSupId : null,
      intern_placement_location: dbRole === 'intern_vet' ? cleanPlacement : '',
      bvc_reg_no: dbRole === 'reg_vet' ? cleanBvc : '',
      academic_degrees: dbRole === 'reg_vet' ? cleanDegrees : '',
      designation: dbRole === 'reg_vet' ? cleanDesignation : '',
      clinic_details: dbRole === 'reg_vet' ? cleanClinic : '',
      bvc_certificate_url: dbRole === 'reg_vet' ? cleanMetadataText(bvcCertificateUrl, 300) : '',
      digital_signature_url: dbRole === 'reg_vet' ? cleanMetadataText(digitalSignatureUrl, 300) : '',
      consultation_fee_bdt: dbRole === 'reg_vet' ? cleanFee : 500,
      consultation_schedule_note: dbRole === 'reg_vet' ? cleanScheduleNote : '',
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
    const { data, error } = await supabaseClient
      .from('profiles')
      .select(PROFILE_SELECT_COLUMNS)
      .eq('id', user.id)
      .maybeSingle()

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

    const { data, error } = await supabaseClient
      .from('profiles')
      .insert({
        id: user.id,
        email: user.email || '',
        ...signupMetadata,
      })
      .select(PROFILE_SELECT_COLUMNS)
      .single()

    if (error) {
      console.warn('[auth-profile] Fallback profile insert note:', error.message)
      return null
    }
    return data ? { ...data, appRole: toAppUserRole(data.role) } : null
  } catch {
    return null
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
  if (payload.studentIdCardFile && validation.dbRole === 'vet_student') {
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
      const { data, error } = await supabaseClient
        .from('profiles')
        .update(updateBody)
        .eq('id', user.id)
        .select(PROFILE_SELECT_COLUMNS)
        .single()
      if (error) {
        console.warn('[auth-profile] Onboarding update note:', error.message)
        return { ok: false, errorKey: 'authError' }
      }
      await supabaseClient.auth.updateUser({ data: meta }).catch(() => null)
      clearPendingOAuthRole()
      return { ok: true, profile: { ...data, appRole: toAppUserRole(data.role) }, dbRole: validation.dbRole }
    }

    const { data, error } = await supabaseClient
      .from('profiles')
      .insert({
        id: user.id,
        email: user.email || '',
        ...meta,
      })
      .select(PROFILE_SELECT_COLUMNS)
      .single()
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
