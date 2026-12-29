// TEMPORARY LOCAL-TEST BYPASS: config gating, route guard, and database exclusions. No network to Supabase.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import process from 'node:process'
import express from 'express'
import { localTestBypassEnabled, registerLocalTestRoutes } from '../server/localTestBypass.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')

test('bypass is only enabled on a development server with the service key and the flag not off', () => {
  const key = 'server-only-key'
  assert.equal(localTestBypassEnabled({ nodeEnv: 'development', flag: undefined, serviceRoleKey: key }), true)
  assert.equal(localTestBypassEnabled({ nodeEnv: 'production', flag: 'on', serviceRoleKey: key }), false)
  assert.equal(localTestBypassEnabled({ nodeEnv: undefined, flag: 'on', serviceRoleKey: key }), false)
  for (const off of ['off', '0', 'false', 'OFF', ' no ']) {
    assert.equal(localTestBypassEnabled({ nodeEnv: 'development', flag: off, serviceRoleKey: key }), false)
  }
  assert.equal(localTestBypassEnabled({ nodeEnv: 'development', flag: 'on', serviceRoleKey: '' }), false)
})

test('local-test routes refuse anyone who is not a local Dev Guest while the bypass is on', async () => {
  const calls = []
  const bypass = {
    appliesTo: (request) => request.isDevGuest === true,
    keyFor: () => 'local-test:127.0.0.1',
    rest: async (path, options) => {
      calls.push([path, options?.body])
      return [{ id: 'saved' }]
    },
  }
  const app = express()
  app.use(express.json())
  const requireLocalGuest = (request, _response, next) => {
    request.isDevGuest = request.get('x-test-guest') === '1'
    request.aiRole = 'registered_vet'
    next()
  }
  registerLocalTestRoutes(app, { requireLocalGuest, bypass })
  const server = app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}/api/local-test`
  const post = (path, body, guest = true) => fetch(`${base}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(guest ? { 'x-test-guest': '1' } : {}) },
    body: JSON.stringify(body),
  })
  try {
    assert.equal((await post('data-requests/list', {}, false)).status, 403)
    assert.equal((await post('dx-escalate', { logId: 'x', channel: 'dls_16358' })).status, 400)
    const invalid = await post('data-requests/create', { appRole: 'REGISTERED_VET', form: { organization: 'x' } })
    assert.equal(invalid.status, 400)
    assert.ok((await invalid.json()).fieldErrors.citationAcknowledged)
    const ok = await post('data-requests/create', {
      appRole: 'INTERN_VET',
      form: { organization: 'ULO Savar', purpose: 'reporting', purposeDetails: 'Monthly upazila disease report', periodDays: 30, ethicsApproval: 'Not needed: monthly report', districts: 'Dhaka', citationAcknowledged: true },
    })
    assert.equal(ok.status, 200)
    const [, row] = calls.at(-1)
    assert.equal(row.requester_role, 'intern_vet')
    assert.equal(row.is_local_test, true)
    assert.equal(row.local_test_key, 'local-test:127.0.0.1')
    assert.equal('user_id' in row || 'status' in row, false)
    const farmer = await post('data-requests/create', { appRole: 'FARMER', form: {} })
    assert.equal(farmer.status, 403)
  } finally {
    server.close()
  }
})

test('migration keeps test rows flagged, account-less and out of real data', () => {
  const sql = read('../supabase/migrations/202612190003_local_test_bypass.sql')
  for (const table of ['smart_diagnosis_logs', 'data_access_requests']) {
    assert.match(sql, new RegExp(`${table}_owner_or_local_test\\s+check \\(\\(user_id is not null and not is_local_test\\) or \\(user_id is null and is_local_test and local_test_key is not null\\)\\)`))
  }
  assert.match(sql, /auth\.jwt\(\) ->> 'role', ''\) = 'service_role' and new\.is_local_test/)
  assert.match(sql, /new\.is_local_test := false;\n {2}new\.local_test_key := null;/)
  assert.equal((sql.match(/and not l\.is_local_test/g) || []).length, 2) // outbreak map + research export
  assert.match(sql, /having count\(distinct l\.user_id\) >= 3/)
  assert.match(sql, /having count\(distinct b\.user_id\) >= 3/)
  assert.match(sql, /raise exception 'Research data is delivered by the PoultryMedix team/)
})

test('clients only use the bypass behind the dev-only gate, and it is documented for release', () => {
  const devAccess = read('../src/lib/devAccess.js')
  assert.match(devAccess, /export const LOCAL_TEST_BYPASS = (true|false)/)
  assert.match(devAccess, /return LOCAL_TEST_BYPASS && isLocalDevGuestAllowed\(\)/)
  assert.match(devAccess, /if \(!import\.meta\.env\.DEV\) return false/)
  assert.match(read('../src/lib/localTestApi.js'), /if \(!import\.meta\.env\.DEV \|\| !isLocalTestBypassActive\(\)\) throw/)
  const doc = read('../docs/LOCAL_TEST_BYPASS.md')
  for (const step of ['LOCAL_TEST_BYPASS = false', 'localTestBypass = false', 'PM_LOCAL_TEST_BYPASS=off', 'purge-tests --yes', 'strict_sign_in_migration.sql', 'PM_RELEASE_CHECK']) assert.ok(doc.includes(step), step)
  const index = read('../server/index.js')
  assert.match(index, /createLocalTestBypass\(\{ env: process\.env, supabaseUrl \}\)/)
  assert.match(read('../server/dxRoutes.js'), /!request\.authorizationHeader && localTestBypass\?\.appliesTo\(request\)/)
})

// Release gate: `PM_RELEASE_CHECK=1 npm test` fails while the temporary bypass is still switched on.
test('release check: local-test bypass switched off in both apps', { skip: process.env.PM_RELEASE_CHECK !== '1' }, () => {
  assert.match(read('../src/lib/devAccess.js'), /export const LOCAL_TEST_BYPASS = false/)
  const android = new URL('file:///D:/A.Technical%20Skill/PoultryMedix%20android%20app/lib/core/dev_access.dart')
  if (fs.existsSync(android)) assert.match(fs.readFileSync(android, 'utf8'), /static const localTestBypass = false;/)
  assert.ok(fs.existsSync(new URL('../docs/release/strict_sign_in_migration.sql', import.meta.url)))
})
