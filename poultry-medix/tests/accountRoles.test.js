import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { devAccountRoles, formFromDetails, proofFieldOf, roleRequestDetails, serverAccountRoles } from '../src/lib/accountRoles.js'
import { profileFormFrom } from '../src/lib/profileForm.js'

const vetForm = { bvcRegNo: 'bvc-12345', clinicDetails: 'Paba clinic', academicDegrees: 'DVM', bvcCertificateFile: { name: 'c.png' } }

function memoryStorage() {
  const data = new Map()
  globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) }
}

test('a request sends only the fields of its own role and needs the photo', () => {
  const ok = roleRequestDetails('REGISTERED_VET', { ...vetForm, farmType: 'Layer', studentId: 'S1' })
  assert.equal(ok.ok, true)
  assert.equal(ok.details.bvc_reg_no, 'BVC-12345')
  assert.equal('farm_type' in ok.details || 'student_id' in ok.details || 'role' in ok.details || 'verification_status' in ok.details, false)
  assert.equal(roleRequestDetails('REGISTERED_VET', { ...vetForm, bvcCertificateFile: null }).errorKey, 'arErr_proof_required')
  assert.equal(roleRequestDetails('FARMER', {}).errorKey, 'authFarmTypeRequired')
  assert.equal(roleRequestDetails('INTERN_VET', { universityName: 'RU', internId: '1' }).errorKey, 'authSupervisorRequired')
  assert.equal(proofFieldOf('FARMER'), null)
})

test('server calls: codes, missing functions, failed photo', async () => {
  const calls = []
  const client = (answers, uploadError = null) => ({
    rpc: async (fn, args) => { calls.push([fn, args]); return answers[fn] || { error: { code: 'PGRST202', message: 'Could not find the function' } } },
    storage: { from: () => ({ upload: async () => ({ error: uploadError }) }) },
  })
  const on = serverAccountRoles(client({ request_account_role: { data: { ok: true, code: 'pending' } }, switch_account_role: { data: { ok: false, code: 'not_approved' } }, is_account_reviewer: { data: false } }), { userId: 'u1' })
  assert.deepEqual(await on.request('REGISTERED_VET', vetForm), { ok: true, code: 'pending' })
  assert.match(calls.at(-1)[1].p_details.bvc_certificate_url, /^u1\/bvc-cert-/)
  assert.deepEqual(await on.switchTo('REGISTERED_VET'), { ok: false, code: 'not_approved' })
  assert.equal(await on.isReviewer(), false)
  const off = serverAccountRoles(client({}))
  assert.deepEqual(await off.mine(), { ok: false, code: 'unavailable' })
  assert.equal(await off.isReviewer(), false)
  const count = calls.length
  const noPhoto = serverAccountRoles(client({}, { message: 'too large' }), { userId: 'u1' })
  assert.deepEqual(await noPhoto.request('REGISTERED_VET', vetForm), { ok: false, code: 'upload_failed' })
  assert.equal(calls.length, count, 'no request without its photo')
})

test('Dev Guest: all four roles are open, and a withdrawn one shows the real path', async () => {
  memoryStorage()
  let role = 'FARMER'
  const make = () => devAccountRoles({ role, setRole: (r) => { role = r } })
  assert.deepEqual((await make().mine()).rows.map((r) => [r.role, r.status, r.isCurrent]), [
    ['FARMER', 'approved', true], ['VET_STUDENT', 'approved', false], ['INTERN_VET', 'approved', false], ['REGISTERED_VET', 'approved', false]])
  for (const next of ['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET', 'FARMER']) {
    assert.equal((await make().switchTo(next)).ok, true, next)
    assert.equal(role, next)
  }
  assert.equal(make().testMode, true)
  assert.equal(Boolean(serverAccountRoles({}).testMode), false, 'only the test service skips the warnings')
  const mine = async (status) => (await make().reviews(status)).rows.find((r) => r.userId === 'dev-me' && r.role === 'REGISTERED_VET')
  assert.equal((await make().decide(await mine('approved'), false, ' ')).code, 'note_required')
  assert.equal((await make().decide(await mine('approved'), false, 'blurred')).code, 'rejected')
  assert.equal((await make().switchTo('REGISTERED_VET')).code, 'not_approved')
  assert.equal((await make().mine()).rows.find((r) => r.role === 'REGISTERED_VET').note, 'blurred')
  assert.equal((await make().request('REGISTERED_VET', vetForm)).code, 'pending')
  const waiting = await mine('pending')
  assert.equal(formFromDetails(waiting.details).bvcRegNo, 'BVC-12345')
  assert.deepEqual(formFromDetails({ manual_supervisor_designation_org: 'x', bvc_certificate_url: 'p', approx_flock_size: 5 }), { manualSupervisorDesignationOrg: 'x', approxFlockSize: '5' })
  assert.equal((await make().decide(waiting, true)).code, 'approved')
  assert.equal((await make().switchTo('REGISTERED_VET')).ok, true)
  const taken = (await make().reviews('pending')).rows.find((r) => r.bvcTaken)
  assert.equal((await make().decide(taken, true)).code, 'bvc_taken')
})

test('the form follows the profile row', () => {
  const form = profileFormFrom({ full_name: 'A', farm_type: 'Duck', approx_flock_size: 0, location_source: 'admin_centroid', latitude: 24 })
  assert.deepEqual([form.fullName, form.farmType, form.approxFlockSize, form.latitude], ['A', 'Duck', '0', null])
})

test('every text and every server code has Bangla and English words', () => {
  const sql = fs.readFileSync(new URL('../supabase/migrations/202612300001_account_roles_and_review.sql', import.meta.url), 'utf8')
  const codes = [...sql.matchAll(/'ok', false, 'code', '([a-z_]+)'/g)].map((m) => m[1])
  const src = ['../src/components/AccountRoles.jsx', '../src/Dashboard.jsx'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')
  const keys = [...src.matchAll(/'(ar[A-Z][A-Za-z]+(?:_[a-z_]+)?)'/g)].map((m) => m[1]).filter((k) => k !== 'arErr_')
  for (const lang of ['bn', 'en']) {
    const words = JSON.parse(fs.readFileSync(new URL(`../src/locales/${lang}/translation.json`, import.meta.url), 'utf8'))
    for (const k of keys) assert.ok(words[k], `${lang} ${k}`)
    for (const c of codes) if (c !== 'bad_role') assert.ok(words[`arErr_${c}`], `${lang} arErr_${c}`)
  }
})
