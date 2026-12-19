// Data Analysis & Visualization: chart maths (src/lib/analyticsCharts.js) never produces NaN,
// Infinity, zero-width bins or unreadable label counts, whatever the real records look like.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  MAX_BINS,
  OTHER_KEY,
  UNKNOWN_KEY,
  aggregateByCategory,
  finiteValues,
  groupTopN,
  histogramBins,
  niceTicks,
  pieShares,
  safePercent,
  summarizeValues,
  timeBuckets,
  toFiniteNumber,
} from '../src/lib/analyticsCharts.js'

function assertSaneHistogram(values, label) {
  const h = histogramBins(values)
  const n = finiteValues(values).length
  assert.equal(h.count, n, `${label}: count`)
  assert.equal(h.bins.reduce((sum, b) => sum + b.count, 0), n, `${label}: counts sum to n`)
  assert.ok(h.bins.length <= MAX_BINS, `${label}: at most ${MAX_BINS} bins`)
  for (const b of h.bins) {
    for (const v of [b.start, b.end, b.lo, b.hi, b.count]) assert.ok(Number.isFinite(v), `${label}: finite ${v}`)
    assert.ok(b.end > b.start, `${label}: positive bin width`)
    assert.ok(b.hi >= b.lo, `${label}: hi >= lo`)
  }
  if (n > 0) {
    assert.ok(h.bins[0].start <= h.min, `${label}: first bin covers min`)
    assert.ok(h.bins[h.bins.length - 1].end >= h.max, `${label}: last bin covers max`)
  }
  return h
}

test('histogram: 0 rows → no bins, no NaN', () => {
  const h = assertSaneHistogram([], 'empty')
  assert.deepEqual(h.bins, [])
  assert.equal(h.min, null)
  assertSaneHistogram([null, '', '.', 'abc', NaN, Infinity, -Infinity, undefined], 'junk only')
})

test('histogram: 1 row and identical values → one bin of positive width', () => {
  const one = assertSaneHistogram([85], 'one')
  assert.equal(one.bins.length, 1)
  assert.equal(one.bins[0].lo, 85)
  assert.equal(one.bins[0].count, 1)
  const same = assertSaneHistogram(Array(40).fill(500), 'identical ints')
  assert.equal(same.bins.length, 1)
  assert.equal(same.bins[0].count, 40)
  assertSaneHistogram([2.5, 2.5, 2.5], 'identical decimals')
  assertSaneHistogram([0, 0, 0], 'identical zeros')
  assertSaneHistogram([-3.2, -3.2], 'identical negatives')
  assertSaneHistogram([1e300, 1e300], 'identical huge')
})

test('histogram: small datasets (1–5 values) never have more bins than values', () => {
  for (const values of [[1, 2], [1, 2, 3], [10, 10, 11, 50], [3, 7, 7, 8, 120]]) {
    const h = assertSaneHistogram(values, `small ${values}`)
    assert.ok(h.bins.length <= values.length)
  }
})

test('histogram: whole numbers get whole-number bins', () => {
  const h = assertSaneHistogram([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 30], 'ints')
  assert.equal(h.integer, true)
  for (const b of h.bins) {
    assert.ok(Number.isInteger(b.lo) && Number.isInteger(b.hi))
  }
  assert.equal(h.bins[h.bins.length - 1].hi <= 30 || h.bins[h.bins.length - 1].lo <= 30, true)
})

test('histogram: negatives and decimals', () => {
  const h = assertSaneHistogram([-12.5, -3.25, 0, 0.1, 4.75, 9.9, -0.5, 3.3], 'neg+dec')
  assert.equal(h.integer, false)
  assert.equal(h.min, -12.5)
  assert.equal(h.max, 9.9)
})

test('histogram: 5,000 values stay within the bin cap and sum to n', () => {
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const big = Array.from({ length: 5000 }, () => Math.round(rand() * 20000) / 10 - 500)
  const h = assertSaneHistogram(big, '5000')
  assert.ok(h.bins.length >= 5)
  const ints = Array.from({ length: 5000 }, (_, i) => i % 97)
  assertSaneHistogram(ints, '5000 ints')
  // A heavy outlier must not create zero-width bins.
  assertSaneHistogram([...Array(4999).fill(1), 1e9], 'outlier')
})

test('numbers: exact typed values stay exact; junk is null', () => {
  assert.equal(toFiniteNumber('85'), 85)
  assert.equal(toFiniteNumber(' 85 '), 85)
  assert.equal(toFiniteNumber('1,200'), 1200)
  for (const junk of ['', '.', '-', 'abc', null, undefined, NaN, Infinity, true]) assert.equal(toFiniteNumber(junk), null, String(junk))
})

test('KPI summary: empty input has no NaN', () => {
  assert.deepEqual(summarizeValues([]), { count: 0, total: 0, average: null, min: null, max: null })
  assert.deepEqual(summarizeValues(['x', null]), { count: 0, total: 0, average: null, min: null, max: null })
  const s = summarizeValues([500, '1500', null, 250])
  assert.equal(s.count, 3)
  assert.equal(s.total, 2250)
  assert.equal(s.average, 750)
  assert.equal(s.min, 250)
  assert.equal(s.max, 1500)
})

test('pie shares: total 0 → no slices, no NaN%; percentages sum to 100', () => {
  assert.deepEqual(pieShares([]), { slices: [], total: 0 })
  assert.deepEqual(pieShares([{ key: 'a', value: 0 }, { key: 'b', value: 0 }]), { slices: [], total: 0 })
  assert.deepEqual(pieShares([{ key: 'a', value: NaN }, { key: 'b', value: -4 }]), { slices: [], total: 0 })
  const { slices, total } = pieShares([{ key: 'a', value: 1 }, { key: 'b', value: 1 }, { key: 'c', value: 1 }])
  assert.equal(total, 3)
  assert.equal(slices.reduce((s, x) => s + x.percent, 0), 100)
  for (const x of slices) assert.ok(Number.isFinite(x.share) && Number.isFinite(x.percent))
  const single = pieShares([{ key: 'only', value: 42 }])
  assert.equal(single.slices[0].percent, 100)
  assert.equal(safePercent(5, 0), 0)
  assert.equal(safePercent('x', 10), 0)
  assert.equal(safePercent(1, 3), 33)
})

test('top N + Other: long tails are grouped, short tails stay as they are', () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, value: 20 - i, count: 1 }))
  const grouped = groupTopN(items, 8)
  assert.equal(grouped.length, 9)
  assert.equal(grouped[8].key, OTHER_KEY)
  assert.equal(grouped[8].value, items.slice(8).reduce((s, x) => s + x.value, 0))
  assert.equal(grouped[8].count, 12)
  assert.equal(grouped.reduce((s, x) => s + x.value, 0), items.reduce((s, x) => s + x.value, 0))
  assert.equal(groupTopN(items.slice(0, 9), 8).length, 9, 'a single tail item is shown as itself')
  assert.ok(!groupTopN(items.slice(0, 9), 8).some((x) => x.key === OTHER_KEY))
  assert.deepEqual(groupTopN([], 8), [])
})

test('category aggregation: count, sum, avg; blanks grouped as unknown', () => {
  const rows = [
    { species: 'Broiler', birds: 500 },
    { species: 'Broiler', birds: '300' },
    { species: 'Layer', birds: 1000 },
    { species: '', birds: 50 },
    { species: 'Duck', birds: null },
  ]
  const count = aggregateByCategory(rows, { categoryOf: (r) => r.species })
  assert.deepEqual(count.map((x) => [x.key, x.value]), [['Broiler', 2], ['Duck', 1], ['Layer', 1], [UNKNOWN_KEY, 1]])
  const sum = aggregateByCategory(rows, { categoryOf: (r) => r.species, valueOf: (r) => r.birds, agg: 'sum' })
  assert.deepEqual(sum.map((x) => [x.key, x.value]), [['Layer', 1000], ['Broiler', 800], [UNKNOWN_KEY, 50]], 'a category without numbers is dropped')
  const avg = aggregateByCategory(rows, { categoryOf: (r) => r.species, valueOf: (r) => r.birds, agg: 'avg' })
  assert.equal(avg.find((x) => x.key === 'Broiler').value, 400)
  assert.deepEqual(aggregateByCategory([], { categoryOf: (r) => r }), [])
})

test('time buckets: empty, one day, long ranges stay ≤ cap and sum to n', () => {
  assert.deepEqual(timeBuckets([]).buckets, [])
  const one = timeBuckets(['2026-12-01T10:00:00Z'])
  assert.equal(one.buckets.length, 1)
  assert.equal(one.buckets[0].count, 1)
  const days = Array.from({ length: 400 }, (_, i) => new Date(2025, 0, 1 + i * 2).toISOString())
  const tb = timeBuckets([...days, 'not a date', null])
  assert.ok(tb.buckets.length <= MAX_BINS)
  assert.equal(tb.buckets.reduce((s, b) => s + b.count, 0), 400)
  for (const b of tb.buckets) assert.ok(b.end > b.start)
  const weeks = timeBuckets(Array.from({ length: 60 }, (_, i) => new Date(2026, 0, 1 + i * 2).toISOString()))
  assert.equal(weeks.unit, 'week')
  assert.equal(weeks.buckets.reduce((s, b) => s + b.count, 0), 60)
})

test('nice ticks are finite and cover the max', () => {
  for (const max of [0, -5, NaN, 1, 7, 13, 999, 4321]) {
    const ticks = niceTicks(max)
    assert.ok(ticks.every(Number.isFinite))
    assert.ok(ticks[ticks.length - 1] >= (Number.isFinite(max) && max > 0 ? max : 1))
  }
})
