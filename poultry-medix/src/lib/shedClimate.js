/**
 * What the shed does in the weather outside (the live weather of the farm, or numbers the farmer
 * types in): how stressed the birds are, how many fans run and why, whether water runs on the pads,
 * how far the curtains are open. Mirrored by Flutter lib/features/farm/planner/shed_climate.dart.
 *
 * The stages follow Aviagen, Essential Ventilation Management (2019) and the tunnel / transitional
 * ventilation posters (2025): minimum ventilation on a timer at or below the comfort temperature and
 * for chicks; 40-50% of the tunnel fans in between and for birds too young for tunnel wind; tunnel
 * ventilation from about 3 °C above it; pads only with all fans on and outside humidity under 75%.
 * The three-quarter step between half and all fans is this planner's own rule of thumb.
 */
import { evaluateShedThermalStress } from './shedManager.js'
import { evenFans } from './plannerMetrics.js'
import { isBrooding } from './shedBirds.js'
import { normalizeVentilationMode } from './shedVentilation.js'

const LEVEL = Object.freeze({ low: 'low', medium: 'medium', high: 'high' })
/** Tunnel ventilation starts this far above the comfort band. */
export const TUNNEL_DELTA_C = 3
/** Outside humidity from which wet pads no longer cool enough. */
export const PAD_MAX_RH = 75
/** Below this the fans alone are enough (planner's rule, no published limit found). */
export const PAD_MIN_C = 28

const FAN_SHARE = Object.freeze({ cold: 0, chicks: 0, chicksHot: 0.5, unknown: 0.5, comfort: 0.5, humid: 0.75, warm: 0.75, hot: 1 })
const CURTAIN = Object.freeze({ cold: 15, chicks: 50, chicksHot: 75, unknown: 50, comfort: 50, humid: 75, warm: 75, hot: 100 })
const CEILING_ON = Object.freeze(['humid', 'warm', 'hot'])

/** Why the shed is ventilated this way: cold | chicks | chicksHot | comfort | humid | warm | hot | unknown. */
function ventilationReason({ heat, tempC, maxC, chicks }) {
  if (tempC === null) return 'unknown'
  if (heat === 'cold') return 'cold'
  const over = tempC - maxC
  if (chicks) return over > 0 || heat !== 'ok' ? 'chicksHot' : 'chicks'
  if (over >= TUNNEL_DELTA_C || heat === 'medium' || heat === 'high') return 'hot'
  if (over > 0) return 'warm'
  return heat === 'low' ? 'humid' : 'comfort'
}

/**
 * Returns { heat: cold|ok|low|medium|high, reason, fansOn, totalFans, fanState: none|off|timer|part|full,
 * paired, padsOn, padReason: null|on|cold|chicks|mode|humid|wait, curtainPct, minC, maxC, fullFromC }.
 */
export function shedClimate({ species, ageDays, tempC, humidity, type, fans, ventMode }) {
  const stress = evaluateShedThermalStress({ species, ageDays, tempC, humidity })
  const heat = stress.coldWarning ? 'cold' : LEVEL[stress.severity] || 'ok'
  const chicks = isBrooding(ageDays)
  const ec = type === 'ec'
  const totalFans = Math.max(0, Math.round(Number(fans) || 0))
  const { minTempC: minC, maxTempC: maxC } = stress.targets
  const t = stress.hasWeather ? Number(tempC) : null
  const reason = ventilationReason({ heat, tempC: t, maxC, chicks })
  const wanted = Math.min(totalFans, Math.max(1, Math.ceil(totalFans * FAN_SHARE[reason])))
  const fansOn = ec ? evenFans(wanted, totalFans) : CEILING_ON.includes(reason) ? totalFans : 0
  // On a timer: the smallest air change, or half the air in a small shed whose only pair must run together.
  const timer = FAN_SHARE[reason] === 0 || (ec && FAN_SHARE[reason] === 0.5 && fansOn === totalFans)
  let padReason = null
  if (ec) {
    if (totalFans === 0 || normalizeVentilationMode(ventMode, type) !== 'extraction') padReason = 'mode'
    else if (reason === 'cold') padReason = 'cold'
    else if (chicks) padReason = 'chicks'
    else if (reason !== 'hot' || t < PAD_MIN_C) padReason = 'wait'
    else padReason = Number(humidity) >= PAD_MAX_RH ? 'humid' : 'on'
  }
  return {
    heat,
    reason,
    fansOn,
    totalFans,
    fanState: totalFans === 0 ? 'none' : fansOn === 0 ? 'off' : timer ? 'timer' : fansOn < totalFans ? 'part' : 'full',
    // More fans than the stage asks for, only to keep the wind even across the shed.
    paired: ec && fansOn > wanted,
    padsOn: padReason === 'on',
    padReason,
    curtainPct: ec ? 100 : CURTAIN[reason],
    minC,
    maxC,
    fullFromC: maxC + TUNNEL_DELTA_C,
  }
}

/** Where the planner's temperature comes from: the farmer's own number, live, last saved, or an example. */
export const EXAMPLE_WEATHER = Object.freeze({ tempC: 30, humidity: 70 })
export function plannerWeather(manual, live) {
  if (manual) return { ...manual, source: 'manual', at: null }
  if (live && Number.isFinite(live.temperature) && Number.isFinite(live.humidity)) {
    return { tempC: live.temperature, humidity: live.humidity, source: live.saved ? 'saved' : 'live', at: Number.isFinite(live.at) ? live.at : null }
  }
  return { ...EXAMPLE_WEATHER, source: 'example', at: null }
}

const LAST_WEATHER_KEY = 'poultrymedix_last_weather'
/** Kept on this device only, so the planner still knows the last real weather when the internet is off. */
export function saveLastWeather({ temperature, humidity, at }) {
  try {
    window.localStorage.setItem(LAST_WEATHER_KEY, JSON.stringify({ temperature, humidity, at }))
  } catch {
    /* private window or full storage: the planner just has no saved weather */
  }
}
export function readLastWeather() {
  try {
    const w = JSON.parse(window.localStorage.getItem(LAST_WEATHER_KEY) || 'null')
    return Number.isFinite(w?.temperature) && Number.isFinite(w?.humidity) ? { temperature: w.temperature, humidity: w.humidity, at: w.at, saved: true } : null
  } catch {
    return null
  }
}
