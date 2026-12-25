/**
 * Pigeon house of the Farm Planner: hobby, family or commercial, as boxes on posts (khop), a walk-in
 * loft with a flypen, or cages. Pure numbers, no React; mirrored by Flutter
 * lib/features/farm/planner/pigeon_house.dart.
 *
 * Sources:
 *  - Boxes: 1 × 1 × 1 ft for a pair and one spare box for each pair, door 4 × 4 in, porch 5–6 in, 5–6 ft
 *    above the ground, rain cover, door shut at night, feed 20–30 / 35–50 / 50–60 g a day for small /
 *    medium / large birds, clean water 3 times a day, first egg at 5–6 months: SSC Vocational text as
 *    published by Satt Academy (sattacademy.com).
 *  - Loft: 4 sq ft of floor for a pair at least and two nests: Virginia Tech Extension 2902-1092.
 *    25 pairs in a pen 8 ft wide, 6 ft at the eaves and 8–9 ft at the ridge, flypen 15–30 ft long with
 *    1 in mesh, double nest 30 × 14 × 14 in, floor 12–24 in above ground, at most 400 pairs in a house:
 *    USDA Farmers' Bulletin 684 (1920, still the most detailed one found). 27 cu ft for a pair, grit
 *    6 lb a year, bath once or twice a week: poultry.extension.org.
 *  - Squabs: 5–12 pairs a year in an intensive farm of Chattogram (James Cook University 80640); 18–24
 *    birds a year, sold at 20–35 days, 200–300 g: Gouripur survey (BJAS 9923).
 *  - Families keep 4.9 pairs on average: OJAFR 12(4), 2022. Hobby keepers of Dhaka use iron cages on
 *    the roof, with one apart for sick birds: The Business Standard, 2021.
 *  - No source gives a cage size for a pair or a number of tiers. The cage here is one that a study used
 *    (0.55 × 0.50 × 0.45 m, PMC10404787); tiers, aisles and the smallest room are our own (`OWN`).
 *  - No official pigeon vaccine schedule of Bangladesh was found, so none is given here.
 */
export const PIGEON_USES = Object.freeze(['hobby', 'family', 'farm'])
export const PIGEON_HOUSES = Object.freeze(['khop', 'loft', 'cage'])
/** What each use starts with. */
export const USE_START = Object.freeze({
  hobby: Object.freeze({ pairs: 6, house: 'cage' }),
  family: Object.freeze({ pairs: 5, house: 'khop' }),
  farm: Object.freeze({ pairs: 50, house: 'loft' }),
})
export const PIGEON_SIZES = Object.freeze(['small', 'medium', 'large'])
/** Feed of one grown bird, grams a day. */
export const FEED_G = Object.freeze({ small: Object.freeze([20, 30]), medium: Object.freeze([35, 50]), large: Object.freeze([50, 60]) })
export const PAIRS_FIELD = Object.freeze({ min: 1, max: 1000, decimals: 0, step: 1 })
export const SQUABS_YEAR = Object.freeze([10, 24])
export const GRIT_KG_YEAR = 2.7

export const DRAWN_UNITS = 3
export const DRAWN_ROOMS = 3
/** Most rows of cages in one room. */
export const CAGE_ROWS = 4

const KHOP = Object.freeze({ cell: 1, door: 1 / 3, porch: 0.45, stand: 5.5 })
const LOFT = Object.freeze({ perRoom: 25, floor: 4, width: 8, wall: 6, nestW: 1.25, nestD: 1.17, nestH: 1.17, nestTiers: 4, penMin: 15, penMax: 30, houseMax: 400 })
const CAGE = Object.freeze({ w: 1.8, d: 1.64, h: 1.48, leg: 1.5 })
const OWN = Object.freeze({ boxesPerUnit: 24, minRoom: 6, cageTiers: 3, cageCols: 14, aisle: 3, cageWall: 8, khopMany: 20 })

const whole = (v, lo, hi, d) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, n)) : d
}

/** Saved choice → a safe one. */
export function readPigeon(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const use = PIGEON_USES.includes(r.use) ? r.use : 'family'
  return {
    use,
    pairs: whole(r.pairs, PAIRS_FIELD.min, PAIRS_FIELD.max, USE_START[use].pairs),
    house: PIGEON_HOUSES.includes(r.house) ? r.house : USE_START[use].house,
    size: PIGEON_SIZES.includes(r.size) ? r.size : 'medium',
  }
}

/** The house for this many pairs; all lengths in feet. */
export function pigeonPlan(choice) {
  const { use, pairs, house, size } = readPigeon(choice)
  const base = { use, pairs, house, size, birds: pairs * 2 }
  if (house === 'khop') {
    const need = pairs * 2
    const units = Math.ceil(need / OWN.boxesPerUnit)
    const per = Math.ceil(need / units)
    const tiers = per <= 2 ? 1 : per <= 6 ? 2 : per <= 12 ? 3 : 4
    const cols = Math.ceil(per / tiers)
    return { ...base, cols, tiers, units, boxes: cols * tiers * units, cellW: KHOP.cell, cellD: KHOP.cell, cellH: KHOP.cell, door: KHOP.door, porch: KHOP.porch, standFt: KHOP.stand, landSqFt: 0 }
  }
  if (house === 'loft') {
    const rooms = Math.ceil(pairs / LOFT.perRoom)
    const perRoom = Math.ceil(pairs / rooms)
    const nestCols = Math.ceil((perRoom * 2) / LOFT.nestTiers)
    const roomL = Math.max(OWN.minRoom, Math.ceil((perRoom * LOFT.floor) / LOFT.width), Math.ceil(nestCols * LOFT.nestW))
    const penFt = Math.round(LOFT.penMin + ((LOFT.penMax - LOFT.penMin) * perRoom) / LOFT.perRoom / 2)
    return {
      ...base, rooms, perRoom, roomL, roomW: LOFT.width, wallFt: LOFT.wall, penFt,
      nestCols, nestTiers: LOFT.nestTiers, nests: pairs * 2, cellW: LOFT.nestW, cellD: LOFT.nestD, cellH: LOFT.nestH,
      floorPerPair: (roomL * LOFT.width) / perRoom, landSqFt: rooms * roomL * (LOFT.width + penFt),
    }
  }
  // One cage for a pair and at least one empty for a sick or a new bird.
  const need = pairs + 1
  const tiers = OWN.cageTiers
  const rooms = Math.ceil(need / (tiers * OWN.cageCols * CAGE_ROWS))
  const perRoom = Math.ceil(need / rooms)
  const rows = Math.ceil(perRoom / (tiers * OWN.cageCols))
  const cols = Math.ceil(perRoom / (tiers * rows))
  const cages = cols * tiers * rows * rooms
  const roomL = Math.ceil(cols * CAGE.w + 2 * OWN.aisle)
  const roomW = Math.ceil(rows * CAGE.d + (rows + 1) * OWN.aisle)
  return { ...base, cols, tiers, rows, rooms, cages, spare: cages - pairs, cellW: CAGE.w, cellD: CAGE.d, cellH: CAGE.h, legFt: CAGE.leg, aisleFt: OWN.aisle, wallFt: OWN.cageWall, roomL, roomW, landSqFt: rooms * roomL * roomW }
}

/** How many stands or rooms there are and how many the drawing and the 3D picture show. */
export function pigeonParts(plan) {
  if (plan.house === 'khop') return { all: plan.units, flat: 1, solid: Math.min(DRAWN_UNITS, plan.units) }
  if (plan.house === 'loft') return { all: plan.rooms, flat: Math.min(DRAWN_ROOMS, plan.rooms), solid: Math.min(DRAWN_ROOMS, plan.rooms) }
  return { all: plan.rooms, flat: 1, solid: 1 }
}

/** Feed, grit and squabs of the flock: [least, most]. */
export function pigeonNeeds({ pairs, size }) {
  const [lo, hi] = FEED_G[size]
  const r1 = (v) => Math.round(v * 10) / 10
  return {
    feedKgDay: [Math.round(pairs * 2 * lo) / 1000, Math.round(pairs * 2 * hi) / 1000],
    feedKgMonth: [r1((pairs * 2 * lo * 30) / 1000), r1((pairs * 2 * hi * 30) / 1000)],
    gritKgYear: r1(pairs * GRIT_KG_YEAR),
    squabsYear: SQUABS_YEAR.map((n) => n * pairs),
  }
}

/** Sentences that hold for this plan (pgNote_<id>), the one about the choice itself first. */
export function pigeonNotes(plan) {
  const out = []
  if (plan.house === 'khop' && plan.pairs > OWN.khopMany) out.push('khopMany')
  if (plan.house === 'loft' && plan.pairs > LOFT.houseMax) out.push('loftMany')
  if (plan.house === 'cage') out.push('cageSize')
  return out
}

/** Rules under the plan (pgRule_<id>). */
export const pigeonRules = (plan) => [
  ...{ khop: ['door', 'guard'], loft: ['dry', 'pen'], cage: ['tray', 'move'] }[plan.house],
  'sun', 'water', 'bath', 'new', 'chickens', 'vaccine',
]

/**
 * Drawing with measures, in feet with y down: boxes from the front, a loft or a cage room from above.
 * { w, h, shapes }: rect { x, y, w, h, fill, stroke?, dash? } | poly { pts, fill } | dim { a, b, side, value }
 * (side = which way the text lies: up | down | left | right) | tag { x, y, key, value }.
 */
export function pigeonDrawing(p) {
  const shapes = []
  const rect = (x, y, w, h, fill, extra = {}) => shapes.push({ k: 'rect', x, y, w, h, fill, ...extra })
  const dim = (a, b, side, value) => shapes.push({ k: 'dim', a, b, side, value })
  const tag = (x, y, key, value = null) => shapes.push({ k: 'tag', x, y, key, value })
  if (p.house === 'khop') {
    // One stand from the front; the others are the same.
    const w = p.cols * p.cellW
    const top = 0.9
    const foot = top + p.tiers * p.cellH
    const h = foot + p.standFt
    rect(-1.5, h, w + 3, 0.18, 'yardEarth')
    for (const x of [0.12, w - 0.12]) {
      rect(x - 0.1, foot, 0.2, p.standFt, 'trunk')
      shapes.push({ k: 'poly', pts: [[x - 0.1, foot + 0.9], [x + 0.1, foot + 0.9], [x + 0.4, foot + 1.4], [x - 0.4, foot + 1.4]], fill: 'tin' })
    }
    shapes.push({ k: 'poly', pts: [[-0.55, 0.25], [w + 0.55, 0.25], [w + 0.55, top - 0.2], [-0.55, top - 0.2]], fill: 'tin' })
    rect(0, top - 0.2, w, 0.2, 'trunk')
    for (let t = 0; t < p.tiers; t += 1) {
      for (let c = 0; c < p.cols; c += 1) {
        const x = c * p.cellW
        const y = top + t * p.cellH
        rect(x, y, p.cellW, p.cellH, (c + t) % 2 ? 'ramp' : 'guard', { stroke: 'door' })
        rect(x + (p.cellW - p.door) / 2, y + p.cellH - 0.15 - p.door, p.door, p.door, 'popHole')
        rect(x + 0.06, y + p.cellH - 0.12, p.cellW - 0.12, 0.1, 'fencePost')
      }
    }
    dim([0, 0], [w, 0], 'up', w)
    dim([w, top], [w, foot], 'right', p.tiers * p.cellH)
    dim([w, foot], [w, h], 'right', p.standFt)
    dim([0, foot - p.cellH], [0, foot], 'left', p.cellH)
    return { w, h: h + 0.18, shapes }
  }
  if (p.house === 'loft') {
    const rooms = Math.min(DRAWN_ROOMS, p.rooms)
    const w = rooms * p.roomL
    rect(0, p.roomW, w, p.penFt, 'yardStraw', { stroke: 'fencePost', dash: true })
    for (let r = 0; r < rooms; r += 1) {
      const x = r * p.roomL
      rect(x, 0, p.roomL, p.roomW, 'litter', { stroke: 'door' })
      const n = (p.roomL - p.nestCols * p.cellW) / 2
      for (let c = 0; c < p.nestCols; c += 1) rect(x + n + c * p.cellW, 0, p.cellW, p.cellD, 'guard', { stroke: 'door' })
      for (const y of [0.38, 0.62]) rect(x + 0.1, p.roomW * y - 0.07, p.roomL - 0.2, 0.14, 'trunk')
      rect(x + p.roomL / 2 - 0.8, p.roomW - 0.18, 1.6, 0.36, 'popHole')
      if (r > 0) rect(x - 0.05, p.roomW, 0.1, p.penFt, 'fencePost')
    }
    tag(p.roomL / 2, p.roomW * 0.27, 'pgNests')
    tag(p.roomL / 2, p.roomW * 0.5, 'pgPerch')
    tag(w / 2, p.roomW + p.penFt / 2, 'pgPen')
    dim([0, 0], [p.roomL, 0], 'up', p.roomL)
    dim([w, 0], [w, p.roomW], 'right', p.roomW)
    dim([w, p.roomW], [w, p.roomW + p.penFt], 'right', p.penFt)
    return { w, h: p.roomW + p.penFt, shapes }
  }
  rect(0, 0, p.roomL, p.roomW, 'plinth', { stroke: 'brick' })
  const x0 = (p.roomL - p.cols * p.cellW) / 2
  const gap = (p.roomW - p.rows * p.cellD) / (p.rows + 1)
  for (let r = 0; r < p.rows; r += 1) {
    const y = gap + r * (p.cellD + gap)
    for (let c = 0; c < p.cols; c += 1) rect(x0 + c * p.cellW, y, p.cellW, p.cellD, 'panel', { stroke: 'fanHub' })
  }
  tag(p.roomL / 2, gap + p.cellD / 2, 'pgTiers', p.tiers)
  tag(p.roomL / 2, p.roomW - gap / 2, 'pgAisle')
  dim([0, 0], [p.roomL, 0], 'up', p.roomL)
  dim([p.roomL, 0], [p.roomL, p.roomW], 'right', p.roomW)
  dim([x0, gap + p.cellD], [x0, p.roomW - (p.rows - 1) * (p.cellD + gap)], 'left', gap)
  return { w: p.roomL, h: p.roomW, shapes }
}
