/**
 * Rearing systems of the Farm Planner: closed shed, semi-intensive (night house + yard) and ducks
 * with a pond. Pure numbers, no React; mirrored by Flutter lib/features/farm/planner/rearing_system.dart.
 *
 * Sources (space per bird, square feet unless noted):
 *  - Night house of chickens: FAO, Small-scale poultry production (Y5169E) table 4.1: layers 3.6,
 *    dual purpose 2.7, meat birds 2.1–2.7.
 *  - Littered yard 0.4–0.7 m² per bird; grass run 10–15 m² per hen in at least two runs used in turn:
 *    FAO, Semi-intensive systems (S1250E).
 *  - Ducks: 3 in the night house, 10–15 in the run, water channel 50 cm wide and 15–20 cm deep:
 *    Central Avian Research Institute notes on celkau.in.
 *  - Ducks on a pond: 4 in the house, 70–80 ducks per bigha of water (start with 25–30), water at least
 *    1.5 m deep in summer: FAO, Manual on polyculture, Bangladesh (AC375E). Dry run 0.5–1.0 m² per
 *    duck: FAO AC361E.
 *  - Quail fly off, so their yard needs a net on top. Its 1 sq ft per bird comes from hobby guides only.
 */

export const REARING_SYSTEMS = Object.freeze(['closed', 'semi', 'pond'])
export const DECIMAL_SQFT = 435.6
export const BIGHA_DECIMAL = 33

/** Night house, sq ft per bird. */
const HOUSE_SEMI = Object.freeze({ Broiler: 2.7, Layer: 3.6, Sonali: 2.7, 'Desi / Native': 2.7, Duck: 3, Quail: 0.26 })
const HOUSE_POND = 4

const range = (min, max, used) => Object.freeze({ min, max, used })
const YARD_CHICKEN = range(4.3, 7.5, 6)
const YARD_DUCK = range(10, 15, 12.5)
const YARD_QUAIL = range(1, 1, 1)
const YARD_POND = range(5.4, 10.8, 8)
/** Grass run, sq ft per hen: 10–15 m². */
export const GRASS_RUN = range(108, 161, 108)

export const CHANNEL = Object.freeze({ widthFt: 1.6, depthInMin: 6, depthInMax: 8 })
export const POND = Object.freeze({ perBighaMin: 70, perBighaMax: 80, startMin: 25, startMax: 30, minDepthFt: 5 })

/** Ducks per decimal of water at most (80 per bigha). */
const DUCKS_PER_DECIMAL = POND.perBighaMax / BIGHA_DECIMAL

/** The systems that make sense for a kind of bird: only ducks go on a pond. */
export function systemsFor(farmType) {
  return farmType === 'Duck' ? ['closed', 'semi', 'pond'] : ['closed', 'semi']
}

export function normalizeSystem(system, farmType) {
  return systemsFor(farmType).includes(system) ? system : system === 'pond' ? 'semi' : 'closed'
}

/** Night house space for a system, or null in a closed shed (the usual shed table applies). */
export function houseSpace(system, farmType) {
  const s = normalizeSystem(system, farmType)
  if (s === 'closed') return null
  return s === 'pond' ? HOUSE_POND : HOUSE_SEMI[farmType] ?? HOUSE_SEMI.Broiler
}

const round1 = (v) => Math.round(v * 10) / 10

/**
 * Yard, channel, pond and land for a flock. `lengthFt` / `widthFt` = the night house; the yard is as
 * long as the house and lies on its south side. Returns null for a closed shed.
 */
export function outdoorPlan({ system, farmType, flock, lengthFt, widthFt, ownPondDecimal = 0 }) {
  const s = normalizeSystem(system, farmType)
  const birds = Math.max(0, Math.round(Number(flock)) || 0)
  if (s === 'closed' || !(birds > 0) || !(lengthFt > 0) || !(widthFt > 0)) return null
  const duck = farmType === 'Duck'
  const quail = farmType === 'Quail'
  const perBird = s === 'pond' ? YARD_POND : duck ? YARD_DUCK : quail ? YARD_QUAIL : YARD_CHICKEN
  const yardDepthFt = Math.max(8, Math.ceil((birds * perBird.used) / lengthFt))
  const yardSqFt = yardDepthFt * lengthFt
  const pondDecimal = s === 'pond' ? Math.max(1, Math.ceil(birds / DUCKS_PER_DECIMAL)) : 0
  const own = s === 'pond' ? Math.max(0, Number(ownPondDecimal) || 0) : 0
  const houseSqFt = lengthFt * widthFt
  const shownPond = own > 0 ? own : pondDecimal
  return {
    system: s,
    perBird,
    houseSqFt,
    yardSqFt,
    yardDepthFt,
    yardLengthFt: lengthFt,
    channelFt: s === 'semi' && duck ? lengthFt : 0,
    netTop: quail,
    pondDecimal, // needed for this flock
    pondShownDecimal: shownPond, // the farmer's own pond when it is given
    ownPondDecimal: own,
    ownPondDucks: own > 0 ? Math.floor(own * DUCKS_PER_DECIMAL) : 0,
    ownPondEnough: own > 0 ? Math.floor(own * DUCKS_PER_DECIMAL) >= birds : null,
    grass: s === 'semi' && !duck && !quail ? { minDecimal: Math.ceil((birds * GRASS_RUN.min) / DECIMAL_SQFT), maxDecimal: Math.ceil((birds * GRASS_RUN.max) / DECIMAL_SQFT) } : null,
    landDecimal: round1((houseSqFt + yardSqFt) / DECIMAL_SQFT + shownPond),
  }
}

/**
 * The part of the pond that is drawn (ft): a pond for a big flock is far bigger than the house, so the
 * picture stops after a while. share = drawn part of the real pond, 0..1.
 */
export function pondDrawing(plan) {
  if (!plan || !(plan.pondShownDecimal > 0)) return { lengthFt: 0, depthFt: 0, share: 0 }
  const real = plan.pondShownDecimal * DECIMAL_SQFT
  const side = Math.sqrt(real)
  const base = Math.max(plan.yardLengthFt, 50)
  const lengthFt = Math.min(Math.max(side, Math.min(base, real / 14)), base * 1.25)
  const depthFt = Math.min(real / lengthFt, Math.max(40, base * 0.75))
  return { lengthFt, depthFt, share: Math.min(1, (lengthFt * depthFt) / real) }
}
