/**
 * Personal MFS / bank-transfer payment routes (docs/MFS_PAYMENTS.md). The payment logic lives in
 * services/paymentAdapter.js; this file only wires it to Express.
 *
 *   GET  /api/payments/methods            configured methods (no sign-in)
 *   POST /api/payments/verify-mfs         new payment or re-check (signed in, or local Dev Guest)
 *   GET  /api/payments/mfs/:paymentId     one of the caller's payments
 *   POST /api/payments/sms-webhook        SMS forwarder (x-mfs-webhook-secret), 16 KB, 60 calls / minute
 *   POST /api/local-test/mfs-sms          TEMPORARY LOCAL-TEST BYPASS: feeds a test SMS to the Dev Guest memory inbox
 *
 * Dev Guest payments (TEMPORARY LOCAL-TEST BYPASS, docs/LOCAL_TEST_BYPASS.md) live in server memory
 * only and exist only while the local-test bypass is active (development server, local caller).
 */
import crypto from 'node:crypto'
import express from 'express'
import {
  PaymentError,
  createMemoryPaymentRepository,
  createPaymentService,
  createSupabasePaymentRepository,
  publicMethodsResponse,
  readMfsConfig,
} from './services/paymentAdapter.js'

export const MFS_WEBHOOK_PATH = '/api/payments/sms-webhook'
const WEBHOOK_BODY_LIMIT = '16kb'
const WEBHOOK_CALLS_PER_MINUTE = 60

/**
 * Registers the webhook's own 16 KB body parsers. Call this BEFORE the app-wide express.json so the
 * larger general limit never applies to the webhook (a parsed body is not parsed again).
 */
export function registerMfsBodyLimits(app) {
  app.use(
    MFS_WEBHOOK_PATH,
    express.json({ limit: WEBHOOK_BODY_LIMIT, strict: true }),
    express.urlencoded({ extended: false, limit: WEBHOOK_BODY_LIMIT }),
    express.text({ type: 'text/plain', limit: WEBHOOK_BODY_LIMIT }),
  )
}

/** Constant-time comparison of the supplied webhook secret (both sides hashed to equal length). */
export function webhookSecretMatches(supplied, expected) {
  const want = String(expected || '')
  const got = typeof supplied === 'string' ? supplied : ''
  const a = crypto.createHash('sha256').update(got, 'utf8').digest()
  const b = crypto.createHash('sha256').update(want, 'utf8').digest()
  return crypto.timingSafeEqual(a, b) && got.length > 0 && want.length > 0
}

function createWindowLimiter(limit, windowMs = 60_000) {
  const calls = new Map()
  return (key) => {
    const now = Date.now()
    if (calls.size > 2000) {
      for (const [id, times] of calls) if (!times.some((time) => now - time < windowMs)) calls.delete(id)
    }
    const recent = (calls.get(key) || []).filter((time) => now - time < windowMs)
    if (recent.length >= limit) return false
    recent.push(now)
    calls.set(key, recent)
    return true
  }
}

function sendError(response, error, log) {
  if (error instanceof PaymentError) {
    return response.status(error.status).json({ error: error.message, code: error.code, ...error.extra })
  }
  log.warn?.('[payments] MFS request failed.', error?.name || 'Error')
  return response.status(503).json({ error: 'Payments are temporarily unavailable. Please try again.', code: 'service_unavailable' })
}

function parseWebhookBody(body) {
  if (typeof body === 'string') {
    try { return JSON.parse(body) } catch { return { text: body } }
  }
  return body
}

export function registerMfsRoutes(app, {
  requireSignedInUser,
  requireLocalGuest,
  localTestBypass,
  env = {},
  supabaseUrl,
  isDevelopment = false,
  fetchImpl = globalThis.fetch,
  log = console,
}) {
  const config = readMfsConfig(env)
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const supabaseRepo = supabaseUrl && serviceKey ? createSupabasePaymentRepository({ supabaseUrl, serviceKey, fetchImpl }) : null
  const liveService = supabaseRepo ? createPaymentService({ repo: supabaseRepo, config, log }) : null

  // TEMPORARY LOCAL-TEST BYPASS: Dev Guest payments in memory (course fees / vet fees are read from
  // the database when the server key is set; nothing is written).
  const memoryRepo = createMemoryPaymentRepository({ lookups: supabaseRepo })
  const devLog = { info: (line) => log.info?.(`[local-test] ${line}`), warn: (...args) => log.warn?.('[local-test]', ...args) }
  const devService = createPaymentService({ repo: memoryRepo, config, log: devLog })
  const devInboxActive = () => isDevelopment && Boolean(localTestBypass?.enabled)

  const webhookAllowed = createWindowLimiter(WEBHOOK_CALLS_PER_MINUTE)

  /** The service for this caller, or null after an error response. */
  function serviceFor(request, response) {
    response.set('Cache-Control', 'no-store')
    if (request.isDevGuest) {
      if (localTestBypass?.appliesTo?.(request)) return devService
      response.status(401).json({ error: 'Sign in to pay.', code: 'auth_required' })
      return null
    }
    if (!request.userId) {
      response.status(401).json({ error: 'Sign in to pay.', code: 'auth_required' })
      return null
    }
    if (!liveService) {
      response.status(503).json({ error: 'Payments are not configured on this server.', code: 'not_configured' })
      return null
    }
    return liveService
  }

  app.get('/api/payments/methods', (_request, response) => {
    response.set('Cache-Control', 'no-store')
    response.json(publicMethodsResponse(config))
  })

  app.post('/api/payments/verify-mfs', requireSignedInUser, async (request, response) => {
    const service = serviceFor(request, response)
    if (!service) return undefined
    try {
      return response.json(await service.verify({ id: request.userId }, request.body))
    } catch (error) {
      return sendError(response, error, log)
    }
  })

  app.get('/api/payments/mfs/:paymentId', requireSignedInUser, async (request, response) => {
    const service = serviceFor(request, response)
    if (!service) return undefined
    try {
      return response.json(await service.get({ id: request.userId }, request.params.paymentId))
    } catch (error) {
      return sendError(response, error, log)
    }
  })

  app.post(MFS_WEBHOOK_PATH, async (request, response) => {
    response.set('Cache-Control', 'no-store')
    const ip = String(request.socket?.remoteAddress || 'unknown')
    if (!webhookAllowed(ip)) {
      return response.status(429).json({ error: 'Too many calls. Please wait a minute.', code: 'burst_limited' })
    }
    if (!config.webhookSecret) {
      return response.status(503).json({ error: 'The payment SMS webhook is not configured.', code: 'not_configured' })
    }
    if (!webhookSecretMatches(request.get('x-mfs-webhook-secret'), config.webhookSecret)) {
      return response.status(401).json({ error: 'Wrong webhook secret.', code: 'unauthorized' })
    }
    const sinks = [liveService, devInboxActive() ? devService : null].filter(Boolean)
    if (!sinks.length) {
      return response.status(503).json({ error: 'Payments are not configured on this server.', code: 'not_configured' })
    }
    const payload = parseWebhookBody(request.body)
    const results = await Promise.allSettled(sinks.map((service) => service.ingestSms(payload)))
    const done = results.filter((result) => result.status === 'fulfilled').map((result) => result.value)
    if (!done.length) return sendError(response, results[0].reason, log)
    const [first] = done
    if (first.status !== 200) return response.status(first.status).json(first.body)
    const matchedPaymentId = done.map((result) => result.body.matchedPaymentId).find(Boolean) || null
    return response.status(200).json({ ...first.body, matchedPaymentId })
  })

  // A webhook body over 16 KB (or invalid JSON) ends here instead of the app-wide handler.
  app.use(MFS_WEBHOOK_PATH, (error, _request, response, next) => {
    if (response.headersSent) return next(error)
    if (error?.type === 'entity.too.large') return response.status(413).json({ error: 'The SMS payload is too large.', code: 'too_large' })
    if (error instanceof SyntaxError || error?.type === 'entity.parse.failed') {
      return response.status(400).json({ error: 'The request is not valid JSON.', code: 'invalid_input' })
    }
    return next(error)
  })

  // TEMPORARY LOCAL-TEST BYPASS: simulate a payment SMS for Dev Guest payments (memory only).
  if (requireLocalGuest) {
    app.post('/api/local-test/mfs-sms', requireLocalGuest, async (request, response) => {
      response.set('Cache-Control', 'no-store')
      if (!localTestBypass?.appliesTo?.(request)) {
        return response.status(403).json({ error: 'Sign in to use this feature.', code: 'auth_required' })
      }
      const { text, from } = request.body || {}
      if (typeof text !== 'string' || !text.trim() || text.length > 2000) {
        return response.status(400).json({ error: 'Enter the SMS text.', code: 'invalid_input' })
      }
      try {
        const result = await devService.ingestSms({ text, from: typeof from === 'string' ? from : '' })
        return response.status(result.status).json(result.body)
      } catch (error) {
        return sendError(response, error, log)
      }
    })
  }

  return { config, liveService, devService, memoryRepo, supabaseRepo }
}
