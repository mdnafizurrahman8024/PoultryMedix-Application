// Personal MFS / bank payment client (src/lib/mfsPayments.js) against the docs/MFS_PAYMENTS.md contract.
// fetch is mocked; nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MFS_POLL_WINDOW_MS,
  PAYMENT_STATUS_PENDING,
  buildSimulatedSms,
  createBookingReference,
  createMfsClient,
  initialMfsCheckoutState,
  interpretVerifyResponse,
  isPaymentSettled,
  isValidSenderNumber,
  isValidTransactionId,
  maskSenderNumber,
  mfsCheckoutReducer,
  mfsErrorKey,
  normalizeSenderNumber,
  normalizeTransactionId,
  parsePaymentMethods,
  parseWorkshopSeatBookingId,
  paymentStatusKey,
  shouldAutoRecheck,
  toMfsMethodId,
  validateMfsSubmission,
  workshopSeatBookingId,
} from '../src/lib/mfsPayments.js'
import { buildDigitalReceiptMarkup } from '../src/lib/paymentAdapter.js'

const PAYMENT_ID = '3f2b8c1e-7a4d-4e5f-9a0b-1c2d3e4f5a6b'
const payment = (status, extra = {}) => ({
  id: PAYMENT_ID,
  purpose: 'telemedicine',
  bookingId: 'PMX-BK-1A2B3C',
  amountBdt: 500,
  method: 'bkash',
  senderNumber: '01712345678',
  transactionId: '9BC4D7XYZ1',
  status,
  verifiedAt: status === 'verified' ? '2026-12-15T10:00:00Z' : null,
  createdAt: '2026-12-15T09:59:40Z',
  ...extra,
})

/** fetch stub: answers from a route table and records every call. */
function mockFetch(routes) {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined })
    const key = `${init.method || 'GET'} ${url}`
    const route = routes[key] ?? routes[url]
    if (route instanceof Error) throw route
    const { status = 200, json = {} } = typeof route === 'function' ? route(calls.at(-1)) : (route || { status: 404 })
    return { status, ok: status >= 200 && status < 300, json: async () => json }
  }
  return { fetchImpl, calls }
}

const validInput = {
  purpose: 'telemedicine',
  bookingId: 'PMX-BK-1A2B3C',
  amountBdt: 500,
  method: 'bkash',
  senderNumber: '+880 1712-345678',
  transactionId: 'trxid: 9bc4d7xyz1',
}

test('methods: keeps known methods with an account, once, in server order', () => {
  const parsed = parsePaymentMethods({
    currency: 'BDT',
    autoVerify: true,
    accountName: 'PoultryMedix',
    methods: [
      { id: 'nagad', label: 'Nagad', kind: 'mfs', account: '01XXXXXXXXX', action: 'Send Money' },
      { id: 'bkash', label: 'bKash', kind: 'mfs', account: '' },
      { id: 'paypal', label: 'PayPal', account: 'x' },
      { id: 'BANK', label: 'Bank transfer', kind: 'bank', account: 'Bank, Branch, PoultryMedix, 0000' },
      { id: 'nagad', label: 'dup', account: '01YYYYYYYYY' },
      null,
    ],
  })
  assert.deepEqual(parsed.methods.map((m) => m.id), ['nagad', 'bank'])
  assert.equal(parsed.methods[0].action, 'Send Money')
  assert.equal(parsed.methods[1].kind, 'bank')
  assert.equal(parsed.methods[1].action, 'Transfer')
  assert.equal(parsed.accountName, 'PoultryMedix')
  assert.equal(parsed.autoVerify, true)
  assert.equal(parsePaymentMethods({ autoVerify: false }).autoVerify, false)
  assert.deepEqual(parsePaymentMethods(null).methods, [])
})

test('sender number and TrxID are normalised like the server', () => {
  assert.equal(normalizeSenderNumber('+880 1712-345678'), '01712345678')
  assert.equal(normalizeSenderNumber('8801712345678'), '01712345678')
  assert.equal(normalizeSenderNumber('01712 345 678'), '01712345678')
  assert.ok(isValidSenderNumber('01712345678', 'bkash'))
  assert.ok(!isValidSenderNumber('0171234567', 'nagad'), 'too short')
  assert.ok(!isValidSenderNumber('01212345678', 'bkash'), 'not a mobile prefix')
  assert.ok(!isValidSenderNumber('017123456789', 'bkash'), 'only Rocket has a check digit')
  assert.ok(isValidSenderNumber('017123456789', 'rocket'))
  assert.ok(isValidSenderNumber('1234', 'bank'))
  assert.ok(isValidSenderNumber('Abdul Karim', 'bank'))
  assert.ok(!isValidSenderNumber('12', 'bank'))
  assert.ok(!isValidSenderNumber('x'.repeat(41), 'bank'))

  assert.equal(normalizeTransactionId('TrxID 9bc4d7xyz1'), '9BC4D7XYZ1')
  assert.equal(normalizeTransactionId(' 9BC4-D7XY Z1 '), '9BC4D7XYZ1')
  assert.equal(normalizeTransactionId('Ref: AB12CD34'), 'AB12CD34')
  assert.equal(normalizeTransactionId('REF123ABC'), 'REF123ABC', 'a TrxID that starts with REF is kept')
  assert.ok(isValidTransactionId('9BC4D7XYZ1'))
  assert.ok(!isValidTransactionId('AB12'))
  assert.ok(!isValidTransactionId(''))
  assert.equal(normalizeTransactionId('A'.repeat(40)).length, 30)

  assert.equal(maskSenderNumber('01712345678'), '017••••5678')
  assert.equal(maskSenderNumber('123456789', 'bank'), '••••6789')
  assert.equal(toMfsMethodId('bank-card'), 'bank')
  assert.equal(toMfsMethodId('visa'), '')
})

test('validation: field errors stay on the device, body matches the contract', () => {
  const ok = validateMfsSubmission({ ...validInput, doctorId: 'doc-1' })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.body, {
    purpose: 'telemedicine',
    bookingId: 'PMX-BK-1A2B3C',
    amountBdt: 500,
    method: 'bkash',
    senderNumber: '01712345678',
    transactionId: '9BC4D7XYZ1',
  })
  assert.equal(validateMfsSubmission({ ...validInput, doctorId: PAYMENT_ID }).body.doctorId, PAYMENT_ID)
  assert.equal(validateMfsSubmission({ ...validInput, purpose: 'course', doctorId: PAYMENT_ID }).body.doctorId, undefined)

  const bad = validateMfsSubmission({ purpose: 'shop', method: 'paypal', senderNumber: '123', transactionId: 'x', amountBdt: 0 })
  assert.equal(bad.ok, false)
  assert.deepEqual(Object.keys(bad.errors).sort(), ['amountBdt', 'bookingId', 'method', 'purpose', 'senderNumber', 'transactionId'])
  assert.equal(bad.errors.senderNumber, 'sender_invalid')
  assert.equal(bad.errors.transactionId, 'trx_invalid')
  assert.equal(validateMfsSubmission({ ...validInput, amountBdt: '500.4' }).body.amountBdt, 500)
  assert.match(createBookingReference(() => new Uint8Array([0, 1, 2, 3, 4, 5])), /^PMX-BK-[A-Z2-9]{6}$/)
})

test('verify responses map to verified / pending / failed / error', () => {
  assert.equal(interpretVerifyResponse(200, { payment: payment('verified'), matched: true, code: 'verified' }).state, 'verified')
  const pending = interpretVerifyResponse(200, { payment: payment('pending'), matched: false, code: 'pending_sms' })
  assert.equal(pending.state, 'pending')
  assert.equal(pending.payment.id, PAYMENT_ID)
  assert.deepEqual(interpretVerifyResponse(200, { payment: payment('failed'), code: 'amount_mismatch' }).code, 'amount_mismatch')
  assert.equal(interpretVerifyResponse(200, { payment: payment('failed'), code: 'sender_mismatch' }).state, 'failed')
  assert.deepEqual(
    [interpretVerifyResponse(409, { error: 'trx_already_used' }).state, interpretVerifyResponse(409, {}).code],
    ['failed', 'trx_already_used']
  )
  assert.equal(interpretVerifyResponse(400, { code: 'amount_invalid' }).code, 'amount_invalid')
  assert.equal(interpretVerifyResponse(400, { code: 'amount_invalid', expectedAmountBdt: 650 }).expectedAmountBdt, 650)
  assert.equal(interpretVerifyResponse(400, {}).code, 'invalid_input')
  assert.equal(interpretVerifyResponse(401, {}).code, 'auth_required')
  assert.equal(interpretVerifyResponse(404, {}).code, 'not_found')
  assert.equal(interpretVerifyResponse(429, {}).code, 'burst_limited')
  assert.equal(interpretVerifyResponse(503, { error: 'not_configured' }).code, 'not_configured')
  assert.equal(interpretVerifyResponse(500, {}).code, 'server_error')
  assert.equal(interpretVerifyResponse(0, {}).code, 'network')
  assert.equal(interpretVerifyResponse(200, {}).state, 'error')
  for (const code of ['amount_mismatch', 'sender_mismatch', 'trx_already_used', 'not_configured', 'network']) {
    assert.match(mfsErrorKey(code), /^mfsErr/)
  }
})

test('client: methods are fetched without auth and with no-store', async () => {
  const { fetchImpl, calls } = mockFetch({
    'GET https://api.example/api/payments/methods': { json: { methods: [{ id: 'bkash', account: '01XXXXXXXXX' }] } },
  })
  const client = createMfsClient({ fetchImpl, baseUrl: 'https://api.example/', getAccessToken: async () => 'tok' })
  const res = await client.fetchPaymentMethods()
  assert.equal(res.ok, true)
  assert.equal(res.methods[0].label, 'bKash')
  assert.equal(calls[0].init.cache, 'no-store')
  assert.equal(calls[0].init.headers.authorization, undefined)

  const down = createMfsClient({ fetchImpl: mockFetch({ '/api/payments/methods': { status: 503 } }).fetchImpl })
  assert.deepEqual(await down.fetchPaymentMethods(), { ok: false, code: 'not_configured', methods: [] })
  const offline = createMfsClient({ fetchImpl: mockFetch({ '/api/payments/methods': new Error('offline') }).fetchImpl })
  assert.equal((await offline.fetchPaymentMethods()).code, 'network')
})

test('client: a signed-in person uses the database, a Dev Guest the development server', async () => {
  const calls = []
  const answers = {
    list_payment_methods: { currency: 'BDT', autoVerify: false, accountName: 'PraniMedix', amountBdt: 400, consultationFees: [{ upTo: 500, fee: 300 }, { upTo: null, fee: 400 }], methods: [{ id: 'bkash', label: 'bKash', kind: 'mfs', account: '01700000001' }] },
    submit_payment: { payment: payment('pending'), code: 'pending_sms' },
    my_payment: { payment: { ...payment('failed'), note: 'TrxID মেলেনি' }, code: 'rejected' },
  }
  const rpc = async (name, args) => { calls.push([name, args]); return answers[name] ? { data: answers[name], error: null } : { data: null, error: { code: 'x' } } }
  const web = mockFetch({})
  const client = createMfsClient({ fetchImpl: web.fetchImpl, rpc, getAccessToken: async () => 'tok' })
  const methods = await client.fetchPaymentMethods({ bookingId: 'PMX-BK-AAAAA1' })
  assert.deepEqual([methods.ok, methods.amountBdt, methods.consultationFees.length, methods.methods[0].account], [true, 400, 2, '01700000001'])
  assert.deepEqual(calls[0][1], { p_booking: 'PMX-BK-AAAAA1' })
  assert.equal((await client.submitMfsPayment(validInput)).state, 'pending')
  const refused = await client.recheckMfsPayment('p-1')
  assert.deepEqual([refused.state, refused.code, refused.payment.note, mfsErrorKey(refused.code)], ['failed', 'rejected', 'TrxID মেলেনি', 'mfsErrRejected'])
  assert.deepEqual(calls.map((c) => c[0]), ['list_payment_methods', 'submit_payment', 'my_payment'])
  assert.equal(web.calls.length, 0)
  answers.list_payment_methods = { error: 'Booking not found.', code: 'not_found' }
  assert.equal((await client.fetchPaymentMethods({ bookingId: 'PMX-BK-OLD001' })).code, 'not_found')
  answers.submit_payment = { error: 'The fee has changed.', code: 'amount_invalid', expectedAmountBdt: 300 }
  assert.deepEqual(await client.submitMfsPayment(validInput), { state: 'error', code: 'amount_invalid', payment: null, expectedAmountBdt: 300 })
  delete answers.submit_payment
  assert.equal((await client.submitMfsPayment(validInput)).code, 'server_error')
  const guest = createMfsClient({ fetchImpl: mockFetch({ '/api/payments/methods': { json: { methods: [] } } }).fetchImpl, rpc: async () => assert.fail('no database call'), isDevGuestAllowed: () => true })
  assert.equal((await guest.fetchPaymentMethods()).ok, true)
})

test('client: signed-in users send the bearer token, a local Dev Guest the dev header, others nothing', async () => {
  const routes = { 'POST /api/payments/verify-mfs': { json: { payment: payment('verified'), code: 'verified', matched: true } } }

  const signedIn = mockFetch(routes)
  const a = createMfsClient({ fetchImpl: signedIn.fetchImpl, getAccessToken: async () => 'access-123', isDevGuestAllowed: () => true })
  assert.equal((await a.submitMfsPayment(validInput)).state, 'verified')
  assert.equal(signedIn.calls[0].init.headers.authorization, 'Bearer access-123')
  assert.equal(signedIn.calls[0].init.headers['x-pm-dev-guest'], undefined)
  assert.deepEqual(signedIn.calls[0].body, validateMfsSubmission(validInput).body)

  const guest = mockFetch(routes)
  const b = createMfsClient({ fetchImpl: guest.fetchImpl, getAccessToken: async () => '', isDevGuestAllowed: () => true })
  await b.submitMfsPayment(validInput)
  assert.equal(guest.calls[0].init.headers['x-pm-dev-guest'], '1')
  assert.equal(guest.calls[0].init.headers.authorization, undefined)

  const anon = mockFetch(routes)
  const c = createMfsClient({ fetchImpl: anon.fetchImpl, getAccessToken: async () => { throw new Error('no session') } })
  assert.equal((await c.submitMfsPayment(validInput)).code, 'auth_required')
  assert.equal(anon.calls.length, 0)
})

test('client: invalid input is never sent; pending → re-check → verified; 409 → failed', async () => {
  let recheckStatus = 'pending'
  const { fetchImpl, calls } = mockFetch({
    'POST /api/payments/verify-mfs': ({ body }) => {
      if (body.paymentId) return { json: { payment: payment(recheckStatus), code: recheckStatus === 'verified' ? 'verified' : 'pending_sms' } }
      if (body.transactionId === 'USEDTRX123') return { status: 409, json: { error: 'trx_already_used' } }
      return { json: { payment: payment('pending'), code: 'pending_sms', matched: false } }
    },
    [`GET /api/payments/mfs/${PAYMENT_ID}`]: { json: { payment: payment('verified') } },
  })
  const client = createMfsClient({ fetchImpl, getAccessToken: async () => 'tok' })

  const invalid = await client.submitMfsPayment({ ...validInput, transactionId: '12' })
  assert.equal(invalid.state, 'invalid')
  assert.equal(invalid.errors.transactionId, 'trx_invalid')
  assert.equal(calls.length, 0)

  const first = await client.submitMfsPayment(validInput)
  assert.equal(first.state, 'pending')
  assert.equal((await client.recheckMfsPayment(first.payment.id)).state, 'pending')
  assert.deepEqual(calls.at(-1).body, { paymentId: PAYMENT_ID })
  recheckStatus = 'verified'
  assert.equal((await client.recheckMfsPayment(first.payment.id)).state, 'verified')

  const used = await client.submitMfsPayment({ ...validInput, transactionId: 'USEDTRX123' })
  assert.deepEqual([used.state, used.code], ['failed', 'trx_already_used'])

  const looked = await client.getMfsPayment(PAYMENT_ID)
  assert.equal(looked.state, 'verified')
  assert.equal(calls.at(-1).url, `/api/payments/mfs/${PAYMENT_ID}`)
  assert.equal(calls.at(-1).init.headers.authorization, 'Bearer tok')
  assert.equal((await client.recheckMfsPayment('')).code, 'not_found')
})

test('client: the SMS simulator only runs for a local Dev Guest', async () => {
  const sms = buildSimulatedSms({ method: 'bkash', amountBdt: 500, senderNumber: '01712345678', transactionId: '9bc4d7xyz1', now: new Date(2026, 11, 15, 10, 0) })
  assert.equal(sms.from, 'bKash')
  assert.equal(sms.text, 'You have received Tk 500.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,234.00. TrxID 9BC4D7XYZ1 at 15/12/2026 10:00')
  assert.match(buildSimulatedSms({ method: 'nagad', amountBdt: 650, transactionId: 'ABC12345' }).text, /Amount: Tk 650\.00[\s\S]*TxnID: ABC12345/)
  assert.equal(buildSimulatedSms({ method: 'rocket' }).from, '16216')

  const blocked = mockFetch({ 'POST /api/local-test/mfs-sms': { json: { ok: true } } })
  const prod = createMfsClient({ fetchImpl: blocked.fetchImpl, canSimulateSms: () => false, isDevGuestAllowed: () => true })
  assert.deepEqual(await prod.simulateMfsSms(sms.text, sms.from), { ok: false, code: 'not_allowed' })
  assert.equal(await prod.canShowSimulator(), false)
  assert.equal(blocked.calls.length, 0)

  const local = mockFetch({ 'POST /api/local-test/mfs-sms': { json: { ok: true, provider: 'bkash', matchedPaymentId: PAYMENT_ID } } })
  const dev = createMfsClient({ fetchImpl: local.fetchImpl, canSimulateSms: () => true, isDevGuestAllowed: () => true })
  const res = await dev.simulateMfsSms(sms.text, sms.from)
  assert.equal(res.ok, true)
  assert.equal(res.matchedPaymentId, PAYMENT_ID)
  assert.equal(local.calls[0].init.headers['x-pm-dev-guest'], '1')
  assert.deepEqual(local.calls[0].body, { text: sms.text, from: 'bKash' })
  assert.equal(await dev.canShowSimulator(), true)
  const signedInDev = createMfsClient({ fetchImpl: local.fetchImpl, canSimulateSms: () => true, getAccessToken: async () => 'tok' })
  assert.equal(await signedInDev.canShowSimulator(), false, 'signed-in payments are real; no simulator')
})

test('checkout state: methods → form → pending (auto re-check window) → verified', () => {
  let s = initialMfsCheckoutState({ amountBdt: 500, preferredMethod: 'bank-card' })
  assert.equal(s.phase, 'loading')
  assert.equal(s.methodId, 'bank')
  s = mfsCheckoutReducer(s, { type: 'methods_loaded', methods: [{ id: 'bkash' }, { id: 'nagad' }] })
  assert.equal(s.phase, 'form')
  assert.equal(s.methodId, 'bkash', 'falls back to the first configured method')
  s = mfsCheckoutReducer(s, { type: 'result', outcome: { state: 'invalid', errors: { transactionId: 'trx_invalid' } } })
  assert.equal(s.fieldErrors.transactionId, 'trx_invalid')
  s = mfsCheckoutReducer(s, { type: 'edit_field', field: 'transactionId', value: '9BC4D7XYZ1' })
  assert.deepEqual(s.fieldErrors, {})
  s = mfsCheckoutReducer(s, { type: 'submit' })
  assert.equal(s.phase, 'submitting')
  s = mfsCheckoutReducer(s, { type: 'result', outcome: { state: 'pending', payment: payment('pending') }, now: 1_000 })
  assert.equal(s.phase, 'pending')
  assert.equal(s.pendingSince, 1_000)
  assert.ok(shouldAutoRecheck(s, 1_000 + 10_000))
  assert.ok(!shouldAutoRecheck(s, 1_000 + MFS_POLL_WINDOW_MS))
  s = mfsCheckoutReducer(s, { type: 'recheck' })
  s = mfsCheckoutReducer(s, { type: 'result', outcome: { state: 'error', code: 'network' }, now: 50_000 })
  assert.deepEqual([s.phase, s.note, s.pendingSince, s.rechecking], ['pending', 'network', 1_000, false], 'a failed re-check keeps it pending')
  s = mfsCheckoutReducer(s, { type: 'result', outcome: { state: 'pending', payment: payment('pending') }, now: 60_000 })
  assert.equal(s.pendingSince, 1_000, 'the 2-minute window does not restart')
  s = mfsCheckoutReducer(s, { type: 'poll_expired' })
  assert.equal(s.pollExpired, true)
  assert.ok(!shouldAutoRecheck(s, 2_000))
  s = mfsCheckoutReducer(s, { type: 'result', outcome: { state: 'verified', payment: payment('verified') } })
  assert.equal(s.phase, 'verified')
  assert.equal(s.payment.status, 'verified')
})

test('checkout state: no methods, load errors, failures and amount corrections', () => {
  const base = initialMfsCheckoutState({ amountBdt: 500 })
  assert.equal(mfsCheckoutReducer(base, { type: 'methods_loaded', methods: [] }).phase, 'unavailable')
  assert.equal(mfsCheckoutReducer(base, { type: 'methods_failed', code: 'not_configured' }).phase, 'unavailable')
  assert.equal(mfsCheckoutReducer(base, { type: 'methods_failed', code: 'network' }).phase, 'load_error')

  let s = mfsCheckoutReducer(base, { type: 'methods_loaded', methods: [{ id: 'bkash' }] })
  s = mfsCheckoutReducer(mfsCheckoutReducer(s, { type: 'submit' }), { type: 'result', outcome: { state: 'failed', code: 'trx_already_used' } })
  assert.deepEqual([s.phase, s.code], ['failed', 'trx_already_used'])
  s = mfsCheckoutReducer(s, { type: 'retry' })
  assert.equal(s.phase, 'form')

  s = mfsCheckoutReducer(mfsCheckoutReducer(s, { type: 'submit' }), { type: 'result', outcome: { state: 'error', code: 'amount_invalid', expectedAmountBdt: 650 } })
  assert.deepEqual([s.phase, s.code, s.amountBdt], ['error', 'amount_invalid', 650])
  assert.equal(mfsCheckoutReducer(s, { type: 'select_method', methodId: 'bkash' }).phase, 'form')
})

test('stored status labels and the printable receipt show Verified / Payment pending with the watermark', () => {
  assert.equal(paymentStatusKey('Verified'), 'mfsStatusVerified')
  assert.equal(paymentStatusKey(PAYMENT_STATUS_PENDING), 'mfsStatusPending')
  assert.equal(paymentStatusKey('Completed'), '')
  assert.ok(isPaymentSettled('Completed') && isPaymentSettled('Verified') && !isPaymentSettled(PAYMENT_STATUS_PENDING))

  const receipt = {
    trxId: 'PMX-BK-1A2B3C', paymentMode: 'mfs', paymentMethodLabel: 'bKash', accountMask: '017••••5678',
    mfsTransactionId: '9BC4D7XYZ1', amount: 500, paymentStatus: PAYMENT_STATUS_PENDING,
  }
  const pendingHtml = buildDigitalReceiptMarkup(receipt, 'en')
  assert.match(pendingHtml, /class="status pending">Payment pending/)
  assert.match(pendingHtml, /TrxID: 9BC4D7XYZ1/)
  assert.match(pendingHtml, /data-pmx-watermark="logo"/)
  const verifiedBn = buildDigitalReceiptMarkup({ ...receipt, paymentStatus: 'Verified' }, 'bn')
  assert.match(verifiedBn, /class="status">যাচাইকৃত/)
  assert.match(verifiedBn, /data-pmx-watermark="logo"/)
  assert.ok(verifiedBn.indexOf('pmx-doc-watermark" aria-hidden') < verifiedBn.indexOf('class="hdr"'))
})

test('Farm Blueprint workshop seats: purpose workshop with a <workshop id>:<ref> bookingId and no doctorId', () => {
  const ref = createBookingReference(() => new Uint8Array([1, 2, 3, 4, 5, 6]), 'PMX-WS')
  assert.match(ref, /^PMX-WS-[A-Z2-9]{6}$/)
  const bookingId = workshopSeatBookingId('ws-fcr-amr', ref)
  assert.equal(bookingId, `ws-fcr-amr:${ref}`)
  assert.deepEqual(parseWorkshopSeatBookingId(bookingId), { workshopId: 'ws-fcr-amr', ref })
  assert.deepEqual(parseWorkshopSeatBookingId('PMX-BK-1A2B3C'), { workshopId: '', ref: '' })

  const ok = validateMfsSubmission({ ...validInput, purpose: 'workshop', bookingId, amountBdt: 450, doctorId: PAYMENT_ID })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.body, { purpose: 'workshop', bookingId, amountBdt: 450, method: 'bkash', senderNumber: '01712345678', transactionId: '9BC4D7XYZ1' })
  assert.equal(validateMfsSubmission({ ...validInput, purpose: 'workshop', bookingId: 'ws-fcr-amr' }).errors.bookingId, 'booking_invalid')
  assert.equal(interpretVerifyResponse(200, { payment: payment('pending', { purpose: 'workshop', bookingId }), code: 'pending_sms' }).payment.purpose, 'workshop')
})
