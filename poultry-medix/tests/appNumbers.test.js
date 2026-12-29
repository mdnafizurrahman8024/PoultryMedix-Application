import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dhakaMonth, monthsBetween, readAppNumbers } from '../src/lib/appNumbers.js'

const reply = JSON.parse(`{"ok": true, "first": "2026-10", "totals": {"users": 12, "consults": 4, "rx_written": 3, "rx_checked": 5}, "parts": {"users": [{"key": "farmer", "count": 9}, {"key": "reg_vet", "count": 3}]}, "months": {"users": [{"key": "2026-10", "count": 7}, {"key": "2026-12", "count": 5}], "consults": [{"key": "2026-12", "count": 4}]}, "disease": [{"disease_slug": "coccidiosis", "district": "Bogura", "cases": 3}, {"disease_slug": "newcastle", "district": "Bogura", "cases": 4}, {"disease_slug": "newcastle", "district": "Dhaka", "cases": 5}]}`)
const NOW = Date.parse('2026-12-29T12:00:00Z')

test('the app in numbers: every mode, every month and the largest disease first', () => {
  const app = readAppNumbers(reply, NOW)
  assert.deepEqual([app.ready, app.users, app.consults, app.prescriptions, app.reports], [true, 12, 4, 8, 12])
  assert.deepEqual(app.byMode.map((x) => x.count), [9, 0, 0, 3])
  assert.deepEqual(app.usersByMonth, [{ key: '2026-10', count: 7 }, { key: '2026-11', count: 0 }, { key: '2026-12', count: 5 }])
  assert.deepEqual(app.byDisease, [{ key: 'newcastle', count: 9 }, { key: 'coccidiosis', count: 3 }])
  assert.deepEqual(app.months, ['2026-12', '2026-11', '2026-10'])
})

test('a missing or refused answer shows nothing', () => {
  for (const bad of [null, {}, { ok: false, code: 'invalid' }, 'x']) assert.equal(readAppNumbers(bad, NOW).ready, false)
  assert.equal(dhakaMonth(Date.parse('2026-12-31T18:30:00Z')), '2027-01')
  assert.equal(monthsBetween('2020-01', '2026-12').length, 12)
  assert.deepEqual(monthsBetween(undefined, '2026-12'), [])
})
