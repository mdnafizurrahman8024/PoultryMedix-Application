// Farm Planner exact number typing (src/lib/plannerNumber.js); mirrored by Flutter
// test/planner_number_test.dart.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  PLANNER_FIELDS,
  formatPlannerNumber,
  parsePlannerNumber,
  plannerBlurUpdate,
  plannerTypingUpdate,
  presetPlannerNumber,
  sanitizePlannerTyping,
  stepPlannerNumber,
} from '../src/lib/plannerNumber.js'

const birds = PLANNER_FIELDS.flockSize
const fcr = PLANNER_FIELDS.fcr
const price = PLANNER_FIELDS.docPriceBdt

test('exact values stay exact (85 stays 85, no snapping to 50/100)', () => {
  assert.deepEqual(parsePlannerNumber('85', birds), { value: 85, clamped: null })
  assert.equal(parsePlannerNumber('123', birds).value, 123)
  assert.equal(parsePlannerNumber('80', birds).value, 80)
  assert.equal(formatPlannerNumber(85, birds), '85')
  assert.equal(plannerBlurUpdate('85', birds, 1000).text, '85')
})

test('empty / partial input gives no value (no change)', () => {
  for (const raw of ['', '   ', '.', '-', '+', 'abc', null, undefined]) {
    assert.equal(parsePlannerNumber(raw, birds).value, null, String(raw))
  }
  const blur = plannerBlurUpdate('', birds, 750)
  assert.equal(blur.value, 750)
  assert.equal(blur.text, '750')
})

test('"0", negatives and below-minimum clamp to the minimum', () => {
  assert.deepEqual(parsePlannerNumber('0', birds), { value: 10, clamped: 'min' })
  assert.deepEqual(parsePlannerNumber('-5', price), { value: 0, clamped: 'min' })
  assert.deepEqual(parsePlannerNumber('0', price), { value: 0, clamped: null })
  assert.equal(sanitizePlannerTyping('-5', price), '0')
})

test('huge and scientific values clamp to the safe maximum', () => {
  assert.deepEqual(parsePlannerNumber('1e9', birds), { value: 100000, clamped: 'max' })
  assert.deepEqual(parsePlannerNumber('1e999', birds), { value: 100000, clamped: 'max' })
  assert.deepEqual(parsePlannerNumber('99999999999', birds), { value: 100000, clamped: 'max' })
  assert.equal(sanitizePlannerTyping('1e9', birds), '100000')
})

test('pasted junk is handled ("12abc" → 12, "1,250" → 1250, Bangla digits)', () => {
  assert.equal(parsePlannerNumber('12abc', birds).value, 12)
  assert.equal(sanitizePlannerTyping('12abc', birds), '12')
  assert.equal(parsePlannerNumber('1,250', birds).value, 1250)
  assert.equal(parsePlannerNumber('৮৫', birds).value, 85)
  assert.equal(sanitizePlannerTyping('৮৫', birds), '85')
  assert.equal(sanitizePlannerTyping('৳ 55 tk', price), '55')
})

test('decimal fields keep one point and their precision; whole-number fields drop the fraction', () => {
  assert.equal(sanitizePlannerTyping('1.5.5', fcr), '1.55')
  assert.equal(sanitizePlannerTyping('1.5555', fcr), '1.55')
  assert.equal(sanitizePlannerTyping('12.7', birds), '12')
  assert.equal(parsePlannerNumber('1.556', fcr).value, 1.56)
})

test('typing below the minimum waits (8 on the way to 85), in-range commits live', () => {
  assert.deepEqual(plannerTypingUpdate('8', birds), { text: '8', commit: null, hint: 'min' })
  assert.deepEqual(plannerTypingUpdate('85', birds), { text: '85', commit: 85, hint: null })
  assert.deepEqual(plannerTypingUpdate('', birds), { text: '', commit: null, hint: null })
  assert.deepEqual(plannerTypingUpdate('1.', fcr), { text: '1.', commit: 1, hint: null })
  const big = plannerTypingUpdate('250000', birds)
  assert.equal(big.text, '250000') // the box is not rewritten mid-typing
  assert.equal(big.commit, 100000)
  assert.equal(big.hint, 'max')
})

test('blur normalises: below min → min with a hint, partial decimals tidy up', () => {
  assert.deepEqual(plannerBlurUpdate('8', birds, 1000), { text: '10', value: 10, hint: 'min' })
  assert.deepEqual(plannerBlurUpdate('1.', fcr, 1.55), { text: '1', value: 1, hint: null })
  assert.deepEqual(plannerBlurUpdate('250000', birds, 1000), { text: '100000', value: 100000, hint: 'max' })
})

test('−/+ adjusters step exactly and clamp; presets only fill the value', () => {
  assert.equal(stepPlannerNumber(85, 1, birds), 95)
  assert.equal(stepPlannerNumber(15, -1, birds), 10)
  assert.equal(stepPlannerNumber(10, -1, birds), 10)
  assert.equal(stepPlannerNumber(100000, 1, birds), 100000)
  assert.equal(stepPlannerNumber(1.55, 1, fcr), 1.6)
  assert.equal(stepPlannerNumber(Number.NaN, 1, birds), 20)
  assert.equal(presetPlannerNumber(3000, birds), 3000)
  assert.equal(presetPlannerNumber(500000, birds), 100000)
})
