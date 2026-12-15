// Dose & Withdrawal Calculator maths (same rules as the Android dose_withdrawal.dart).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  calculateDose,
  defaultTreatmentDays,
  formatAmountRange,
  isoDay,
  parseLabelDose,
  searchMedicines,
  withdrawalFor,
} from '../src/lib/doseWithdrawal.js'

const kb = JSON.parse(fs.readFileSync(new URL('../src/data/knowledgeBaseSnapshot.json', import.meta.url), 'utf8'))
const am = (slug) => kb.antimicrobials.find((a) => a.slug === slug)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`)

test('label dose in drinking water: amount per litre range and label days', () => {
  const d = parseLabelDose('1 gm / 3–5 L drinking water for 3–5 days')
  assert.equal(d.kind, 'water')
  assert.equal(d.unit, 'gm')
  close(d.perUnitMin, 1 / 5)
  close(d.perUnitMax, 1 / 3)
  assert.equal(d.days, 5)

  const e = parseLabelDose('2–5 gm / L drinking water')
  close(e.perUnitMin, 2)
  close(e.perUnitMax, 5)
  assert.equal(e.days, null)

  const t = parseLabelDose('1 ml / 1 L D.W (2 Days)')
  assert.equal(t.unit, 'ml')
  close(t.perUnitMin, 1)
  assert.equal(t.days, 2)

  const g = parseLabelDose('1 gm or ml / 1–2 L D.W')
  assert.equal(g.kind, 'water')
  close(g.perUnitMin, 0.5)
  close(g.perUnitMax, 1)
})

test('per-kg, feed and unknown labels', () => {
  const bw = parseLabelDose('0.05–0.1 ml / kg Body Weight')
  assert.equal(bw.kind, 'bodyWeight')
  close(bw.perUnitMin, 0.05)
  close(bw.perUnitMax, 0.1)
  assert.equal(parseLabelDose('Feed: 100–200 gm / ton feed').kind, 'feed')
  assert.equal(parseLabelDose(null).kind, 'unknown')
  assert.equal(parseLabelDose('').usable, false)
  assert.equal(defaultTreatmentDays(parseLabelDose('1 gm / 2 L D.W')), 5)
  assert.equal(defaultTreatmentDays(parseLabelDose('1 gm / 2–4 L drinking water for 3 days')), 3)
})

test('withdrawal per tissue from the knowledge base', () => {
  assert.deepEqual(withdrawalFor(am('amoxicillin'), 'meat'), { status: 'days', days: 10, blocksUse: false })
  assert.equal(withdrawalFor(am('amoxicillin'), 'egg').blocksUse, true)
  assert.deepEqual(withdrawalFor(am('tylosin'), 'egg'), { status: 'zero', days: 0, blocksUse: false })
  assert.equal(withdrawalFor(am('enrofloxacin'), 'egg').status, 'prohibited')
  assert.equal(withdrawalFor(am('florfenicol'), 'meat').status, 'unknown')
})

test('water mode: flock water, daily amount, last day and safe-sale date', () => {
  const label = parseLabelDose(am('amoxicillin').standard_dose)
  const r = calculateDose({ antimicrobial: am('amoxicillin'), label, birds: 1000, avgWeightKg: 1.2, start: '2026-12-01', days: 5, production: 'meat' })
  close(r.waterLitres, 250)
  close(r.amountMin, 50)
  close(r.amountMax, 250 / 3)
  assert.equal(r.unit, 'gm')
  assert.equal(isoDay(r.lastDay), '2026-12-05')
  // Meat: 10 days after the last dose → safe from the day after: 5 + 10 + 1 = 16 Dec.
  assert.equal(isoDay(r.meatClear), '2026-12-16')
  assert.equal(isoDay(r.safeFrom), '2026-12-16')
  assert.equal(r.eggClear, null, 'not for layers')
  assert.equal(calculateDose({ antimicrobial: am('amoxicillin'), label, birds: 10, start: '2026-12-01', days: 5, production: 'both' }).safeFrom, null)
})

test('mg/kg mode and both-production uses the later date', () => {
  const r = calculateDose({ antimicrobial: am('ampicillin'), label: parseLabelDose(am('ampicillin').standard_dose), birds: 500, avgWeightKg: 2, start: '2026-12-10', days: 3, production: 'both', mgPerKg: 10 })
  close(r.amountMin, 10000)
  assert.equal(r.unit, 'mg')
  assert.equal(isoDay(r.lastDay), '2026-12-12')
  assert.equal(isoDay(r.meatClear), '2026-12-19') // 6 days
  assert.equal(isoDay(r.eggClear), '2026-12-16') // 0–3 → 3 days
  assert.equal(isoDay(r.safeFrom), '2026-12-19')
  assert.equal(formatAmountRange(10000, 10000), '10000')
  assert.equal(formatAmountRange(50, 250 / 3), '50–83.33')
})

test('DGDA banned: no dose, no sale date', () => {
  const r = calculateDose({ antimicrobial: am('colistin'), label: parseLabelDose(am('colistin').standard_dose), birds: 1000, avgWeightKg: 1, start: '2026-12-01', days: 5, production: 'meat' })
  assert.equal(r.banned, true)
  assert.equal(r.amountMin, 0)
  assert.equal(r.amountMax, 0)
  assert.equal(r.safeFrom, null)
})

test('search finds generics and trade names', () => {
  assert.ok(searchMedicines(kb, 'amoxi').some((m) => m.kind === 'antimicrobial' && m.antimicrobial.slug === 'amoxicillin'))
  const trade = searchMedicines(kb, 'moxacil')
  assert.ok(trade.length > 0 && trade[0].antimicrobial?.slug === 'amoxicillin')
  assert.equal(searchMedicines(kb, 'a').length, 0)
})
