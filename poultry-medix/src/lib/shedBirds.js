/**
 * Birds of the 3D shed: one body model per species, how the flock spreads and moves, and the
 * projection of a bird to screen ellipses. Mirrored line-for-line by Flutter
 * lib/features/farm/planner/shed_birds.dart.
 *
 * Every body part is an ellipsoid, so a bird looks right from any side. Movement is a pure function
 * of time (rest → feeder → drinker → rest), so the web and the phone show the same flock.
 *
 * What is measured and what is only a look:
 *  - Deshi plumage shares follow Faruque et al. 2010 (black-brown 33 %, white with black tips 28 %,
 *    red-brown 18 %, the rest mixed).
 *  - In heat, birds rest, drink and pant more and feed and walk less, hold the wings away from the
 *    body and spread out (review PMC10522860). Only the direction is sourced, not the shares below.
 *  - Body sizes, Sonali / duck / quail colours are drawn to look right; they are not measurements.
 */

export const BIRD_SPECIES = Object.freeze(['Broiler', 'Layer', 'Sonali', 'Desi / Native', 'Duck', 'Quail'])
export const HEAT_LEVELS = Object.freeze(['cold', 'ok', 'low', 'medium', 'high'])
/** Birds this young still live inside the brooder guard. */
export const BROODING_DAYS = 14

const TAU = Math.PI * 2

/**
 * Grown bird in feet. a / b / h = half length, width and height of the trunk, z = trunk centre above
 * the litter, headF / headU = head position when standing, chick = day-old size against the grown
 * bird (cube root of the weight ratio), growDays = age when it is full size in this planner.
 */
export const BIRD_MODELS = Object.freeze({
  Broiler: Object.freeze({ a: 0.46, b: 0.32, h: 0.31, z: 0.57, tilt: 8, headF: 0.5, headU: 1.06, head: 0.115, neck: 0.15, tail: 0.2, tailTilt: 24, comb: 0.8, leg: 0.05, breast: 1, chick: 0.27, growDays: 35, duck: false }),
  Layer: Object.freeze({ a: 0.4, b: 0.22, h: 0.25, z: 0.7, tilt: 14, headF: 0.41, headU: 1.22, head: 0.1, neck: 0.115, tail: 0.3, tailTilt: 48, comb: 1.35, leg: 0.036, breast: 0, chick: 0.28, growDays: 126, duck: false }),
  Sonali: Object.freeze({ a: 0.345, b: 0.165, h: 0.19, z: 0.63, tilt: 16, headF: 0.35, headU: 1.1, head: 0.085, neck: 0.088, tail: 0.29, tailTilt: 52, comb: 1.05, leg: 0.032, breast: 0, chick: 0.34, growDays: 60, duck: false }),
  'Desi / Native': Object.freeze({ a: 0.35, b: 0.17, h: 0.2, z: 0.6, tilt: 15, headF: 0.36, headU: 1.06, head: 0.085, neck: 0.09, tail: 0.32, tailTilt: 55, comb: 1, leg: 0.032, breast: 0, chick: 0.31, growDays: 110, duck: false }),
  Duck: Object.freeze({ a: 0.52, b: 0.25, h: 0.24, z: 0.45, tilt: 20, headF: 0.56, headU: 1.2, head: 0.115, neck: 0.085, tail: 0.2, tailTilt: 14, comb: 0, leg: 0.045, breast: 0.6, chick: 0.3, growDays: 70, duck: true }),
  Quail: Object.freeze({ a: 0.2, b: 0.125, h: 0.12, z: 0.25, tilt: 10, headF: 0.2, headU: 0.44, head: 0.055, neck: 0.06, tail: 0.08, tailTilt: 12, comb: 0, leg: 0.018, breast: 0.6, chick: 0.36, growDays: 42, duck: false }),
})

/** Three ages the view offers per species: brooding, growing, ready for market / laying (days). */
export const BIRD_STAGES = Object.freeze({
  Broiler: Object.freeze([5, 18, 32]),
  Layer: Object.freeze([5, 60, 140]),
  Sonali: Object.freeze([5, 30, 60]),
  'Desi / Native': Object.freeze([5, 50, 110]),
  Duck: Object.freeze([5, 35, 75]),
  Quail: Object.freeze([5, 20, 42]),
})

const coat = (share, body, wing, neck, head, tail, extra = {}) => Object.freeze({
  share, body, wing, neck, head, tail, comb: '#c92a22', beak: '#d9a441', leg: '#dcae52', speck: null, cock: false, ...extra,
})

const COATS = Object.freeze({
  Broiler: Object.freeze([coat(1, '#f7f4ec', '#ebe6d9', '#f7f4ec', '#faf7f0', '#e6e0d1')]),
  'Layer:brown': Object.freeze([coat(1, '#a9602f', '#8d4a21', '#bb7238', '#b0672f', '#7b3f1c')]),
  'Layer:white': Object.freeze([coat(1, '#f8f6f0', '#ebe7dc', '#f8f6f0', '#fbf9f4', '#e4dfd1')]),
  Sonali: Object.freeze([
    coat(0.55, '#c68c3f', '#a56c2a', '#dca952', '#cf9a48', '#4b3522', { speck: '#6d4519' }),
    coat(0.45, '#b5652a', '#8b431b', '#e2a740', '#c97f34', '#1f2b26', { cock: true }),
  ]),
  'Desi / Native': Object.freeze([
    coat(0.33, '#3b2a20', '#2a1d17', '#6d4120', '#5a3520', '#17161a'),
    coat(0.28, '#efe8d9', '#ddd3bf', '#f2ecdf', '#f0eadd', '#2a2726', { speck: '#2f2a28' }),
    coat(0.18, '#9c4d24', '#7c3819', '#c5702f', '#b05c28', '#241a18', { cock: true }),
    coat(0.21, '#8a7a66', '#6d5e4d', '#a89272', '#8d7a62', '#322a25', { speck: '#e8dcc0' }),
  ]),
  Duck: Object.freeze([
    coat(0.7, '#9b8157', '#7f6843', '#8d744c', '#6f5836', '#7a6440', { beak: '#66705a', leg: '#d98a3a' }),
    coat(0.12, '#a08a64', '#7d6946', '#5d4a33', '#2c4a3a', '#3a3329', { beak: '#7b8a4a', leg: '#e08e3a' }),
    coat(0.18, '#f5f2e8', '#e8e3d4', '#f5f2e8', '#f7f4ec', '#e2dccb', { beak: '#e79a3c', leg: '#e58f36' }),
  ]),
  Quail: Object.freeze([
    coat(0.6, '#8b6a43', '#6b4d2f', '#c59a68', '#5b4229', '#54391f', { speck: '#e6d5ae', beak: '#4c4038', leg: '#cfae83' }),
    coat(0.4, '#9a7850', '#74573a', '#a98660', '#6b4f33', '#5a4027', { speck: '#33251a', beak: '#4c4038', leg: '#cfae83' }),
  ]),
})

const down = (share, body, extra = {}) => coat(share, body, body, body, body, body, { beak: '#d99a4e', leg: '#dba658', ...extra })
const CHICK_COATS = Object.freeze({
  Broiler: Object.freeze([down(1, '#f3d566')]),
  'Layer:brown': Object.freeze([down(1, '#d79a4f')]),
  'Layer:white': Object.freeze([down(1, '#f4da72')]),
  Sonali: Object.freeze([down(0.6, '#c99a5a', { speck: '#6b4a2c' }), down(0.4, '#e6cb83')]),
  'Desi / Native': Object.freeze([down(0.35, '#4d3b2d'), down(0.35, '#e3c77f'), down(0.3, '#a9794a', { speck: '#4a3222' })]),
  Duck: Object.freeze([down(0.6, '#8f7c48', { beak: '#5f5a4a', leg: '#b0803e' }), down(0.4, '#efd562', { beak: '#e2a24c', leg: '#e2a24c' })]),
  Quail: Object.freeze([down(1, '#a27c46', { speck: '#453019' })]),
})

function finite(v, fallback) {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}
function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}

/** Deterministic 0..1 noise, so the same bird always looks and moves the same. */
export function hash01(i, salt) {
  const x = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453
  return x - Math.floor(x)
}

export function normalizeSpecies(species) {
  return BIRD_SPECIES.includes(species) ? species : 'Broiler'
}

export function normalizeHeat(level) {
  return HEAT_LEVELS.includes(level) ? level : 'ok'
}

export function isBrooding(ageDays) {
  return finite(ageDays, 30) <= BROODING_DAYS
}

/** Size against the grown bird (day 1 = chick size, growDays = 1), fast at first like a growth curve. */
export function birdScale(species, ageDays) {
  const m = BIRD_MODELS[normalizeSpecies(species)]
  const k = clamp((finite(ageDays, m.growDays) - 1) / Math.max(1, m.growDays - 1), 0, 1)
  return m.chick + (1 - m.chick) * (1 - (1 - k) ** 1.6)
}

/** Height of the bird's back (ft): feeder pans hang level with it (FAO Small-scale poultry production). */
export function birdBackHeight(species, ageDays) {
  const m = BIRD_MODELS[normalizeSpecies(species)]
  return (m.z + m.h) * birdScale(species, ageDays)
}

export function coatsFor(species, ageDays, layerColor = 'brown') {
  const sp = normalizeSpecies(species)
  const key = sp === 'Layer' ? `Layer:${layerColor === 'white' ? 'white' : 'brown'}` : sp
  return (isBrooding(ageDays) ? CHICK_COATS : COATS)[key]
}

function pickCoat(coats, i) {
  let r = hash01(i, 9)
  for (const c of coats) {
    if (r < c.share) return c
    r -= c.share
  }
  return coats[0]
}

/** Share of the time spent feeding / drinking / resting (a picture of the direction, not a measurement). */
const BUDGET = Object.freeze({
  cold: Object.freeze([0.34, 0.12, 0.54]),
  ok: Object.freeze([0.36, 0.17, 0.47]),
  low: Object.freeze([0.29, 0.21, 0.5]),
  medium: Object.freeze([0.2, 0.28, 0.52]),
  high: Object.freeze([0.11, 0.35, 0.54]),
})

/** Where bird number `slot` stands at a pan (len 0) or along a trough (len > 0), facing it. */
function stationSpot(st, slot, reach, seed, halfWide = 0.22) {
  if (st.len > 0) {
    const side = slot % 2 === 0 ? 1 : -1
    const along = ((Math.floor(slot / 2) * 0.618 + seed) % 1) - 0.5
    return { x: st.x + along * st.len, y: st.y + side * (halfWide + reach), face: side > 0 ? -Math.PI / 2 : Math.PI / 2 }
  }
  const ang = (slot * 0.381966 + seed * 0.12) * TAU
  const d = st.r + reach
  return { x: st.x + Math.cos(ang) * d, y: st.y + Math.sin(ang) * d, face: ang + Math.PI }
}

function nearest(list, x, y) {
  let best = -1
  let bd = Infinity
  for (let i = 0; i < list.length; i += 1) {
    const dx = list[i].x - x
    const dy = list[i].y - y
    const d = dx * dx + dy * dy
    if (d < bd) {
      bd = d
      best = i
    }
  }
  return best
}

/**
 * Place `count` birds. floor = {x0, x1, y0, y1}; feeders / drinkers = [{x, y, r, len}];
 * rings = brooder guards [{x, y, r}] (only used while the birds are brooding).
 * Every bird gets a rest spot, its nearest feeder and drinker, and its own rhythm.
 * yard = birds outside on the ground at height `ground`: they peck at the ground instead of a pan.
 */
export function buildFlock({ count, species, ageDays, layerColor, heat, floor, feeders, drinkers, rings, coolEnd = false, ground = 0, yard = false, first = 0, drinkerHalfFt = 0.22 }) {
  const sp = normalizeSpecies(species)
  const m = BIRD_MODELS[sp]
  const level = normalizeHeat(heat)
  const s = birdScale(sp, ageDays)
  const young = isBrooding(ageDays) && rings.length > 0
  const coats = coatsFor(sp, ageDays, layerColor)
  const n = Math.max(0, Math.round(finite(count, 0)))
  const birds = []
  const gap = m.a * s
  const x0 = floor.x0 + gap
  const x1 = Math.max(x0 + 0.1, floor.x1 - gap)
  const y0 = floor.y0 + gap
  const y1 = Math.max(y0 + 0.1, floor.y1 - gap)
  const w = x1 - x0
  const d = y1 - y0
  const cols = Math.max(1, Math.round(Math.sqrt((n * w) / d)))
  const rows = Math.max(1, Math.ceil(n / cols))
  // Birds gather in loose groups; in the heat they leave each other room.
  const pull = level === 'high' ? 0 : level === 'medium' ? 0.12 : level === 'cold' ? 0.5 : 0.3
  const groups = Math.max(1, Math.round(n / 16))
  const slotsF = feeders.map(() => 0)
  const slotsD = drinkers.map(() => 0)
  const [wf, wd, wr] = BUDGET[level]
  for (let j = 0; j < n; j += 1) {
    const i = j + first // birds outside are other birds than those inside
    let rx
    let ry
    if (young) {
      const ring = rings[i % rings.length]
      const ang = (i * 0.381966 + hash01(i, 1) * 0.08) * TAU
      const u = Math.sqrt(hash01(i, 2))
      // Chicks tell the temperature: huddled under the hover = cold, at the guard = too hot.
      const near = level === 'cold' ? 0.05 : level === 'high' ? 0.74 : level === 'medium' ? 0.5 : 0.2
      const far = level === 'cold' ? 0.42 : 0.94
      const rr = ring.r * (near + (far - near) * u)
      rx = ring.x + Math.cos(ang) * rr
      ry = ring.y + Math.sin(ang) * rr
    } else {
      const col = j % cols
      const row = Math.floor(j / cols)
      rx = x0 + (w * (col + 0.5 + (hash01(i, 1) - 0.5) * 0.9)) / cols
      ry = y0 + (d * (row + 0.5 + (hash01(i, 2) - 0.5) * 0.9)) / rows
      let gx = 0
      let gy = 0
      let gd = Infinity
      for (let g = 0; g < 5; g += 1) {
        const id = Math.floor(hash01(i, 20 + g) * groups)
        const cx = x0 + w * hash01(id, 31)
        const cy = y0 + d * hash01(id, 32)
        const dd = (cx - rx) ** 2 + (cy - ry) ** 2
        if (dd < gd) {
          gd = dd
          gx = cx
          gy = cy
        }
      }
      const reachPull = pull / (1 + gd / 120)
      rx += (gx - rx) * reachPull
      ry += (gy - ry) * reachPull
      // Tunnel shed in the heat: birds drift toward the cool, pad end (west).
      if (coolEnd && (level === 'high' || level === 'medium')) rx = x0 + w * ((rx - x0) / w) ** (level === 'high' ? 1.35 : 1.18)
      rx = clamp(rx, x0, x1)
      ry = clamp(ry, y0, y1)
    }
    const seed = hash01(i, 3)
    const reach = m.a * s * 1.12
    const fi = nearest(feeders, rx, ry)
    const di = nearest(drinkers, fi >= 0 ? (feeders[fi].x + rx) / 2 : rx, fi >= 0 ? (feeders[fi].y + ry) / 2 : ry)
    const rest = { x: rx, y: ry, face: hash01(i, 4) * TAU }
    const stops = [rest]
    const modes = ['rest']
    const stay = [wr]
    if (fi >= 0) {
      stops.push(stationSpot(feeders[fi], slotsF[fi], reach, seed))
      slotsF[fi] += 1
      modes.push(yard ? 'forage' : 'feed')
      stay.push(wf)
    }
    if (di >= 0) {
      stops.push(stationSpot(drinkers[di], slotsD[di], reach, seed, drinkerHalfFt))
      slotsD[di] += 1
      modes.push('drink')
      stay.push(wd)
    }
    for (const p of stops) {
      p.x = clamp(p.x, floor.x0 + gap * 0.7, floor.x1 - gap * 0.7)
      p.y = clamp(p.y, floor.y0 + gap * 0.7, floor.y1 - gap * 0.7)
    }
    const speed = (young ? 0.7 : 1.1) * (level === 'high' ? 0.7 : 1) * (0.8 + 0.4 * hash01(i, 5))
    const base = 46 + 40 * hash01(i, 6)
    const legs = []
    let total = 0
    for (let k = 0; k < stops.length; k += 1) {
      const from = stops[k]
      const to = stops[(k + 1) % stops.length]
      const dist = Math.hypot(to.x - from.x, to.y - from.y)
      const leg = { mode: modes[k], x: from.x, y: from.y, face: from.face, stay: base * stay[k], walk: stops.length > 1 ? dist / speed : 0, tx: to.x, ty: to.y, tface: to.face }
      total += leg.stay + leg.walk
      legs.push(leg)
    }
    const variety = 0.93 + 0.14 * hash01(i, 7)
    const c = pickCoat(coats, i)
    birds.push({ coat: c, coatId: coats.indexOf(c), s: s * variety * (c.cock && !young ? 1.08 : 1), legs, total, start: hash01(i, 8) * total, seed, sits: hash01(i, 10) < (level === 'high' ? 0.62 : 0.55), speed, ground, yard })
  }
  return { species: sp, model: m, heat: level, young, birds }
}

/** Ducks on the water: each swims a slow round between a few spots inside the oval pond. */
export function buildSwimmers({ count, species, ageDays, layerColor, pond, first = 0 }) {
  const sp = normalizeSpecies(species)
  const s = birdScale(sp, ageDays)
  const coats = coatsFor(sp, ageDays, layerColor)
  const birds = []
  for (let j = 0; j < count; j += 1) {
    const i = j + first
    const flockId = Math.floor(j / 7) // ducks keep together in small rafts
    const spots = [0, 1, 2, 3].map((k) => {
      const ang = (hash01(flockId, 50 + k) + k * 0.31) * TAU
      const far = 0.78 * Math.sqrt(hash01(flockId, 60 + k))
      return {
        x: pond.x + Math.cos(ang) * pond.rx * far + (hash01(i, 70 + k) - 0.5) * 7,
        y: pond.y + Math.sin(ang) * pond.ry * far + (hash01(i, 80 + k) - 0.5) * 7,
      }
    })
    for (const p of spots) {
      const out = Math.hypot((p.x - pond.x) / pond.rx, (p.y - pond.y) / pond.ry)
      if (out > 0.9) {
        p.x = pond.x + ((p.x - pond.x) * 0.9) / out
        p.y = pond.y + ((p.y - pond.y) * 0.9) / out
      }
    }
    const speed = 0.8 + 0.4 * hash01(i, 5)
    const legs = []
    let total = 0
    for (let k = 0; k < spots.length; k += 1) {
      const from = spots[k]
      const to = spots[(k + 1) % spots.length]
      const before = spots[(k + spots.length - 1) % spots.length]
      const leg = {
        mode: 'swim', x: from.x, y: from.y, face: Math.atan2(from.y - before.y, from.x - before.x), stay: 4 + 14 * hash01(i, 90 + k),
        walk: Math.hypot(to.x - from.x, to.y - from.y) / speed, tx: to.x, ty: to.y, tface: Math.atan2(to.y - from.y, to.x - from.x),
      }
      total += leg.stay + leg.walk
      legs.push(leg)
    }
    const c = pickCoat(coats, i)
    birds.push({ coat: c, coatId: coats.indexOf(c), s: s * (0.93 + 0.14 * hash01(i, 7)), legs, total, start: hash01(i, 8) * total, seed: hash01(i, 3), sits: false, speed, ground: pond.z, yard: true, swims: true })
  }
  return birds
}

function lerpAngle(a, b, k) {
  let d = (b - a) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return a + d * k
}

/** Position, heading and activity of one bird at a time (seconds). */
export function birdPose(bird, time) {
  if (!(bird.total > 0)) {
    const l = bird.legs[0]
    return { x: l.x, y: l.y, dir: l.face, mode: l.mode, step: 0 }
  }
  let t = (bird.start + Math.max(0, finite(time, 0))) % bird.total
  for (const leg of bird.legs) {
    if (t < leg.stay) return { x: leg.x, y: leg.y, dir: leg.face, mode: leg.mode, step: 0 }
    t -= leg.stay
    if (t < leg.walk) {
      const k = t / leg.walk
      if (bird.flies) return { x: leg.x + (leg.tx - leg.x) * k, y: leg.y + (leg.ty - leg.y) * k, dir: lerpAngle(leg.face, leg.tface, k), mode: 'fly', step: t * bird.speed }
      const way = Math.atan2(leg.ty - leg.y, leg.tx - leg.x)
      const dir = t < 0.5 ? lerpAngle(leg.face, way, t / 0.5) : leg.walk - t < 0.5 ? lerpAngle(leg.tface, way, (leg.walk - t) / 0.5) : way
      return { x: leg.x + (leg.tx - leg.x) * k, y: leg.y + (leg.ty - leg.y) * k, dir, mode: 'walk', step: t * bird.speed }
    }
    t -= leg.walk
  }
  const l = bird.legs[0]
  return { x: l.x, y: l.y, dir: l.face, mode: l.mode, step: 0 }
}

/**
 * Project one bird. Returns null when it is off screen
 * or behind the camera, else { depth, x, y, px, parts, legs, shadow, key } in screen pixels, far parts
 * first. Birds with the same key look the same, so a painter may draw the picture of one for all.
 */
export function projectBird(view, flock, bird, time) {
  const pose = birdPose(bird, time)
  const m = flock.model
  const s = bird.s
  const vx = pose.x - view.eye[0]
  const vy = pose.y - view.eye[1]
  const vz = (bird.ground || 0) - view.eye[2]
  const depth = vx * view.f[0] + vy * view.f[1] + vz * view.f[2]
  if (!(depth > 1.2)) return null
  const k = (view.scale * view.D) / depth
  const bx = view.cx + (vx * view.right[0] + vy * view.right[1] + vz * view.right[2]) * k
  const by = view.cy - (vx * view.up[0] + vy * view.up[1] + vz * view.up[2]) * k
  const px = 2 * m.a * s * k
  if (!Number.isFinite(bx) || !Number.isFinite(by) || !(px > 0)) return null
  if (bx < -px * 2 || bx > view.width + px * 2 || by < -px * 2 || by > view.height + px * 3) return null

  const c = bird.coat
  const heat = flock.heat
  const swims = bird.swims === true
  const flies = bird.flies === true
  const pant = (heat === 'high' || heat === 'medium') && pose.mode !== 'feed' && !swims
  const sit = pose.mode === 'rest' && bird.sits
  const fx = Math.cos(pose.dir)
  const fy = Math.sin(pose.dir)
  const ks = k * s
  // Local axes (forward, left, up) in screen space and in depth.
  const fR = (fx * view.right[0] + fy * view.right[1]) * ks
  const fU = (fx * view.up[0] + fy * view.up[1]) * ks
  const fD = (fx * view.f[0] + fy * view.f[1]) * s
  const lR = (-fy * view.right[0] + fx * view.right[1]) * ks
  const lU = (-fy * view.up[0] + fx * view.up[1]) * ks
  const lD = (-fy * view.f[0] + fx * view.f[1]) * s
  const uU = view.up[2] * ks
  const uD = view.f[2] * s

  const parts = []
  const ell = (f, l, u, len, wid, hei, tiltDeg, color, tone) => {
    const t = (tiltDeg * Math.PI) / 180
    const ct = Math.cos(t)
    const st = Math.sin(t)
    const ax = len * ct * fR
    const ay = len * (ct * fU + st * uU)
    const wxs = wid * lR
    const wys = wid * lU
    const hxs = -hei * st * fR
    const hys = hei * (ct * uU - st * fU)
    const A = ax * ax + wxs * wxs + hxs * hxs
    const B = ax * ay + wxs * wys + hxs * hys
    const C = ay * ay + wys * wys + hys * hys
    const mean = (A + C) / 2
    const diff = Math.sqrt(((A - C) / 2) ** 2 + B * B)
    parts.push({
      x: bx + f * fR + l * lR,
      y: by - (f * fU + l * lU + u * uU),
      rx: Math.sqrt(mean + diff),
      ry: Math.sqrt(Math.max(0, mean - diff)),
      rot: -0.5 * Math.atan2(2 * B, A - C),
      color,
      tone,
      d: f * fD + l * lD + u * uD,
    })
  }

  const wave = Math.sin((time * 1.7 + bird.seed * 7) * TAU)
  const slow = Math.sin((time * 0.23 + bird.seed) * TAU)
  // On the water a third of the body is under the surface.
  const flap = Math.sin((time * 5 + bird.seed * 5) * TAU)
  const z = swims ? m.h * 0.42 : sit ? m.h * 0.92 : m.z
  let tilt = m.tilt
  let headF = m.headF
  let headU = m.headU - (m.z - z)
  if (swims) {
    tilt = 6
    headF = m.headF * 0.94
    headU = z + (m.headU - m.z) * (0.9 + 0.05 * slow)
  } else if (flies) {
    // Pigeons in the air: body level, neck stretched, wings beating.
    tilt = 4
    headF = m.a + m.head
    headU = z + (m.headU - m.z) * 0.3
  } else if (pose.mode === 'forage') {
    // Pecking at the ground: the head goes right down and comes up again now and then.
    const up = clamp((slow - 0.5) * 3, 0, 1)
    tilt = -14 + 22 * up
    headF = m.a + m.head * (1.5 - 1.5 * up)
    headU = m.head + 0.12 * m.z * Math.max(0, wave) + (m.headU - m.head) * up
  } else if (pose.mode === 'feed') {
    tilt = flock.young ? -16 : -4
    headF = m.a + m.head * 1.6
    headU = (flock.young ? 0.16 : (m.z + m.h) * 0.84) + (flock.young ? 0.1 : 0.12) * m.z * Math.max(0, wave)
  } else if (pose.mode === 'drink') {
    // A hen dips, then lifts the head to swallow.
    const lift = clamp((slow - 0.35) * 3, 0, 1)
    tilt = 2 + 10 * lift
    headF = m.a + m.head * (1.7 - lift)
    headU = bird.yard ? m.head * 1.1 + (m.z + m.h) * 1.2 * lift : (m.z + m.h) * (0.98 + 0.34 * lift)
    if (bird.yard) tilt = -12 + 24 * lift
  } else if (pose.mode === 'walk') {
    headF += 0.05 * Math.sin(pose.step * 9)
  } else if (sit) {
    tilt = 4
    headF *= 0.86
    headU = z + (m.headU - m.z) * (pant ? 0.86 : 0.7 + 0.08 * slow)
  }
  // Look number: coat, pose, direction, view angle and size in steps (coarser for tiny birds).
  const fine = px > 14 ? 1 : px > 8 ? 0.67 : 0.34
  const steps = (v, n) => Math.round(clamp(v, 0, 1) * Math.max(1, Math.round(n * fine)))
  const phase = swims ? 19 : flies ? 28 + steps((flap + 1) / 2, 3) : pose.mode === 'feed' ? 2 + steps((wave + 1) / 2, 3)
    : pose.mode === 'drink' ? 6 + steps((slow - 0.35) * 3, 3)
      : pose.mode === 'walk' ? 10 + steps((Math.sin(pose.step * 9) + 1) / 2, 4)
        : pose.mode === 'forage' ? 20 + steps((wave + 1) / 2, 3) + 4 * steps((slow - 0.5) * 3, 1)
          : sit ? 15 + steps((slow + 1) / 2, 3) : 0
  const turns = px > 14 ? 32 : px > 8 ? 20 : 12
  const turn = Math.atan2(fx * vy - fy * vx, fx * vx + fy * vy) / TAU + 0.5
  const down = Math.atan2(view.eye[2], Math.hypot(vx, vy)) / (Math.PI / 2)
  const key = bird.coatId + 8 * (phase + 32 * (Math.round(turn * turns) % turns) + 1024 * Math.round(clamp(down, 0, 1) * 24) + 32768 * Math.round(clamp(Math.log2(px) * 3, 0, 60)))
  // A flying bird is wider than a standing one: twice the room for its picture.
  const room = flies ? px * 2 : px
  const breathe = pant ? 1 + 0.035 * Math.sin((time * 2.6 + bird.seed) * TAU) : 1

  // Trunk (and the deep breast of a broiler). Far away a bird is only body, head, tail and comb.
  ell(0, 0, z, m.a, m.b * breathe, m.h * breathe, tilt, c.body, 1)
  if (flies) {
    for (const side of [1, -1]) {
      ell(m.a * 0.12, side * m.a * 0.72, z + m.h * 0.5 + flap * m.a * 0.2, m.a * 0.52, m.a * 0.56, m.a * 0.1, 4, c.wing, 0.99)
      ell(-m.a * 0.06, side * m.a * 1.5, z + m.h * 0.5 + flap * m.a * 0.72, m.a * 0.36, m.a * 0.5, m.a * 0.08, 4, c.wing, 0.93)
    }
  }
  if (px < 8) {
    ell(headF * 0.86, 0, (headU + z) * 0.5 + (headU - z) * 0.3, m.head * 1.3, m.head * 1.3, Math.max(m.head * 1.5, Math.abs(headU - z) * 0.45), 0, c.neck, 1.03)
    if (px > 4) {
      if (!flock.young) ell(-m.a * 1.05, 0, z + m.h * 0.7, m.tail * 0.6, m.b * 0.35, m.tail * 0.45, -m.tailTilt, c.tail, 0.95)
      if (m.comb > 0 && !flock.young) ell(headF, 0, headU + m.head * 0.9, m.head * 0.8, m.head * 0.4, m.head * 0.5, 0, c.comb, 1)
      else ell(headF + m.head, 0, headU, m.head * 0.6, m.head * 0.5, m.head * 0.4, 0, c.beak, 1)
    }
    parts.sort((p, q) => q.d - p.d)
    return { depth, x: bx, y: by, px: room, parts, legs: null, shadow: null, key }
  }
  if (m.breast > 0) ell(m.a * 0.3, 0, z - m.h * 0.08, m.a * 0.62, m.b * 0.98 * m.breast ** 0.3, m.h * 0.92, tilt, c.body, 1.02)

  // Tail.
  const tz = z + m.h * 0.4 - Math.sin((tilt * Math.PI) / 180) * m.a * 0.6
  if (flock.young) {
    ell(-m.a * 0.95, 0, tz, m.tail * 0.35, m.b * 0.3, m.tail * 0.2, -30, c.tail, 0.95)
  } else {
    const tl = m.tail * (c.cock ? 1.12 : 1)
    const ta = (m.tailTilt * Math.PI) / 180
    ell(-m.a * 0.86 - Math.cos(ta) * tl * 0.55, 0, tz + Math.sin(ta) * tl * 0.55, tl * 0.75, m.b * (m.duck ? 0.6 : 0.3), tl * (m.duck ? 0.22 : 0.42), -m.tailTilt, c.tail, 0.95)
    if (c.cock) ell(-m.a * 1.0 - tl * 0.75, 0, tz + tl * 0.62, tl * 0.5, m.b * 0.18, tl * 0.2, 35, c.tail, 0.9)
  }

  // Wings: held away from the body and lower when the bird is too hot.
  const wl = pant ? 1.26 : 0.84
  const wu = z + m.h * (pant ? -0.2 : 0.14)
  if (!flies && (!flock.young || px > 10)) {
    for (const side of [1, -1]) ell(-m.a * 0.12, side * m.b * wl, wu, m.a * 0.66, m.b * 0.2, m.h * 0.62, tilt - (pant ? 14 : 6), c.wing, 0.97)
  }

  // Neck and head.
  const nf = m.a * 0.6
  const nu = z + m.h * 0.42 + Math.sin((tilt * Math.PI) / 180) * m.a * 0.5
  const df = headF - nf
  const du = headU - nu
  const nl = Math.hypot(df, du)
  const na = (Math.atan2(du, df) * 180) / Math.PI
  ell(nf + df * 0.42, 0, nu + du * 0.42, nl * 0.66, m.neck, m.neck * 1.12, na, c.neck, 1)
  ell(headF, 0, headU, m.head * 1.14, m.head * 0.92, m.head, 0, c.head, 1.02)
  if (m.duck) ell(headF + m.head * 1.55, 0, headU - m.head * 0.24, m.head * 0.86, m.head * 0.56, m.head * 0.24, -8, c.beak, 1)
  else ell(headF + m.head * 1.3, 0, headU - m.head * 0.12, m.head * 0.5, m.head * 0.3, m.head * 0.26, -12, c.beak, 1)
  if (m.comb > 0 && !flock.young) {
    const cs = m.comb * (c.cock ? 1.5 : 1)
    ell(headF + m.head * 0.1, 0, headU + m.head * (0.8 + 0.26 * cs), m.head * 0.72 * Math.min(1.4, cs), m.head * 0.16, m.head * 0.42 * cs, 0, c.comb, 1)
    if (px > 12) ell(headF + m.head * 0.72, 0, headU - m.head * 0.95, m.head * 0.24, m.head * 0.3, m.head * 0.42 * Math.min(1.4, cs), 0, c.comb, 0.95)
  }
  if (px > 20) {
    for (const side of [1, -1]) ell(headF + m.head * 0.42, side * m.head * 0.86, headU + m.head * 0.16, m.head * 0.2, m.head * 0.1, m.head * 0.2, 0, '#1b1512', 1)
  }
  // Speckles on back and wings (Sonali, some Deshi, quail).
  if (c.speck && px > 15 && !flies) {
    const marks = flock.young ? 3 : 6
    for (const side of [1, -1]) {
      for (let j = 0; j < marks; j += 1) {
        const f = (hash01(j, 41) - 0.62) * m.a * 1.15
        const up = (hash01(j, 42) - 0.25) * m.h * 0.75
        ell(f, side * m.b * (wl + 0.17 - Math.abs(up) * 0.4), wu + up, m.a * 0.11, m.b * 0.04, m.h * 0.075, tilt, c.speck, 1)
      }
    }
  }
  parts.sort((p, q) => q.d - p.d)

  // Legs and feet.
  let legs = null
  if (!sit && !swims && !flies && px > 7) {
    legs = []
    const swing = pose.mode === 'walk' ? Math.sin(pose.step * 9) * m.z * 0.34 : 0
    for (const side of [1, -1]) {
      const l = side * m.b * 0.46
      const hf = m.duck ? -m.a * 0.12 : 0
      const f = hf + side * swing
      const hipU = z - m.h * 0.7
      const P = (ff, uu) => ({ x: bx + ff * fR + l * lR, y: by - (ff * fU + l * lU + uu * uU) })
      legs.push({ a: P(hf, hipU), b: P(f, 0.02), c: P(f + m.head * (m.duck ? 1.3 : 1.05), 0.01), w: Math.max(0.6, m.leg * ks), color: c.leg })
    }
  }

  if (flies) return { depth, x: bx, y: by, px: room, parts, legs, shadow: null, key }

  // Soft contact shadow on the litter.
  const sh = 1.05
  const sax = m.a * sh * fR
  const say = m.a * sh * fU
  const sbx = m.b * 1.25 * lR
  const sby = m.b * 1.25 * lU
  const A = sax * sax + sbx * sbx
  const B = sax * say + sbx * sby
  const C = say * say + sby * sby
  const mean = (A + C) / 2
  const diff = Math.sqrt(((A - C) / 2) ** 2 + B * B)
  const shadow = { x: bx, y: by, rx: Math.sqrt(mean + diff), ry: Math.sqrt(Math.max(0, mean - diff)), rot: -0.5 * Math.atan2(2 * B, A - C) }
  return { depth, x: bx, y: by, px, parts, legs, shadow, key }
}
