// Personal MFS / bank-transfer payments (docs/MFS_PAYMENTS.md): SMS parsing, config, validation,
// the verify / webhook flow on the memory repository, the Supabase repository with a stubbed fetch,
// and the Express routes. No network (only an in-process server on an ephemeral port), no database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import process from 'node:process'
import express from 'express'
import {
  PaymentError,
  createMemoryPaymentRepository,
  createPaymentService,
  createSupabasePaymentRepository,
  normaliseMobileNumber,
  parseMfsSms,
  parseTakaAmount,
  paymentAdapters,
  publicMethodsResponse,
  readMfsConfig,
  readSmsPayload,
  registerPaymentAdapter,
  sameSender,
  validateVerifyInput,
} from '../server/services/paymentAdapter.js'
import { registerMfsBodyLimits, registerMfsRoutes, webhookSecretMatches } from '../server/mfsRoutes.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')

const ENV = {
  MFS_BKASH_NUMBER: '01700000001',
  MFS_NAGAD_NUMBER: '01700000002',
  MFS_ROCKET_NUMBER: '017000000033',
  MFS_BANK_DETAILS: 'Test Bank, Test Branch, PoultryMedix, 0000000000000',
  MFS_ACCOUNT_NAME: 'PoultryMedix',
  MFS_WEBHOOK_SECRET: 'test-webhook-secret-0123456789abcdef',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-for-tests',
  MFS_CONSULTATION_FEE_BDT: '500',
}
const config = readMfsConfig(ENV)
const quietLog = () => {
  const lines = []
  return { lines, info: (line) => lines.push(String(line)), warn: (...args) => lines.push(args.join(' ')) }
}
const bkashSms = (trx, amount = '500.00', sender = '01712345678') => `You have received Tk ${amount} from ${sender}. Ref booking. Fee Tk 0.00. Balance Tk 1,234.00. TrxID ${trx} at 15/12/2026 10:00`
const telemedicine = (overrides = {}) => ({
  purpose: 'telemedicine', bookingId: 'PMX-BK-1A2B3C', amountBdt: 500, method: 'bkash', senderNumber: '01712345678', transactionId: '9BC4D7XYZ1', ...overrides,
})
const ALICE = { id: '11111111-1111-4111-8111-111111111111' }
const BOB = { id: '22222222-2222-4222-8222-222222222222' }
const WORKSHOP_ID = '33333333-3333-4333-8333-333333333333'
const FREE_WORKSHOP_ID = '44444444-4444-4444-8444-444444444444'
const VET_ID = '55555555-5555-4555-8555-555555555555'
const lookups = {
  getWorkshop: async (id) => ({
    [WORKSHOP_ID]: { id: WORKSHOP_ID, accessMode: 'paid', feeBdt: 1200 },
    [FREE_WORKSHOP_ID]: { id: FREE_WORKSHOP_ID, accessMode: 'points', feeBdt: 0 },
  })[id] || null,
  getVetFee: async (id) => (id === VET_ID ? 800 : null),
}
const memoryService = (repoOptions = {}) => {
  const repo = createMemoryPaymentRepository({ lookups, ...repoOptions })
  const log = quietLog()
  return { repo, log, service: createPaymentService({ repo, config, log }) }
}
const rejectsWith = (promise, status, code) => assert.rejects(promise, (error) => {
  assert.ok(error instanceof PaymentError, error?.message)
  assert.equal(error.status, status)
  assert.equal(error.code, code)
  return true
})

// ---------------------------------------------------------------------------------------------
// SMS parsing
// ---------------------------------------------------------------------------------------------

test('parses bKash, Nagad, Rocket and bank credit SMS', () => {
  assert.deepEqual(parseMfsSms({ from: 'bKash', text: bkashSms('9BC4D7XYZ1') }), { provider: 'bkash', transactionId: '9BC4D7XYZ1', amountBdt: 500, senderNumber: '01712345678' })
  assert.deepEqual(
    parseMfsSms({ from: 'NAGAD', text: 'Money Received.\nAmount: Tk 1,500.00\nSender: 01812345678\nRef: N/A\nTxnID: 71ABCD2E\nBalance: Tk 2,234.00\n15/12/2026 10:00' }),
    { provider: 'nagad', transactionId: '71ABCD2E', amountBdt: 1500, senderNumber: '01812345678' },
  )
  assert.deepEqual(
    parseMfsSms({ from: '16216', text: 'Tk500.00 received from A/C:017123456789 Fee:Tk0, Your A/C Balance: Tk1,234.00 TxnId:1234567890 Date:15-DEC-26 10:00:00 am.' }),
    { provider: 'rocket', transactionId: '1234567890', amountBdt: 500, senderNumber: '017123456789' },
  )
  assert.deepEqual(
    parseMfsSms({ from: 'CITYBANK', text: 'Dear Customer, your A/C **1234 has been credited with BDT 2,500.00 on 15-12-2026 by NPSB transfer. Ref: ABC123. Avl Bal BDT 10,000.00' }),
    { provider: 'bank', transactionId: 'ABC123', amountBdt: 2500, senderNumber: null },
  )
  assert.equal(parseMfsSms({ from: 'XBANK', text: 'BDT 750.00 credited to your A/C ***99 Txn ID TX99887766. Balance BDT 5,000.00' }).transactionId, 'TX99887766')
  // Contract example with +880 prefix and no sender name: provider guessed from the layout.
  assert.deepEqual(parseMfsSms({ from: '', text: 'You have received Tk 300 from +8801812345678. TrxID ABCDEF1234' }), { provider: 'bkash', transactionId: 'ABCDEF1234', amountBdt: 300, senderNumber: '01812345678' })
})

test('parses common Bangla wording with Bangla numerals', () => {
  assert.deepEqual(
    parseMfsSms({ from: 'bKash', text: 'আপনি ০১৭১২৩৪৫৬৭৮ থেকে ৳৫০০ পেয়েছেন। ফি ৳০.০০। ব্যালেন্স ৳১,২৩৪.০০। TrxID 9BC4D7XYZ2 সময় ১৫/১২/২০২৬' }),
    { provider: 'bkash', transactionId: '9BC4D7XYZ2', amountBdt: 500, senderNumber: '01712345678' },
  )
  // Amount before "টাকা"; fee and balance come later and must not be taken.
  assert.equal(parseMfsSms({ from: 'NAGAD', text: 'আপনি ০১৮১২৩৪৫৬৭৮ থেকে ১,২০০.০০ টাকা পেয়েছেন। ফি ৳০.০০। TxnID ৭১ABCD৩E' }).amountBdt, 1200)
  // য় written as য + nukta (decomposed) is read the same way.
  const decomposed = 'আপনি ০১৭১২৩৪৫৬৭৮ থেকে ৳৫০০ পে\u09AF\u09BCেছেন। TrxID 9BC4D7XYZ3'
  const precomposed = 'আপনি ০১৭১২৩৪৫৬৭৮ থেকে ৳৫০০ পে\u09DFেছেন। TrxID 9BC4D7XYZ4'
  assert.equal(parseMfsSms({ from: 'bKash', text: precomposed }).transactionId, '9BC4D7XYZ4')
  assert.equal(parseMfsSms({ from: 'bKash', text: decomposed }).transactionId, '9BC4D7XYZ3')
})

test('ignores cash out, money sent, OTPs, offers and unreadable SMS', () => {
  const ignored = [
    ['bKash', 'Cash Out Tk 500.00 to 01712345678 successful. Fee Tk 9.25. Balance Tk 700.00. TrxID 9BC4D7XYZ4 at 15/12/2026'],
    ['bKash', 'Send Money Tk 500.00 to 01712345678 successful. Ref x. Fee Tk 0.00. Balance Tk 700.00. TrxID 9BC4D7XYZ5'],
    ['NAGAD', 'Money Sent.\nAmount: Tk 500.00\nReceiver: 01712345678\nTxnID: 71ABCD2F'],
    ['bKash', 'Your bKash verification code is 123456. Never share it with anyone.'],
    ['bKash', 'Get 10% cashback on mobile recharge! Dial *247#'],
    ['bKash', 'Payment Tk 500.00 to Merchant 01712345678 successful. TrxID 9BC4D7XYZ6'],
    ['bKash', 'আপনি ০১৭১২৩৪৫৬৭৮ নম্বরে ৳৫০০ পাঠিয়েছেন। TrxID 9BC4D7XYZ7'],
    ['CITYBANK', 'Your A/C **1234 has been debited by BDT 500.00. Ref: ABC124'],
    ['bKash', 'You have received Tk 500.00 from 01712345678.'], // no TrxID
    ['bKash', ''],
  ]
  for (const [from, text] of ignored) assert.equal(parseMfsSms({ from, text }), null, text)
  // A payer-written reference cannot turn a real payment SMS into "not a payment" or change the TrxID.
  const tricky = 'You have received Tk 500.00 from 01712345678. Ref sent cash out TrxID FAKE12345. Fee Tk 0.00. TrxID 9BC4D7XYZ8 at 15/12/2026'
  assert.equal(parseMfsSms({ from: 'bKash', text: tricky }).transactionId, '9BC4D7XYZ8')
})

test('amounts, sender numbers and forwarder payloads are normalised', () => {
  assert.equal(parseTakaAmount('1,234.00'), 1234)
  assert.equal(parseTakaAmount('১,২৩৪'), 1234)
  assert.equal(parseTakaAmount('500.50'), 501) // rounded to the nearest taka
  assert.equal(parseTakaAmount('0.00'), null)
  assert.equal(parseTakaAmount('abc'), null)
  assert.equal(normaliseMobileNumber('+8801712345678'), '01712345678')
  assert.equal(normaliseMobileNumber('8801712345678'), '01712345678')
  assert.equal(normaliseMobileNumber('01712-345678'), '01712345678')
  assert.equal(normaliseMobileNumber('০১৭১২৩৪৫৬৭৮'), '01712345678')
  assert.equal(normaliseMobileNumber('017123456789'), null)
  assert.equal(normaliseMobileNumber('017123456789', { allowCheckDigit: true }), '017123456789')
  assert.equal(normaliseMobileNumber('1712345678'), null)
  assert.ok(sameSender('017123456789', '01712345678')) // Rocket check digit ignored
  assert.ok(sameSender('+8801712345678', '01712345678'))
  assert.ok(!sameSender('01712345678', '01812345678'))
  assert.ok(sameSender(null, '01812345678')) // only compared when both are known
  assert.deepEqual(readSmsPayload({ address: 'bKash', message: 'hi', timestamp: 1765792805000 }), { from: 'bKash', text: 'hi', receivedAt: '2025-12-15T10:00:05.000Z' })
  assert.deepEqual(readSmsPayload({ sender: 'NAGAD', body: 'x', sentStamp: '2026-12-15T10:00:05Z' }), { from: 'NAGAD', text: 'x', receivedAt: '2026-12-15T10:00:05.000Z' })
  assert.equal(readSmsPayload({ sms: 'y' }).text, 'y')
  assert.equal(readSmsPayload({ content: 'z' }).text, 'z')
  assert.equal(readSmsPayload(null).text, null)
})

// ---------------------------------------------------------------------------------------------
// Configuration and validation
// ---------------------------------------------------------------------------------------------

test('only configured methods are offered and the secret never leaves the server', () => {
  const partial = readMfsConfig({ MFS_BKASH_NUMBER: ' 01700000001 ', MFS_BANK_DETAILS: 'Bank X, A/C 123', MFS_WEBHOOK_SECRET: 's' })
  assert.deepEqual(partial.methods.map((m) => m.id), ['bkash', 'bank'])
  assert.equal(partial.autoVerify, false) // no service key
  assert.equal(partial.accountName, 'PoultryMedix')
  assert.equal(partial.defaultConsultationFeeBdt, 500)
  const body = publicMethodsResponse(config)
  assert.deepEqual(Object.keys(body), ['currency', 'autoVerify', 'accountName', 'methods'])
  assert.equal(body.currency, 'BDT')
  assert.equal(body.autoVerify, true)
  assert.deepEqual(body.methods[0], { id: 'bkash', label: 'bKash', kind: 'mfs', account: '01700000001', action: 'Send Money' })
  assert.deepEqual(body.methods.map((m) => m.id), ['bkash', 'nagad', 'rocket', 'bank'])
  assert.deepEqual(body.methods[3], { id: 'bank', label: 'Bank transfer', kind: 'bank', account: ENV.MFS_BANK_DETAILS, action: 'Transfer' })
  assert.ok(!JSON.stringify(body).includes(ENV.MFS_WEBHOOK_SECRET))
  assert.equal(readMfsConfig({}).methods.length, 0)
  assert.equal(readMfsConfig({ MFS_CONSULTATION_FEE_BDT: '650' }).defaultConsultationFeeBdt, 650)
  assert.equal(readMfsConfig({ MFS_CONSULTATION_FEE_BDT: '-1' }).defaultConsultationFeeBdt, 500)
})

test('adapter registry lists mfs and accepts a future gateway without other changes', () => {
  const registry = { ...paymentAdapters }
  registerPaymentAdapter('sslcommerz', { listMethods: () => [{ id: 'card', label: 'Card', kind: 'gateway', account: '', action: 'Pay' }] }, registry)
  assert.deepEqual(publicMethodsResponse(config, registry).methods.map((m) => m.id), ['bkash', 'nagad', 'rocket', 'bank', 'card'])
  assert.throws(() => registerPaymentAdapter('Bad Id', { listMethods: () => [] }, registry))
  assert.throws(() => registerPaymentAdapter('nolist', {}, registry))
  assert.deepEqual(Object.keys(paymentAdapters), ['mfs'])
})

test('verify input is validated per the contract', () => {
  const ok = validateVerifyInput(telemedicine({ senderNumber: '+880 1712-345678', transactionId: ' 9bc4d7xyz1 ' }))
  assert.equal(ok.senderNumber, '01712345678')
  assert.equal(ok.transactionId, '9BC4D7XYZ1')
  assert.equal(ok.purpose, 'telemedicine')
  assert.equal(validateVerifyInput(telemedicine({ purpose: undefined })).purpose, 'telemedicine')
  assert.equal(validateVerifyInput(telemedicine({ method: 'rocket', senderNumber: '017123456789' })).senderNumber, '017123456789')
  assert.equal(validateVerifyInput(telemedicine({ method: 'bank', senderNumber: 'Md Rahim' })).senderNumber, 'Md Rahim')
  assert.equal(validateVerifyInput(telemedicine({ method: 'bank', senderNumber: '1234' })).senderNumber, '1234')
  const fields = (body) => {
    try {
      validateVerifyInput(body)
      return {}
    } catch (error) {
      assert.equal(error.status, 400)
      assert.equal(error.code, 'invalid_input')
      return error.extra.fieldErrors
    }
  }
  assert.ok(fields(telemedicine({ senderNumber: '017123456789' })).senderNumber) // 12 digits only for Rocket
  assert.ok(fields(telemedicine({ senderNumber: '12345' })).senderNumber)
  assert.ok(fields(telemedicine({ method: 'bank', senderNumber: 'ab' })).senderNumber)
  assert.ok(fields(telemedicine({ transactionId: 'ABC12' })).transactionId)
  assert.ok(fields(telemedicine({ transactionId: 'ABC-12345' })).transactionId)
  assert.ok(fields(telemedicine({ transactionId: 'A'.repeat(31) })).transactionId)
  assert.ok(fields(telemedicine({ amountBdt: 500.5 })).amountBdt)
  assert.ok(fields(telemedicine({ amountBdt: 0 })).amountBdt)
  assert.ok(fields(telemedicine({ method: 'paypal' })).method)
  assert.ok(fields(telemedicine({ purpose: 'shop' })).purpose)
  assert.ok(fields(telemedicine({ purpose: 'course', bookingId: 'not-a-uuid' })).bookingId)
  assert.ok(fields(telemedicine({ bookingId: 'x'.repeat(81) })).bookingId)
  assert.ok(fields(null).transactionId)
})

// ---------------------------------------------------------------------------------------------
// Payment flow (memory repository)
// ---------------------------------------------------------------------------------------------

test('SMS first, then verify: verified at once', async () => {
  const { service, log } = memoryService()
  const ingest = await service.ingestSms({ from: 'bKash', text: bkashSms('9BC4D7XYZ1') })
  assert.equal(ingest.status, 200)
  assert.deepEqual(ingest.body, { ok: true, provider: 'bkash', transactionId: '9BC4D7XYZ1', matchedPaymentId: null })
  const result = await service.verify(ALICE, telemedicine())
  assert.equal(result.code, 'verified')
  assert.equal(result.matched, true)
  assert.equal(result.payment.status, 'verified')
  assert.ok(result.payment.verifiedAt)
  for (const key of ['id', 'purpose', 'bookingId', 'amountBdt', 'method', 'senderNumber', 'transactionId', 'status', 'verifiedAt', 'createdAt']) assert.ok(key in result.payment, key)
  assert.ok(log.lines.some((line) => line === 'MFS SMS received provider=bkash matched=no'))
  for (const line of log.lines) assert.ok(!/01712345678|9BC4D7XYZ1/.test(line), line)
})

test('verify first: pending, then the webhook claims it', async () => {
  const { service, log } = memoryService()
  const pending = await service.verify(ALICE, telemedicine({ transactionId: 'PEND123456' }))
  assert.equal(pending.code, 'pending_sms')
  assert.equal(pending.matched, false)
  assert.equal(pending.payment.status, 'pending')
  assert.equal(pending.payment.verifiedAt, null)
  const ingest = await service.ingestSms({ sender: 'bKash', message: bkashSms('PEND123456') })
  assert.equal(ingest.body.matchedPaymentId, pending.payment.id)
  assert.ok(log.lines.includes('MFS SMS received provider=bkash matched=yes'))
  const after = await service.get(ALICE, pending.payment.id)
  assert.equal(after.payment.status, 'verified')
  // Re-check with { paymentId } and resubmitting the same TrxID both return the verified payment.
  assert.equal((await service.verify(ALICE, { paymentId: pending.payment.id })).code, 'verified')
  const again = await service.verify(ALICE, telemedicine({ transactionId: 'pend123456' }))
  assert.equal(again.payment.id, pending.payment.id)
  assert.equal(again.code, 'verified')
  // Forwarding the same SMS twice changes nothing.
  assert.equal((await service.ingestSms({ from: 'bKash', text: bkashSms('PEND123456') })).body.matchedPaymentId, pending.payment.id)
})

test('re-check while still pending, then after the SMS arrives', async () => {
  const { service } = memoryService()
  const pending = await service.verify(ALICE, telemedicine({ transactionId: 'RECHECK001' }))
  assert.equal((await service.recheck(ALICE, pending.payment.id)).code, 'pending_sms')
  assert.equal((await service.verify(ALICE, telemedicine({ transactionId: 'RECHECK001' }))).code, 'pending_sms')
  await service.ingestSms({ from: 'bKash', text: bkashSms('RECHECK001') })
  assert.equal((await service.recheck(ALICE, pending.payment.id)).code, 'verified')
})

test('amount and sender mismatches fail the payment', async () => {
  const { service, repo } = memoryService()
  await service.ingestSms({ from: 'bKash', text: bkashSms('AMOUNT0001', '450.00') })
  const amount = await service.verify(ALICE, telemedicine({ transactionId: 'AMOUNT0001' }))
  assert.equal(amount.code, 'amount_mismatch')
  assert.equal(amount.payment.status, 'failed')
  assert.equal(amount.payment.failureReason, 'amount_mismatch')
  assert.equal(repo.inbox.get('AMOUNT0001').claimed_by_payment_id, null)

  await service.ingestSms({ from: 'bKash', text: bkashSms('SENDER0001', '500.00', '01812345678') })
  const sender = await service.verify(ALICE, telemedicine({ transactionId: 'SENDER0001' }))
  assert.equal(sender.code, 'sender_mismatch')
  assert.equal(sender.matched, false)
  // Failed is final; a re-check reports the same code.
  assert.equal((await service.recheck(ALICE, sender.payment.id)).code, 'sender_mismatch')

  // Same number with +880 and a Rocket check digit is not a mismatch.
  await service.ingestSms({ from: '16216', text: 'Tk500.00 received from A/C:017123456789 Fee:Tk0, TxnId:7777777777 Date:15-DEC-26' })
  assert.equal((await service.verify(ALICE, telemedicine({ method: 'rocket', senderNumber: '+8801712345678', transactionId: '7777777777' }))).code, 'verified')
})

test('a TrxID used by another payment is refused with 409', async () => {
  const { service } = memoryService()
  await service.ingestSms({ from: 'bKash', text: bkashSms('REUSED0001') })
  assert.equal((await service.verify(ALICE, telemedicine({ transactionId: 'REUSED0001' }))).code, 'verified')
  await rejectsWith(service.verify(BOB, telemedicine({ transactionId: 'REUSED0001' })), 409, 'trx_already_used')
  await rejectsWith(service.verify(BOB, telemedicine({ transactionId: 'reused0001', bookingId: 'PMX-BK-OTHER1' })), 409, 'trx_already_used')
  // The same payer cannot reuse one payment for a second booking either.
  await rejectsWith(service.verify(ALICE, telemedicine({ transactionId: 'REUSED0001', bookingId: 'PMX-BK-OTHER1' })), 409, 'trx_already_used')
  // Another user's payment is not found for them.
  const pending = await service.verify(ALICE, telemedicine({ transactionId: 'PRIVATE001' }))
  await rejectsWith(service.get(BOB, pending.payment.id), 404, 'not_found')
  await rejectsWith(service.recheck(BOB, pending.payment.id), 404, 'not_found')
  await rejectsWith(service.get(ALICE, 'not-a-uuid'), 400, 'invalid_input')
})

test('the server decides the amount (vet fee, default fee, paid course)', async () => {
  const { service, repo } = memoryService()
  await rejectsWith(service.verify(ALICE, telemedicine({ amountBdt: 300 })), 400, 'amount_invalid')
  await rejectsWith(service.verify(ALICE, telemedicine({ doctorId: VET_ID, amountBdt: 500 })), 400, 'amount_invalid')
  assert.equal((await service.verify(ALICE, telemedicine({ doctorId: VET_ID, amountBdt: 800, transactionId: 'VETFEE0001' }))).code, 'pending_sms')
  assert.equal((await service.verify(ALICE, telemedicine({ doctorId: 'vet-demo-1', transactionId: 'DEFAULT001' }))).code, 'pending_sms')
  await rejectsWith(service.verify(ALICE, telemedicine({ purpose: 'course', bookingId: FREE_WORKSHOP_ID, transactionId: 'COURSE0000' })), 400, 'invalid_input')
  await rejectsWith(service.verify(ALICE, telemedicine({ purpose: 'course', bookingId: '66666666-6666-4666-8666-666666666666', transactionId: 'COURSE0000' })), 404, 'not_found')
  // Course: verified payment enrols the payer as 'paid'.
  const course = telemedicine({ purpose: 'course', bookingId: WORKSHOP_ID, amountBdt: 1200, transactionId: 'COURSE0001' })
  assert.equal((await service.verify(ALICE, course)).code, 'pending_sms')
  assert.equal(repo.enrollments.length, 0)
  await service.ingestSms({ from: 'bKash', text: bkashSms('COURSE0001', '1,200.00') })
  assert.deepEqual(repo.enrollments, [{ workshop_id: WORKSHOP_ID, user_id: ALICE.id, enrollment_type: 'paid' }])
})

test('a method that is not configured is refused', async () => {
  const repo = createMemoryPaymentRepository({ lookups })
  const service = createPaymentService({ repo, config: readMfsConfig({ MFS_BKASH_NUMBER: '01700000001' }), log: quietLog() })
  await rejectsWith(service.verify(ALICE, telemedicine({ method: 'nagad' })), 400, 'invalid_input')
})

test('the claim is atomic: one inbox row verifies one payment once', async () => {
  const { service, repo } = memoryService()
  const pending = await service.verify(ALICE, telemedicine({ transactionId: 'RACE000001' }))
  await repo.recordInboxSms({ provider: 'bkash', transaction_id: 'RACE000001', amount_bdt: 500, sender_number: '01712345678', raw_sms_hash: 'a'.repeat(64) })
  const results = await Promise.all([repo.claimPayment(pending.payment.id), repo.claimPayment(pending.payment.id), service.recheck(ALICE, pending.payment.id)])
  assert.ok(results.every((r) => (r.status || r.payment.status) === 'verified'))
  assert.equal(repo.inbox.get('RACE000001').claimed_by_payment_id, pending.payment.id)
  // Concurrent first submissions of one TrxID: one payment row; the other call re-checks it.
  const both = await Promise.all([service.verify(ALICE, telemedicine({ transactionId: 'RACE000002' })), service.verify(ALICE, telemedicine({ transactionId: 'RACE000002' }))])
  assert.equal(both[0].payment.id, both[1].payment.id)
})

test('non-payment SMS are acknowledged and ignored; the SMS text is only kept as a hash', async () => {
  const { service, repo } = memoryService()
  const result = await service.ingestSms({ from: 'bKash', text: 'Your bKash verification code is 123456.' })
  assert.deepEqual(result, { status: 202, body: { ok: true, ignored: true, reason: 'not_a_payment_sms' } })
  assert.equal((await service.ingestSms({})).status, 202)
  const text = bkashSms('HASHED0001')
  await service.ingestSms({ from: 'bKash', text })
  const row = repo.inbox.get('HASHED0001')
  assert.equal(row.raw_sms_hash, crypto.createHash('sha256').update(text).digest('hex'))
  assert.ok(!JSON.stringify(row).includes('Balance'))
})

// ---------------------------------------------------------------------------------------------
// Supabase repository (stubbed fetch, no network)
// ---------------------------------------------------------------------------------------------

function fakePostgrest() {
  const calls = []
  const payments = []
  const inbox = []
  const json = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const fetchImpl = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url)
    const table = pathname.replace('/rest/v1/', '')
    const body = init.body ? JSON.parse(init.body) : undefined
    calls.push({ url, method: init.method || 'GET', headers: { ...init.headers }, table, body })
    const eq = (key) => searchParams.get(key)?.replace(/^eq\./, '')
    if (table === 'telemedicine_payments' && (init.method || 'GET') === 'GET') {
      return json(200, payments.filter((p) => (!eq('id') || p.id === eq('id')) && (!eq('transaction_id') || p.transaction_id === eq('transaction_id'))))
    }
    if (table === 'telemedicine_payments' && init.method === 'POST') {
      if (payments.some((p) => p.transaction_id === body.transaction_id)) return json(409, { code: '23505', message: 'duplicate key' })
      const row = { ...body, id: crypto.randomUUID(), created_at: '2026-12-15T09:59:40Z' }
      payments.push(row)
      return json(201, [row])
    }
    if (table === 'rpc/claim_mfs_payment') {
      const payment = payments.find((p) => p.id === body.p_payment_id)
      const sms = inbox.find((i) => i.transaction_id === payment.transaction_id && !i.claimed_by_payment_id)
      if (!sms) return json(200, { status: 'pending', code: 'pending_sms' })
      sms.claimed_by_payment_id = payment.id
      Object.assign(payment, { status: 'verified', verified_at: '2026-12-15T10:00:00Z' })
      return json(200, { status: 'verified', code: 'verified' })
    }
    if (table === 'verified_mfs_inbox') {
      if (inbox.some((i) => i.transaction_id === body.transaction_id)) return json(201, [])
      inbox.push({ ...body, claimed_by_payment_id: null })
      return json(201, [{ id: 'x' }])
    }
    if (table === 'poultry_workshops') return json(200, [{ id: eq('id'), access_mode: 'paid', fee_bdt: 1200 }])
    if (table === 'profiles') return json(200, [{ consultation_fee_bdt: 800 }])
    return json(404, { message: 'unknown' })
  }
  return { calls, payments, inbox, fetchImpl }
}

test('Supabase repository uses only the service key and the claim RPC', async () => {
  const fake = fakePostgrest()
  const repo = createSupabasePaymentRepository({ supabaseUrl: 'https://example.supabase.co/', serviceKey: ENV.SUPABASE_SERVICE_ROLE_KEY, fetchImpl: fake.fetchImpl })
  const service = createPaymentService({ repo, config, log: quietLog() })
  const pending = await service.verify(ALICE, telemedicine({ doctorId: VET_ID, amountBdt: 800, transactionId: 'SUPA000001' }))
  assert.equal(pending.code, 'pending_sms')
  const inserted = fake.calls.find((c) => c.table === 'telemedicine_payments' && c.method === 'POST')
  assert.equal(inserted.body.user_id, ALICE.id)
  assert.equal(inserted.body.status, 'pending')
  assert.equal(inserted.body.amount_bdt, 800)
  const ingest = await service.ingestSms({ from: 'bKash', text: bkashSms('SUPA000001', '800.00') })
  assert.equal(ingest.body.matchedPaymentId, pending.payment.id)
  const inboxCall = fake.calls.find((c) => c.table === 'verified_mfs_inbox')
  assert.match(inboxCall.url, /on_conflict=transaction_id/)
  assert.match(inboxCall.headers.prefer, /resolution=ignore-duplicates/)
  assert.ok(!('text' in inboxCall.body) && /^[0-9a-f]{64}$/.test(inboxCall.body.raw_sms_hash))
  assert.ok(fake.calls.some((c) => c.table === 'rpc/claim_mfs_payment' && c.body.p_payment_id === pending.payment.id))
  await rejectsWith(service.verify(BOB, telemedicine({ doctorId: VET_ID, amountBdt: 800, transactionId: 'SUPA000001' })), 409, 'trx_already_used')
  for (const call of fake.calls) {
    assert.equal(call.headers.apikey, ENV.SUPABASE_SERVICE_ROLE_KEY)
    assert.equal(call.headers.authorization, `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}`)
    assert.ok(call.url.startsWith('https://example.supabase.co/rest/v1/'))
  }
})

test('Supabase repository: a lost insert race becomes a re-check; outages are 503', async () => {
  const fake = fakePostgrest()
  let first = true
  const racing = async (url, init) => {
    // Another request inserts the same TrxID between our lookup and our insert.
    if (first && init?.method === 'POST' && url.includes('telemedicine_payments')) {
      first = false
      await fake.fetchImpl(url, init)
    }
    return fake.fetchImpl(url, init)
  }
  const repo = createSupabasePaymentRepository({ supabaseUrl: 'https://example.supabase.co', serviceKey: 'k', fetchImpl: racing })
  const service = createPaymentService({ repo, config, log: quietLog() })
  assert.equal((await service.verify(ALICE, telemedicine({ transactionId: 'RACESUPA01' }))).code, 'pending_sms')
  assert.equal(fake.payments.length, 1)

  const down = createSupabasePaymentRepository({ supabaseUrl: 'https://example.supabase.co', serviceKey: 'k', fetchImpl: async () => { throw new Error('offline') } })
  await rejectsWith(createPaymentService({ repo: down, config, log: quietLog() }).verify(ALICE, telemedicine()), 503, 'service_unavailable')
  const broken = createSupabasePaymentRepository({ supabaseUrl: 'https://example.supabase.co', serviceKey: 'k', fetchImpl: async () => new Response('{"message":"boom"}', { status: 500 }) })
  await rejectsWith(createPaymentService({ repo: broken, config, log: quietLog() }).verify(ALICE, telemedicine()), 503, 'service_unavailable')
  assert.throws(() => createSupabasePaymentRepository({ supabaseUrl: '', serviceKey: 'k' }))
})

// ---------------------------------------------------------------------------------------------
// Routes (in-process Express app on an ephemeral port)
// ---------------------------------------------------------------------------------------------

async function startApp({ env = ENV, bypassOn = true, fetchImpl, supabaseUrl = 'https://example.supabase.co' } = {}) {
  const fake = fakePostgrest()
  const log = quietLog()
  const app = express()
  registerMfsBodyLimits(app)
  app.use(express.json({ limit: '22mb', strict: true })) // the app-wide parser, as in server/index.js
  // Stand-ins for server/index.js auth: "x-test-user" = signed-in user id; "x-test-guest" = local Dev Guest.
  const requireSignedInUser = (request, response, next) => {
    if (request.get('x-test-guest') === '1') {
      request.userId = 'dev-guest:127.0.0.1'
      request.isDevGuest = true
      return next()
    }
    const user = request.get('x-test-user')
    if (!user) return response.status(401).json({ error: 'Sign in.', code: 'auth_required' })
    request.userId = user
    return next()
  }
  const requireLocalGuest = (request, response, next) => {
    if (request.get('x-test-guest') !== '1') return response.status(401).json({ error: 'Sign in.', code: 'auth_required' })
    request.userId = 'dev-guest:127.0.0.1'
    request.isDevGuest = true
    return next()
  }
  const localTestBypass = { enabled: bypassOn, appliesTo: (request) => bypassOn && request.isDevGuest === true }
  const wired = registerMfsRoutes(app, {
    requireSignedInUser, requireLocalGuest, localTestBypass, env, supabaseUrl, isDevelopment: true, fetchImpl: fetchImpl || fake.fetchImpl, log,
  })
  // fetch() refuses a few low port numbers ("bad port", all up to 10080), so take a higher one.
  let server
  do {
    server?.close()
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
  } while (server.address().port <= 10080)
  const base = `http://127.0.0.1:${server.address().port}`
  const call = (path, { method = 'GET', body, headers = {}, raw } = {}) => fetch(`${base}${path}`, {
    method,
    headers: { ...(body !== undefined || raw !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
  })
  return { fake, log, wired, call, close: () => new Promise((resolve) => server.close(resolve)) }
}

const secretHeader = { 'x-mfs-webhook-secret': ENV.MFS_WEBHOOK_SECRET }

test('routes: methods, verify, re-check, get and webhook for a signed-in user', async () => {
  const app = await startApp()
  try {
    const methods = await app.call('/api/payments/methods')
    assert.equal(methods.status, 200)
    assert.equal(methods.headers.get('cache-control'), 'no-store')
    const methodsBody = await methods.json()
    assert.deepEqual(methodsBody.methods.map((m) => m.id), ['bkash', 'nagad', 'rocket', 'bank'])
    assert.ok(!JSON.stringify(methodsBody).includes(ENV.MFS_WEBHOOK_SECRET))

    assert.equal((await app.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine() })).status, 401)
    const userHeaders = { 'x-test-user': ALICE.id, authorization: 'Bearer user-access-token-must-not-be-forwarded' }
    const bad = await app.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine({ transactionId: '1' }), headers: userHeaders })
    assert.equal(bad.status, 400)
    assert.equal((await bad.json()).code, 'invalid_input')
    const wrongAmount = await app.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine({ amountBdt: 50 }), headers: userHeaders })
    assert.equal(wrongAmount.status, 400)
    assert.equal((await wrongAmount.json()).code, 'amount_invalid')

    const created = await app.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine({ transactionId: 'ROUTE00001' }), headers: userHeaders })
    assert.equal(created.status, 200)
    assert.equal(created.headers.get('cache-control'), 'no-store')
    const createdBody = await created.json()
    assert.equal(createdBody.code, 'pending_sms')
    assert.equal(createdBody.matched, false)
    const id = createdBody.payment.id

    const hook = await app.call('/api/payments/sms-webhook', { method: 'POST', body: { from: 'bKash', text: bkashSms('ROUTE00001'), receivedAt: '2026-12-15T10:00:05Z' }, headers: secretHeader })
    assert.equal(hook.status, 200)
    assert.deepEqual(await hook.json(), { ok: true, provider: 'bkash', transactionId: 'ROUTE00001', matchedPaymentId: id })

    const rechecked = await app.call('/api/payments/verify-mfs', { method: 'POST', body: { paymentId: id }, headers: userHeaders })
    assert.equal((await rechecked.json()).code, 'verified')
    const got = await app.call(`/api/payments/mfs/${id}`, { headers: userHeaders })
    assert.equal(got.status, 200)
    const gotBody = await got.json()
    assert.deepEqual(Object.keys(gotBody), ['payment'])
    assert.equal(gotBody.payment.status, 'verified')
    assert.equal((await app.call(`/api/payments/mfs/${id}`, { headers: { 'x-test-user': BOB.id } })).status, 404)
    const reused = await app.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine({ transactionId: 'ROUTE00001' }), headers: { 'x-test-user': BOB.id } })
    assert.equal(reused.status, 409)
    assert.equal((await reused.json()).code, 'trx_already_used')

    // The user's token never reaches Supabase: every call carries the service key.
    assert.ok(app.fake.calls.length > 0)
    for (const call of app.fake.calls) {
      assert.equal(call.headers.authorization, `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}`)
      assert.ok(!JSON.stringify(call).includes('user-access-token'))
    }
    for (const line of app.log.lines) assert.ok(!/ROUTE00001|01712345678|test-webhook-secret/.test(line), line)
  } finally {
    await app.close()
  }
})

test('routes: webhook secret, body size, non-payment SMS and the 60-a-minute limit', async () => {
  const app = await startApp()
  try {
    const sms = { from: 'bKash', text: bkashSms('HOOK000001') }
    assert.equal((await app.call('/api/payments/sms-webhook', { method: 'POST', body: sms })).status, 401)
    assert.equal((await app.call('/api/payments/sms-webhook', { method: 'POST', body: sms, headers: { 'x-mfs-webhook-secret': 'wrong' } })).status, 401)
    const ignored = await app.call('/api/payments/sms-webhook', { method: 'POST', body: { from: 'bKash', text: 'Your OTP is 123456' }, headers: secretHeader })
    assert.equal(ignored.status, 202)
    assert.deepEqual(await ignored.json(), { ok: true, ignored: true, reason: 'not_a_payment_sms' })
    const big = await app.call('/api/payments/sms-webhook', { method: 'POST', body: { from: 'bKash', text: 'x'.repeat(17 * 1024) }, headers: secretHeader })
    assert.equal(big.status, 413)
    const plain = await app.call('/api/payments/sms-webhook', { method: 'POST', raw: JSON.stringify(sms), headers: { ...secretHeader, 'content-type': 'text/plain' } })
    assert.equal(plain.status, 200)
    // The webhook also fed the Dev Guest memory inbox (development + bypass on).
    assert.ok(app.wired.memoryRepo.inbox.has('HOOK000001'))
    let status = 200
    for (let i = 0; i < 60 && status !== 429; i += 1) {
      status = (await app.call('/api/payments/sms-webhook', { method: 'POST', body: { text: 'hello' }, headers: secretHeader })).status
    }
    assert.equal(status, 429)
  } finally {
    await app.close()
  }
  assert.ok(webhookSecretMatches('abc', 'abc'))
  assert.ok(!webhookSecretMatches('abd', 'abc'))
  assert.ok(!webhookSecretMatches('', ''))
  assert.ok(!webhookSecretMatches(undefined, 'abc'))
})

test('routes: webhook is 503 without a secret; payments 503 without the service key', async () => {
  const noSecret = await startApp({ env: { ...ENV, MFS_WEBHOOK_SECRET: '' } })
  try {
    const hook = await noSecret.call('/api/payments/sms-webhook', { method: 'POST', body: { text: 'x' }, headers: secretHeader })
    assert.equal(hook.status, 503)
    assert.equal((await hook.json()).code, 'not_configured')
    assert.equal((await (await noSecret.call('/api/payments/methods')).json()).autoVerify, false)
  } finally {
    await noSecret.close()
  }
  const noKey = await startApp({ env: { ...ENV, SUPABASE_SERVICE_ROLE_KEY: '' }, bypassOn: false })
  try {
    const verify = await noKey.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine(), headers: { 'x-test-user': ALICE.id } })
    assert.equal(verify.status, 503)
    assert.equal((await verify.json()).code, 'not_configured')
    assert.equal((await noKey.call('/api/payments/sms-webhook', { method: 'POST', body: { text: 'x' }, headers: secretHeader })).status, 503)
  } finally {
    await noKey.close()
  }
})

test('routes: Dev Guest payments stay in memory and need the local-test bypass', async () => {
  const app = await startApp()
  const guest = { 'x-test-guest': '1' }
  try {
    const pending = await app.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine({ transactionId: 'DEVGUEST01' }), headers: guest })
    const pendingBody = await pending.json()
    assert.equal(pendingBody.code, 'pending_sms')
    assert.ok(!app.fake.calls.some((c) => c.table === 'telemedicine_payments' || c.table === 'verified_mfs_inbox'), 'nothing written to the database')
    assert.equal((await app.call('/api/local-test/mfs-sms', { method: 'POST', body: { text: bkashSms('DEVGUEST01') } })).status, 401)
    assert.equal((await app.call('/api/local-test/mfs-sms', { method: 'POST', body: {}, headers: guest })).status, 400)
    const simulated = await app.call('/api/local-test/mfs-sms', { method: 'POST', body: { text: bkashSms('DEVGUEST01'), from: 'bKash' }, headers: guest })
    assert.equal(simulated.status, 200)
    assert.equal((await simulated.json()).matchedPaymentId, pendingBody.payment.id)
    const got = await app.call(`/api/payments/mfs/${pendingBody.payment.id}`, { headers: guest })
    assert.equal((await got.json()).payment.status, 'verified')
    assert.equal((await app.call(`/api/payments/mfs/${pendingBody.payment.id}`, { headers: { 'x-test-user': ALICE.id } })).status, 404)
    assert.ok(app.log.lines.includes('[local-test] MFS SMS received provider=bkash matched=yes'))
  } finally {
    await app.close()
  }
  const off = await startApp({ bypassOn: false })
  try {
    const verify = await off.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine(), headers: { 'x-test-guest': '1' } })
    assert.equal(verify.status, 401)
    assert.equal((await verify.json()).code, 'auth_required')
    assert.equal((await off.call('/api/local-test/mfs-sms', { method: 'POST', body: { text: bkashSms('X12345678') }, headers: { 'x-test-guest': '1' } })).status, 403)
    // The webhook does not feed the memory inbox while the bypass is off.
    await off.call('/api/payments/sms-webhook', { method: 'POST', body: { from: 'bKash', text: bkashSms('OFFBYPASS1') }, headers: secretHeader })
    assert.equal(off.wired.memoryRepo.inbox.size, 0)
  } finally {
    await off.close()
  }
})

// ---------------------------------------------------------------------------------------------
// Migration, server wiring and docs
// ---------------------------------------------------------------------------------------------

test('migration: RLS, service-role-only inbox and claim, paid workshops', () => {
  const sql = read('../supabase/migrations/202612200001_mfs_payments.sql')
  assert.match(sql, /create table if not exists public\.telemedicine_payments/)
  assert.match(sql, /transaction_id text unique not null/)
  assert.match(sql, /claimed_by_payment_id uuid unique references public\.telemedicine_payments\(id\) on delete set null/)
  assert.match(sql, /alter table public\.telemedicine_payments enable row level security/)
  assert.match(sql, /alter table public\.verified_mfs_inbox enable row level security/)
  assert.match(sql, /for select to authenticated\s+using \(user_id = auth\.uid\(\)\)/)
  assert.match(sql, /for insert to authenticated\s+with check \(user_id = auth\.uid\(\) and status = 'pending' and verified_at is null and failure_reason is null\)/)
  assert.doesNotMatch(sql, /on public\.telemedicine_payments for (update|delete)/)
  assert.doesNotMatch(sql, /on public\.verified_mfs_inbox for/)
  assert.match(sql, /revoke all on public\.verified_mfs_inbox from public, anon, authenticated/)
  assert.match(sql, /returns jsonb\s+language plpgsql\s+security definer\s+set search_path = public/)
  assert.match(sql, /where id = p_payment_id for update/)
  assert.match(sql, /and claimed_by_payment_id is null;/)
  assert.match(sql, /revoke all on function public\.claim_mfs_payment\(uuid\) from public, anon, authenticated/)
  assert.match(sql, /grant execute on function public\.claim_mfs_payment\(uuid\) to service_role/)
  assert.match(sql, /'amount_mismatch'/)
  assert.match(sql, /'sender_mismatch'/)
  assert.match(sql, /values \(pay\.booking_id::uuid, pay\.user_id, 'paid'\)\s+on conflict \(workshop_id, user_id\) do nothing/)
  assert.match(sql, /access_mode in \('free', 'points', 'sponsored', 'paid'\)/)
  assert.match(sql, /enrollment_type in \('free', 'points_redeemed', 'doctor_sponsored', 'paid'\)/)
  assert.match(sql, /as restrictive for insert to authenticated/)
})

test('server wiring: webhook limit before the app-wide parser; Dev Guest payments documented for release', () => {
  const index = read('../server/index.js')
  assert.ok(index.indexOf('registerMfsBodyLimits(app)') > 0)
  assert.ok(index.indexOf('registerMfsBodyLimits(app)') < index.indexOf('? parseLargeJson : parseSmallJson)'))
  assert.match(index, /registerMfsRoutes\(app, \{\s+requireSignedInUser: requirePaymentUser,\s+requireLocalGuest: requireLocalDevGuest,\s+localTestBypass,/)
  const env = read('../.env.example')
  for (const key of ['MFS_BKASH_NUMBER=', 'MFS_NAGAD_NUMBER=', 'MFS_ROCKET_NUMBER=', 'MFS_BANK_DETAILS=', 'MFS_ACCOUNT_NAME=', 'MFS_WEBHOOK_SECRET=', 'MFS_CONSULTATION_FEE_BDT=']) {
    assert.match(env, new RegExp(`^${key}$`, 'm'), key)
  }
  const doc = read('../docs/LOCAL_TEST_BYPASS.md')
  assert.ok(doc.includes('/api/local-test/mfs-sms'))
  assert.ok(doc.includes('MFS'))
})

// Release gate (docs/LOCAL_TEST_BYPASS.md step 6): `PM_RELEASE_CHECK=1 npm test`.
test('release check: Dev Guest MFS payments are off with the bypass off', { skip: process.env.PM_RELEASE_CHECK !== '1' }, async () => {
  assert.match(read('../src/lib/devAccess.js'), /export const LOCAL_TEST_BYPASS = false/)
  const app = await startApp({ bypassOn: false })
  try {
    assert.equal((await app.call('/api/payments/verify-mfs', { method: 'POST', body: telemedicine(), headers: { 'x-test-guest': '1' } })).status, 401)
    assert.equal((await app.call('/api/local-test/mfs-sms', { method: 'POST', body: { text: bkashSms('RELEASE001') }, headers: { 'x-test-guest': '1' } })).status, 403)
  } finally {
    await app.close()
  }
  const routes = read('../server/mfsRoutes.js')
  assert.match(routes, /if \(localTestBypass\?\.appliesTo\?\.\(request\)\) return devService/)
  assert.match(routes, /const devInboxActive = \(\) => isDevelopment && Boolean\(localTestBypass\?\.enabled\)/)
})

test('Farm Blueprint workshop seat: the server charges the listed seat fee', async () => {
  const { service } = memoryService()
  const seat = (overrides = {}) => telemedicine({ purpose: 'workshop', bookingId: 'ws-fcr-amr:PMX-WS-1A2B3C', amountBdt: 450, transactionId: 'SEAT450AB1', ...overrides })
  await rejectsWith(service.verify(ALICE, seat({ amountBdt: 100 })), 400, 'amount_invalid')
  await rejectsWith(service.verify(ALICE, seat({ bookingId: 'ws-unknown:PMX-WS-1A2B3C' })), 400, 'invalid_input')
  await rejectsWith(service.verify(ALICE, seat({ bookingId: 'PMX-WS-1A2B3C' })), 400, 'invalid_input')
  await service.ingestSms({ from: 'bKash', text: bkashSms('SEAT450AB1', '450.00') })
  const result = await service.verify(ALICE, seat())
  assert.equal(result.payment.status, 'verified')
  assert.equal(result.payment.purpose, 'workshop')
  assert.equal(result.payment.amountBdt, 450)
})
