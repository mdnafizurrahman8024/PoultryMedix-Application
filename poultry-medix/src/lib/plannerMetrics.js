/**
 * Farm Planner graphical meters (pure) — stocking density, heat comfort, ventilation / curtains,
 * equipment ratios and checklist compliance. Every ratio is guarded so 0 birds / 0 equipment /
 * 0 checklist items never yields NaN, NaN% or Infinity. Mirrored by Flutter planner_metrics.dart.
 */

const SQFT_PER_M2 = 10.7639

/** Target birds per unit (Cobb / Aviagen / DLS ratios used by calculateShedDesign). */
export const EQUIPMENT_TARGETS = Object.freeze({ feeder: 38, drinker: 70, brooder: 500 })

/** Adult / grower comfort band (°C) per farm type, from the shed manager targets (week 5+). */
export const COMFORT_BANDS = Object.freeze({
  Broiler: Object.freeze([18, 22]),
  Layer: Object.freeze([18, 22]),
  Sonali: Object.freeze([18, 22]),
  'Desi / Native': Object.freeze([18, 26]),
  Quail: Object.freeze([18, 26]),
  Duck: Object.freeze([18, 24]),
})

export const GAUGE_MIN_C = 0
export const GAUGE_MAX_C = 50

function num(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}

/** a / b, or null when b is 0 / missing / not finite. */
export function safeRatio(a, b) {
  const x = num(a)
  const y = num(b)
  if (x === null || y === null || y === 0) return null
  const r = x / y
  return Number.isFinite(r) ? r : null
}

/** Whole percent 0..100 (0 when total is 0). */
export function safePercent(part, total) {
  const r = safeRatio(part, total)
  return r === null ? 0 : clamp(Math.round(r * 100), 0, 100)
}

/** Birds per m² against the breed limit (from the sq ft / bird allowance). */
export function stockingDensity({ flock, areaSqFt, sqFtPerBird }) {
  const birds = Math.max(0, num(flock) ?? 0)
  const areaM2 = Math.max(0, num(areaSqFt) ?? 0) / SQFT_PER_M2
  const allowance = num(sqFtPerBird)
  const perM2 = safeRatio(birds, areaM2)
  const limitPerM2 = allowance && allowance > 0 ? SQFT_PER_M2 / allowance : null
  const load = perM2 !== null && limitPerM2 ? perM2 / limitPerM2 : 0
  const status = birds === 0 ? 'empty' : perM2 === null ? 'none' : load > 1.05 ? 'over' : load > 0.9 ? 'tight' : 'ok'
  return {
    perM2: perM2 === null ? null : Number(perM2.toFixed(1)),
    limitPerM2: limitPerM2 === null ? null : Number(limitPerM2.toFixed(1)),
    fill: clamp(load, 0, 1),
    load: Number(load.toFixed(2)),
    status,
  }
}

/** Birds per feeder / drinker / brooder guard. `count` 0 → status 'none' and how many are needed. */
export function equipmentRatio(birds, count, target) {
  const b = Math.max(0, Math.round(num(birds) ?? 0))
  const c = Math.max(0, Math.round(num(count) ?? 0))
  const t = num(target) && num(target) > 0 ? num(target) : 1
  const needed = Math.ceil(b / t)
  if (b === 0) return { perUnit: 0, fill: 0, load: 0, status: 'empty', needed: 0 }
  if (c === 0) return { perUnit: null, fill: 1, load: null, status: 'none', needed }
  const perUnit = b / c
  const load = perUnit / t
  return {
    perUnit: Math.round(perUnit),
    fill: clamp(load, 0, 1),
    load: Number(load.toFixed(2)),
    status: load > 1.25 ? 'over' : load > 1 ? 'tight' : 'ok',
    needed,
  }
}

/** Outside temperature against the farm type's comfort band. */
export function heatComfort(tempC, farmType) {
  const band = COMFORT_BANDS[farmType] || COMFORT_BANDS.Broiler
  const t = num(tempC)
  if (t === null) return { band: [...band], status: 'unknown', needle: null }
  const needle = clamp((t - GAUGE_MIN_C) / (GAUGE_MAX_C - GAUGE_MIN_C), 0, 1)
  let status = 'ok'
  if (t < band[0]) status = 'cold'
  else if (t > band[1] + 8) status = 'hot'
  else if (t > band[1]) status = 'warm'
  return { band: [...band], status, needle }
}

/**
 * Running fans are kept even across the wall: the outer ones rest in left-right pairs, so the air
 * is never pulled from one side of the shed only.
 */
export function evenFans(on, total) {
  const n = Math.max(0, Math.min(on, total))
  return n > 0 && (total - n) % 2 === 1 ? n + 1 : n
}

/** Curtain opening (open-sided) or fans / pads running (EC) for the outside temperature. */
export function ventilationAdvice(type, tempC, fans) {
  const t = num(tempC)
  const totalFans = Math.max(0, Math.round(num(fans) ?? 0))
  const level = t === null ? 0.5 : t < 18 ? 0.15 : t < 24 ? 0.5 : t < 30 ? 0.75 : 1
  if (type === 'ec') {
    const fansOn = totalFans === 0 ? 0 : evenFans(Math.min(totalFans, Math.max(1, Math.ceil(totalFans * level))), totalFans)
    return { type: 'ec', level, fansOn, totalFans, padsOn: t !== null && t >= 28, curtainPct: null }
  }
  return { type: 'open', level, fansOn: 0, totalFans, padsOn: false, curtainPct: Math.round(level * 100) }
}

/** Checklist compliance ring: percent done and the risk it implies. */
export function complianceScore(checked, total) {
  const t = Math.max(0, Math.round(num(total) ?? 0))
  const c = clamp(Math.round(num(checked) ?? 0), 0, t)
  const pct = safePercent(c, t)
  const risk = t === 0 ? 'unknown' : pct >= 80 ? 'low' : pct >= 50 ? 'moderate' : 'high'
  return { checked: c, total: t, pct, risk }
}

const STATUS_TONE = Object.freeze({
  ok: 'good', low: 'good', tight: 'warn', moderate: 'warn', warm: 'warn', cold: 'info', over: 'bad', none: 'bad', high: 'bad', hot: 'bad',
})

/** Colour family for a meter status: good | warn | bad | info | muted. */
export function statusTone(status) {
  return STATUS_TONE[status] || 'muted'
}
