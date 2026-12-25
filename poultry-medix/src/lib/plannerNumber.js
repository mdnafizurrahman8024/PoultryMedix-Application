/**
 * Farm Planner exact number typing (pure, no React) — mirrored by the Flutter
 * lib/features/farm/planner/planner_number.dart so both apps parse, clamp and normalise the same way.
 *
 * Rules: the box accepts exact values (80, 85, 123 — never snapped to 50/100 steps). While the user
 * types, only junk characters are removed and in-range values are committed live; the box text is
 * normalised only on blur / submit or when a −/+ / preset button is pressed.
 */

/** Per-field limits. `step` is the −/+ fine adjuster; caps keep the planner maths and 3D view safe. */
export const PLANNER_FIELDS = Object.freeze({
  flockSize: Object.freeze({ min: 10, max: 100000, decimals: 0, step: 10 }),
  fcr: Object.freeze({ min: 0.8, max: 8, decimals: 2, step: 0.05 }),
  targetWeightKg: Object.freeze({ min: 0.05, max: 10, decimals: 2, step: 0.05 }),
  survivalPct: Object.freeze({ min: 50, max: 100, decimals: 1, step: 1 }),
  docPriceBdt: Object.freeze({ min: 0, max: 1000, decimals: 2, step: 1 }),
  feedBagPriceBdt: Object.freeze({ min: 0, max: 20000, decimals: 2, step: 10 }),
  miscPerBirdBdt: Object.freeze({ min: 0, max: 2000, decimals: 2, step: 1 }),
  marketSaleBdtPerKg: Object.freeze({ min: 0, max: 5000, decimals: 2, step: 1 }),
  feeders: Object.freeze({ min: 0, max: 5000, decimals: 0, step: 1 }),
  drinkers: Object.freeze({ min: 0, max: 5000, decimals: 0, step: 1 }),
  ownPondDecimal: Object.freeze({ min: 0, max: 5000, decimals: 1, step: 5 }),
  outsideTempC: Object.freeze({ min: 0, max: 55, decimals: 1, step: 1 }),
})

const BN_DIGITS = '০১২৩৪৫৬৭৮৯'
const SCIENTIFIC = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i
const MAX_INT_DIGITS = 9

function specOf(spec) {
  const s = spec || {}
  const min = Number.isFinite(s.min) ? s.min : 0
  const max = Number.isFinite(s.max) && s.max >= min ? s.max : Math.max(min, 1e9)
  const decimals = Number.isInteger(s.decimals) && s.decimals > 0 ? Math.min(6, s.decimals) : 0
  const step = Number.isFinite(s.step) && s.step > 0 ? s.step : 1
  return { min, max, decimals, step }
}

/** Bangla digits (০–৯) → ASCII so a Bangla keyboard works too. */
export function toAsciiDigits(raw) {
  return String(raw ?? '').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
}

export function roundTo(value, decimals) {
  const f = 10 ** decimals
  return Math.round(value * f) / f
}

/** The text shown for a committed value: exact, no trailing zeros, no exponent ("85", "1.55"). */
export function formatPlannerNumber(value, spec) {
  const { decimals } = specOf(spec)
  const n = Number(value)
  if (!Number.isFinite(n)) return ''
  return String(roundTo(n, decimals))
}

/**
 * Parse anything typed or pasted. Returns `{ value, clamped }`:
 * value is null for "nothing usable yet" ("", ".", "-", "abc"); clamped is 'min' | 'max' | null.
 * "85" → 85; "12abc" → 12; "1e9" → max; "-5" → min; "1,250" → 1250; "৮৫" → 85.
 */
export function parsePlannerNumber(raw, spec) {
  const { min, max, decimals } = specOf(spec)
  const s = toAsciiDigits(raw).trim().replace(/[,\s_]/g, '')
  if (!s || /^[+\-.]+$/.test(s)) return { value: null, clamped: null }
  let n
  if (SCIENTIFIC.test(s)) {
    n = Number(s)
  } else {
    const m = s.match(/[+-]?(\d+\.?\d*|\.\d+)/)
    if (!m) return { value: null, clamped: null }
    n = Number(m[0])
  }
  if (Number.isNaN(n)) return { value: null, clamped: null }
  if (!Number.isFinite(n)) return n > 0 ? { value: max, clamped: 'max' } : { value: min, clamped: 'min' }
  n = roundTo(n, decimals)
  if (Object.is(n, -0)) n = 0
  if (n < min) return { value: min, clamped: 'min' }
  if (n > max) return { value: max, clamped: 'max' }
  return { value: n, clamped: null }
}

/**
 * What may stay in the box while typing: digits plus one decimal point (decimal fields only).
 * Junk is dropped; a pasted scientific number or a negative is resolved to the clamped value.
 */
export function sanitizePlannerTyping(raw, spec) {
  const sp = specOf(spec)
  const ascii = toAsciiDigits(raw).replace(/[,\s_]/g, '')
  if (/^-\s*[\d.]/.test(ascii.trim())) return formatPlannerNumber(sp.min, sp)
  if (/\de/i.test(ascii) && SCIENTIFIC.test(ascii.trim())) {
    const p = parsePlannerNumber(ascii, sp)
    return p.value === null ? '' : formatPlannerNumber(p.value, sp)
  }
  let out = ''
  let seenDot = false
  let intDigits = 0
  let fracDigits = 0
  for (const ch of ascii) {
    if (ch >= '0' && ch <= '9') {
      if (seenDot) {
        if (fracDigits >= sp.decimals) continue
        fracDigits += 1
      } else {
        if (intDigits >= MAX_INT_DIGITS) continue
        intDigits += 1
      }
      out += ch
    } else if (ch === '.') {
      if (sp.decimals === 0) break // "12.7" in a whole-number box → "12"
      if (seenDot) continue
      seenDot = true
      out += ch
    }
  }
  return out
}

/**
 * One keystroke / paste. `text` is what the box should now show (only junk removed, so the cursor
 * is never yanked); `commit` is the value to apply live (null = wait, e.g. "8" on the way to "85"
 * when the minimum is 10); `hint` explains a clamp.
 */
export function plannerTypingUpdate(raw, spec) {
  const text = sanitizePlannerTyping(raw, spec)
  const p = parsePlannerNumber(text, spec)
  if (p.value === null) return { text, commit: null, hint: null }
  if (p.clamped === 'min') return { text, commit: null, hint: 'min' }
  return { text, commit: p.value, hint: p.clamped }
}

/** Blur / submit: normalise the box. Empty or unusable text restores the current value. */
export function plannerBlurUpdate(raw, spec, current) {
  const sp = specOf(spec)
  const p = parsePlannerNumber(raw, sp)
  if (p.value === null) {
    const cur = Number(current)
    const safe = Number.isFinite(cur) ? Math.min(sp.max, Math.max(sp.min, roundTo(cur, sp.decimals))) : sp.min
    return { text: formatPlannerNumber(safe, sp), value: safe, hint: null }
  }
  return { text: formatPlannerNumber(p.value, sp), value: p.value, hint: p.clamped }
}

/** −/+ fine adjuster: exact step from the current value, clamped and rounded (1.55 + 0.05 = 1.6). */
export function stepPlannerNumber(current, direction, spec) {
  const sp = specOf(spec)
  const cur = Number(current)
  const base = Number.isFinite(cur) ? cur : sp.min
  const next = roundTo(base + (direction < 0 ? -sp.step : sp.step), sp.decimals)
  return Math.min(sp.max, Math.max(sp.min, next))
}

/** Presets only fill the box (clamped like any typed value). */
export function presetPlannerNumber(preset, spec) {
  const p = parsePlannerNumber(String(preset), spec)
  return p.value === null ? specOf(spec).min : p.value
}
