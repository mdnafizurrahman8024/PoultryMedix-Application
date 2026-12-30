// Online test access: only a right code, only the AI routes. No outside network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { createTesterAccess } from '../server/testerAccess.js'

const RANDOM = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6'
const asking = (code) => ({ get: (name) => (name === 'x-pm-tester' ? code : undefined) })

test('off without a well-formed setting; wrong and missing codes are refused', () => {
  const code = `pmt-${RANDOM}`
  const access = createTesterAccess({ env: { PM_TESTER_CODE: code } })
  assert.equal(access.active, true)
  assert.equal(access.allows(asking(code)), true)
  for (const wrong of [undefined, '', 'x', `${code}x`, code.toLowerCase()]) assert.equal(access.allows(asking(wrong)), false)
  for (const PM_TESTER_CODE of [undefined, '', 'short', 'pmt-short', RANDOM]) {
    const none = createTesterAccess({ env: { PM_TESTER_CODE } })
    assert.equal(none.active, false)
    for (const sent of [undefined, '', PM_TESTER_CODE]) assert.equal(none.allows(asking(sent)), false)
  }
})

test('a production server: the code opens the AI routes, never payments or local-test routes', async () => {
  const code = `pmt-${RANDOM}`
  const port = 20_000 + (process.pid % 20_000)
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server/index.js', import.meta.url))], {
    env: {
      ...process.env, NODE_ENV: 'production', PORT: String(port), PM_TESTER_CODE: code, GEMINI_API_KEY: '', VERTEX_API_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '',
      SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_ANON_KEY: 'test', MFS_WEBHOOK_SECRET: '',
    },
  })
  let log = ''
  server.stdout.on('data', (part) => { log += part })
  server.stderr.on('data', (part) => { log += part })
  const post = async (path, headers = {}, body = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
    return [response.status, (await response.json().catch(() => ({}))).code]
  }
  try {
    for (let tries = 0; tries < 100 && !log.includes('listening'); tries += 1) await new Promise((resolve) => setTimeout(resolve, 100))
    const right = { 'x-pm-tester': code }
    assert.deepEqual(await post('/api/chat'), [401, 'auth_required'])
    assert.deepEqual(await post('/api/chat', { 'x-pm-dev-guest': '1' }), [401, 'auth_required'], 'login-free access stays local')
    assert.deepEqual(await post('/api/chat', { 'x-pm-tester': `${code}x` }), [401, 'tester_code'])
    assert.notEqual((await post('/api/chat', right))[0], 401)
    assert.notEqual((await post('/api/rx/suggest', right, { query: 'dox' }))[0], 401)
    assert.equal((await post('/api/payments/verify-mfs', right))[0], 401)
    assert.equal((await post('/api/local-test/data-requests/list', right))[0], 401)
    assert.equal((await post('/api/local-test/mfs-sms', right))[0], 401)
    const large = { message: 'x'.repeat(400_000) }
    assert.equal((await post('/api/chat', {}, large))[0], 413, 'strangers cannot send large bodies')
    assert.equal((await post('/api/chat', { 'x-pm-tester': 'wrong' }, large))[0], 413)
    assert.notEqual((await post('/api/chat', right, large))[0], 413)
    const statuses = []
    for (let i = 0; i < 12; i += 1) statuses.push((await post('/api/chat', right))[1])
    assert.ok(statuses.includes('burst_limited'))
    assert.match(log, /ONLINE TEST ACCESS is ON/)
    assert.equal(log.includes(code), false, 'the code is never logged')
  } finally {
    server.kill()
  }
})
