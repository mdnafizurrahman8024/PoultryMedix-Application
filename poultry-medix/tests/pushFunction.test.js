import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, createVerify } from 'node:crypto'
import { fcmMessage, handle } from '../supabase/functions/push/index.ts'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const account = { client_email: 'push@test.example', project_id: 'demo-project', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }
const env = (extra = {}) => (name) => ({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'server-key', FIREBASE_SERVICE_ACCOUNT: JSON.stringify(account), ...extra })[name]
const ask = (body) => new Request('https://f.test/push', { method: 'POST', body: JSON.stringify(body) })
const token = '0f8fad5b-d9cb-469f-a165-70867728950e'

function network(job) {
  const calls = []
  const send = async (url, init) => {
    calls.push({ url, body: init.body, headers: init.headers })
    if (url.endsWith('/read_push_job')) return Response.json(job)
    if (url.endsWith('/token')) return Response.json({ access_token: 'pass' })
    if (url.endsWith('/forget_push_tokens')) return new Response(null, { status: 204 })
    return String(init.body).includes('old-phone') ? new Response('{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 }) : Response.json({ name: 'ok' })
  }
  return { calls, send }
}

test('one job goes to every phone, and a phone without the app is forgotten', async () => {
  const { calls, send } = network({ data: { type: 'call', ref: 'R1', until: null }, urgent: true, ttl: 60, tokens: ['phone-1', 'old-phone'] })
  const res = await handle(ask({ token }), env(), send)
  assert.deepEqual(await res.json(), { sent: 1, gone: 1 })
  const sent = calls.filter((c) => c.url.includes('fcm.googleapis.com'))
  assert.equal(sent[0].url, 'https://fcm.googleapis.com/v1/projects/demo-project/messages:send')
  assert.deepEqual(JSON.parse(sent[0].body), fcmMessage('phone-1', { data: { type: 'call', ref: 'R1', until: '' }, urgent: true, ttl: 60 }))
  assert.equal(JSON.parse(sent[0].body).message.notification, undefined)
  assert.deepEqual(JSON.parse(calls.find((c) => c.url.endsWith('forget_push_tokens')).body), { p_tokens: ['old-phone'] })
  const [head, body, signature] = new URLSearchParams(calls.find((c) => c.url.endsWith('/token')).body).get('assertion').split('.')
  assert.ok(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(publicKey, signature, 'base64url'), 'signed with the service account')
})

test('nothing is sent without a good token, the secret or a phone', async () => {
  const none = network(null)
  assert.equal((await handle(ask({ token: 'x' }), env(), none.send)).status, 400)
  assert.equal((await handle(ask({ token }), env({ FIREBASE_SERVICE_ACCOUNT: undefined }), none.send)).status, 503)
  assert.equal(none.calls.length, 0)
  assert.equal((await handle(ask({ token }), env(), none.send)).status, 404, 'a used token')
  const empty = network({ data: {}, urgent: false, ttl: 60, tokens: [] })
  assert.deepEqual(await (await handle(ask({ token }), env(), empty.send)).json(), { sent: 0 })
  assert.equal(empty.calls.length, 1)
})
