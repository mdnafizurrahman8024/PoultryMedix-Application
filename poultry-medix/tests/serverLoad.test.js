// Many users at once: no endless reading, few questions from idle apps, a server that says "busy" in time.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { POLL_BY_PACE, callPace } from '../src/lib/consultCall.js'
import { createLoadGuard } from '../server/loadGuard.js'
import { BOOK_CONTRIBUTIONS_UPDATED_EVENT, clearMemoryContributionsForTests, fetchMyBookContributions } from '../src/lib/bookContributionsStore.js'

const NOW = Date.parse('2027-01-10T12:00:00Z')
const at = (minutes) => new Date(NOW + minutes * 60_000).toISOString()

test('callPace: only somebody with a booking keeps the server busy', () => {
  const b = (status, minutes, more = {}) => ({ status, startsAt: at(minutes), durationMins: 30, ...more })
  assert.equal(callPace([], NOW), 'idle')
  assert.equal(callPace(null, NOW), 'idle')
  assert.equal(callPace([b('cancelled', 5), b('expired', 5), { status: 'confirmed', startsAt: '' }], NOW), 'idle')
  assert.equal(callPace([b('held', 60, { heldUntil: at(-1) })], NOW), 'idle')
  assert.equal(callPace([b('held', 60, { heldUntil: at(20) })], NOW), 'live')
  assert.equal(callPace([b('confirmed', 60 * 24 * 9)], NOW), 'live')
  assert.equal(callPace([b('confirmed', 60 * 24 * 9), b('confirmed', 9)], NOW), 'near')
  assert.equal(callPace([b('confirmed', -70)], NOW), 'near') // 45 minutes after the end
  assert.equal(callPace([b('completed', -60 * 24 * 3)], NOW), 'live') // days of care: a free call may come
  assert.equal(callPace([b('completed', -60 * 24 * 5)], NOW), 'idle')
  assert.ok(POLL_BY_PACE.near < POLL_BY_PACE.live && POLL_BY_PACE.live < POLL_BY_PACE.idle)
})

test('reading the own handbook contributions again is not announced as a change', async () => {
  clearMemoryContributionsForTests()
  let reads = 0
  const row = { id: 'a1', user_id: '00000000-0000-4000-8000-000000000001', status: 'pending', created_at: '2026-12-29T00:00:00Z', entry_type: 'correction' }
  let rows = [row]
  const query = { select: () => query, eq: () => query, order: async () => { reads += 1; return { data: rows, error: null } } }
  const client = { from: () => query }
  const target = new EventTarget()
  const before = globalThis.window
  globalThis.window = target
  try {
    let told = 0
    const read = () => fetchMyBookContributions(client, row.user_id, [])
    target.addEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, () => { told += 1; if (reads < 50) read() }) // as the Dashboard does
    await read()
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.deepEqual([reads, told], [2, 1])
    rows = [{ ...row, status: 'approved' }]
    await read()
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.deepEqual([reads, told], [4, 2])
  } finally {
    if (before === undefined) delete globalThis.window
    else globalThis.window = before
    clearMemoryContributionsForTests()
  }
})

test('the AI server takes in a limited amount of photos at once and frees it again', () => {
  const guard = createLoadGuard({ maxBytes: 20_000_000, maxRequests: 3 })
  const send = (length, method = 'POST') => {
    const res = Object.assign(new EventEmitter(), { headers: {}, setHeader(k, v) { this.headers[k] = v }, status(n) { this.code = n; return this }, json(body) { this.body = body; return this } })
    let passed = false
    guard({ method, get: () => length }, res, () => { passed = true })
    return { res, passed }
  }
  const first = send('9000000')
  assert.ok(first.passed && send('9000000').passed)
  const third = send('9000000')
  assert.deepEqual([third.passed, third.res.code, third.res.body.code, third.res.headers['retry-after']], [false, 503, 'ai_busy', '15'])
  assert.ok(send('2000').passed && send(undefined, 'GET').passed) // small ones always pass
  first.res.emit('close')
  first.res.emit('close')
  assert.deepEqual(guard.now(), { bytes: 9_000_000, requests: 1 })
  assert.ok(send('9000000').passed)
  assert.equal(send(undefined).passed, false) // unknown size counts as the largest
})
