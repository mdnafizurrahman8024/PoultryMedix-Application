// Farm Planner meters (src/lib/plannerMetrics.js); mirrored by Flutter test/planner_metrics_test.dart.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  complianceScore,
  equipmentRatio,
  heatComfort,
  safePercent,
  safeRatio,
  stockingDensity,
  ventilationAdvice,
} from '../src/lib/plannerMetrics.js'
import { BIOSECURITY_CHECKLIST, BIOSECURITY_FLOW, SHED_CHECKLIST } from '../src/lib/plannerGuides.js'

test('ratios and percents never produce NaN or Infinity', () => {
  assert.equal(safeRatio(10, 0), null)
  assert.equal(safeRatio(0, 0), null)
  assert.equal(safeRatio('x', 2), null)
  assert.equal(safeRatio(10, 4), 2.5)
  assert.equal(safePercent(3, 0), 0)
  assert.equal(safePercent(5, 4), 100)
  assert.equal(safePercent(1, 3), 33)
})

test('stocking density: 0 area / 0 birds are safe; crowding is flagged', () => {
  assert.equal(stockingDensity({ flock: 1000, areaSqFt: 0, sqFtPerBird: 1.25 }).status, 'none')
  assert.equal(stockingDensity({ flock: 0, areaSqFt: 1250, sqFtPerBird: 1.25 }).status, 'empty')
  const ok = stockingDensity({ flock: 1000, areaSqFt: 1250, sqFtPerBird: 1.25 })
  assert.equal(ok.status, 'tight') // exactly at the allowance
  assert.equal(ok.perM2, 8.6)
  const over = stockingDensity({ flock: 2000, areaSqFt: 1250, sqFtPerBird: 1.25 })
  assert.equal(over.status, 'over')
  assert.equal(over.fill, 1)
  assert.ok(Number.isFinite(stockingDensity({ flock: 5, areaSqFt: 100, sqFtPerBird: 0 }).fill))
})

test('equipment ratios: 0 feeders → "none" + how many are needed, never NaN', () => {
  assert.deepEqual(equipmentRatio(1000, 0, 38), { perUnit: null, fill: 1, load: null, status: 'none', needed: 27 })
  assert.equal(equipmentRatio(0, 0, 38).status, 'empty')
  assert.equal(equipmentRatio(1000, 27, 38).status, 'ok')
  assert.equal(equipmentRatio(1000, 22, 38).status, 'tight')
  assert.equal(equipmentRatio(1000, 10, 38).status, 'over')
  assert.equal(equipmentRatio(85, 3, 38).perUnit, 28)
  assert.equal(equipmentRatio(85, 3, 0).status, 'over') // a bad target falls back to 1 per unit
})

test('heat comfort gauge and ventilation advice', () => {
  assert.equal(heatComfort(20, 'Broiler').status, 'ok')
  assert.equal(heatComfort(12, 'Broiler').status, 'cold')
  assert.equal(heatComfort(26, 'Broiler').status, 'warm')
  assert.equal(heatComfort(36, 'Broiler').status, 'hot')
  assert.equal(heatComfort(25, 'Desi / Native').status, 'ok')
  assert.equal(heatComfort(null, 'Broiler').status, 'unknown')
  assert.equal(heatComfort(99, 'Unknown').needle, 1)
  assert.equal(ventilationAdvice('open', 34, 0).curtainPct, 100)
  assert.equal(ventilationAdvice('open', 10, 2).curtainPct, 15)
  const ec = ventilationAdvice('ec', 31, 4)
  assert.equal(ec.fansOn, 4)
  assert.equal(ec.padsOn, true)
  assert.equal(ventilationAdvice('ec', 15, 4).fansOn, 2, 'fans run in left-right pairs')
  assert.equal(ventilationAdvice('ec', 21, 2).fansOn, 2)
  assert.equal(ventilationAdvice('ec', 21, 4).fansOn, 2)
  assert.equal(ventilationAdvice('ec', 15, 3).fansOn, 1)
  assert.equal(ventilationAdvice('ec', 31, 0).fansOn, 0)
})

test('compliance ring guards an empty checklist', () => {
  assert.deepEqual(complianceScore(0, 0), { checked: 0, total: 0, pct: 0, risk: 'unknown' })
  assert.equal(complianceScore(8, 10).risk, 'low')
  assert.equal(complianceScore(5, 10).risk, 'moderate')
  assert.equal(complianceScore(2, 10).risk, 'high')
  assert.equal(complianceScore(15, 10).pct, 100)
})

test('guide content: every flow item exists in the checklist and ids are unique', () => {
  const ids = new Set(BIOSECURITY_CHECKLIST.map((c) => c.id))
  assert.equal(ids.size, BIOSECURITY_CHECKLIST.length)
  for (const step of BIOSECURITY_FLOW) for (const id of step.items) assert.ok(ids.has(id), id)
  for (const item of [...BIOSECURITY_CHECKLIST, ...SHED_CHECKLIST]) assert.ok(item.titleEn && item.titleBn)
})
