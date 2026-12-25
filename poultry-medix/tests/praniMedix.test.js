import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { praniMail, praniPage, verifyProofMissing, verifyStateOf } from '../src/lib/praniMedix.js'
import { saveEditedProfile, savePostLoginOnboardingProfile, validateRoleSignupMetadata } from '../src/lib/roleAccessControl.js'

const UID = '3f0c2b1a-1111-4222-8333-444455556666'
const INTERN = {
  role: 'INTERN_VET', fullName: 'Test Intern', district: 'Rajshahi', upazila: 'Paba', unionName: 'Parila',
  universityName: 'RU', internId: 'INT-1', manualSupervisor: true, manualSupervisorName: 'Sup', manualSupervisorDesignationOrg: 'ULO', requireIdentity: false,
}

/** Records the row written to `profiles` and the files sent to storage. */
function fakeSupabase(row) {
  const seen = { updates: [], uploads: [] }
  const chain = {
    select: () => chain, eq: () => chain, single: async () => ({ data: { ...row, ...seen.updates.at(-1) }, error: null }), maybeSingle: async () => ({ data: row, error: null }),
    update: (body) => { seen.updates.push(body); return chain }, insert: (body) => { seen.updates.push(body); return chain },
  }
  return { seen, from: () => chain, auth: { updateUser: async () => ({}) }, storage: { from: () => ({ upload: async (path) => { seen.uploads.push(path); return { error: null } } }) } }
}

test('farmers are not checked; vet roles wait for the administrator flag', () => {
  assert.equal(verifyStateOf('FARMER', { verification_status: 'pending' }), 'none')
  for (const role of ['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET']) {
    assert.equal(verifyStateOf(role, null), 'pending')
    assert.equal(verifyStateOf(role, { verification_status: 'verified', is_verified: false }), 'pending')
    assert.equal(verifyStateOf(role, { verification_status: 'rejected' }), 'rejected')
    assert.equal(verifyStateOf(role, { is_verified: true }), 'verified')
  }
  assert.equal(verifyProofMissing('REGISTERED_VET', { student_id_card_url: 'x' }), true)
  assert.equal(verifyProofMissing('INTERN_VET', { student_id_card_url: 'x' }), false)
  assert.equal(verifyProofMissing('FARMER', {}), false)
})

test('public links follow the language and the mail text is encoded', () => {
  assert.equal(praniPage('/terms/', 'bn'), 'https://pranimedix.app/terms/')
  assert.equal(praniPage('/terms/', 'en'), 'https://pranimedix.app/en/terms/')
  const url = new URL(praniMail('ক খ', 'a\nb & c'))
  assert.equal(url.pathname, 'pranimedix@gmail.com')
  assert.equal(url.searchParams.get('body'), 'a\nb & c')
})

test('every account starts as pending, whatever the form sends', () => {
  const res = validateRoleSignupMetadata({ ...INTERN, verification_status: 'verified', is_verified: true })
  assert.equal(res.ok, true)
  assert.equal(res.metadata.verification_status, 'pending')
  assert.equal('is_verified' in res.metadata, false)
})

test("an intern's ID photo is sent and saved; the role itself cannot be edited", async () => {
  const db = fakeSupabase({ id: UID, role: 'intern_vet' })
  const res = await saveEditedProfile(db, { id: UID, appRole: 'INTERN_VET' }, { ...INTERN, studentIdCardFile: { name: 'id.jpg' } })
  assert.equal(res.ok, true)
  assert.match(db.seen.uploads[0], /student-id-/)
  assert.equal(db.seen.updates[0].student_id_card_url, db.seen.uploads[0])
  for (const k of ['role', 'is_verified', 'verification_status']) assert.equal(k in db.seen.updates[0], false, k)
})

test('editing the profile without a new file keeps the proof sent earlier', async () => {
  const db = fakeSupabase({ id: UID, role: 'intern_vet', student_id_card_url: 'old/id.jpg', onboarding_completed: true })
  await saveEditedProfile(db, { id: UID, appRole: 'INTERN_VET', student_id_card_url: 'old/id.jpg' }, INTERN)
  await savePostLoginOnboardingProfile(db, { id: UID, email: 'a@b.co' }, INTERN)
  assert.equal(db.seen.updates.length, 2)
  for (const body of db.seen.updates) for (const k of ['student_id_card_url', 'bvc_certificate_url', 'digital_signature_url']) assert.equal(k in body, false, k)
})

test('every new text exists in Bangla and English', () => {
  const read = (l) => JSON.parse(readFileSync(new URL(`../src/locales/${l}/translation.json`, import.meta.url), 'utf8'))
  const [bn, en] = [read('bn'), read('en')]
  const keys = Object.keys(bn).filter((k) => /^(pm[A-Z]|rm_account_)/.test(k))
  assert.ok(keys.length > 45)
  for (const k of keys) assert.ok(String(en[k] || '').trim(), k)
})
