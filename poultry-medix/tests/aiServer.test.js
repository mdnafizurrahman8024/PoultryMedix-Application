// The sleeping AI server (free hosting) is woken and asked again; Android: test/tester_access_test.dart.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { aiErrorKey, fetchWhenAwake, isAsleep, onServerWaiting } from '../src/lib/aiServer.js'

const answer = (status, body) => new Response(body, { status })

test('only the hosting page means asleep, not an answer of our server', () => {
  assert.deepEqual([isAsleep(502, '<!DOCTYPE html>'), isAsleep(503, ''), isAsleep(503, '{"code":"ai_busy"}'), isAsleep(401, '<html>'), isAsleep(500, '')], [true, true, false, false, false])
})

test('a sleeping server is woken, asked once more, and the app is told', async () => {
  let health = 0
  let posts = 0
  const seen = []
  const stop = onServerWaiting((value) => seen.push(value))
  const fetchImpl = async (path) => {
    if (path === '/api/health') { health += 1; return health < 3 ? answer(502, '<html>') : answer(200, '{}') }
    posts += 1
    return posts === 1 ? answer(502, '<html>') : answer(200, '{"ok":true}')
  }
  const result = await fetchWhenAwake('/api/chat', {}, { fetchImpl, pauseMs: 1 })
  stop()
  assert.deepEqual([result.body, health, posts, seen], ['{"ok":true}', 3, 2, [true, false]])
})

test('no internet does not wait; a server that never wakes gives its first answer', async () => {
  await assert.rejects(fetchWhenAwake('/api/chat', {}, { fetchImpl: async () => { throw new TypeError('offline') } }))
  const result = await fetchWhenAwake('/api/chat', {}, { fetchImpl: async () => answer(502, '<html>'), limitMs: 10, pauseMs: 2 })
  assert.equal(result.status, 502)
})

test('every error has a text in both languages; the server\'s own 4xx message is kept', () => {
  const cases = [[{ code: 'network' }, 'aiErrNetwork'], [{ status: 401 }, 'aiSignInRequired'], [{ status: 429, code: 'daily_quota' }, 'aiErrDailyLimit'], [{ status: 429, code: 'burst_limited' }, 'aiErrSlowDown'],
    [{ status: 502 }, 'aiErrBusy'], [{ status: 503, code: 'ai_busy', message: 'busy' }, 'aiErrBusy'], [{ status: 500 }, 'aiErrGeneric'], [{ status: 422, message: 'x' }, '']]
  for (const [error, key] of cases) assert.equal(aiErrorKey(error), key)
  for (const language of ['en', 'bn']) {
    const words = JSON.parse(fs.readFileSync(new URL(`../src/locales/${language}/translation.json`, import.meta.url), 'utf8'))
    for (const key of [...cases.map((item) => item[1]).filter(Boolean), 'aiServerWaking']) assert.ok(words[key], `${language} ${key}`)
  }
})
