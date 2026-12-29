import assert from 'node:assert/strict'
import test from 'node:test'
import { handle } from '../supabase/functions/turn/index.ts'

const env = (over = {}) => (name) => ({ SUPABASE_URL: 'https://db.test', SUPABASE_PUBLISHABLE_KEYS: '{"default":"PUB"}', TURN_KEY_ID: 'kid', TURN_KEY_API_TOKEN: 'secret', ...over })[name]
const ask = (body, headers = { 'x-user-token': 'a.b.c' }) => new Request('https://fn.test', { method: 'POST', headers, body: JSON.stringify(body) })
const answer = (status, body) => new Response(JSON.stringify(body), { status })

function world(call, relay = answer(201, { iceServers: [{ urls: ['stun:s:3478', 'stun:s:53'] }, { urls: ['turn:t:3478?transport=udp', 'turn:t:53?transport=udp'], username: 'u', credential: 'c' }] })) {
  const seen = []
  return { seen, send: async (url, init) => { seen.push({ url, init }); return url.includes('/rpc/') ? call : relay } }
}

test('the people of a running call get addresses, the key never leaves', async () => {
  const w = world(answer(200, { room: 'PoultryMedix-1', call_state: 'ringing' }))
  const res = await handle(ask({ ref: 'PMX-BK-ABC123' }), env(), w.send)
  const text = await res.text()
  assert.equal(res.status, 200)
  assert.deepEqual(JSON.parse(text).iceServers, [{ urls: ['stun:s:3478'] }, { urls: ['turn:t:3478?transport=udp'], username: 'u', credential: 'c' }])
  assert.equal(text.includes('secret'), false)
  assert.equal(w.seen[0].init.headers.authorization, 'Bearer a.b.c') // asked as the person, not as the server
  assert.equal(w.seen[0].init.headers.apikey, 'PUB')
  assert.equal(w.seen[1].init.headers.authorization, 'Bearer secret')
  assert.ok(res.headers.get('access-control-allow-headers').includes('x-user-token'))
})

test('nobody else does, and Cloudflare is not asked', async () => {
  const cases = [
    [ask({ ref: 'PMX-BK-ABC123' }, {}), answer(200, {}), 401],
    [ask({ ref: 'x' }), answer(200, {}), 400],
    [ask({ ref: 'PMX-BK-ABC123' }), answer(401, {}), 401],
    [ask({ ref: 'PMX-BK-ABC123' }), answer(200, { room: null, call_state: 'none' }), 403], // the vet has not called yet
    [ask({ ref: 'PMX-BK-ABC123' }), answer(200, { room: 'PoultryMedix-1', call_state: 'ended' }), 403],
  ]
  for (const [request, call, status] of cases) {
    const w = world(call)
    assert.equal((await handle(request, env(), w.send)).status, status)
    assert.equal(w.seen.some((s) => s.url.includes('cloudflare')), false)
  }
  const w = world(answer(200, { room: 'PoultryMedix-1', call_state: 'in_call' }))
  assert.equal((await handle(ask({ ref: 'PMX-BK-ABC123' }), env({ TURN_KEY_ID: '' }), w.send)).status, 503)
  assert.equal((await handle(new Request('https://fn.test', { method: 'OPTIONS' }), env())).status, 204)
})
