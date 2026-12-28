/**
 * Personal MFS (bKash / Nagad / Rocket) and bank-transfer payments, client side.
 *
 * Contract: docs/MFS_PAYMENTS.md. The payer sends money from their own app to the number listed, then
 * enters their sender number and the TrxID; the PraniMedix owner compares it with the real SMS or
 * statement and approves or refuses in the admin panel. Signed-in people talk to the database
 * (`rpc`: list_payment_methods, submit_payment, my_payment); the local Dev Guest uses the development
 * server, which answers in the same shape. Nothing here holds an account number.
 *
 * UI-free and unit-testable: createMfsClient({ fetchImpl, getAccessToken, isDevGuestAllowed,
 * canSimulateSms, baseUrl }). The app wires its Supabase session and Dev Guest checks once through
 * configureMfsPayments() (see mfsPaymentsApp.js); the named helpers below use that default client.
 */

import { readConsultFees } from './consultFees.js'

export const MFS_METHOD_IDS = ['bkash', 'nagad', 'rocket', 'bank']
// telemedicine: bookingId = booking reference · course: poultry_workshops.id ·
// workshop: Farm Blueprint workshop seat, bookingId = '<workshop id>:<booking ref>'.
export const MFS_PURPOSES = ['telemedicine', 'course', 'workshop']
const WORKSHOP_SEAT_BOOKING_RE = /^[a-z0-9-]{2,60}:[A-Z0-9-]{4,40}$/
export const MFS_POLL_INTERVAL_MS = 10_000
export const MFS_POLL_WINDOW_MS = 120_000

/** Stored on booking / receipt records (Clinical Log, receipts). */
export const PAYMENT_STATUS_VERIFIED = 'Verified'
export const PAYMENT_STATUS_PENDING = 'Payment pending'
export const PAYMENT_STATUS_FAILED = 'Failed'

const METHOD_FALLBACK_LABEL = { bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', bank: 'Bank transfer' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function cleanText(value, max = 200) {
  let out = ''
  for (const ch of String(value ?? '')) {
    const code = ch.codePointAt(0)
    if (code >= 32 && code !== 127) out += ch
  }
  return out.replace(/[<>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
}

export function isMfsMethodId(value) {
  return MFS_METHOD_IDS.includes(String(value || '').toLowerCase())
}

/** Maps the booking form's method ids (bank-card) onto the contract's ids. */
export function toMfsMethodId(value) {
  const id = String(value || '').toLowerCase()
  if (id === 'bank-card' || id === 'bank' || id === 'card') return 'bank'
  return isMfsMethodId(id) ? id : ''
}

/**
 * Parses GET /api/payments/methods. Keeps only known methods that have an account, once each,
 * in the server's order.
 */
export function parsePaymentMethods(json) {
  const source = json && typeof json === 'object' ? json : {}
  const seen = new Set()
  const methods = []
  for (const raw of Array.isArray(source.methods) ? source.methods : []) {
    if (!raw || typeof raw !== 'object') continue
    const id = String(raw.id || '').toLowerCase()
    const account = cleanText(raw.account, 240)
    if (!isMfsMethodId(id) || !account || seen.has(id)) continue
    seen.add(id)
    methods.push({
      id,
      label: cleanText(raw.label, 40) || METHOD_FALLBACK_LABEL[id],
      kind: id === 'bank' || raw.kind === 'bank' ? 'bank' : 'mfs',
      account,
      action: cleanText(raw.action, 40) || (id === 'bank' ? 'Transfer' : 'Send Money'),
    })
  }
  return {
    currency: cleanText(source.currency, 8) || 'BDT',
    autoVerify: source.autoVerify !== false,
    accountName: cleanText(source.accountName, 120),
    consultationFees: readConsultFees(source.consultationFees),
    amountBdt: toWholeTaka(source.amountBdt),
    methods,
  }
}

/**
 * Sender number as the server stores it. MFS: digits only, +880 / 880 turned into 0
 * (01712345678; Rocket may carry a 12th check digit). Bank: account number, last digits or name.
 */
export function normalizeSenderNumber(raw, method = 'bkash') {
  if (toMfsMethodId(method) === 'bank') return cleanText(raw, 60)
  let digits = String(raw ?? '').replace(/[^\d]/g, '')
  if (digits.startsWith('880')) digits = digits.slice(2)
  return digits
}

export function isValidSenderNumber(raw, method = 'bkash') {
  const id = toMfsMethodId(method)
  const value = normalizeSenderNumber(raw, id)
  if (id === 'bank') return value.length >= 3 && value.length <= 40 && /^[\p{L}\p{N} .,'&/()-]+$/u.test(value)
  if (id === 'rocket') return /^01[3-9]\d{8}\d?$/.test(value)
  return /^01[3-9]\d{8}$/.test(value)
}

/** TrxID as entered from the SMS: "TrxID 9bc4d7xyz1" → "9BC4D7XYZ1". */
export function normalizeTransactionId(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/^\s*(TRX\s*ID|TXN\s*ID|TRANSACTION\s*ID|REF)(\s*[:#.-]\s*|\s+)/i, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 30)
}

export function isValidTransactionId(raw) {
  return /^[A-Z0-9]{6,30}$/.test(normalizeTransactionId(raw))
}

/** Masks a sender number for receipts: 017••••5678 (bank: last 4). */
export function maskSenderNumber(raw, method = 'bkash') {
  const value = normalizeSenderNumber(raw, method)
  if (!value) return ''
  if (toMfsMethodId(method) === 'bank') {
    const tail = value.replace(/\s+/g, '').slice(-4)
    return value.length > 4 ? `••••${tail}` : tail
  }
  if (value.length < 8) return value
  return `${value.slice(0, 3)}••••${value.slice(-4)}`
}

export function toWholeTaka(value) {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Checks the checkout input before anything is sent. Returns { ok, errors, body } where errors maps
 * field → code (method_required, sender_invalid, trx_invalid, amount_invalid, booking_invalid).
 */
export function validateMfsSubmission(input = {}) {
  const errors = {}
  const method = toMfsMethodId(input.method)
  if (!method) errors.method = 'method_required'
  const purpose = MFS_PURPOSES.includes(input.purpose) ? input.purpose : ''
  if (!purpose) errors.purpose = 'purpose_invalid'
  const bookingId = cleanText(input.bookingId, 120)
  if (!bookingId || (purpose === 'workshop' && !WORKSHOP_SEAT_BOOKING_RE.test(bookingId))) errors.bookingId = 'booking_invalid'
  const amountBdt = toWholeTaka(input.amountBdt)
  if (!amountBdt) errors.amountBdt = 'amount_invalid'
  const senderNumber = normalizeSenderNumber(input.senderNumber, method || 'bkash')
  if (!isValidSenderNumber(senderNumber, method || 'bkash')) errors.senderNumber = 'sender_invalid'
  const transactionId = normalizeTransactionId(input.transactionId)
  if (!isValidTransactionId(transactionId)) errors.transactionId = 'trx_invalid'

  const body = { purpose, bookingId, amountBdt, method, senderNumber, transactionId }
  const doctorId = String(input.doctorId || '').trim()
  // Only real profile ids go to the server; local directory ids (doc-…) mean "use the default fee".
  if (purpose === 'telemedicine' && UUID_RE.test(doctorId)) body.doctorId = doctorId
  // The Dev Guest's fee; for signed-in people the database reads the birds from the booking.
  const birds = Number(input.birds)
  if (purpose === 'telemedicine' && Number.isInteger(birds) && birds > 0) body.birds = birds
  return { ok: Object.keys(errors).length === 0, errors, body }
}

/** Short booking reference the server stores as bookingId: PMX-BK-1A2B3C (prefix PMX-WS for seats). */
export function createBookingReference(randomBytes = defaultRandomBytes, prefix = 'PMX-BK') {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = randomBytes(6)
  let code = ''
  for (let i = 0; i < 6; i += 1) code += alphabet[bytes[i] % alphabet.length]
  return `${prefix}-${code}`
}

/** bookingId for a Farm Blueprint workshop seat: 'ws-fcr-amr:PMX-WS-1A2B3C'. */
export function workshopSeatBookingId(workshopId, ref) {
  return `${String(workshopId || '').trim().toLowerCase()}:${String(ref || '').trim().toUpperCase()}`
}

/** Splits a workshop-seat bookingId back into { workshopId, ref } (empty strings if it is not one). */
export function parseWorkshopSeatBookingId(bookingId) {
  const value = String(bookingId || '')
  if (!WORKSHOP_SEAT_BOOKING_RE.test(value)) return { workshopId: '', ref: '' }
  const [workshopId, ref] = value.split(':')
  return { workshopId, ref }
}

function defaultRandomBytes(length) {
  const bytes = new Uint8Array(length)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  return bytes
}

function normalizePayment(raw) {
  if (!raw || typeof raw !== 'object') return null
  return {
    id: String(raw.id || ''),
    purpose: MFS_PURPOSES.includes(raw.purpose) ? raw.purpose : 'telemedicine',
    bookingId: String(raw.bookingId || ''),
    amountBdt: toWholeTaka(raw.amountBdt),
    method: toMfsMethodId(raw.method) || 'bkash',
    senderNumber: String(raw.senderNumber || ''),
    transactionId: String(raw.transactionId || '').toUpperCase(),
    status: String(raw.status || 'pending').toLowerCase(),
    verifiedAt: raw.verifiedAt || null,
    createdAt: raw.createdAt || null,
    note: cleanText(raw.note, 300),
  }
}

const HTTP_ERROR_CODES = {
  400: 'invalid_input',
  401: 'auth_required',
  403: 'auth_required',
  404: 'not_found',
  409: 'trx_already_used',
  429: 'burst_limited',
  503: 'not_configured',
}

/**
 * Turns a verify / re-check / lookup response into one outcome:
 *   { state: 'verified' | 'pending' | 'failed' | 'error', code, payment, expectedAmountBdt? }
 * failed = this TrxID cannot pay for this booking (mismatch or already used); error = try again.
 */
export function interpretVerifyResponse(status, json) {
  const body = json && typeof json === 'object' ? json : {}
  const payment = normalizePayment(body.payment)
  if (status >= 200 && status < 300) {
    const code = String(body.code || '').toLowerCase()
    if (code === 'verified' || payment?.status === 'verified') return { state: 'verified', code: 'verified', payment }
    if (['amount_mismatch', 'sender_mismatch', 'rejected'].includes(code)) return { state: 'failed', code, payment }
    if (payment?.status === 'failed') return { state: 'failed', code: code || 'payment_failed', payment }
    if (payment) return { state: 'pending', code: 'pending_sms', payment }
    return { state: 'error', code: 'bad_response', payment: null }
  }
  const code = String(body.code || body.error || '').toLowerCase()
  const known = ['invalid_input', 'amount_invalid', 'auth_required', 'not_found', 'trx_already_used', 'burst_limited', 'not_configured']
  const resolved = known.includes(code) ? code : (HTTP_ERROR_CODES[status] || (status ? 'server_error' : 'network'))
  if (resolved === 'trx_already_used') return { state: 'failed', code: resolved, payment }
  const outcome = { state: 'error', code: resolved, payment }
  const expected = toWholeTaka(body.expectedAmountBdt ?? body.amountBdt)
  if (resolved === 'amount_invalid' && expected) outcome.expectedAmountBdt = expected
  return outcome
}

/** A realistic incoming-payment SMS for the Dev Guest simulator (same wording the server parses). */
export function buildSimulatedSms({ method = 'bkash', amountBdt = 0, senderNumber = '', transactionId = '', now = new Date() } = {}) {
  const id = toMfsMethodId(method) || 'bkash'
  const amount = `${toWholeTaka(amountBdt)}.00`
  const sender = normalizeSenderNumber(senderNumber, id) || '01700000000'
  const trx = normalizeTransactionId(transactionId) || 'TESTTRX001'
  const pad = (n) => String(n).padStart(2, '0')
  const dmy = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`
  const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  if (id === 'nagad') {
    return { from: 'NAGAD', text: `Money Received.\nAmount: Tk ${amount}\nSender: ${sender}\nRef: N/A\nTxnID: ${trx}\nBalance: Tk 1,234.00\n${dmy} ${hm}` }
  }
  if (id === 'rocket') {
    return { from: '16216', text: `Tk${amount} received from A/C:${sender} Fee:Tk0, Your A/C Balance: Tk1,234.00 TxnId:${trx} Date:${dmy} ${hm}` }
  }
  if (id === 'bank') {
    return { from: 'BANK', text: `Your A/C XXXX1234 has been credited with BDT ${amount} on ${dmy} by ${sender}. Ref: ${trx}. Avl Bal: BDT 12,345.00` }
  }
  return { from: 'bKash', text: `You have received Tk ${amount} from ${sender}. Fee Tk 0.00. Balance Tk 1,234.00. TrxID ${trx} at ${dmy} ${hm}` }
}

/* ---------------------------------------------------------------------------------------------- */

export function createMfsClient({
  fetchImpl = (...args) => globalThis.fetch(...args),
  getAccessToken = async () => '',
  isDevGuestAllowed = () => false,
  canSimulateSms = () => false,
  rpc = null,
  baseUrl = '',
} = {}) {
  const base = String(baseUrl || '').replace(/\/$/, '')

  /** Bearer token when signed in, else the local Dev Guest header, else null (sign-in needed). */
  async function authHeaders() {
    let token
    try {
      token = await getAccessToken()
    } catch {
      token = ''
    }
    if (token) return { authorization: `Bearer ${token}` }
    if (isDevGuestAllowed()) return { 'x-pm-dev-guest': '1' }
    return null
  }

  async function requestJson(path, { method = 'GET', headers = {}, body } = {}) {
    try {
      const response = await fetchImpl(`${base}${path}`, {
        method,
        cache: 'no-store',
        headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
      const json = await response.json().catch(() => ({}))
      return { status: response.status, json }
    } catch {
      return { status: 0, json: {} }
    }
  }

  /** The database's answer for a signed-in person as { status, json }, or null: use the server. */
  async function viaDatabase(name, args) {
    if (!rpc) return null
    const headers = await authHeaders()
    if (!headers?.authorization) return null
    try {
      const { data, error } = await rpc(name, args)
      if (error || !data) return { status: error?.code ? 500 : 0, json: {} }
      return { status: data.error ? 400 : 200, json: data }
    } catch {
      return { status: 0, json: {} }
    }
  }

  /** With a booking, `amountBdt` is what that booking costs. */
  async function fetchPaymentMethods({ bookingId = '' } = {}) {
    const own = await viaDatabase('list_payment_methods', bookingId ? { p_booking: bookingId } : undefined)
    if (own) return own.status === 200 ? { ok: true, ...parsePaymentMethods(own.json) } : { ok: false, code: own.json?.code || (own.status ? 'server_error' : 'network'), methods: [] }
    const { status, json } = await requestJson('/api/payments/methods')
    if (status === 503) return { ok: false, code: 'not_configured', methods: [] }
    if (status < 200 || status >= 300) return { ok: false, code: status ? 'server_error' : 'network', methods: [] }
    return { ok: true, ...parsePaymentMethods(json) }
  }

  async function postVerify(body) {
    const own = await (body.paymentId ? viaDatabase('my_payment', { p_id: body.paymentId }) : viaDatabase('submit_payment', { p: body }))
    if (own) return interpretVerifyResponse(own.status, own.json)
    const headers = await authHeaders()
    if (!headers) return { state: 'error', code: 'auth_required', payment: null }
    const { status, json } = await requestJson('/api/payments/verify-mfs', { method: 'POST', headers, body })
    return interpretVerifyResponse(status, json)
  }

  /** New payment. Invalid input never leaves the device: { state: 'invalid', errors }. */
  async function submitMfsPayment(input) {
    const { ok, errors, body } = validateMfsSubmission(input)
    if (!ok) return { state: 'invalid', code: 'invalid_input', errors, payment: null }
    return postVerify(body)
  }

  async function recheckMfsPayment(paymentId) {
    const id = String(paymentId || '').trim()
    if (!id) return { state: 'error', code: 'not_found', payment: null }
    return postVerify({ paymentId: id })
  }

  async function getMfsPayment(paymentId) {
    const id = String(paymentId || '').trim()
    if (!id) return { state: 'error', code: 'not_found', payment: null }
    const own = await viaDatabase('my_payment', { p_id: id })
    if (own) return interpretVerifyResponse(own.status, own.json)
    const headers = await authHeaders()
    if (!headers) return { state: 'error', code: 'auth_required', payment: null }
    const { status, json } = await requestJson(`/api/payments/mfs/${encodeURIComponent(id)}`, { headers })
    return interpretVerifyResponse(status, json)
  }

  /** Dev Guest only (local dev server + local-test bypass): feeds a test SMS to the server parser. */
  async function simulateMfsSms(text, from = 'bKash') {
    if (!canSimulateSms()) return { ok: false, code: 'not_allowed' }
    const { status, json } = await requestJson('/api/local-test/mfs-sms', {
      method: 'POST',
      headers: { 'x-pm-dev-guest': '1' },
      body: { text: String(text || '').slice(0, 1000), from: String(from || '').slice(0, 40) },
    })
    if (status >= 200 && status < 300) return { ok: true, ...json }
    return { ok: false, code: json?.code || json?.error || (status ? 'server_error' : 'network') }
  }

  /** True when the simulate button may show: local Dev Guest, not signed in. */
  async function canShowSimulator() {
    if (!canSimulateSms()) return false
    const headers = await authHeaders()
    return Boolean(headers && headers['x-pm-dev-guest'])
  }

  return { authHeaders, fetchPaymentMethods, submitMfsPayment, recheckMfsPayment, getMfsPayment, simulateMfsSms, canShowSimulator }
}

let defaultClient = createMfsClient()

/** Called once by the app (mfsPaymentsApp.js) with the Supabase token and Dev Guest checks. */
export function configureMfsPayments(deps = {}) {
  defaultClient = createMfsClient(deps)
  return defaultClient
}

export const fetchPaymentMethods = (options) => defaultClient.fetchPaymentMethods(options)
export const submitMfsPayment = (body) => defaultClient.submitMfsPayment(body)
export const recheckMfsPayment = (paymentId) => defaultClient.recheckMfsPayment(paymentId)
export const getMfsPayment = (paymentId) => defaultClient.getMfsPayment(paymentId)
export const simulateMfsSms = (text, from) => defaultClient.simulateMfsSms(text, from)
export const canShowMfsSimulator = () => defaultClient.canShowSimulator()

/* ---------------------------------------------------------------------------------------------- */
/* Checkout state (pure reducer, used by MfsCheckout.jsx and the tests).                          */

export function initialMfsCheckoutState({ amountBdt = 0, preferredMethod = '' } = {}) {
  return {
    phase: 'loading', // loading | unavailable | load_error | form | submitting | pending | verified | failed | error
    methods: [],
    accountName: '',
    autoVerify: true,
    methodId: toMfsMethodId(preferredMethod),
    amountBdt: toWholeTaka(amountBdt),
    senderNumber: '',
    transactionId: '',
    fieldErrors: {},
    payment: null,
    code: '',
    note: '', // soft message while pending (e.g. a re-check hit the network)
    rechecking: false,
    pendingSince: 0,
    pollExpired: false,
  }
}

export function mfsCheckoutReducer(state, action) {
  switch (action.type) {
    case 'methods_loaded': {
      const methods = Array.isArray(action.methods) ? action.methods : []
      if (!methods.length) return { ...state, phase: 'unavailable', methods: [] }
      const methodId = methods.some((m) => m.id === state.methodId) ? state.methodId : methods[0].id
      return {
        ...state,
        phase: 'form',
        methods,
        methodId,
        accountName: action.accountName || '',
        autoVerify: action.autoVerify !== false,
        amountBdt: toWholeTaka(action.amountBdt) || state.amountBdt,
      }
    }
    case 'methods_failed':
      return { ...state, phase: action.code === 'not_configured' ? 'unavailable' : 'load_error', code: action.code || 'network' }
    case 'reload':
      return { ...state, phase: 'loading', code: '' }
    case 'select_method':
      if (!['form', 'error', 'failed'].includes(state.phase)) return state
      return { ...state, methodId: action.methodId, fieldErrors: {}, phase: 'form', code: '' }
    case 'edit_field': {
      const fieldErrors = { ...state.fieldErrors }
      delete fieldErrors[action.field]
      return { ...state, [action.field]: action.value, fieldErrors }
    }
    case 'submit':
      return { ...state, phase: 'submitting', fieldErrors: {}, code: '', note: '' }
    case 'recheck':
      return { ...state, rechecking: true, note: '' }
    case 'result':
      return applyOutcome(state, action.outcome || {}, action.now || Date.now())
    case 'poll_expired':
      return state.phase === 'pending' ? { ...state, pollExpired: true } : state
    case 'retry':
      return { ...state, phase: 'form', code: '', note: '', payment: state.phase === 'failed' ? null : state.payment }
    default:
      return state
  }
}

function applyOutcome(state, outcome, now) {
  const wasPending = state.phase === 'pending'
  const base = { ...state, rechecking: false }
  switch (outcome.state) {
    case 'invalid':
      return { ...base, phase: 'form', fieldErrors: outcome.errors || {}, code: '' }
    case 'verified':
      return { ...base, phase: 'verified', payment: outcome.payment || state.payment, code: 'verified', note: '' }
    case 'pending':
      return {
        ...base,
        phase: 'pending',
        payment: outcome.payment || state.payment,
        code: 'pending_sms',
        note: '',
        pendingSince: wasPending && state.pendingSince ? state.pendingSince : now,
        pollExpired: wasPending ? state.pollExpired : false,
      }
    case 'failed':
      return { ...base, phase: 'failed', payment: outcome.payment || state.payment, code: outcome.code || 'payment_failed' }
    default: {
      // A failed re-check keeps the payment pending; only a first submit falls back to the form.
      if (wasPending) return { ...base, note: outcome.code || 'network' }
      const next = { ...base, phase: 'error', code: outcome.code || 'network' }
      if (outcome.code === 'amount_invalid' && outcome.expectedAmountBdt) {
        next.amountBdt = outcome.expectedAmountBdt
      }
      return next
    }
  }
}

/** Whether the automatic re-check should still run (every 10 s for 2 min after going pending). */
export function shouldAutoRecheck(state, now = Date.now()) {
  return state.phase === 'pending' && !state.pollExpired && Boolean(state.payment?.id)
    && now - (state.pendingSince || now) < MFS_POLL_WINDOW_MS
}

/** i18n key for a failure / error code shown in the checkout. */
export function mfsErrorKey(code) {
  const map = {
    amount_mismatch: 'mfsErrAmountMismatch',
    sender_mismatch: 'mfsErrSenderMismatch',
    trx_already_used: 'mfsErrTrxUsed',
    payment_failed: 'mfsErrPaymentFailed',
    rejected: 'mfsErrRejected',
    invalid_input: 'mfsErrInvalidInput',
    amount_invalid: 'mfsErrAmountInvalid',
    auth_required: 'mfsErrAuthRequired',
    not_found: 'mfsErrNotFound',
    burst_limited: 'mfsErrBurstLimited',
    not_configured: 'mfsErrNotConfigured',
    network: 'mfsErrNetwork',
  }
  return map[code] || 'mfsErrServer'
}

/** i18n key for a stored record's payment status, or '' to show the raw value. */
export function paymentStatusKey(status) {
  const value = String(status || '').toLowerCase()
  if (value === 'verified') return 'mfsStatusVerified'
  if (value === 'payment pending' || value === 'pending') return 'mfsStatusPending'
  if (value === 'failed') return 'mfsStatusFailed'
  return ''
}

export function isPaymentSettled(status) {
  const value = String(status || '').toLowerCase()
  return value === 'completed' || value === 'verified'
}
