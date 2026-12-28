import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { consultFee, consultFeeRange, readConsultFees } from '../src/lib/consultFees.js'
import { expectedAmount, validateVerifyInput } from '../server/services/paymentAdapter.js'

const cases = JSON.parse(fs.readFileSync(new URL('./fixtures/consultFeeCases.json', import.meta.url), 'utf8'))

test('the fee follows the number of birds', () => {
  for (const [birds, fee] of cases.birds) assert.equal(consultFee(birds), fee, String(birds))
  const own = readConsultFees(cases.own.tiers)
  for (const [birds, fee] of cases.own.birds) assert.equal(consultFee(birds, own), fee)
  for (const bad of cases.bad) assert.equal(readConsultFees(bad), null, JSON.stringify(bad))
  assert.deepEqual([0, 1, 2, 3].map((i) => consultFeeRange(i)), [[1, 500], [501, 1000], [1001, 2000], [2001, null]])
})

test('the development server asks the Dev Guest for the same fee', async () => {
  const body = { purpose: 'telemedicine', bookingId: 'PMX-BK-AAAAA1', amountBdt: 1000, method: 'bkash', senderNumber: '01712345678', transactionId: 'ABCDEF1', birds: 1500 }
  assert.equal(await expectedAmount({}, { defaultConsultationFeeBdt: 500 }, validateVerifyInput(body)), 1000)
  assert.equal(await expectedAmount({}, { defaultConsultationFeeBdt: 500 }, validateVerifyInput({ ...body, birds: undefined })), 500)
})
