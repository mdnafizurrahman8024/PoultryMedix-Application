/**
 * Strict 4-Role Access Control, Sign-Up Metadata Validation & Supabase Profile Sync
 */

import { isValidBvcRegistration } from './rxSecurityHelper.js'

export const DB_USER_ROLES = ['farmer', 'vet_student', 'intern_vet', 'reg_vet']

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

export function validateRoleSignupMetadata({
  role = 'FARMER',
  fullName = '',
  phone = '',
  farmLocation = '',
  universityName = '',
  studentId = '',
  internId = '',
  supervisorId = '',
  bvcRegNo = '',
  clinicDetails = '',
} = {}) {
  const dbRole = toDbUserRole(role)
  const cleanName = cleanMetadataText(fullName, 120)
  const cleanPhone = cleanMetadataText(phone, 30)
  const cleanFarmLoc = cleanMetadataText(farmLocation, 160)
  const cleanUni = cleanMetadataText(universityName, 160)
  const cleanStudentId = cleanMetadataText(studentId, 80)
  const cleanInternId = cleanMetadataText(internId, 80)
  const cleanSupId = String(supervisorId || '').trim()
  const cleanBvc = cleanMetadataText(bvcRegNo, 60).toUpperCase()
  const cleanClinic = cleanMetadataText(clinicDetails, 240)

  if (!cleanName) {
    return { ok: false, errorKey: 'authFullNameRequired' }
  }

  if (dbRole === 'vet_student') {
    if (!cleanUni || !cleanStudentId) {
      return { ok: false, errorKey: 'authStudentFieldsRequired' }
    }
  } else if (dbRole === 'intern_vet') {
    if (!cleanUni || !cleanInternId || !UUID_REGEX.test(cleanSupId)) {
      return { ok: false, errorKey: 'authInternFieldsRequired' }
    }
  } else if (dbRole === 'reg_vet') {
    if (!isValidBvcRegistration(cleanBvc) || !cleanClinic) {
      return { ok: false, errorKey: 'authRegVetFieldsRequired' }
    }
  }

  return {
    ok: true,
    dbRole,
    appRole: toAppUserRole(dbRole),
    metadata: {
      full_name: cleanName,
      role: dbRole,
      phone: cleanPhone,
      farm_location: dbRole === 'farmer' ? cleanFarmLoc : '',
      university_name: dbRole === 'vet_student' || dbRole === 'intern_vet' ? cleanUni : '',
      student_id: dbRole === 'vet_student' ? cleanStudentId : '',
      intern_id: dbRole === 'intern_vet' ? cleanInternId : '',
      supervisor_id: dbRole === 'intern_vet' ? cleanSupId : null,
      bvc_reg_no: dbRole === 'reg_vet' ? cleanBvc : '',
      clinic_details: dbRole === 'reg_vet' ? cleanClinic : '',
    },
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
      .select(
        'id, full_name, email, phone, role, farm_location, university_name, student_id, intern_id, supervisor_id, bvc_reg_no, clinic_details, is_verified, total_points'
      )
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
      .select(
        'id, full_name, email, phone, role, farm_location, university_name, student_id, intern_id, supervisor_id, bvc_reg_no, clinic_details, is_verified, total_points'
      )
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
