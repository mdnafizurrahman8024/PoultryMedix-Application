/**
 * What the shed does in the weather typed in (or read from the live weather card): how stressed the
 * birds are, how many fans run, whether water runs on the pads, how far the curtains are open.
 * Mirrored by Flutter lib/features/farm/planner/shed_climate.dart.
 */
import { evaluateShedThermalStress } from './shedManager.js'
import { evenFans, ventilationAdvice } from './plannerMetrics.js'
import { isBrooding } from './shedBirds.js'
import { normalizeVentilationMode } from './shedVentilation.js'

const LEVEL = Object.freeze({ low: 'low', medium: 'medium', high: 'high' })

/** Returns { heat: cold|ok|low|medium|high, fansOn, padsOn, curtainPct, minC, maxC }. */
export function shedClimate({ species, ageDays, tempC, humidity, type, fans, ventMode }) {
  const stress = evaluateShedThermalStress({ species, ageDays, tempC, humidity })
  const heat = stress.coldWarning ? 'cold' : LEVEL[stress.severity] || 'ok'
  const advice = ventilationAdvice(type, tempC, fans)
  const chicks = isBrooding(ageDays)
  const ec = type === 'ec'
  const total = Math.max(0, Math.round(Number(fans) || 0))
  return {
    heat,
    // Chicks and cold weather only need the smallest air change.
    fansOn: ec ? (heat === 'cold' || (chicks && heat === 'ok') ? evenFans(Math.min(1, total), total) : advice.fansOn) : heat === 'cold' || chicks ? 0 : total,
    // Pads work only when the fans pull all the air through them, and never on chicks in the brooder.
    padsOn: ec && advice.padsOn && heat !== 'cold' && !chicks && normalizeVentilationMode(ventMode, type) === 'extraction',
    curtainPct: ec ? 100 : heat === 'cold' ? 15 : chicks && heat === 'ok' ? Math.min(50, advice.curtainPct) : advice.curtainPct,
    minC: stress.targets.minTempC,
    maxC: stress.targets.maxTempC,
  }
}
