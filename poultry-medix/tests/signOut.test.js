import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'

// supabase-js signs out every device of the account unless it is told otherwise: the phone of the person
// would no longer ring for a call.
test('signing out on the web asks the server to end this browser only', async () => {
  const files = readdirSync('src', { recursive: true }).filter((f) => /\.jsx?$/.test(f))
  const calls = files.flatMap((f) => readFileSync(join('src', f), 'utf8').match(/\.signOut\([^)]*\)/g) || [])
  assert.ok(calls.length >= 2)
  for (const c of calls) assert.equal(c, ".signOut({ scope: 'local' })")

  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 3600
  const session = { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: 'u1', exp })}.c2ln`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: 'u1' } }
  const kept = new Map([['s', JSON.stringify(session)]])
  const asked = []
  const client = createClient('http://db.test', 'key', {
    auth: { storageKey: 's', autoRefreshToken: false, storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) } },
    global: { fetch: async (url) => (asked.push(String(url)), new Response(null, { status: 204 })) },
  })
  const { error } = await client.auth.signOut({ scope: 'local' })
  assert.equal(error, null)
  assert.deepEqual(asked, ['http://db.test/auth/v1/logout?scope=local'])
  assert.equal(kept.has('s'), false)
})
