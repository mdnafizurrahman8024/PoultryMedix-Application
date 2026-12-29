// Gives the people of a running consultation call the addresses that join two phones (STUN) and, when their
// networks do not let them meet, carry the call (TURN, Cloudflare Realtime). The keys stay here: the app gets
// a pass for two hours. Only someone for whom the database shows the call's room gets one.
// The project signs logins with a new kind of key that the gate ("Verify JWT", stays on) does not know, so the
// gate sees the app's public key and the person's own login comes in the header x-user-token.
// Secrets: TURN_KEY_ID, TURN_KEY_API_TOKEN.

type Env = (name: string) => string | undefined

const LASTS = 7200
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-user-token',
}

function publicKey(env: Env) {
  const keys = Object.values(JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}'))
  return String(keys[0] ?? env('SUPABASE_ANON_KEY') ?? '')
}

export async function handle(request: Request, env: Env, send: typeof fetch = fetch): Promise<Response> {
  const done = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (request.method !== 'POST') return done(405, { code: 'method' })
  const { ref } = await request.json().catch(() => ({}))
  if (!/^[A-Za-z0-9-]{6,40}$/.test(String(ref ?? ''))) return done(400, { code: 'ref' })
  const login = request.headers.get('x-user-token') ?? ''
  if (login.split('.').length !== 3) return done(401, { code: 'sign_in' })

  // Asked as the person: the database decides what they may see.
  const answer = await send(`${env('SUPABASE_URL')}/rest/v1/rpc/get_consult_call`, {
    method: 'POST',
    headers: { apikey: publicKey(env), authorization: `Bearer ${login}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_ref: ref }),
  })
  if (answer.status === 401 || answer.status === 403) return done(401, { code: 'sign_in' })
  const call = answer.ok ? await answer.json() : null
  if (!call?.room || !['room_open', 'ringing', 'in_call'].includes(call.call_state)) return done(403, { code: 'no_call' })

  const id = env('TURN_KEY_ID')?.trim()
  const secret = env('TURN_KEY_API_TOKEN')?.trim()
  if (!id || !secret) return done(503, { code: 'not_set_up' })
  const res = await send(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ttl: LASTS }),
  })
  if (!res.ok) {
    console.error('Cloudflare answered', res.status)
    return done(502, { code: 'relay', status: res.status })
  }
  const { iceServers } = await res.json()
  // Browsers wait long for port 53, which most of them block.
  const servers = [iceServers].flat().map((s: { urls: string | string[] }) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) })).filter((s) => s.urls.length)
  return done(200, { iceServers: servers })
}

const runtime = (globalThis as { Deno?: { serve: (h: (r: Request) => Promise<Response>) => void; env: { get: Env } } }).Deno
if (runtime) {
  runtime.serve(async (request) => {
    try {
      return await handle(request, (name) => runtime.env.get(name))
    } catch (error) {
      console.error('turn failed:', error instanceof Error ? error.message : 'unknown')
      return new Response('{"code":"failed"}', { status: 500, headers: { 'content-type': 'application/json', ...CORS } })
    }
  })
}
