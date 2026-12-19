// Data Analysis & Visualization: pure chart maths shared by components/analytics/AnalyticsView.jsx.
// UI-free and unit-tested (tests/analyticsCharts.test.js). The Android app has the same rules in
// lib/core/analytics_charts.dart. Real records only: nothing here invents data, and every function
// returns an empty result (never NaN / Infinity) for empty or junk input.

export const DEFAULT_TOP_N = 8
export const MAX_BINS = 30
export const OTHER_KEY = '__other'
export const UNKNOWN_KEY = '__unknown'

const DAY_MS = 86400000

/** A finite number from a number or numeric string, else null ('' / null / '.' / junk → null). */
export function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null
  const n = typeof value === 'number' ? value : Number(String(value).trim().replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Only the finite numbers of a list. */
export function finiteValues(values) {
  const out = []
  for (const v of Array.isArray(values) ? values : []) {
    const n = toFiniteNumber(v)
    if (n !== null) out.push(n)
  }
  return out
}

/**
 * KPI summary of a numeric list: { count, total, average, min, max }. Empty → count 0, total 0 and
 * null average / min / max (shown as "—").
 */
export function summarizeValues(values) {
  const nums = finiteValues(values)
  if (nums.length === 0) return { count: 0, total: 0, average: null, min: null, max: null }
  let total = 0
  let min = nums[0]
  let max = nums[0]
  for (const n of nums) {
    total += n
    if (n < min) min = n
    if (n > max) max = n
  }
  const average = total / nums.length
  return { count: nums.length, total: Number.isFinite(total) ? total : 0, average: Number.isFinite(average) ? average : null, min, max }
}

function quantile(sorted, q) {
  if (sorted.length === 0) return 0
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/**
 * Adaptive histogram. Bin count by Freedman–Diaconis (2·IQR / ∛n), falling back to Sturges
 * (⌈log2 n⌉ + 1) when the IQR is 0, clamped to 1…maxBins and never more bins than values.
 * Whole-number data gets whole-number bins (no "1.67–2.33" for bird counts).
 * Returns { bins: [{ start, end, lo, hi, count }], count, min, max, width, integer }:
 * start ≤ v < end (the last bin includes max); lo / hi are the values to print.
 * 0 values → no bins; one value or all identical → one bin of positive width; counts sum to n.
 */
export function histogramBins(values, { maxBins = MAX_BINS } = {}) {
  const nums = finiteValues(values)
  const n = nums.length
  const cap = Math.max(1, Math.min(MAX_BINS, Math.floor(Number(maxBins)) || MAX_BINS))
  if (n === 0) return { bins: [], count: 0, min: null, max: null, width: 0, integer: false }

  let min = nums[0]
  let max = nums[0]
  let integer = true
  for (const v of nums) {
    if (v < min) min = v
    if (v > max) max = v
    if (integer && !Number.isInteger(v)) integer = false
  }

  if (min === max) {
    // One bin centred on the value, with a width that is positive at any magnitude.
    let width = integer ? 1 : Math.abs(min) * 0.1 || 1
    let start = integer ? min : min - width / 2
    if (!(start + width > start)) width = Math.abs(start) || 1
    if (!(start + width > start)) start = min
    const end = start + width
    return { bins: [{ start, end, lo: min, hi: min, count: n }], count: n, min, max, width: end - start, integer }
  }

  const range = max - min
  const sorted = [...nums].sort((a, b) => a - b)
  const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25)
  let k = 0
  if (iqr > 0) {
    const h = (2 * iqr) / Math.cbrt(n)
    if (h > 0 && Number.isFinite(h)) k = Math.ceil(range / h)
  }
  if (!(k >= 1) || !Number.isFinite(k)) k = Math.ceil(Math.log2(n) + 1)
  k = Math.max(1, Math.min(cap, k, n))

  let width
  let start = min
  if (integer) {
    // Whole-number bins: [start, start + width), printed as "lo–hi" with hi = start + width − 1.
    width = Math.max(1, Math.ceil((range + 1) / k))
    k = Math.max(1, Math.min(cap, Math.ceil((range + 1) / width)))
  } else {
    width = range / k
    if (!(width > 0) || !Number.isFinite(width) || !(start + width > start)) {
      width = range > 0 && Number.isFinite(range) ? range : 1
      k = 1
    }
  }

  const bins = []
  for (let i = 0; i < k; i += 1) {
    const s = start + i * width
    const e = i === k - 1 && !integer ? max : start + (i + 1) * width
    bins.push({ start: s, end: e > s ? e : s + width, lo: s, hi: integer ? s + width - 1 : (e > s ? e : s + width), count: 0 })
  }
  if (integer && bins.length) bins[bins.length - 1].hi = Math.max(bins[bins.length - 1].lo, Math.min(bins[bins.length - 1].hi, max))
  for (const v of nums) {
    let index = Math.floor((v - start) / width)
    if (!Number.isFinite(index) || index < 0) index = 0
    if (index > k - 1) index = k - 1
    bins[index].count += 1
  }
  return { bins, count: n, min, max, width, integer }
}

function dayStart(ms) {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** A timestamp (ms) from a Date, an ISO string, a 'YYYY-MM-DD' day or epoch ms; null when invalid. */
export function toTime(value) {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const text = String(value)
  const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T12:00:00` : text)
  return Number.isFinite(ms) ? ms : null
}

/**
 * Records over time: count per day, week or month (whichever keeps ≤ maxBuckets buckets), with
 * empty periods kept so gaps show. Returns { buckets: [{ start, end, count }], unit, count }.
 */
export function timeBuckets(values, { maxBuckets = MAX_BINS } = {}) {
  const times = []
  for (const v of Array.isArray(values) ? values : []) {
    const ms = toTime(v)
    if (ms !== null) times.push(ms)
  }
  const cap = Math.max(1, Math.min(MAX_BINS, Math.floor(Number(maxBuckets)) || MAX_BINS))
  if (times.length === 0) return { buckets: [], unit: 'day', count: 0 }
  let min = times[0]
  let max = times[0]
  for (const ms of times) {
    if (ms < min) min = ms
    if (ms > max) max = ms
  }
  const first = dayStart(min)
  const days = Math.floor((dayStart(max) - first) / DAY_MS) + 1
  const monthIndex = (ms) => {
    const d = new Date(ms)
    return d.getFullYear() * 12 + d.getMonth()
  }

  let unit = 'day'
  if (days > cap) unit = Math.ceil(days / 7) <= cap ? 'week' : 'month'
  let step = 1
  if (unit === 'month') {
    const months = monthIndex(max) - monthIndex(min) + 1
    step = Math.max(1, Math.ceil(months / cap))
  }

  const buckets = []
  if (unit === 'month') {
    const m0 = monthIndex(min)
    const total = Math.floor((monthIndex(max) - m0) / step) + 1
    for (let i = 0; i < total; i += 1) {
      const a = m0 + i * step
      const b = a + step
      buckets.push({ start: new Date(Math.floor(a / 12), a % 12, 1).getTime(), end: new Date(Math.floor(b / 12), b % 12, 1).getTime(), count: 0 })
    }
    for (const ms of times) {
      const i = Math.min(buckets.length - 1, Math.max(0, Math.floor((monthIndex(ms) - m0) / step)))
      buckets[i].count += 1
    }
  } else {
    const size = unit === 'week' ? 7 : 1
    const total = Math.max(1, Math.ceil(days / size))
    for (let i = 0; i < total; i += 1) {
      const start = new Date(first)
      start.setDate(start.getDate() + i * size)
      const end = new Date(first)
      end.setDate(end.getDate() + (i + 1) * size)
      buckets.push({ start: start.getTime(), end: end.getTime(), count: 0 })
    }
    for (const ms of times) {
      const i = Math.min(buckets.length - 1, Math.max(0, Math.floor(Math.round((dayStart(ms) - first) / DAY_MS) / size)))
      buckets[i].count += 1
    }
  }
  return { buckets, unit: step > 1 ? 'months' : unit, step, count: times.length }
}

/**
 * Group rows by category: [{ key, value, count }] largest first. agg 'count' (rows per category),
 * 'sum' or 'avg' of valueOf(row) (non-numbers are skipped; a category without numbers is dropped
 * from sum / avg). Blank categories are grouped under UNKNOWN_KEY.
 */
export function aggregateByCategory(records, { categoryOf, valueOf, agg = 'count' } = {}) {
  const groups = new Map()
  for (const row of Array.isArray(records) ? records : []) {
    const raw = categoryOf ? categoryOf(row) : undefined
    const key = raw === null || raw === undefined || String(raw).trim() === '' ? UNKNOWN_KEY : String(raw)
    const g = groups.get(key) || { key, count: 0, sum: 0, numeric: 0 }
    g.count += 1
    if (agg !== 'count') {
      const n = toFiniteNumber(valueOf ? valueOf(row) : undefined)
      if (n !== null) {
        g.sum += n
        g.numeric += 1
      }
    }
    groups.set(key, g)
  }
  const out = []
  for (const g of groups.values()) {
    if (agg === 'count') out.push({ key: g.key, value: g.count, count: g.count })
    else if (g.numeric > 0) {
      const value = agg === 'avg' ? g.sum / g.numeric : g.sum
      if (Number.isFinite(value)) out.push({ key: g.key, value, count: g.count })
    }
  }
  return out.sort((a, b) => b.value - a.value || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

/**
 * Keep the topN largest items and fold the rest into one OTHER_KEY item, so axes and legends stay
 * readable. A tail of a single item is shown as itself (no point calling one item "Other").
 * Items: [{ key, value, count? }]; the result is largest first with Other last.
 */
export function groupTopN(items, topN = DEFAULT_TOP_N) {
  const list = (Array.isArray(items) ? items : [])
    .filter((it) => it && Number.isFinite(it.value))
    .sort((a, b) => b.value - a.value)
  const keep = Math.max(1, Math.floor(Number(topN)) || DEFAULT_TOP_N)
  if (list.length <= keep + 1) return list
  const head = list.slice(0, keep)
  const tail = list.slice(keep)
  const value = tail.reduce((sum, it) => sum + it.value, 0)
  const count = tail.reduce((sum, it) => sum + (Number(it.count) || 0), 0)
  return [...head, { key: OTHER_KEY, value, count, groupedKeys: tail.map((it) => it.key) }]
}

/**
 * Pie / donut shares: only positive values, share 0…1 and a whole-number percent per slice whose
 * total is exactly 100 (largest remainder). total == 0 → { slices: [], total: 0 } (no NaN%).
 */
export function pieShares(items) {
  const slices = (Array.isArray(items) ? items : []).filter((it) => it && Number.isFinite(it.value) && it.value > 0)
  const total = slices.reduce((sum, it) => sum + it.value, 0)
  if (!(total > 0) || !Number.isFinite(total)) return { slices: [], total: 0 }
  const raw = slices.map((it) => (it.value / total) * 100)
  const percents = raw.map(Math.floor)
  let left = 100 - percents.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0])
  for (let j = 0; left > 0 && j < order.length; j += 1, left -= 1) percents[order[j][1]] += 1
  return { slices: slices.map((it, i) => ({ ...it, share: it.value / total, percent: percents[i] })), total }
}

/** Share of a part in a whole as a whole-number percent; 0 when the whole is 0 or invalid. */
export function safePercent(part, whole) {
  const p = toFiniteNumber(part)
  const w = toFiniteNumber(whole)
  if (p === null || w === null || w === 0) return 0
  const v = Math.round((p / w) * 100)
  return Number.isFinite(v) ? v : 0
}

/** Readable axis ticks: about `count` "nice" steps (1, 2, 2.5, 5 × 10^k) from 0 to ≥ max. */
export function niceTicks(max, count = 4) {
  const m = toFiniteNumber(max)
  if (m === null || m <= 0) return [0, 1]
  const raw = m / Math.max(1, count)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) || 10 * mag
  const ticks = []
  for (let v = 0; v < m + step / 2 && ticks.length < 12; v += step) ticks.push(Number(v.toPrecision(12)))
  if (ticks[ticks.length - 1] < m) ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(12)))
  return ticks
}
