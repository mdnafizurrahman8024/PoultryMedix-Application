// Edge Function "push": hands one piece of news to the phones of one person through Firebase Cloud Messaging.
// The database calls it with a one-time token (migration 202701080001); everything else is read back with that
// token, so nobody can use the address to send something of their own. "Verify JWT" stays on.
// Secret (Supabase > Edge Functions > Secrets), put there by the owner and never kept in this repository:
//   FIREBASE_SERVICE_ACCOUNT = the whole JSON file of the Firebase service account

type Env = (name: string) => string | undefined
type Account = { client_email: string; private_key: string; project_id: string }

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const text = (value: string) => new TextEncoder().encode(value)

/** A pass for Firebase, valid for an hour, signed with the service account's key. */
export async function firebasePass(account: Account, now = Date.now(), send: typeof fetch = fetch) {
  const seconds = Math.floor(now / 1000)
  const part = (value: unknown) => b64url(text(JSON.stringify(value)))
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: seconds, exp: seconds + 3600,
  })}`
  const pem = account.private_key.replace(/-----[^-]+-----|\s/g, '')
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, text(unsigned)))
  const answer = await send('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(signature)}` }),
  })
  if (!answer.ok) throw new Error(`Firebase sign-in answered ${answer.status}`)
  return (await answer.json()).access_token as string
}

/** Data only: the app itself builds the notification (a call must ring). */
export function fcmMessage(token: string, job: { data: Record<string, unknown>; urgent: boolean; ttl: number }) {
  const data = Object.fromEntries(Object.entries(job.data).map(([key, value]) => [key, String(value ?? '')]))
  return { message: { token, data, android: { priority: job.urgent ? 'HIGH' : 'NORMAL', ttl: `${job.ttl}s` } } }
}

function serverKey(env: Env) {
  const old = env('SUPABASE_SERVICE_ROLE_KEY')
  if (old) return old
  const keys = Object.values(JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}'))
  return String(keys[0] ?? '')
}

export async function handle(request: Request, env: Env, send: typeof fetch = fetch): Promise<Response> {
  const done = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  if (request.method !== 'POST') return done(405, { code: 'method' })
  const { token } = await request.json().catch(() => ({}))
  if (!/^[0-9a-f-]{36}$/i.test(String(token ?? ''))) return done(400, { code: 'token' })
  const secret = env('FIREBASE_SERVICE_ACCOUNT')
  if (!secret) return done(503, { code: 'not_set_up' })

  const key = serverKey(env)
  const rpc = (name: string, body: unknown) => send(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json', ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }) },
    body: JSON.stringify(body),
  })
  const answer = await rpc('read_push_job', { p_token: token })
  if (!answer.ok) return done(502, { code: 'database', status: answer.status })
  const job = await answer.json()
  if (!job) return done(404, { code: 'token' })
  if (!job.tokens.length) return done(200, { sent: 0 })

  const account = JSON.parse(secret) as Account
  const pass = await firebasePass(account, Date.now(), send)
  const gone: string[] = []
  let sent = 0
  await Promise.all(job.tokens.map(async (phone: string) => {
    const res = await send(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${pass}`, 'content-type': 'application/json' },
      body: JSON.stringify(fcmMessage(phone, job)),
    })
    if (res.ok) sent += 1
    else if (res.status === 404 && (await res.text()).includes('UNREGISTERED')) gone.push(phone) // the app was removed from it
    else console.error('Firebase answered', res.status)
  }))
  if (gone.length) await rpc('forget_push_tokens', { p_tokens: gone })
  return done(200, { sent, gone: gone.length })
}

const runtime = (globalThis as { Deno?: { serve: (h: (r: Request) => Promise<Response>) => void; env: { get: Env } } }).Deno
if (runtime) {
  runtime.serve(async (request) => {
    try {
      return await handle(request, (name) => runtime.env.get(name))
    } catch (error) {
      console.error('push failed:', error instanceof Error ? error.message : 'unknown')
      return new Response('{"code":"failed"}', { status: 500, headers: { 'content-type': 'application/json' } })
    }
  })
}
