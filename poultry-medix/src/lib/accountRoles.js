/**
 * One account, several roles (migration 202612300001). The person asks for a role, an administrator
 * checks the ID card or BVC certificate, and only approved roles can be switched to. The database
 * decides everything; this file only calls it. Twin of the phone's lib/data/account_roles.dart.
 */
import { toAppUserRole, toDbUserRole, uploadProfileMediaAsset, validateRoleSignupMetadata } from './roleAccessControl.js'

export const ACCOUNT_ROLES = ['FARMER', 'VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET']

const ROLE_FIELDS = {
  farmer: ['farm_type', 'farm_name', 'approx_flock_size', 'shed_type', 'farm_location'],
  vet_student: ['university_name', 'student_id', 'academic_year_semester', 'clinical_interest_tags'],
  intern_vet: ['university_name', 'intern_id', 'supervisor_id', 'manual_supervisor', 'manual_supervisor_name', 'manual_supervisor_designation_org', 'manual_supervisor_bvc_no', 'manual_supervisor_contact', 'intern_placement_location'],
  reg_vet: ['bvc_reg_no', 'academic_degrees', 'designation', 'clinic_details', 'consultation_fee_bdt', 'consultation_schedule_note', 'clinic_phone_public'],
}

/** The photo that proves a role; farmers need none. */
export function proofFieldOf(role) {
  const db = toDbUserRole(role)
  if (db === 'farmer') return null
  return db === 'reg_vet'
    ? { form: 'bvcCertificateFile', column: 'bvc_certificate_url', kind: 'bvc-cert' }
    : { form: 'studentIdCardFile', column: 'student_id_card_url', kind: 'student-id' }
}

/** Checks the form and returns {ok, details} or {ok: false, errorKey}. */
export function roleRequestDetails(role, form = {}, fullName = '') {
  const checked = validateRoleSignupMetadata({ ...form, role, fullName: fullName || 'PoultryMedix', enforceExtendedRequired: false })
  if (!checked.ok) return checked
  const meta = checked.metadata
  if (checked.dbRole === 'farmer' && !meta.farm_type) return { ok: false, errorKey: 'authFarmTypeRequired' }
  const proof = proofFieldOf(role)
  if (proof && !form[proof.form]) return { ok: false, errorKey: 'arErr_proof_required' }
  return { ok: true, details: Object.fromEntries(ROLE_FIELDS[checked.dbRole].filter((k) => meta[k] !== null && meta[k] !== '').map((k) => [k, meta[k]])) }
}

/** 'unavailable' when the functions are not on this server yet; 'failed' for anything else. */
function failCode(error) {
  const text = `${error?.code || ''} ${error?.message || ''}`
  return /PGRST202|42883|could not find the function/i.test(text) ? 'unavailable' : 'failed'
}

async function call(client, fn, args) {
  try {
    const { data, error } = await client.rpc(fn, args)
    return error ? { ok: false, code: failCode(error) } : { ok: true, data }
  } catch {
    return { ok: false, code: 'failed' }
  }
}

const decision = (res) => (res.ok ? { ok: Boolean(res.data?.ok), code: String(res.data?.code || 'failed') } : res)

export function toRoleRow(row) {
  return {
    role: toAppUserRole(row.role),
    status: row.status,
    isCurrent: Boolean(row.is_current),
    note: String(row.review_note || ''),
    requestedAt: row.requested_at || null,
    details: row.details || {},
  }
}

/** What was sent last time, as form values, so a refused request is corrected rather than retyped. */
export function formFromDetails(details) {
  return Object.fromEntries(Object.entries(details || {})
    .filter(([key]) => !key.endsWith('_url'))
    .map(([key, value]) => [key.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), typeof value === 'number' ? String(value) : value]))
}

export function toReviewRow(row) {
  return {
    userId: row.user_id,
    role: toAppUserRole(row.role),
    status: row.status,
    name: row.full_name || '',
    email: row.email || '',
    phone: row.phone || '',
    area: row.area || '',
    details: row.details || {},
    proofPath: row.proof_path || '',
    bvcTaken: Boolean(row.bvc_taken),
    otherRoles: (row.other_roles || []).map(toAppUserRole),
    note: row.review_note || '',
    requestedAt: row.requested_at || null,
    seen: row.seen || '',
  }
}

/** The signed-in person's roles, or the administrator's queue, on the real server. */
export function serverAccountRoles(client, { userId = '', fullName = '' } = {}) {
  return {
    async mine() {
      const res = await call(client, 'my_account_roles')
      return res.ok ? { ok: true, rows: (res.data || []).map(toRoleRow) } : res
    },
    async request(role, form) {
      const checked = roleRequestDetails(role, form, fullName)
      if (!checked.ok) return checked
      const details = { ...checked.details }
      const proof = proofFieldOf(role)
      if (proof) {
        const path = await uploadProfileMediaAsset(client, userId, proof.kind, form[proof.form])
        if (!path) return { ok: false, code: 'upload_failed' }
        details[proof.column] = path
      }
      return decision(await call(client, 'request_account_role', { p_role: toDbUserRole(role), p_details: details }))
    },
    async switchTo(role) {
      return decision(await call(client, 'switch_account_role', { p_role: toDbUserRole(role) }))
    },
    async isReviewer() {
      const res = await call(client, 'is_account_reviewer')
      return res.ok && res.data === true
    },
    async reviews(status) {
      const res = await call(client, 'list_account_reviews', { p_status: status })
      return res.ok ? { ok: true, rows: (res.data || []).map(toReviewRow) } : res
    },
    async decide(row, approve, note = '') {
      return decision(await call(client, 'decide_account_role', {
        p_user: row.userId, p_role: toDbUserRole(row.role), p_approve: approve, p_note: note, p_seen: row.seen,
      }))
    },
    /** A link to the photo that stops working after five minutes. */
    async proofUrl(row) {
      if (!row.proofPath) return ''
      try {
        const { data, error } = await client.storage.from('profile-verification-media').createSignedUrl(row.proofPath, 300)
        return error ? '' : (data?.signedUrl || '')
      } catch {
        return ''
      }
    },
  }
}

// ---- TEMPORARY LOCAL-TEST BYPASS (docs/LOCAL_TEST_BYPASS.md): the same calls for Dev Guest, kept in
// this browser. Nothing is sent to the server. The sample people are not real.
const DEV_KEY = 'poultry-medix-dev-account-roles'
const DEV_SAMPLES = [
  { user_id: 'dev-sample-1', role: 'vet_student', status: 'pending', full_name: 'নমুনা শিক্ষার্থী', email: 'student@example.com', phone: '', area: 'Paba, Rajshahi', details: { university_name: 'University of Rajshahi', student_id: 'DEMO-101', academic_year_semester: '4th Year / Sem 7-8' }, requested_at: '2026-12-24T05:00:00Z' },
  { user_id: 'dev-sample-2', role: 'reg_vet', status: 'pending', full_name: 'নমুনা ভেট', email: 'vet@example.com', phone: '', area: 'Savar, Dhaka', details: { bvc_reg_no: 'BVC-DEMO-0002', academic_degrees: 'DVM', designation: 'Veterinary Surgeon', clinic_details: 'Sample Clinic' }, bvc_taken: true, other_roles: ['farmer'], requested_at: '2026-12-25T05:00:00Z' },
]

function readDev() {
  try {
    const saved = JSON.parse(localStorage.getItem(DEV_KEY) || 'null')
    if (saved && Array.isArray(saved.rows)) return saved
  } catch {
    // unreadable: start again
  }
  return { rows: DEV_SAMPLES.map((r) => ({ ...r })) }
}

function writeDev(state) {
  try {
    localStorage.setItem(DEV_KEY, JSON.stringify(state))
  } catch {
    // storage full or blocked: the demo just does not survive a reload
  }
}

export function devAccountRoles({ role = 'FARMER', setRole = () => {} } = {}) {
  const now = () => new Date().toISOString()
  const mineOf = (state) => state.rows.filter((r) => r.user_id === 'dev-me')
  // While testing, the tester holds all four roles: no photo and no approval between them. Withdrawing
  // one under "Account checks" brings back the request form, so that path can be tried too.
  const read = () => {
    const state = readDev()
    for (const key of ACCOUNT_ROLES) {
      const db = toDbUserRole(key)
      if (!mineOf(state).some((r) => r.role === db)) state.rows.push({ user_id: 'dev-me', role: db, status: 'approved', full_name: 'Dev Guest', details: {}, requested_at: now() })
    }
    return state
  }
  return {
    testMode: true,
    async mine() {
      return { ok: true, rows: mineOf(read()).map((r) => toRoleRow({ ...r, is_current: toAppUserRole(r.role) === role })) }
    },
    async request(nextRole, form) {
      const checked = roleRequestDetails(nextRole, form, 'Dev Guest')
      if (!checked.ok) return checked
      const db = toDbUserRole(nextRole)
      const state = read()
      const status = db === 'farmer' ? 'approved' : 'pending'
      state.rows = state.rows.filter((r) => !(r.user_id === 'dev-me' && r.role === db))
      state.rows.push({ user_id: 'dev-me', role: db, status, full_name: 'Dev Guest', details: checked.details, requested_at: now() })
      writeDev(state)
      return { ok: true, code: status }
    },
    async switchTo(nextRole) {
      const state = read()
      if (!mineOf(state).some((r) => r.role === toDbUserRole(nextRole) && r.status === 'approved')) return { ok: false, code: 'not_approved' }
      setRole(nextRole)
      return { ok: true, code: 'switched' }
    },
    async isReviewer() {
      return true
    },
    async reviews(status) {
      return { ok: true, rows: read().rows.filter((r) => r.status === status && r.role !== 'farmer').map(toReviewRow) }
    },
    async decide(row, approve, note = '') {
      const text = String(note).trim()
      if (!approve && text.length < 3) return { ok: false, code: 'note_required' }
      if (approve && row.bvcTaken) return { ok: false, code: 'bvc_taken' }
      const state = read()
      const hit = state.rows.find((r) => r.user_id === row.userId && r.role === toDbUserRole(row.role))
      if (!hit) return { ok: false, code: 'not_found' }
      Object.assign(hit, { status: approve ? 'approved' : 'rejected', review_note: approve ? '' : text })
      writeDev(state)
      return { ok: true, code: hit.status }
    },
    async proofUrl() {
      return ''
    },
  }
}
