/**
 * TEMPORARY LOCAL-TEST BYPASS (pre-release only). See docs/LOCAL_TEST_BYPASS.md.
 *
 * Lets a Dev Guest (no sign-in) on this PC / the local network exercise the signed-in flows end to
 * end against the real database:
 *   - Smart Diagnosis results are logged and get a logId, so "Mark as reported" (ULO / DLS 16358) works;
 *   - data access requests can be filed, listed and withdrawn.
 *
 * Active only when ALL of these hold:
 *   1. NODE_ENV=development (a production `npm start` never enables it);
 *   2. PM_LOCAL_TEST_BYPASS is not set to off / 0 / false (default on in development);
 *   3. the request is a Dev Guest request: header x-pm-dev-guest: 1 from loopback / private LAN
 *      (checked by the gateway's isLocalDevGuestRequest, using the TCP peer, never a forwarded header);
 *   4. SUPABASE_SERVICE_ROLE_KEY is set on the server (it never leaves the server).
 * Every row written here is flagged is_local_test = true, has no account, is invisible to app users and
 * is excluded from the outbreak map and research data. Remove with `node scripts/data_access_requests.mjs purge-tests`.
 */
import { ESCALATION_CHANNELS } from '../src/lib/outbreakReport.js'
import { validateDataRequest } from '../src/lib/dataAccess.js'

const OFF_VALUES = new Set(['0', 'off', 'false', 'no'])
const REQUEST_COLUMNS = 'id,requester_role,organization,purpose,purpose_details,period_days,districts,status,team_note,created_at,reviewed_at,fulfilled_at'
const APP_ROLE_TO_DB = { VET_STUDENT: 'vet_student', INTERN_VET: 'intern_vet', REGISTERED_VET: 'reg_vet', DLS_OFFICER: 'dls_officer' }
const AI_ROLE_TO_DB = { vet_student: 'vet_student', registered_vet: 'reg_vet' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Pure config check, exported for tests. */
export function localTestBypassEnabled({ nodeEnv, flag, serviceRoleKey }) {
  if (nodeEnv !== 'development') return false
  if (OFF_VALUES.has(String(flag ?? '').trim().toLowerCase())) return false
  return Boolean(String(serviceRoleKey || '').trim())
}

export function createLocalTestBypass({ env = process.env, supabaseUrl }) {
  const serviceRoleKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const enabled = Boolean(supabaseUrl) && localTestBypassEnabled({ nodeEnv: env.NODE_ENV, flag: env.PM_LOCAL_TEST_BYPASS, serviceRoleKey })

  /** True for a Dev Guest request while the bypass is on (the gateway already checked the caller is local). */
  const appliesTo = (request) => enabled && request.isDevGuest === true

  const keyFor = (request) => `local-test:${String(request.userId || 'dev-guest').replace(/^dev-guest:/, '').replace(/^::ffff:/, '').slice(0, 100)}`

  async function rest(path, { method = 'GET', body, prefer } = {}) {
    const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: serviceRoleKey,
        authorization: `Bearer ${serviceRoleKey}`,
        'content-type': 'application/json',
        ...(prefer ? { prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    })
    const text = await response.text()
    const data = (() => {
      try { return text ? JSON.parse(text) : null } catch { return null }
    })()
    if (!response.ok) {
      const error = new Error(data?.message || `Supabase returned ${response.status}`)
      error.status = response.status
      throw error
    }
    return data
  }

  /** Logs a Dev Guest diagnosis as a flagged test row and returns { id }, or null. */
  async function logDiagnosis(request, row) {
    if (!appliesTo(request)) return null
    try {
      const rows = await rest('smart_diagnosis_logs?select=id', {
        method: 'POST',
        body: { ...row, user_id: null, is_local_test: true, local_test_key: keyFor(request) },
        prefer: 'return=representation',
      })
      return { id: typeof rows?.[0]?.id === 'string' ? rows[0].id : null }
    } catch (error) {
      console.warn('[local-test] Diagnosis log not saved.', error.message)
      return null
    }
  }

  return { enabled, appliesTo, keyFor, rest, logDiagnosis }
}

export function registerLocalTestRoutes(app, { requireLocalGuest, bypass }) {
  const guard = (request, response, next) => {
    if (!bypass.appliesTo(request)) {
      return response.status(403).json({ error: 'Sign in to use this feature.', code: 'auth_required' })
    }
    return next()
  }
  const fail = (response, error) => {
    const status = error.status === 400 || error.status === 409 ? 400 : 503
    response.status(status).json({ error: error.message || 'The request could not be completed.' })
  }

  app.post('/api/local-test/status', requireLocalGuest, (request, response) => {
    response.json({ enabled: bypass.appliesTo(request) })
  })

  // "Mark as reported" for a test diagnosis logged by this same local tester (first channel wins).
  app.post('/api/local-test/dx-escalate', requireLocalGuest, guard, async (request, response) => {
    const { logId, channel } = request.body || {}
    if (!UUID.test(String(logId || '')) || !ESCALATION_CHANNELS.includes(channel)) {
      return response.status(400).json({ error: 'Unknown analysis or channel.' })
    }
    try {
      const key = encodeURIComponent(bypass.keyFor(request))
      const rows = await bypass.rest(
        `smart_diagnosis_logs?id=eq.${logId}&is_local_test=eq.true&local_test_key=eq.${key}&escalated_at=is.null&select=id`,
        { method: 'PATCH', body: { escalated_at: new Date().toISOString(), escalation_channel: channel }, prefer: 'return=representation' },
      )
      response.json({ recorded: Array.isArray(rows) && rows.length === 1 })
    } catch (error) {
      fail(response, error)
    }
  })

  app.post('/api/local-test/data-requests/list', requireLocalGuest, guard, async (request, response) => {
    try {
      const key = encodeURIComponent(bypass.keyFor(request))
      const rows = await bypass.rest(`data_access_requests?is_local_test=eq.true&local_test_key=eq.${key}&select=${REQUEST_COLUMNS}&order=created_at.desc&limit=20`)
      response.json({ requests: rows || [] })
    } catch (error) {
      fail(response, error)
    }
  })

  app.post('/api/local-test/data-requests/create', requireLocalGuest, guard, async (request, response) => {
    // The app role decides when it is given (a FARMER never qualifies); otherwise the Dev Guest's AI role.
    const appRole = request.body?.appRole
    const requesterRole = appRole ? APP_ROLE_TO_DB[String(appRole).toUpperCase()] : AI_ROLE_TO_DB[request.aiRole]
    if (!requesterRole) {
      return response.status(403).json({ error: 'Data access is available to vet students, interns, Registered Vets and DLS officers.' })
    }
    const { errors, value } = validateDataRequest(request.body?.form || {})
    if (Object.keys(errors).length) return response.status(400).json({ error: 'invalid', fieldErrors: errors })
    try {
      const rows = await bypass.rest(`data_access_requests?select=${REQUEST_COLUMNS}`, {
        method: 'POST',
        body: { ...value, requester_role: requesterRole, is_local_test: true, local_test_key: bypass.keyFor(request) },
        prefer: 'return=representation',
      })
      response.json({ request: rows?.[0] || null })
    } catch (error) {
      fail(response, { status: 400, message: error.message })
    }
  })

  app.post('/api/local-test/data-requests/withdraw', requireLocalGuest, guard, async (request, response) => {
    const id = String(request.body?.id || '')
    if (!UUID.test(id)) return response.status(400).json({ error: 'Unknown request.' })
    try {
      const key = encodeURIComponent(bypass.keyFor(request))
      const rows = await bypass.rest(
        `data_access_requests?id=eq.${id}&is_local_test=eq.true&local_test_key=eq.${key}&status=eq.pending&select=id`,
        { method: 'PATCH', body: { status: 'withdrawn', updated_at: new Date().toISOString() }, prefer: 'return=representation' },
      )
      response.json({ withdrawn: Array.isArray(rows) && rows.length === 1 })
    } catch (error) {
      fail(response, error)
    }
  })
}
