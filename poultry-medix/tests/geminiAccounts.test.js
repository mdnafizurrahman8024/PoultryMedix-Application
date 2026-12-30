// Two Gemini keys: the Vertex one first, the free one when it cannot answer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGeminiSender, geminiAccounts } from '../server/geminiAccounts.js'

const both = geminiAccounts({ vertexKey: ' v-key ', studioKey: 's-key' })
const reply = (status, message) => new Response(JSON.stringify(status === 200 ? { ok: true } : { error: { message } }), { status })
function setup(vertexAnswer, accounts = both, clock = { time: 0 }) {
  const calls = []
  const fetchImpl = async (url, options) => {
    const vertex = url.startsWith('https://aiplatform.googleapis.com/')
    calls.push([vertex ? 'vertex' : 'studio', options.headers['x-goog-api-key']])
    assert.ok(!url.includes('key'), 'a key never travels in the address')
    return vertex ? vertexAnswer(url) : reply(200)
  }
  return { calls, clock, send: createGeminiSender({ accounts, fetchImpl, restMs: 1000, now: () => clock.time, log: () => {} }) }
}

test('each key goes only to its own address, Vertex first', async () => {
  const { send, calls } = setup(() => reply(200))
  assert.equal((await send('m', {})).account, 'vertex')
  assert.deepEqual(calls, [['vertex', 'v-key']])
  assert.deepEqual(geminiAccounts({ vertexKey: '', studioKey: undefined }), [])
  assert.deepEqual(geminiAccounts({ studioKey: 's' }).map((a) => a.name), ['studio'])
})

test('no budget left, an expired key or an unknown model: the free key answers the same request', async () => {
  for (const [status, message] of [[401, 'no'], [403, 'billing disabled'], [429, 'quota'], [404, 'model not found'], [400, 'API key expired.'], [503, 'busy']]) {
    const { send, calls } = setup(() => reply(status, message))
    assert.equal((await send('m', {})).account, 'studio', String(status))
    assert.deepEqual(calls.map((c) => c[0]), ['vertex', 'studio'])
  }
})

test('a refused key rests, then is tried again; a missing model rests alone', async () => {
  const { send, calls, clock } = setup(() => reply(403, 'billing disabled'))
  await send('m', {}); await send('other', {})
  assert.deepEqual(calls.map((c) => c[0]), ['vertex', 'studio', 'studio'])
  clock.time = 2000
  await send('m', {})
  assert.equal(calls.at(-2)[0], 'vertex')
  const missing = setup((url) => (url.includes('/new:') ? reply(404, 'no model') : reply(200)))
  assert.equal((await missing.send('new', {})).account, 'studio')
  assert.equal((await missing.send('old', {})).account, 'vertex')
})

test('a Vertex address that cannot be reached does not stop the diagnosis', async () => {
  const { send } = setup(() => { throw new TypeError('fetch failed') })
  assert.equal((await send('m', {})).account, 'studio')
})

test('a wrong request is not sent twice, and with one key the real error comes back', async () => {
  const wrong = setup(() => reply(400, 'Unsupported file'))
  await assert.rejects(wrong.send('m', {}), (error) => error.status === 400)
  assert.equal(wrong.calls.length, 1)
  const alone = setup(() => reply(429, 'quota'), geminiAccounts({ vertexKey: 'v' }))
  await assert.rejects(alone.send('m', {}), (error) => error.status === 429)
  await assert.rejects(alone.send('m', {}), (error) => error.status === 429)
  await assert.rejects(createGeminiSender({ accounts: [] })('m', {}), (error) => error.status === 503)
})
