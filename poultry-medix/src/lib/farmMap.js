/**
 * Whole-farm map of the Farm Planner: sheds, pond, store, gate, well, pit … on the farmer's own land,
 * the distances between them and what is wrong with them. Pure numbers, no React; mirrored by Flutter
 * lib/features/farm/planner/farm_map.dart.
 *
 * Feet everywhere. (0, 0) is the north-west corner of the land, x runs east and y runs south, so the
 * map has north at the top. An item is { id, type, x, y, rot, dec? }; its size follows from the shed
 * design (see sizeOf), so a bigger flock makes the sheds on the map bigger too.
 *
 * Sources of the distances:
 *  - Sheds of the same age 18 m apart; young birds 45–100 m from grown ones; an open shed runs
 *    east–west: Tamil Nadu Agricultural University (agritech.tnau.ac.in, Housing for poultry).
 *  - Burial pit 100 ft from a well or open water: University of Georgia Extension, Bulletin 1244.
 *  - Litter heap 100 ft from the shed: University of Georgia, Poultry Extension (peqh.uga.edu).
 *  - Pit 50 ft from homes at least, 200 ft if there is room: Texas A&M AgriLife Extension.
 *  - No source gives a pit-to-shed distance: the figure for the litter heap is used (`own`).
 *  - Wind from the south in summer and from the north in winter: Banglapedia, Climate.
 *
 * A mixed farm (lib/mixedFarm.js) has one shed per flock: `sizes.groups[id]` holds the design behind the
 * shed with `g: id`. Flocks of another age keep the 45 m of the first source; no source gives a distance
 * between kinds of birds, or from a duck pond to other birds, so the same figure is used there (`own`).
 */
import { DECIMAL_SQFT } from './rearingSystem.js'

export const FARM_TYPES_ON_MAP = Object.freeze(['shed', 'chick', 'pond', 'store', 'change', 'gate', 'well', 'pit', 'litter', 'home'])
/** How many of each fit on one map. */
export const MAP_MAX = Object.freeze({ shed: 6, chick: 1, pond: 2, store: 1, change: 1, gate: 1, well: 1, pit: 1, litter: 1, home: 1 })
/** Places the farmer cannot move: "arrange for me" leaves them where they are. */
export const FIXED_TYPES = Object.freeze(['gate', 'well', 'pond', 'home'])
export const LAND_MIN = 40
export const LAND_MAX = 3000

export const MAP_RULES = Object.freeze([
  { id: 'shedShed', a: ['shed'], b: ['shed'], need: 59, house: true },
  { id: 'chickShed', a: ['chick'], b: ['shed'], need: 148 },
  { id: 'pitWater', a: ['pit'], b: ['well', 'pond'], need: 100 },
  { id: 'pitShed', a: ['pit'], b: ['shed', 'chick'], need: 100, own: true },
  { id: 'litterShed', a: ['litter'], b: ['shed', 'chick'], need: 100 },
  { id: 'pitHome', a: ['pit'], b: ['home'], need: 50 },
])

/** Extra distances on a farm with several flocks. */
export const MIXED_RULES = Object.freeze([
  { id: 'mixedShed', need: 148, own: true },
  { id: 'mixedPond', need: 148, own: true },
])
/** Flocks of one kind hatched within a week of each other count as one age. */
export const SAME_AGE_DAYS = 7

/** What must not lie upwind of what. */
const WIND_PAIRS = Object.freeze([
  { from: 'pit', to: ['shed', 'chick'] },
  { from: 'litter', to: ['shed', 'chick'] },
  { from: 'shed', to: ['chick'] },
])

const SMALL = Object.freeze({ store: [16, 12], change: [12, 10], well: [5, 5], pit: [6, 4], litter: [16, 12], home: [32, 24] })
const GATE = Object.freeze([14, 3])

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)

/**
 * Sizes on the map for one shed design. `plan` = outdoorPlan() or null for a closed shed.
 * pondDecimal = water one shed of ducks needs (0 = no pond in this system).
 */
export function mapSizes({ lengthFt, widthFt, ec = false, plan = null }) {
  return {
    lengthFt: Math.round(num(lengthFt, 50)),
    widthFt: Math.round(num(widthFt, 20)),
    yardFt: plan ? Math.round(plan.yardDepthFt) : 0,
    pondDecimal: plan ? plan.pondShownDecimal : 0,
    ownPond: Boolean(plan && plan.ownPondDecimal > 0), // the farmer's one pond, however many sheds there are
    ec: Boolean(ec),
  }
}

/** The design behind one shed: a mixed farm has one per flock. */
export const shedSizes = (item, sizes) => sizes.groups?.[item.g] ?? sizes

/** Width (east–west) and height (north–south) of an item in feet. `sheds` = number of sheds on the map. */
export function sizeOf(item, sizes, sheds = 1) {
  let w
  let h
  const own = shedSizes(item, sizes)
  if (item.type === 'shed') [w, h] = [own.lengthFt, own.widthFt + own.yardFt]
  else if (item.type === 'chick') [w, h] = [Math.round(clamp(sizes.lengthFt / 3, 14, 60)), Math.min(20, sizes.widthFt)]
  else if (item.type === 'pond') {
    const sqFt = pondDecimalOf(item, sizes, sheds) * DECIMAL_SQFT
    w = Math.round(Math.sqrt(sqFt * 1.3))
    h = Math.round(sqFt / w)
  } else if (item.type === 'gate') [w, h] = GATE
  else [w, h] = SMALL[item.type] ?? [10, 10]
  return item.rot ? { w: h, h: w } : { w, h }
}

/** Size of a pond in decimals: the farmer's own figure, else what the ducks of all sheds need. */
export function pondDecimalOf(item, sizes, sheds = 1) {
  if (num(item.dec) > 0) return num(item.dec)
  return sizes.pondDecimal > 0 ? Math.round(sizes.pondDecimal * (sizes.groups || sizes.ownPond ? 1 : Math.max(1, sheds)) * 10) / 10 : 10
}

const shedCount = (items) => items.filter((it) => it.type === 'shed').length

/** Rectangle of an item { x, y, w, h }. */
export function rectOf(item, sizes, sheds = 1) {
  const s = sizeOf(item, sizes, sheds)
  return { x: item.x, y: item.y, w: s.w, h: s.h }
}

/** The house of a shed without its yard; the yard lies south of it, or east when the shed is turned. */
export function houseRect(item, sizes) {
  const { lengthFt, widthFt } = shedSizes(item, sizes)
  return item.rot
    ? { x: item.x, y: item.y, w: widthFt, h: lengthFt }
    : { x: item.x, y: item.y, w: lengthFt, h: widthFt }
}

/** Shortest distance between two rectangles, with the two points it runs between. */
export function gapBetween(a, b) {
  const near = (a0, a1, b0, b1) => {
    if (a1 < b0) return [a1, b0]
    if (b1 < a0) return [a0, b1]
    const mid = (Math.max(a0, b0) + Math.min(a1, b1)) / 2
    return [mid, mid]
  }
  const [ax, bx] = near(a.x, a.x + a.w, b.x, b.x + b.w)
  const [ay, by] = near(a.y, a.y + a.h, b.y, b.y + b.h)
  return { ft: Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)), ax, ay, bx, by }
}

const overlaps = (a, b, room = 0) => a.x < b.x + b.w + room && b.x < a.x + a.w + room && a.y < b.y + b.h + room && b.y < a.y + a.h + room

/** Keep an item on the land; a gate goes to the nearest edge. */
export function settle(item, land, sizes, sheds = 1) {
  if (item.type === 'gate') {
    const s = sizeOf(item, sizes)
    const cx = item.x + s.w / 2
    const cy = item.y + s.h / 2
    const d = [land.w - cy, cy, cx, land.l - cx] // south, north, west, east
    const side = d.indexOf(Math.min(...d))
    const rot = side > 1
    const [w, h] = rot ? [GATE[1], GATE[0]] : GATE
    return {
      ...item,
      rot,
      x: side === 2 ? 0 : side === 3 ? land.l - w : Math.round(clamp(cx - w / 2, 0, Math.max(0, land.l - w))),
      y: side === 1 ? 0 : side === 0 ? land.w - h : Math.round(clamp(cy - h / 2, 0, Math.max(0, land.w - h))),
    }
  }
  const s = sizeOf(item, sizes, sheds)
  return { ...item, x: Math.round(clamp(item.x, 0, Math.max(0, land.l - s.w))), y: Math.round(clamp(item.y, 0, Math.max(0, land.w - s.h))) }
}

export const settleAll = (items, land, sizes) => items.map((it) => settle(it, land, sizes, shedCount(items)))

/** The same things on land of another size; a gate stays on the side it was on. */
export function resizeLand(map, land, sizes) {
  const sheds = shedCount(map.items)
  const items = map.items.map((it) => {
    if (it.type !== 'gate') return settle(it, land, sizes, sheds)
    const s = sizeOf(it, sizes)
    const south = !it.rot && it.y > 0
    const east = it.rot && it.x > 0
    return {
      ...it,
      x: east ? land.l - s.w : Math.round(clamp(it.x, 0, Math.max(0, land.l - s.w))),
      y: south ? land.w - s.h : Math.round(clamp(it.y, 0, Math.max(0, land.w - s.h))),
    }
  })
  return { land, items }
}

/** The rule between two flocks of a mixed farm, or between the ducks' pond and other birds. */
function mixedRule(p, q, sizes) {
  const a = sizes.groups?.[p.g]
  const b = sizes.groups?.[q.g]
  if (a && b) {
    const alike = a.bird === b.bird && Math.abs(a.age - b.age) <= SAME_AGE_DAYS
    return alike ? null : { rule: MIXED_RULES[0], a: p, b: q }
  }
  if (!(sizes.groups && sizes.pondDecimal > 0)) return null
  if (p.type === 'pond' && b && !(b.pondDecimal > 0)) return { rule: MIXED_RULES[1], a: p, b: q }
  if (q.type === 'pond' && a && !(a.pondDecimal > 0)) return { rule: MIXED_RULES[1], a: q, b: p }
  return null
}

function ruleFor(p, q, sizes) {
  const mixed = mixedRule(p, q, sizes)
  if (mixed) return mixed
  for (const r of MAP_RULES) {
    if (r.a.includes(p.type) && r.b.includes(q.type)) return { rule: r, a: p, b: q }
    if (r.a.includes(q.type) && r.b.includes(p.type)) return { rule: r, a: q, b: p }
  }
  return null
}

/** Measured distance of a pair that has a rule: { rule, a, b, need, gap, ok } or null. */
export function measure(p, q, sizes, sheds = 1) {
  const found = ruleFor(p, q, sizes)
  if (!found) return null
  const { rule, a, b } = found
  const box = (it) => (rule.house ? houseRect(it, sizes) : rectOf(it, sizes, sheds))
  const gap = gapBetween(box(a), box(b))
  return { rule: rule.id, a: a.id, b: b.id, need: rule.need, own: Boolean(rule.own), gap, ok: gap.ft + 0.5 >= rule.need }
}

/** 'summer' / 'winter' when the wind blows from `p` straight over `q`; null otherwise. */
export function windOver(p, q, sizes, sheds = 1) {
  if (!WIND_PAIRS.some((w) => w.from === p.type && w.to.includes(q.type))) return null
  const a = rectOf(p, sizes, sheds)
  const b = rectOf(q, sizes, sheds)
  if (!(a.x < b.x + b.w && b.x < a.x + a.w)) return null
  if (a.y >= b.y + b.h) return 'summer'
  if (a.y + a.h <= b.y) return 'winter'
  return null
}

/**
 * Everything wrong with the map, worst first. level 'fix' = too close, on top of each other or off the
 * land; 'look' = wind or direction of a shed.
 */
export function mapIssues(items, land, sizes) {
  const sheds = shedCount(items)
  const fix = []
  const look = []
  const boxes = items.map((it) => rectOf(it, sizes, sheds))
  const tooBig = boxes.map((b) => b.w > land.l || b.h > land.w)
  items.forEach((p, i) => {
    if (tooBig[i]) fix.push({ kind: 'out', level: 'fix', a: p.id, b: null })
    if (p.type === 'shed' && p.rot && !shedSizes(p, sizes).ec) look.push({ kind: 'axis', level: 'look', a: p.id, b: null })
    for (let j = i + 1; j < items.length; j += 1) {
      const q = items[j]
      if (tooBig[i] || tooBig[j]) continue // said once is enough
      if (overlaps(boxes[i], boxes[j])) {
        fix.push({ kind: 'overlap', level: 'fix', a: p.id, b: q.id })
        continue
      }
      const m = measure(p, q, sizes, sheds)
      if (m && !m.ok) fix.push({ kind: 'gap', level: 'fix', rule: m.rule, a: m.a, b: m.b, need: m.need, ft: Math.floor(m.gap.ft) })
      for (const [from, to] of [[p, q], [q, p]]) {
        const season = windOver(from, to, sizes, sheds)
        if (season) look.push({ kind: 'wind', level: 'look', a: from.id, b: to.id, season })
      }
    }
  })
  const rank = { out: 0, overlap: 1, gap: 2, wind: 3, axis: 4 }
  return [...fix, ...look].map((v, i) => [v, i]).sort((a, b) => rank[a[0].kind] - rank[b[0].kind] || a[1] - b[1]).map((p) => p[0])
}

// ---------------------------------------------------------------------------------- arranging

const STEPS = 20

/** The least bad place for `item` among `placed`; every place on a grid is tried. */
export function findSpot(item, placed, land, sizes, sheds) {
  const s = sizeOf(item, sizes, sheds)
  const roomX = Math.max(0, land.l - s.w)
  const roomY = Math.max(0, land.w - s.h)
  const diag = Math.sqrt(land.l * land.l + land.w * land.w)
  const gate = placed.find((p) => p.type === 'gate')
  const pond = placed.find((p) => p.type === 'pond')
  const birds = placed.filter((p) => p.type === 'shed' || p.type === 'chick')
  const boxes = placed.map((p) => rectOf(p, sizes, sheds))
  const mids = boxes.map((b) => [b.x + b.w / 2, b.y + b.h / 2])
  const apart = Math.max(land.l, land.w) * 0.12 // small things are drawn as marks: they must not hide each other
  let best = null
  for (let iy = 0; iy <= STEPS; iy += 1) {
    for (let ix = 0; ix <= STEPS; ix += 1) {
      // A little room to the fence when the land has it.
      const inset = (room) => Math.min(6, room / 2)
      const at = {
        ...item,
        x: Math.round(inset(roomX) + ((roomX - 2 * inset(roomX)) * ix) / STEPS),
        y: Math.round(inset(roomY) + ((roomY - 2 * inset(roomY)) * iy) / STEPS),
      }
      const box = { x: at.x, y: at.y, w: s.w, h: s.h }
      let cost = 0
      for (let i = 0; i < placed.length; i += 1) {
        const q = placed[i]
        if (overlaps(box, boxes[i], 6)) cost += 1000
        const dx = box.x + box.w / 2 - mids[i][0]
        const dy = box.y + box.h / 2 - mids[i][1]
        const near = Math.sqrt(dx * dx + dy * dy)
        if (near < apart) cost += 4 - (3 * near) / apart
        const m = measure(at, q, sizes, sheds)
        if (m && !m.ok) cost += 5 + (100 * (m.need - m.gap.ft)) / m.need
        if (windOver(at, q, sizes, sheds)) cost += 40
        if (windOver(q, at, sizes, sheds)) cost += 40
      }
      const far = (p) => (p ? gapBetween(box, rectOf(p, sizes, sheds)).ft / diag : 0)
      const nearest = birds.length ? Math.min(...birds.map(far)) : 0
      if (item.type === 'shed') {
        // Ducks: next to the pond, with the yard toward it. Else on the side away from the gate.
        if (pond && shedSizes(item, sizes).pondDecimal > 0) cost += 3 * far(pond) + (at.y + s.h > pond.y + 6 && !item.rot ? 2 : 0)
        else cost += (land.l - at.x - s.w) / land.l + (0.3 * at.y) / land.w - 0.2 * far(gate)
      } else if (item.type === 'chick') cost += at.x / land.l + (0.2 * at.y) / land.w
      else if (item.type === 'pit') cost += 1 - nearest + 0.3 * (1 - far(gate))
      else if (item.type === 'litter') cost += nearest
      else if (item.type === 'pond') cost += nearest
      else if (item.type === 'home') cost += far(gate) - 0.5 * nearest
      else if (item.type === 'well') cost += nearest + 0.5 * far(gate)
      else cost += far(gate)
      if (best === null || cost < best.cost - 1e-9) best = { cost, at }
    }
  }
  return best.at
}

const ORDER = ['gate', 'home', 'pond', 'well', 'shed', 'chick', 'litter', 'pit', 'change', 'store']
const byOrder = (items) => items.map((it, i) => [it, i]).sort((a, b) => ORDER.indexOf(a[0].type) - ORDER.indexOf(b[0].type) || a[1] - b[1]).map((p) => p[0])

/**
 * Put everything in a good place. Gate, well, pond and home stay where the farmer has them unless
 * `all` is set. The order of `items` is kept.
 */
export function arrange(items, land, sizes, all = false) {
  const sheds = shedCount(items)
  const placed = []
  const keep = (it) => !all && FIXED_TYPES.includes(it.type)
  for (const it of items) if (keep(it)) placed.push(settle(it, land, sizes, sheds))
  for (const it of byOrder(items)) {
    if (keep(it)) continue
    const upright = { ...it, rot: false }
    if (it.type === 'gate') placed.push(settle({ ...upright, x: Math.round(land.l * 0.12), y: land.w }, land, sizes))
    else if (it.type === 'pond') {
      const s = sizeOf(upright, sizes, sheds)
      const nth = placed.filter((p) => p.type === 'pond').length
      placed.push(settle({ ...upright, x: land.l - s.w - 6, y: nth ? 6 : land.w - s.h - 6 }, land, sizes, sheds))
    } else placed.push(findSpot(upright, placed, land, sizes, sheds))
  }
  return items.map((it) => placed.find((p) => p.id === it.id))
}

/** Types on a new map. */
export function startTypes(sizes) {
  return ['shed', ...(sizes.pondDecimal > 0 ? ['pond'] : []), 'gate', 'store', 'change', 'well', 'pit', 'litter']
}

const newItem = (type, n) => ({ id: `${type}-${n}`, type, x: 0, y: 0, rot: false })

/** Smallest land (in 10 ft steps, a little longer than wide) where these items keep every distance. */
export function landFor(items, sizes) {
  const sheds = shedCount(items)
  let area = 0
  for (const it of items) {
    const s = sizeOf(it, sizes, sheds)
    area += s.w * s.h
  }
  let w = Math.max(60, Math.sqrt(area / 1.35))
  let last = null
  for (let i = 0; i < 26; i += 1) {
    const land = { l: Math.min(LAND_MAX, Math.ceil((w * 1.35) / 10) * 10), w: Math.min(LAND_MAX, Math.ceil(w / 10) * 10) }
    const placed = arrange(items, land, sizes, true)
    last = { land, items: placed }
    if (!mapIssues(placed, land, sizes).length) return { ...last, ok: true }
    w *= 1.1
  }
  return { ...last, ok: false }
}

const flockSheds = (sizes) => Object.keys(sizes.groups).map((g) => ({ ...newItem('shed', g), g }))

/** A first map for a shed design, or for the flocks of a mixed farm: { land, items }. */
export function newFarmMap(sizes) {
  const start = startTypes(sizes).flatMap((type) => (type === 'shed' && sizes.groups ? flockSheds(sizes) : [newItem(type, 1)]))
  const { land, items } = landFor(start, sizes)
  return { land, items }
}

/** The farmer's map of a mixed farm after flocks came or went; everything else stays where it is. */
export function syncFlocks(map, sizes) {
  const wanted = flockSheds(sizes)
  const sheds = wanted.length
  const kept = wanted.map((w) => map.items.find((it) => it.type === 'shed' && it.g === w.g))
  // A pond that came for the ducks leaves with them; one with the farmer's own size stays.
  const others = map.items.filter((it) => it.type !== 'shed' && !(it.type === 'pond' && !(sizes.pondDecimal > 0) && !(num(it.dec) > 0)))
  const placed = [...kept.filter(Boolean), ...others]
  if (sizes.pondDecimal > 0 && !others.some((it) => it.type === 'pond')) {
    others.push(findSpot(newItem('pond', 1), placed, map.land, sizes, sheds))
    placed.push(others[others.length - 1])
  }
  wanted.forEach((w, i) => {
    if (kept[i]) return
    kept[i] = findSpot(w, placed, map.land, sizes, sheds)
    placed.push(kept[i])
  })
  return { land: map.land, items: settleAll([...kept, ...others], map.land, sizes) }
}

/** Add an item in the best free place; the map is returned as it is when there are enough of that type. */
export function addToMap(map, type, sizes) {
  const same = map.items.filter((it) => it.type === type)
  if (!(same.length < (MAP_MAX[type] ?? 0))) return map
  let n = 1
  while (map.items.some((it) => it.id === `${type}-${n}`)) n += 1
  const sheds = shedCount(map.items) + (type === 'shed' ? 1 : 0)
  const item = newItem(type, n)
  // The first pond is as big as the ducks need; any other starts at 10 decimals of its own.
  if (type === 'pond' && (same.length > 0 || (sizes.groups && !(sizes.pondDecimal > 0)))) item.dec = 10
  const at = type === 'gate' ? settle({ ...item, x: map.land.l * 0.12, y: map.land.w }, map.land, sizes) : findSpot(item, map.items, map.land, sizes, sheds)
  return { ...map, items: settleAll([...map.items, at], map.land, sizes) }
}

/** Saved map → a safe one, or null when it cannot be used. */
export function readFarmMap(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items) || !raw.land) return null
  const land = { l: Math.round(num(raw.land.l)), w: Math.round(num(raw.land.w)) }
  if (!(land.l >= LAND_MIN && land.l <= LAND_MAX && land.w >= LAND_MIN && land.w <= LAND_MAX)) return null
  const items = []
  const count = {}
  for (const it of raw.items) {
    if (!it || !FARM_TYPES_ON_MAP.includes(it.type) || typeof it.id !== 'string' || items.some((p) => p.id === it.id)) continue
    count[it.type] = (count[it.type] ?? 0) + 1
    if (count[it.type] > MAP_MAX[it.type]) continue
    const item = { id: it.id, type: it.type, x: Math.round(num(it.x)), y: Math.round(num(it.y)), rot: it.rot === true }
    if (it.type === 'shed' && typeof it.g === 'string') item.g = it.g
    if (it.type === 'pond' && num(it.dec) > 0) item.dec = clamp(num(it.dec), 0.1, 5000)
    items.push(item)
  }
  return items.length ? { land, items } : null
}

export const landDecimal = (land) => Math.round((land.l * land.w * 10) / DECIMAL_SQFT) / 10

/** 1, 2 … for a type that can be there more than once, else 0. */
export function itemNumber(items, id) {
  const it = items.find((p) => p.id === id)
  if (!it) return 0
  const same = items.filter((p) => p.type === it.type)
  return same.length > 1 ? same.findIndex((p) => p.id === id) + 1 : 0
}

/** Name of a thing on the map; `x` = { t, num, shedName(flockId) on a mixed farm }. */
export function itemName(items, id, { t, num: digits, shedName }) {
  const it = items.find((p) => p.id === id)
  if (!it) return ''
  if (it.type === 'shed' && shedName) return shedName(it.g)
  const n = itemNumber(items, id)
  return n ? `${t(`fpFarmItem_${it.type}`)} ${digits(n)}` : t(`fpFarmItem_${it.type}`)
}

/** One sentence of mapIssues(). */
export function issueText(issue, items, x) {
  const values = { a: itemName(items, issue.a, x), b: issue.b ? itemName(items, issue.b, x) : '', ft: x.num(issue.ft ?? 0), need: x.num(issue.need ?? 0) }
  return x.t(`fpIssue_${issue.kind}${issue.kind === 'wind' ? `_${issue.season}` : ''}`, values)
}

/**
 * Places for the names on the 2D map: under, above, right or left of the mark, or left out when there
 * is no room. boxes: { x, y (centre), w, h, tw, th (text), mark (a round
 * mark, never written on) }, most important first.
 */
export function placeTags(boxes, width, height) {
  const marks = boxes.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }))
  const taken = []
  const hit = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h
  return boxes.map((b, i) => {
    const inside = !b.mark && b.w >= b.tw + 6 && b.h >= b.th + 4
    const spots = inside
      ? [[b.x, b.y]]
      : [[b.x, b.y + (b.h + b.th) / 2 + 1], [b.x, b.y - (b.h + b.th) / 2 - 1], [b.x + (b.w + b.tw) / 2 + 3, b.y], [b.x - (b.w + b.tw) / 2 - 3, b.y]]
    for (const [x, y] of spots) {
      const c = { x, y, w: b.tw, h: b.th }
      if (x - b.tw / 2 < 0 || x + b.tw / 2 > width || y - b.th / 2 < 0 || y + b.th / 2 > height) continue
      if (taken.some((p) => hit(c, p)) || marks.some((m, j) => j !== i && hit(c, m))) continue
      taken.push(c)
      return { x, y }
    }
    return null
  })
}
