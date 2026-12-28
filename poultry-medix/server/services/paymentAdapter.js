/**
 * Personal MFS (bKash / Nagad / Rocket) and bank-transfer payments, verified from the payment SMS
 * forwarded by the receiving phone. See docs/MFS_PAYMENTS.md for the flow and the API contract.
 *
 * Everything here is independent of Express so it can be unit-tested without a server or database:
 *   - readMfsConfig(env)            which methods are offered (only configured ones)
 *   - parseMfsSms({ from, text })   incoming-payment SMS -> { provider, transactionId, amountBdt, senderNumber }
 *   - validateVerifyInput(body)     the POST /api/payments/verify-mfs body
 *   - createSupabasePaymentRepository / createMemoryPaymentRepository   storage (same semantics)
 *   - createPaymentService          verify / recheck / get / ingestSms
 *   - paymentAdapters               registry; the one place to plug in a gateway later
 *
 * Privacy: the SMS text is never stored or logged (only a SHA-256 hash); account numbers, sender
 * numbers, TrxIDs and the webhook secret are never logged.
 */
import crypto from 'node:crypto'
import { consultFee } from '../../src/lib/consultFees.js'

export const MFS_PROVIDERS = Object.freeze(['bkash', 'nagad', 'rocket', 'bank'])
export const PAYMENT_PURPOSES = Object.freeze(['telemedicine', 'course', 'workshop'])

/**
 * Farm Blueprint workshop seats (purpose 'workshop'; bookingId = '<seat id>:<booking ref>').
 * The server charges these fees, never an amount sent by the app. Keep in step with
 * src/lib/farmBlueprintData.js and the same list in claim_mfs_payment (migration 202612200001).
 */
export const BLUEPRINT_WORKSHOP_FEES_BDT = Object.freeze({ 'ws-shed-brooding': 400, 'ws-biosecurity-hatchery': 350, 'ws-fcr-amr': 450 })
const WORKSHOP_SEAT_REFERENCE = /^(ws-[a-z0-9-]{2,40}):[A-Za-z0-9][A-Za-z0-9_.#/-]{2,36}$/

export function blueprintSeatId(bookingId) {
  const match = WORKSHOP_SEAT_REFERENCE.exec(String(bookingId || ''))
  return match && Object.hasOwn(BLUEPRINT_WORKSHOP_FEES_BDT, match[1]) ? match[1] : null
}
export const DEFAULT_CONSULTATION_FEE_BDT = 500
const MAX_AMOUNT_BDT = 1_000_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BOOKING_REFERENCE = /^[A-Za-z0-9][A-Za-z0-9_.:#/-]{2,79}$/
const TRANSACTION_ID = /^[A-Z0-9]{6,30}$/
const PAYMENT_COLUMNS = 'id,purpose,booking_id,user_id,amount_bdt,payment_method,sender_number,transaction_id,status,failure_reason,verified_at,created_at'

const METHOD_META = {
  bkash: { label: 'bKash', kind: 'mfs', action: 'Send Money', envKey: 'MFS_BKASH_NUMBER' },
  nagad: { label: 'Nagad', kind: 'mfs', action: 'Send Money', envKey: 'MFS_NAGAD_NUMBER' },
  rocket: { label: 'Rocket', kind: 'mfs', action: 'Send Money', envKey: 'MFS_ROCKET_NUMBER' },
  bank: { label: 'Bank transfer', kind: 'bank', action: 'Transfer', envKey: 'MFS_BANK_DETAILS' },
}

/** An error the routes turn into `status` + `{ error, code }`. */
export class PaymentError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message)
    this.name = 'PaymentError'
    this.status = status
    this.code = code
    this.extra = extra
  }
}

// ------------------------------------------------------------------------------------------------
// Text helpers
// ------------------------------------------------------------------------------------------------

const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯'

/** Bangla numerals (০-৯) -> ASCII digits. */
export function toAsciiDigits(value) {
  return String(value ?? '').replace(/[০-৯]/g, (digit) => String(BANGLA_DIGITS.indexOf(digit)))
}

// য় / ড় / ঢ় can arrive precomposed or as base + nukta; compare without the nukta.
const foldBangla = (value) => String(value).replace(/\u09DF/g, '\u09AF').replace(/\u09DC/g, '\u09A1').replace(/\u09DD/g, '\u09A2').replace(/\u09BC/g, '')

function normaliseSmsText(value) {
  return foldBangla(toAsciiDigits(value)).replace(/[\u00A0\u2000-\u200B]/g, ' ').replace(/\r\n?/g, '\n')
}

const bn = (word) => foldBangla(word)

/** "1,234.00" -> 1234 (whole taka; a fractional amount is rounded to the nearest taka). */
export function parseTakaAmount(value) {
  const cleaned = toAsciiDigits(value).replace(/,/g, '').trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null
  const amount = Math.round(Number(cleaned))
  return Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT_BDT ? amount : null
}

/**
 * Bangladeshi mobile number -> "01XXXXXXXXX" (11 digits). "+880" / "880" prefixes are removed.
 * With allowCheckDigit (Rocket) a 12th digit is kept ("01XXXXXXXXXD"). Returns null when invalid.
 */
export function normaliseMobileNumber(value, { allowCheckDigit = false } = {}) {
  let digits = toAsciiDigits(value).replace(/[\s()-]/g, '')
  if (!/^\+?\d+$/.test(digits)) return null
  digits = digits.replace(/^\+/, '')
  if (digits.startsWith('880')) digits = digits.slice(2)
  if (/^01\d{9}$/.test(digits)) return digits
  if (allowCheckDigit && /^01\d{10}$/.test(digits)) return digits
  return null
}

/** Comparison key for two sender numbers: last 10 digits of the 11-digit mobile (Rocket check digit dropped). */
export function senderKey(value) {
  let digits = toAsciiDigits(value).replace(/\D/g, '')
  if (digits.startsWith('880')) digits = digits.slice(2)
  if (digits.length === 12 && digits.startsWith('01')) digits = digits.slice(0, 11)
  return digits.length >= 10 ? digits.slice(-10) : null
}

export function sameSender(a, b) {
  const left = senderKey(a)
  const right = senderKey(b)
  return !left || !right || left === right
}

export const maskForLog = (value) => {
  const text = String(value || '')
  return text.length > 3 ? `***${text.slice(-3)}` : '***'
}

export const hashSms = (text) => crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex')

// ------------------------------------------------------------------------------------------------
// Configuration
// ------------------------------------------------------------------------------------------------

const cleanEnv = (value, max = 200) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max)

/**
 * Reads the MFS_* settings. Only methods with a configured account are offered.
 * The returned object holds the webhook secret: never send it to a client or log it
 * (use publicMethodsResponse for GET /api/payments/methods).
 */
export function readMfsConfig(env = {}) {
  const methods = []
  for (const id of MFS_PROVIDERS) {
    const meta = METHOD_META[id]
    const account = cleanEnv(env[meta.envKey], id === 'bank' ? 300 : 40)
    if (!account) continue
    methods.push({ id, label: meta.label, kind: meta.kind, account, action: meta.action })
  }
  const webhookSecret = String(env.MFS_WEBHOOK_SECRET ?? '').trim()
  const serviceKeyConfigured = Boolean(String(env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim())
  const fee = Number.parseInt(String(env.MFS_CONSULTATION_FEE_BDT ?? '').trim(), 10)
  return {
    currency: 'BDT',
    accountName: cleanEnv(env.MFS_ACCOUNT_NAME, 120) || 'PoultryMedix',
    methods,
    webhookSecret,
    serviceKeyConfigured,
    autoVerify: Boolean(webhookSecret) && serviceKeyConfigured,
    defaultConsultationFeeBdt: Number.isSafeInteger(fee) && fee > 0 && fee <= MAX_AMOUNT_BDT ? fee : DEFAULT_CONSULTATION_FEE_BDT,
  }
}

/** Body of GET /api/payments/methods (contract shape; no secret). */
export function publicMethodsResponse(config, adapters = paymentAdapters) {
  const methods = Object.values(adapters).flatMap((adapter) => adapter.listMethods(config) || [])
  return {
    currency: config.currency,
    autoVerify: config.autoVerify,
    accountName: config.accountName,
    methods,
  }
}

// ------------------------------------------------------------------------------------------------
// SMS parsing
// ------------------------------------------------------------------------------------------------

const AMOUNT = '(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)'
const CURRENCY = `(?:tk\\.?|bdt|৳|${bn('টাকা')})`
const MOBILE = '(\\+?880\\d{10}|0\\d{10,11})'

// Mobile money that left the account, OTPs, offers: never a payment to us.
const NOT_INCOMING = new RegExp([
  'cash\\s*out', '\\bsent\\b', 'send\\s*money\\s*to', 'payment\\s*(?:to|of\\s+tk[^.]*\\s+to)', '\\bpaid\\b', '\\bdebited\\b',
  '\\bwithdraw', '\\botp\\b', 'verification\\s*code', '\\bpin\\b', 'password', '\\bmobile\\s*recharge', '\\brecharge\\b',
  bn('ক্যাশ আউট'), bn('পাঠিয়েছেন'), bn('পাঠানো হয়েছে'), bn('পরিশোধ'), bn('ওটিপি'), bn('ভেরিফিকেশন কোড'), bn('রিচার্জ'),
].join('|'), 'i')

const MFS_TRX_LABEL = `(?:trx\\s*id|txn\\s*id|txnid|trxid|tran(?:saction)?\\s*id|${bn('ট্রানজেকশন')}\\s*${bn('আইডি')}|${bn('ট্রানজ্যাকশন')}\\s*${bn('আইডি')}|${bn('লেনদেন')}\\s*(?:${bn('আইডি')}|${bn('নং')}))`
const BANK_REF_LABEL = '(?:ref(?:erence)?(?:\\s*(?:no|number))?|tran(?:s(?:action)?)?\\s*ref(?:erence)?)'

function lastCapture(regex, text, accept = () => true) {
  let found = null
  for (const match of text.matchAll(regex)) {
    if (accept(match[1])) found = match[1]
  }
  return found
}

function findTransactionId(text, provider) {
  const mfs = lastCapture(new RegExp(`${MFS_TRX_LABEL}\\s*[:.#-]?\\s*([A-Za-z0-9]{6,30})\\b`, 'gi'), text)
  if (mfs) return mfs.toUpperCase()
  if (provider !== 'bank') return null
  // Bank SMS often only carry a reference number; require a digit so a plain word is not taken.
  const ref = lastCapture(new RegExp(`\\b${BANK_REF_LABEL}\\s*[:.#-]?\\s*([A-Za-z0-9]{6,30})\\b`, 'gi'), text, (value) => /\d/.test(value))
  return ref ? ref.toUpperCase() : null
}

function providerFrom(from, text) {
  const sender = String(from || '').toLowerCase().replace(/\s+/g, '')
  if (sender.includes('bkash')) return 'bkash'
  if (sender.includes('nagad')) return 'nagad'
  if (sender === '16216' || sender.includes('rocket')) return 'rocket'
  if (sender) return null // another sender (a bank): the text may mention bKash etc. without being from it
  if (/\bbkash\b/i.test(text) || text.includes(bn('বিকাশ'))) return 'bkash'
  if (/\bnagad\b/i.test(text) || text.includes(bn('নগদ'))) return 'nagad'
  if (/\brocket\b/i.test(text) || text.includes(bn('রকেট'))) return 'rocket'
  return null
}

function earliestMatch(text, regexes) {
  let best = null
  for (const regex of regexes) {
    const match = regex.exec(text)
    if (match && (!best || match.index < best.index)) best = match
  }
  return best
}

/** Incoming mobile-money patterns, most specific first. Each returns { amount, sender, provider? } or null. */
const MFS_PATTERNS = [
  // bKash / generic: "You have received Tk 500.00 from 01712345678."
  (text) => {
    const m = text.match(new RegExp(`received\\s+(?:payment\\s+|money\\s+)?(?:of\\s+)?${CURRENCY}\\s*${AMOUNT}\\s+from\\s+(?:a\\/c\\s*[:.]?\\s*|acc(?:ount)?\\s*[:.]?\\s*)?${MOBILE}`, 'i'))
    return m ? { amount: m[1], sender: m[2], provider: 'bkash' } : null
  },
  // Rocket: "Tk500.00 received from A/C:01712345678X"
  (text) => {
    const m = text.match(new RegExp(`${CURRENCY}\\s*${AMOUNT}\\s+(?:has\\s+been\\s+)?received\\s+from\\s+(?:a\\/c\\s*[:.]?\\s*|acc(?:ount)?\\s*[:.]?\\s*)?${MOBILE}`, 'i'))
    return m ? { amount: m[1], sender: m[2], provider: 'rocket' } : null
  },
  // Nagad: "Money Received. Amount: Tk 500.00 Sender: 01712345678"
  (text) => {
    if (!/money\s+received/i.test(text)) return null
    const amount = text.match(new RegExp(`amount\\s*[:.]?\\s*${CURRENCY}\\s*${AMOUNT}`, 'i'))
    const sender = text.match(new RegExp(`(?:sender|from)\\s*[:.]?\\s*${MOBILE}`, 'i'))
    return amount ? { amount: amount[1], sender: sender?.[1] || null, provider: 'nagad' } : null
  },
  // Bangla: "আপনি 01712345678 থেকে ৳500 পেয়েছেন" / "... থেকে 500.00 টাকা পেয়েছেন" (numerals already converted)
  (text) => {
    const received = new RegExp(`(?:${bn('পেয়েছেন')}|${bn('গ্রহণ করেছেন')}|${bn('গ্রহণ করা হয়েছে')}|${bn('জমা হয়েছে')})`)
    if (!received.test(text)) return null
    const sender = text.match(new RegExp(`${MOBILE}\\s*(?:${bn('নম্বর')}\\s*)?${bn('থেকে')}`))
    // The amount nearest the start (fee and balance come later in the SMS).
    const amount = earliestMatch(text, [
      new RegExp(`${CURRENCY}\\s*${AMOUNT}`, 'i'),
      new RegExp(`${AMOUNT}\\s*(?:${bn('টাকা')}|tk\\b|bdt\\b)`, 'i'),
    ])
    return amount ? { amount: amount[1], sender: sender?.[1] || null, provider: sender ? 'bkash' : 'bank' } : null
  },
]

function parseBankCredit(text) {
  if (/\bdebited\b/i.test(text) && !/\bcredited\b/i.test(text)) return null
  const credited = /\b(?:credited|deposited)\b/i.test(text) || text.includes(bn('জমা হয়েছে'))
  if (!credited) return null
  const amount = text.match(new RegExp(`(?:credited|deposited)\\s+(?:with|by)?\\s*${CURRENCY}\\s*${AMOUNT}`, 'i'))
    || text.match(new RegExp(`${CURRENCY}\\s*${AMOUNT}\\s+(?:has\\s+been\\s+|is\\s+|was\\s+)?(?:credited|deposited)`, 'i'))
    || text.match(new RegExp(`${CURRENCY}\\s*${AMOUNT}`, 'i'))
  return amount ? { amount: amount[1], sender: null } : null
}

/**
 * Parses one forwarded SMS. Returns { provider, transactionId, amountBdt, senderNumber } for an
 * incoming payment, or null for anything else (cash out, money sent, OTPs, offers, unreadable SMS).
 * Amounts are whole taka; a fractional amount (e.g. 500.50) is rounded to the nearest taka.
 */
export function parseMfsSms({ from, text } = {}) {
  if (typeof text !== 'string' || !text.trim() || text.length > 2000) return null
  const body = normaliseSmsText(text)
  // Only look for "not a payment" words before the payer-written reference, which may contain anything.
  const head = body.split(/\bref(?:erence)?\b\s*[:.]?/i)[0]
  if (NOT_INCOMING.test(head)) return null

  let provider = providerFrom(from, body)
  let found = null
  for (const pattern of MFS_PATTERNS) {
    found = pattern(body)
    if (found) break
  }
  if (found) {
    // Unknown sender and no brand in the text: best guess from the SMS layout (stored for reference
    // only; matching uses the TrxID, amount and sender number).
    if (!provider) provider = found.provider
  } else {
    // A known MFS sender without an incoming-money line (cash in, cashback, offers) is not a payment.
    if (provider) return null
    found = parseBankCredit(body)
    if (!found) return null
    provider = 'bank'
  }

  const amountBdt = parseTakaAmount(found.amount)
  const transactionId = findTransactionId(body, provider)
  if (!amountBdt || !transactionId) return null
  const senderNumber = provider === 'bank' ? null : normaliseMobileNumber(found.sender, { allowCheckDigit: true })
  return { provider, transactionId, amountBdt, senderNumber }
}

/** Reads the fields SMS-forwarder apps send (see the contract). */
export function readSmsPayload(payload) {
  const source = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  const pick = (...keys) => {
    for (const key of keys) {
      const value = source[key]
      if (typeof value === 'string' && value.trim()) return value
      if (typeof value === 'number' && Number.isFinite(value)) return value
    }
    return null
  }
  const from = pick('from', 'sender', 'address')
  const text = pick('text', 'message', 'body', 'sms', 'content')
  const stamp = pick('receivedAt', 'sentStamp', 'timestamp')
  let receivedAt = null
  if (stamp !== null) {
    const numeric = typeof stamp === 'number' || /^\d{10,13}$/.test(String(stamp)) ? Number(stamp) : null
    const date = numeric !== null ? new Date(numeric < 1e12 ? numeric * 1000 : numeric) : new Date(String(stamp))
    if (!Number.isNaN(date.getTime())) receivedAt = date.toISOString()
  }
  return {
    from: from === null ? '' : String(from).slice(0, 60),
    text: typeof text === 'string' ? text : null,
    receivedAt,
  }
}

// ------------------------------------------------------------------------------------------------
// Request validation
// ------------------------------------------------------------------------------------------------

const invalid = (message, fieldErrors) => new PaymentError(400, 'invalid_input', message, fieldErrors ? { fieldErrors } : {})

/** Validates the "new payment" body of POST /api/payments/verify-mfs. Throws PaymentError(400). */
export function validateVerifyInput(body) {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const errors = {}
  const purpose = input.purpose === undefined || input.purpose === null || input.purpose === '' ? 'telemedicine' : input.purpose
  if (!PAYMENT_PURPOSES.includes(purpose)) errors.purpose = 'Unknown purpose.'

  const bookingId = typeof input.bookingId === 'string' ? input.bookingId.trim() : ''
  const bookingOk = purpose === 'course' ? UUID.test(bookingId) : purpose === 'workshop' ? Boolean(blueprintSeatId(bookingId)) : BOOKING_REFERENCE.test(bookingId)
  if (!bookingOk) errors.bookingId = 'Unknown booking or course.'

  let doctorId = null
  if (input.doctorId !== undefined && input.doctorId !== null && input.doctorId !== '') {
    if (typeof input.doctorId !== 'string' || input.doctorId.trim().length > 80) errors.doctorId = 'Unknown vet.'
    else doctorId = input.doctorId.trim()
  }

  const amountBdt = typeof input.amountBdt === 'string' && /^\d+$/.test(input.amountBdt.trim()) ? Number(input.amountBdt.trim()) : input.amountBdt
  if (!Number.isSafeInteger(amountBdt) || amountBdt <= 0 || amountBdt > MAX_AMOUNT_BDT) errors.amountBdt = 'Enter the amount in whole taka.'

  const method = typeof input.method === 'string' ? input.method.trim().toLowerCase() : ''
  if (!MFS_PROVIDERS.includes(method)) errors.method = 'Choose bKash, Nagad, Rocket or bank transfer.'

  let senderNumber = null
  if (method === 'bank') {
    const value = typeof input.senderNumber === 'string' ? input.senderNumber.trim().replace(/\s+/g, ' ') : ''
    if (value.length < 3 || value.length > 40 || !/^[\p{L}\p{N}][\p{L}\p{N} .'/*#-]*$/u.test(value)) errors.senderNumber = 'Enter the account number (or its last 4 digits) or the account name.'
    else senderNumber = toAsciiDigits(value)
  } else if (method) {
    senderNumber = normaliseMobileNumber(typeof input.senderNumber === 'string' ? input.senderNumber : '', { allowCheckDigit: method === 'rocket' })
    if (!senderNumber) errors.senderNumber = 'Enter the 11-digit number you sent the money from.'
  }

  const transactionId = typeof input.transactionId === 'string' ? toAsciiDigits(input.transactionId).trim().toUpperCase() : ''
  if (!TRANSACTION_ID.test(transactionId)) errors.transactionId = 'Enter the TrxID (6–30 letters and digits).'

  if (Object.keys(errors).length) throw invalid('Check the payment details.', errors)
  const birds = Number.isSafeInteger(input.birds) && input.birds > 0 ? input.birds : null
  return { purpose, bookingId, doctorId, amountBdt, method, senderNumber, transactionId, birds }
}

export const isPaymentId = (value) => typeof value === 'string' && UUID.test(value)

// ------------------------------------------------------------------------------------------------
// Repositories (same semantics; the Supabase one uses the service key only)
// ------------------------------------------------------------------------------------------------

class ConflictError extends Error {
  constructor() {
    super('conflict')
    this.conflict = true
  }
}

const unavailable = () => new PaymentError(503, 'service_unavailable', 'Payments are temporarily unavailable. Please try again.')

/**
 * PostgREST repository. Every call uses the server's service-role key; a user's access token is
 * never forwarded (the inbox has no client access at all).
 */
export function createSupabasePaymentRepository({ supabaseUrl, serviceKey, fetchImpl = globalThis.fetch, timeoutMs = 8000 }) {
  const base = String(supabaseUrl || '').replace(/\/+$/, '')
  const key = String(serviceKey || '').trim()
  if (!base || !key) throw new Error('createSupabasePaymentRepository needs supabaseUrl and serviceKey')

  async function rest(path, { method = 'GET', body, prefer } = {}) {
    let response
    try {
      response = await fetchImpl(`${base}/rest/v1/${path}`, {
        method,
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          accept: 'application/json',
          ...(prefer ? { prefer } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      throw unavailable()
    }
    const text = await response.text()
    let data
    try { data = text ? JSON.parse(text) : null } catch { data = null }
    if (response.status === 409 || data?.code === '23505') throw new ConflictError()
    if (!response.ok) throw unavailable()
    return data
  }

  const first = (rows) => (Array.isArray(rows) && rows[0]) || null

  return {
    kind: 'supabase',
    async findPaymentById(id) {
      if (!isPaymentId(id)) return null
      return first(await rest(`telemedicine_payments?id=eq.${id}&select=${PAYMENT_COLUMNS}&limit=1`))
    },
    async findPaymentByTransactionId(transactionId) {
      return first(await rest(`telemedicine_payments?transaction_id=eq.${encodeURIComponent(transactionId)}&select=${PAYMENT_COLUMNS}&limit=1`))
    },
    async insertPayment(row) {
      return first(await rest(`telemedicine_payments?select=${PAYMENT_COLUMNS}`, {
        method: 'POST',
        body: { ...row, status: 'pending', verified_at: null, failure_reason: null },
        prefer: 'return=representation',
      }))
    },
    async claimPayment(paymentId) {
      const result = await rest('rpc/claim_mfs_payment', { method: 'POST', body: { p_payment_id: paymentId } })
      return { status: String(result?.status || 'pending'), code: String(result?.code || 'pending_sms') }
    },
    async recordInboxSms(row) {
      const rows = await rest('verified_mfs_inbox?on_conflict=transaction_id&select=id', {
        method: 'POST',
        body: row,
        prefer: 'resolution=ignore-duplicates,return=representation',
      })
      return { inserted: Array.isArray(rows) && rows.length > 0 }
    },
    async getWorkshop(id) {
      if (!UUID.test(String(id))) return null
      const row = first(await rest(`poultry_workshops?id=eq.${id}&select=id,access_mode,fee_bdt&limit=1`))
      return row ? { id: row.id, accessMode: row.access_mode, feeBdt: Number(row.fee_bdt) } : null
    },
    async getVetFee(id) {
      if (!UUID.test(String(id))) return null
      const row = first(await rest(`profiles?id=eq.${id}&select=consultation_fee_bdt&limit=1`))
      const fee = Number(row?.consultation_fee_bdt)
      return Number.isSafeInteger(fee) && fee > 0 ? fee : null
    },
  }
}

/**
 * In-memory repository for local Dev Guest testing and tests. Nothing is written to a database.
 * `lookups` (optional) supplies getWorkshop / getVetFee (e.g. read-only from the Supabase repository).
 */
export function createMemoryPaymentRepository({ lookups = null, now = () => new Date(), maxRows = 2000 } = {}) {
  const payments = new Map()
  const inbox = new Map() // transactionId -> row
  const enrollments = []

  const copy = (row) => (row ? { ...row } : null)
  const workshopFor = async (id) => (lookups?.getWorkshop ? lookups.getWorkshop(id) : null)

  function fail(payment, reason) {
    payment.status = 'failed'
    payment.failure_reason = reason
    return { status: 'failed', code: reason }
  }

  return {
    kind: 'memory',
    payments,
    inbox,
    enrollments,
    async findPaymentById(id) {
      return copy(payments.get(id))
    },
    async findPaymentByTransactionId(transactionId) {
      for (const payment of payments.values()) if (payment.transaction_id === transactionId) return copy(payment)
      return null
    },
    async insertPayment(row) {
      for (const payment of payments.values()) if (payment.transaction_id === row.transaction_id) throw new ConflictError()
      if (payments.size >= maxRows) throw new PaymentError(503, 'service_unavailable', 'Too many test payments; restart the development server.')
      const payment = {
        id: crypto.randomUUID(),
        purpose: row.purpose,
        booking_id: row.booking_id,
        user_id: row.user_id,
        amount_bdt: row.amount_bdt,
        payment_method: row.payment_method,
        sender_number: row.sender_number ?? null,
        transaction_id: row.transaction_id,
        status: 'pending',
        failure_reason: null,
        verified_at: null,
        created_at: now().toISOString(),
      }
      payments.set(payment.id, payment)
      return copy(payment)
    },
    async claimPayment(paymentId) {
      const before = payments.get(paymentId)
      if (!before) return { status: 'not_found', code: 'not_found' }
      // Async lookups first; the check-and-claim below runs without awaiting, so it is atomic.
      const workshop = before.purpose === 'course' && lookups?.getWorkshop ? await workshopFor(before.booking_id) : undefined
      const payment = payments.get(paymentId)
      if (payment.status === 'verified') return { status: 'verified', code: 'verified' }
      if (payment.status === 'failed') return { status: 'failed', code: payment.failure_reason || 'failed' }
      const sms = inbox.get(payment.transaction_id)
      if (!sms || sms.claimed_by_payment_id) return { status: 'pending', code: 'pending_sms' }
      if (sms.amount_bdt !== payment.amount_bdt) return fail(payment, 'amount_mismatch')
      if (payment.payment_method !== 'bank' && !sameSender(payment.sender_number, sms.sender_number)) return fail(payment, 'sender_mismatch')
      if (workshop !== undefined && (!workshop || workshop.accessMode !== 'paid' || !(workshop.feeBdt > 0) || workshop.feeBdt !== payment.amount_bdt)) {
        return fail(payment, 'amount_mismatch')
      }
      sms.claimed_by_payment_id = payment.id
      payment.status = 'verified'
      payment.verified_at = now().toISOString()
      payment.failure_reason = null
      if (payment.purpose === 'course' && !enrollments.some((e) => e.workshop_id === payment.booking_id && e.user_id === payment.user_id)) {
        enrollments.push({ workshop_id: payment.booking_id, user_id: payment.user_id, enrollment_type: 'paid' })
      }
      return { status: 'verified', code: 'verified' }
    },
    async recordInboxSms(row) {
      if (inbox.has(row.transaction_id)) return { inserted: false }
      if (inbox.size >= maxRows) throw new PaymentError(503, 'service_unavailable', 'Too many test SMS; restart the development server.')
      inbox.set(row.transaction_id, {
        id: crypto.randomUUID(),
        provider: row.provider,
        transaction_id: row.transaction_id,
        amount_bdt: row.amount_bdt,
        sender_number: row.sender_number ?? null,
        raw_sms_hash: row.raw_sms_hash,
        claimed_by_payment_id: null,
        received_at: row.received_at || now().toISOString(),
      })
      return { inserted: true }
    },
    async getWorkshop(id) {
      return workshopFor(id)
    },
    async getVetFee(id) {
      return lookups?.getVetFee ? lookups.getVetFee(id) : null
    },
  }
}

// ------------------------------------------------------------------------------------------------
// Service
// ------------------------------------------------------------------------------------------------

/** The amount the server expects for this payment (never the client's word). */
export async function expectedAmount(repo, config, { purpose, bookingId, doctorId, birds = null }) {
  if (purpose === 'workshop') {
    const seat = blueprintSeatId(bookingId)
    if (!seat) throw new PaymentError(404, 'not_found', 'This workshop was not found.')
    return BLUEPRINT_WORKSHOP_FEES_BDT[seat]
  }
  if (purpose === 'course') {
    const workshop = await repo.getWorkshop(bookingId)
    if (!workshop) throw new PaymentError(404, 'not_found', 'This course was not found.')
    if (workshop.accessMode !== 'paid' || !(workshop.feeBdt > 0)) {
      throw new PaymentError(400, 'invalid_input', 'This course is not a paid course.')
    }
    return workshop.feeBdt
  }
  if (birds) return consultFee(birds)
  if (doctorId && UUID.test(doctorId)) {
    const fee = await repo.getVetFee(doctorId)
    if (fee) return fee
  }
  return config.defaultConsultationFeeBdt || DEFAULT_CONSULTATION_FEE_BDT
}

/** Database row -> API payment object (contract shape, plus failureReason). */
export function toApiPayment(row) {
  return {
    id: row.id,
    purpose: row.purpose,
    bookingId: row.booking_id,
    amountBdt: row.amount_bdt,
    method: row.payment_method,
    senderNumber: row.sender_number ?? null,
    transactionId: row.transaction_id,
    status: row.status,
    verifiedAt: row.verified_at ?? null,
    createdAt: row.created_at ?? null,
    failureReason: row.failure_reason ?? null,
  }
}

const codeFor = (row) => {
  if (row.status === 'verified') return 'verified'
  if (row.status === 'failed') return row.failure_reason || 'failed'
  return 'pending_sms'
}

export function createPaymentService({ repo, config, log = console }) {
  if (!repo) throw new Error('createPaymentService needs a repository')

  async function respond(paymentId) {
    const row = await repo.findPaymentById(paymentId)
    if (!row) throw new PaymentError(404, 'not_found', 'Payment not found.')
    return { payment: toApiPayment(row), matched: row.status === 'verified', code: codeFor(row) }
  }

  async function ownPayment(user, paymentId) {
    if (!isPaymentId(paymentId)) throw invalid('Unknown payment.')
    const row = await repo.findPaymentById(paymentId)
    if (!row || row.user_id !== user.id) throw new PaymentError(404, 'not_found', 'Payment not found.')
    return row
  }

  async function claimAndRespond(row) {
    if (row.status === 'pending') await repo.claimPayment(row.id)
    return respond(row.id)
  }

  /** Same TrxID already on file: only the same payer, for the same booking, may re-check it. */
  function assertSamePayment(existing, user, input) {
    if (existing.user_id !== user.id || existing.purpose !== input.purpose || existing.booking_id !== input.bookingId) {
      throw new PaymentError(409, 'trx_already_used', 'This TrxID has already been used for another payment.')
    }
  }

  async function recheck(user, paymentId) {
    return claimAndRespond(await ownPayment(user, paymentId))
  }

  async function verify(user, body) {
    if (!user?.id) throw new PaymentError(401, 'auth_required', 'Sign in to pay.')
    if (body && typeof body === 'object' && body.paymentId !== undefined) return recheck(user, body.paymentId)
    const input = validateVerifyInput(body)
    if (!config.methods.some((method) => method.id === input.method)) {
      throw invalid('This payment method is not available.', { method: 'This payment method is not available.' })
    }
    const amount = await expectedAmount(repo, config, input)
    if (input.amountBdt !== amount) {
      throw new PaymentError(400, 'amount_invalid', `The amount for this payment is ${amount} taka.`, { expectedAmountBdt: amount })
    }

    const existing = await repo.findPaymentByTransactionId(input.transactionId)
    if (existing) {
      assertSamePayment(existing, user, input)
      return claimAndRespond(existing)
    }
    let row
    try {
      row = await repo.insertPayment({
        purpose: input.purpose,
        booking_id: input.bookingId,
        user_id: user.id,
        amount_bdt: amount,
        payment_method: input.method,
        sender_number: input.senderNumber,
        transaction_id: input.transactionId,
      })
    } catch (error) {
      if (!error?.conflict) throw error
      // Lost a race with another request carrying the same TrxID.
      const winner = await repo.findPaymentByTransactionId(input.transactionId)
      if (!winner) throw unavailable()
      assertSamePayment(winner, user, input)
      row = winner
    }
    if (!row?.id) throw unavailable()
    return claimAndRespond(row)
  }

  async function get(user, paymentId) {
    const row = await ownPayment(user, paymentId)
    return { payment: toApiPayment(row) }
  }

  /** One forwarded SMS. Returns { status, body } for the webhook response. */
  async function ingestSms(payload) {
    const sms = readSmsPayload(payload)
    const parsed = sms.text ? parseMfsSms({ from: sms.from, text: sms.text }) : null
    if (!parsed) {
      log.info?.('MFS SMS received provider=unknown matched=no ignored=not_a_payment_sms')
      return { status: 202, body: { ok: true, ignored: true, reason: 'not_a_payment_sms' } }
    }
    await repo.recordInboxSms({
      provider: parsed.provider,
      transaction_id: parsed.transactionId,
      amount_bdt: parsed.amountBdt,
      sender_number: parsed.senderNumber,
      raw_sms_hash: hashSms(sms.text),
      ...(sms.receivedAt ? { received_at: sms.receivedAt } : {}),
    })
    let matchedPaymentId = null
    const payment = await repo.findPaymentByTransactionId(parsed.transactionId)
    if (payment) {
      const result = payment.status === 'pending' ? await repo.claimPayment(payment.id) : { status: payment.status }
      if (result.status === 'verified') matchedPaymentId = payment.id
    }
    log.info?.(`MFS SMS received provider=${parsed.provider} matched=${matchedPaymentId ? 'yes' : 'no'}`)
    return {
      status: 200,
      body: { ok: true, provider: parsed.provider, transactionId: parsed.transactionId, matchedPaymentId },
    }
  }

  return { verify, recheck, get, ingestSms }
}

// ------------------------------------------------------------------------------------------------
// Adapter registry
// ------------------------------------------------------------------------------------------------

/**
 * Payment adapters. GET /api/payments/methods lists the methods of every registered adapter.
 *
 * Hook for a future gateway (bKash tokenized checkout, SSLCommerz, ...): register an object with
 *   { id, listMethods(config) -> [{ id, label, kind: 'gateway', account, action }] }
 * and give it its own start/callback routes. A gateway payment is still stored in
 * telemedicine_payments under the underlying method (bkash / nagad / rocket / bank) with the
 * gateway's transaction id as transaction_id and status 'verified' once the gateway confirms it, so
 * the clients (which render `methods` and read `payment.status`) and the schema need no change.
 */
export const paymentAdapters = {
  mfs: {
    id: 'mfs',
    description: 'Personal bKash / Nagad / Rocket numbers and bank transfer, verified from the forwarded payment SMS.',
    listMethods: (config) => config.methods.map((method) => ({ ...method })),
  },
}

export function registerPaymentAdapter(id, adapter, registry = paymentAdapters) {
  if (!/^[a-z][a-z0-9_-]{1,30}$/.test(String(id))) throw new Error('Adapter id must be a short lowercase name')
  if (typeof adapter?.listMethods !== 'function') throw new Error('A payment adapter needs listMethods(config)')
  registry[id] = { ...adapter, id }
  return registry[id]
}
