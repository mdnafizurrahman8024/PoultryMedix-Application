/**
 * The pigeon house of lib/pigeonHouse.js in 3D, drawn by the same engine as the shed
 * (lib/shed3dScene.js): boxes on posts, a walk-in loft with a flypen, or cages in tiers.
 * Mirrored by Flutter lib/features/farm/planner/pigeon_scene.dart.
 *
 * World: x east, y north, z up. The front with the doors looks south, toward the camera.
 * Colours and body size of the birds are drawn to look right; they are not measurements.
 */
import { DRAWN_ROOMS, DRAWN_UNITS } from './pigeonHouse.js'
import { LAYER_GROUND, LAYER_ITEMS, netLattice } from './shed3dScene.js'
import { hash01 } from './shedBirds.js'

const TAU = Math.PI * 2
const EARTH = -0.6

/** Same fields as BIRD_MODELS in shedBirds.js (feet). */
export const PIGEON_MODEL = Object.freeze({ a: 0.27, b: 0.145, h: 0.15, z: 0.34, tilt: 24, headF: 0.25, headU: 0.7, head: 0.068, neck: 0.085, tail: 0.3, tailTilt: -8, comb: 0, leg: 0.022, breast: 0.9, chick: 0.3, growDays: 30, duck: false })

const coat = (share, body, wing, neck, head, tail, extra = {}) => Object.freeze({ share, body, wing, neck, head, tail, comb: '#c92a22', beak: '#4c4038', leg: '#c8503f', speck: null, cock: false, ...extra })
export const PIGEON_COATS = Object.freeze([
  coat(0.45, '#8f9ba8', '#a9b4be', '#4c6a68', '#6b7885', '#5b6672', { speck: '#3f4852' }),
  coat(0.22, '#f4f2ec', '#e6e3da', '#f4f2ec', '#f7f5ef', '#dedacf', { beak: '#d8a98c' }),
  coat(0.18, '#a5603f', '#b9795a', '#7d3f2b', '#94533a', '#8a5a45'),
  coat(0.15, '#3c4047', '#2f3339', '#3d5650', '#363a41', '#26292e'),
])

function unit(n) {
  const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2])
  return [n[0] / l, n[1] / l, n[2] / l]
}

/** plan = pigeonPlan(), roof = cut | full | off; at night every bird is home. */
export function buildPigeonScene({ plan, roof = 'cut', night = false }) {
  const items = []
  const birds = []
  const poly = (pts, fill, opts = {}) => items.push({ kind: 'poly', pts, fill, stroke: null, alpha: 1, lineWidth: 1, layer: LAYER_ITEMS, normal: null, structural: false, cull: false, mount: null, roofSide: 0, cutawayAlpha: 0.2, ...opts, ...(opts.normal ? { normal: unit(opts.normal) } : {}) })
  const segs = (list, color, opts = {}) => list.length && items.push({ kind: 'segs', list, color, w: 0.05, min: 0.5, alpha: 1, layer: LAYER_ITEMS, normal: null, structural: false, cull: false, mount: null, roofSide: 0, cutawayAlpha: 0.2, ...opts })
  const cyl = (x, y, z0, r0, z1, r1, fill, opts = {}) => items.push({ kind: 'cyl', x, y, z0, r0, z1, r1, fill, top: fill, topShade: 1.12, alpha: 1, layer: LAYER_ITEMS, ...opts })
  const ground = (x0, y0, x1, y1, z, fill, level) => poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], fill, { layer: LAYER_GROUND + level })
  const label = (p, key, value, lift) => items.push({ kind: 'label', group: 'names', p, key, value, lift })
  const size = (a, b, off, key, value) => {
    // A measuring line with end marks and its text in the middle.
    const p = (q, k) => [q[0] + off[0] * k, q[1] + off[1] * k, q[2] + off[2] * k]
    segs([[p(a, 1), p(b, 1)], [p(a, 0.4), p(a, 1.25)], [p(b, 0.4), p(b, 1.25)]], 'dim', { dims: true, w: 0.03, min: 1.2, layer: LAYER_ITEMS + 0.9 })
    items.push({ kind: 'label', group: 'dims', p: [(a[0] + b[0]) / 2 + off[0], (a[1] + b[1]) / 2 + off[1], (a[2] + b[2]) / 2 + off[2]], key, value, lift: 0 })
  }
  const box = (x0, y0, z0, x1, y1, z1, fill, opts = {}) => {
    const q = (pts, n) => poly(pts, fill, { ...opts, normal: n, cull: true })
    q([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1])
    q([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0])
    q([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0])
    q([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0])
    q([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0])
  }

  // ------------------------------------------------------------------------------- the birds
  const pickCoat = (i) => {
    let r = hash01(i, 9)
    for (const c of PIGEON_COATS) {
      if (r < c.share) return c
      r -= c.share
    }
    return PIGEON_COATS[0]
  }
  /** spots = [{ x, y, face, mode, stay }]: one = a bird that stays there, more = it goes round. */
  const bird = (spots, z, { sits = false, speed = 0.8, flies = false } = {}) => {
    const i = birds.length
    const c = pickCoat(i)
    const legs = spots.map((p, k) => {
      const to = spots[(k + 1) % spots.length]
      return { mode: p.mode, x: p.x, y: p.y, face: p.face, stay: p.stay ?? 1, walk: spots.length > 1 ? Math.sqrt((to.x - p.x) ** 2 + (to.y - p.y) ** 2) / speed : 0, tx: to.x, ty: to.y, tface: to.face }
    })
    const total = spots.length > 1 ? legs.reduce((sum, l) => sum + l.stay + l.walk, 0) : 0
    birds.push({ coat: c, coatId: PIGEON_COATS.indexOf(c), s: 0.95 + 0.1 * hash01(i, 7), legs, total, start: hash01(i, 8) * total, seed: hash01(i, 3), sits, speed, ground: z, yard: false, flies })
  }
  /** Birds pecking on a piece of ground. */
  const walkers = (n, x0, y0, x1, y1, z) => {
    for (let k = 0; k < n; k += 1) {
      const id = birds.length
      const spots = [0, 1, 2].map((j) => ({ x: x0 + (x1 - x0) * hash01(id, 11 + j), y: y0 + (y1 - y0) * hash01(id, 21 + j), face: hash01(id, 31 + j) * TAU, mode: 'forage', stay: 4 + 9 * hash01(id, 41 + j) }))
      bird(spots, z)
    }
  }
  /** Birds flying a round: an ellipse at a steady height. */
  const flyers = (n, cx, cy, rx, ry, z0, z1) => {
    for (let k = 0; k < n; k += 1) {
      const id = birds.length
      const from = hash01(id, 51) * TAU
      const grow = 0.75 + 0.25 * hash01(id, 52)
      const spots = Array.from({ length: 16 }, (_, j) => {
        const a = from + (j / 16) * TAU
        return { x: cx + Math.cos(a) * rx * grow, y: cy + Math.sin(a) * ry * grow, face: Math.atan2(Math.cos(a) * ry, -Math.sin(a) * rx), mode: 'fly', stay: 0 }
      })
      bird(spots, z0 + (z1 - z0) * hash01(id, 53), { speed: 9, flies: true })
    }
  }

  // ------------------------------------------------------------------------ shelves of nest boxes
  /** Boxes with the front at y = front, looking south. look: board (door hole + porch) | open (low sill). */
  const shelves = (x0, front, z0, { cols, tiers, w, d, h, look, door = 0, porch = 0 }) => {
    const back = front + d
    for (let t = 0; t < tiers; t += 1) {
      const za = z0 + t * h
      const zb = za + h
      poly([[x0, front, za], [x0, back, za], [x0, back, zb], [x0, front, zb]], 'ramp', { normal: [-1, 0, 0], cull: true, stroke: 'door' })
      poly([[x0 + cols * w, front, za], [x0 + cols * w, back, za], [x0 + cols * w, back, zb], [x0 + cols * w, front, zb]], 'ramp', { normal: [1, 0, 0], cull: true, stroke: 'door' })
      for (let c = 0; c < cols; c += 1) {
        const xa = x0 + c * w
        const xb = xa + w
        const xm = (xa + xb) / 2
        poly([[xa, back, za], [xb, back, za], [xb, back, zb], [xa, back, zb]], 'ramp', { normal: [0, 1, 0], cull: true, stroke: 'door' })
        if (t === tiers - 1) poly([[xa, front, zb], [xb, front, zb], [xb, back, zb], [xa, back, zb]], 'ramp', { normal: [0, 0, 1], cull: true, stroke: 'door' })
        if (t === 0) poly([[xa, front, za], [xb, front, za], [xb, back, za], [xa, back, za]], 'door', { normal: [0, 0, -1], cull: true })
        const face = { normal: [0, -1, 0], cull: true }
        if (look === 'board') {
          poly([[xa, front, za], [xb, front, za], [xb, front, zb], [xa, front, zb]], (c + t) % 2 ? 'ramp' : 'guard', { ...face, stroke: 'door' })
          const r = door / 2
          const sill = za + 0.1
          const arch = [[xm - r, front, sill], [xm + r, front, sill]]
          for (let j = 0; j <= 8; j += 1) arch.push([xm + Math.cos((j / 8) * Math.PI) * r, front, sill + door * 0.6 + Math.sin((j / 8) * Math.PI) * door * 0.4])
          poly(arch, 'popHole', { ...face, bias: -0.15 })
          if (porch > 0) box(xa + 0.04, front - porch, za - 0.02, xb - 0.04, front, za + 0.05, 'fencePost', { bias: -0.05 })
        } else {
          poly([[xa, front, za], [xb, front, za], [xb, front, zb], [xa, front, zb]], 'popHole', { ...face, stroke: 'door', bias: 0.02 })
          poly([[xa, front, za], [xb, front, za], [xb, front, za + h * 0.24], [xa, front, za + h * 0.24]], 'guard', { ...face, stroke: 'door', bias: -0.04 })
        }
      }
    }
  }

  /** Slope of a gable roof; see-through where it would hide the birds. */
  const gable = (x0, x1, hy, wall, ridge, over, fill) => {
    for (const s of [-1, 1]) {
      const fall = ((ridge - wall) / hy) * over
      poly([[x0 - over, s * (hy + over), wall - fall], [x1 + over, s * (hy + over), wall - fall], [x1 + over, 0, ridge], [x0 - over, 0, ridge]], fill, { normal: [0, s * (ridge - wall), hy], roofSide: s, roofAt: [0, s * hy * 0.5, (wall + ridge) / 2], cutawayAlpha: 0.12, stroke: 'ridgeCap' })
    }
  }

  let L
  let W
  let H
  let R
  let outFt = 0
  const p = plan

  if (p.house === 'khop') {
    // ------------------------------------------------------------------- boxes on posts
    const { cols, tiers, cellW: cw, cellD: cd, cellH: ch, door, porch, standFt } = p
    const shown = Math.min(DRAWN_UNITS, p.units)
    const uw = cols * cw
    const gap = 3
    L = shown * uw + (shown - 1) * gap
    W = cd
    const foot = EARTH + standFt
    H = foot + tiers * ch
    R = H + 0.45 + cd * 0.3
    const front = -cd / 2
    const left = Math.min(p.pairs, Math.floor((shown * cols * tiers) / 2)) // pairs in the picture; every second box is the spare one
    for (let u = 0; u < shown; u += 1) {
      const x0 = -L / 2 + u * (uw + gap)
      const legs = []
      for (const px of [x0 + 0.12, x0 + uw - 0.12]) for (const py of [front + 0.12, front + cd - 0.12]) legs.push([px, py])
      for (const [px, py] of legs) {
        box(px - 0.1, py - 0.1, EARTH, px + 0.1, py + 0.1, foot, 'trunk')
        // Upside-down tin funnel: rats and cats cannot climb past it.
        cyl(px, py, foot - 1.5, 0.42, foot - 1.05, 0.12, 'tin', { top: 'tinAlt', bias: -0.1 })
      }
      segs([[[x0, front + 0.12, foot - 0.12], [x0 + uw, front + 0.12, foot - 0.12]], [[x0, front + cd - 0.12, foot - 0.12], [x0 + uw, front + cd - 0.12, foot - 0.12]]], 'trunk', { w: 0.16, min: 1 })
      shelves(x0, front, foot, { cols, tiers, w: cw, d: cd, h: ch, look: 'board', door, porch })
      if (roof !== 'off') {
        // One slope to the back: rain runs away from the doors.
        const o = 0.55
        poly([[x0 - o, front - porch - 0.25, R], [x0 + uw + o, front - porch - 0.25, R], [x0 + uw + o, front + cd + o, H + 0.2], [x0 - o, front + cd + o, H + 0.2]], 'tin', { bias: -0.5, stroke: 'ridgeCap' })
        for (const px of [x0 + 0.08, x0 + uw - 0.08]) segs([[[px, front + 0.05, H], [px, front + 0.05, R - 0.16]]], 'trunk', { w: 0.12, min: 1 })
      }
      // One bird of most pairs sits on its porch.
      for (let c = 0; c < cols * tiers; c += 1) {
        const nth = u * cols * tiers + c
        if (nth % 2 || nth / 2 >= left) continue
        const id = u * 97 + c
        if (hash01(id, 61) > (night ? 0.12 : 0.6)) continue
        const t = Math.floor(c / cols)
        bird([{ x: x0 + ((c % cols) + 0.32 + 0.36 * hash01(id, 62)) * cw, y: front - porch * 0.55, face: -Math.PI / 2 + (hash01(id, 63) - 0.5) * 2.2, mode: 'rest' }], foot + t * ch + 0.05, { sits: hash01(id, 64) < 0.3 })
      }
    }
    const yard = front - porch - 1.2
    outFt = porch + 4.6
    if (!night) {
      walkers(Math.min(14, Math.max(1, Math.round(left * 0.5))), -L / 2 - 1, yard - 4.4, L / 2 + 1, yard, EARTH)
      if (left > 1) flyers(Math.min(6, Math.max(1, Math.round(left * 0.2))), 0, 1, L / 2 + 5, 5.5, R + 0.6, R + 2.6)
    }
    ground(-60, -60, 60, 60, EARTH - 0.02, 'grass', 0)
    ground(-L / 2 - 2, yard - 5.4, L / 2 + 2, cd / 2 + 1.5, EARTH, 'yardEarth', 0.05)
    box(-0.9, yard - 2.4, EARTH, 0.9, yard - 1.9, EARTH + 0.22, 'feeder')
    ground(-0.8, yard - 2.32, 0.8, yard - 1.98, EARTH + 0.23, 'feed', 0.65)
    cyl(L / 2 + 0.4, yard - 1.6, EARTH, 0.42, EARTH + 0.12, 0.42, 'drinker', { top: 'water' })
    cyl(L / 2 + 0.4, yard - 1.6, EARTH + 0.12, 0.26, EARTH + 0.75, 0.2, 'bottle', { bias: -0.05 })
    label([-L / 2 + cw / 2, front, foot + ch * 0.4], 'pgDoor', null, 4)
    label([L / 2 - 0.12, front + 0.12, foot - 1.2], 'pgGuard', null, 2)
    label([0, yard - 2.1, EARTH + 0.2], 'pgFeed', null, 2)
    size([-L / 2, front - porch, foot], [-L / 2 + uw, front - porch, foot], [0, -0.35, -0.35], 'pgWidth', uw)
    size([L / 2, front, EARTH], [L / 2, front, foot], [0.9, 0, 0], 'pgStand', standFt)
    size([L / 2, front, foot], [L / 2, front, H], [0.9, 0, 0], 'pgBoxes', tiers * ch)
  } else if (p.house === 'loft') {
    // ------------------------------------------------------------ walk-in room with a flypen
    const shown = Math.min(DRAWN_ROOMS, p.rooms)
    const { roomL, roomW, wallFt, penFt, cellW: cw, cellD: cd, cellH: ch, nestCols, nestTiers } = p
    L = shown * roomL
    W = roomW
    H = wallFt
    R = wallFt + Math.min(3, W * 0.3)
    outFt = penFt
    const hx = L / 2
    const hy = W / 2
    const sill = 2.6
    ground(-70, -70, 70, 70, EARTH - 0.02, 'grass', 0)
    ground(-hx - 1, -hy - penFt - 1, hx + 1, hy + 1, EARTH, 'path', 0.04)
    box(-hx, -hy, EARTH, hx, hy, 0, 'brick', { layer: LAYER_GROUND + 0.3 })
    ground(-hx, -hy, hx, hy, 0.01, 'litter', 0.4)
    ground(-hx, -hy - penFt, hx, -hy, EARTH + 0.02, 'yardStraw', 0.06)
    const wall = (pts, normal, fill, extra = {}) => poly(pts, fill, { normal, structural: true, stroke: 'door', ...extra })
    // North: boards all the way up, the cold wind comes from there. East and west: half open.
    wall([[-hx, hy, 0], [hx, hy, 0], [hx, hy, H], [-hx, hy, H]], [0, 1, 0], 'ramp')
    for (const s of [-1, 1]) {
      const x = s * hx
      wall([[x, -hy, 0], [x, hy, 0], [x, hy, sill], [x, -hy, sill]], [s, 0, 0], 'ramp')
      wall([[x, -hy, H], [x, hy, H], [x, 0, R]], [s, 0, 0], 'guard')
      segs(netLattice(-hy, hy, sill, H, 0.7).map(([a, b, c, d]) => [[x, a, b], [x, c, d]]), 'net', { normal: [s, 0, 0], structural: true, at: [x, 0, H / 2], w: 0.02, min: 0.5, alpha: 0.4, cutawayAlpha: 0.3 })
    }
    // South: a low wall, wire above it and a hatch to the flypen for every room.
    for (let r = 0; r < shown; r += 1) {
      const x0 = -hx + r * roomL
      const xm = x0 + roomL / 2
      wall([[x0, -hy, 0], [x0 + roomL, -hy, 0], [x0 + roomL, -hy, sill], [x0, -hy, sill]], [0, -1, 0], 'ramp')
      const hatch = Math.min(1.6, roomL * 0.3)
      for (const off of [-0.03, 0.03]) poly([[xm - hatch / 2, -hy + off, sill], [xm + hatch / 2, -hy + off, sill], [xm + hatch / 2, -hy + off, sill + 1], [xm - hatch / 2, -hy + off, sill + 1]], 'popHole', { normal: [0, Math.sign(off), 0], cull: true, mount: [0, -1, 0], mountAt: [xm, -hy, sill], stroke: 'cap', lineWidth: 1.6, alpha: 0.75 })
      box(xm - hatch / 2 - 0.2, -hy - 0.8, sill - 0.08, xm + hatch / 2 + 0.2, -hy, sill, 'fencePost')
      if (r === 0) label([xm, -hy, sill + 0.6], 'pgHatch', null, 4)
      if (r > 0) segs(netLattice(-hy, hy, 0, H, 0.9).map(([a, b, c, d]) => [[x0, a, b], [x0, c, d]]), 'net', { w: 0.02, min: 0.5, alpha: 0.4 })

      // Two nests for every pair against the north wall.
      const nx = xm - (nestCols * cw) / 2
      shelves(nx, hy - cd, 0.7, { cols: nestCols, tiers: nestTiers, w: cw, d: cd, h: ch, look: 'open' })
      for (const x of [nx + 0.1, nx + nestCols * cw - 0.1]) box(x - 0.08, hy - cd + 0.05, 0, x + 0.08, hy - cd + 0.2, 0.7, 'trunk')
      if (r === 0) label([nx + cw, hy - cd, 0.7 + nestTiers * ch * 0.75], 'pgNests', p.nests, 6)

      // Perches across the room, feed, water, grit.
      const bars = [[0.12, 5.6], [-0.12, 4.6]].map(([k, z]) => [k * W, Math.min(z, H - 1.2)])
      for (const [y, z] of bars) segs([[[x0 + 0.1, y, z], [x0 + roomL - 0.1, y, z]]], 'trunk', { w: 0.13, min: 1 })
      if (r === 0) label([x0 + roomL * 0.2, bars[0][0], bars[0][1]], 'pgPerch', null, 6)
      const trough = Math.min(2.4, roomL * 0.35)
      box(xm - trough / 2, -hy * 0.45 - 0.2, 0.02, xm + trough / 2, -hy * 0.45 + 0.2, 0.3, 'feeder')
      poly([[xm - trough / 2 + 0.06, -hy * 0.45 - 0.14, 0.31], [xm + trough / 2 - 0.06, -hy * 0.45 - 0.14, 0.31], [xm + trough / 2 - 0.06, -hy * 0.45 + 0.14, 0.31], [xm - trough / 2 + 0.06, -hy * 0.45 + 0.14, 0.31]], 'feed', { bias: -0.2 })
      cyl(x0 + roomL * 0.85, -hy * 0.5, 0.02, 0.4, 0.14, 0.4, 'drinker', { top: 'water' })
      cyl(x0 + roomL * 0.85, -hy * 0.5, 0.14, 0.25, 0.8, 0.2, 'bottle', { bias: -0.05 })
      cyl(x0 + roomL * 0.16, -hy * 0.5, 0.02, 0.25, 0.22, 0.28, 'brick', { top: 'cap' })
      if (r === 0) {
        label([xm, -hy * 0.45, 0.3], 'pgFeed', null, 2)
        label([x0 + roomL * 0.16, -hy * 0.5, 0.2], 'pgGrit', null, 2)
      }

      // The birds of this room: nests, perches, floor, flypen.
      const n = Math.min(44, 2 * Math.max(1, Math.min(p.perRoom, p.pairs - (p.rooms - shown + r) * p.perRoom)))
      const inNest = Math.min(nestCols * nestTiers, Math.round(n * (night ? 0.45 : 0.25)))
      const onBars = Math.min(n - inNest, Math.round(n * (night ? 0.55 : 0.3)))
      for (let k = 0; k < inNest; k += 1) {
        const c = Math.floor((k * nestCols * nestTiers) / inNest)
        bird([{ x: nx + ((c % nestCols) + 0.5) * cw, y: hy - cd + 0.1, face: -Math.PI / 2 + (hash01(k, 65 + r) - 0.5), mode: 'rest' }], 0.7 + Math.floor(c / nestCols) * ch + 0.1, { sits: true })
      }
      for (let k = 0; k < onBars; k += 1) {
        const [y, z] = bars[k % 2]
        bird([{ x: x0 + 0.5 + ((roomL - 1) * (Math.floor(k / 2) + 0.5)) / Math.ceil(onBars / 2), y, face: (hash01(k, 66 + r) < 0.7 ? -1 : 1) * (Math.PI / 2) + (hash01(k, 67) - 0.5) * 0.5, mode: 'rest' }], z + 0.06, { sits: night || hash01(k, 68) < 0.4 })
      }
      if (!night) {
        const rest = Math.max(0, n - inNest - onBars)
        const out = penFt > 0 ? Math.round(rest * 0.6) : 0
        walkers(rest - out, x0 + 0.5, -hy + 0.5, x0 + roomL - 0.5, hy - cd - 0.5, 0.02)
        if (out > 0) {
          const air = Math.min(3, Math.floor(out / 3))
          const seats = Math.min(4, Math.round((out - air) * 0.5)) // on the perch along the far net
          for (let k = 0; k < seats; k += 1) bird([{ x: x0 + (roomL * (k + 0.5)) / seats, y: -hy - penFt + 0.9, face: Math.PI / 2 + (hash01(k, 69 + r) - 0.5), mode: 'rest' }], 4.46, { sits: hash01(k, 70 + r) < 0.4 })
          walkers(out - air - seats, x0 + 0.5, -hy - penFt + 0.5, x0 + roomL - 0.5, -hy - 1, EARTH + 0.03)
          flyers(air, xm, -hy - penFt / 2, roomL * 0.36, penFt * 0.36, 2.2, H - 1.6)
        }
      }
    }
    if (penFt > 0) {
      const y1 = -hy - penFt
      const net = (list, opts = {}) => segs(list, 'net', { w: 0.02, min: 0.5, alpha: 0.36, ...opts })
      const posts = []
      const n = Math.max(1, Math.round(L / 6))
      for (let i = 0; i <= n; i += 1) {
        const x = -hx + (L * i) / n
        posts.push([[x, y1, EARTH], [x, y1, H]], [[x, y1, H], [x, -hy, H]])
      }
      posts.push([[-hx, y1, H], [hx, y1, H]], [[-hx, y1, EARTH], [hx, y1, EARTH]])
      net(netLattice(-hx, hx, EARTH, H, 0.8).map(([a, b, c, d]) => [[a, y1, b], [c, y1, d]]), { bias: -1 })
      for (const x of [-hx, hx]) net(netLattice(y1, -hy, EARTH, H, 0.8).map(([a, b, c, d]) => [[x, a, b], [x, c, d]]))
      net(netLattice(-hx, hx, y1, -hy, 1).map(([a, b, c, d]) => [[a, b, H], [c, d, H]]), { alpha: 0.24, bias: -1.5 })
      segs(posts, 'fencePost', { w: 0.14, min: 1 })
      segs([[[-hx, y1 + 0.9, 4.4], [hx, y1 + 0.9, 4.4]]], 'trunk', { w: 0.12, min: 1 })
      label([hx * 0.4, y1 + penFt * 0.4, H], 'pgPen', null, 6)
      size([hx, y1, EARTH], [hx, -hy, EARTH], [1.1, 0, 0], 'pgPenDepth', penFt)
    }
    if (roof !== 'off') gable(-hx, hx, hy, H, R, 0.8, 'tin')
    size([-hx, -hy - penFt, EARTH], [-hx + roomL, -hy - penFt, EARTH], [0, -1.2, 0], 'pgLength', roomL)
    size([hx, -hy, EARTH], [hx, hy, EARTH], [1.1, 0, 0], 'pgWidth', roomW)
    size([-hx, -hy, 0], [-hx, -hy, H], [-1, 0, 0], 'pgWall', wallFt)
  } else {
    // --------------------------------------------------------------- cages in tiers in a room
    const { cols, tiers, cellW: cw, cellD: cd, cellH: ch, legFt, wallFt } = p
    const { rows } = p
    L = p.roomL
    W = p.roomW
    H = wallFt
    R = wallFt + Math.min(3.4, W * 0.2)
    const hx = L / 2
    const hy = W / 2
    ground(-70, -70, 70, 70, EARTH - 0.02, 'grass', 0)
    ground(-hx - 1.5, -hy - 1.5, hx + 1.5, hy + 1.5, EARTH, 'path', 0.04)
    box(-hx, -hy, EARTH, hx, hy, 0, 'brick', { layer: LAYER_GROUND + 0.3 })
    ground(-hx, -hy, hx, hy, 0.01, 'plinth', 0.4)
    const sill = 2.4
    const wall = (pts, normal, fill) => poly(pts, fill, { normal, structural: true, stroke: 'cap' })
    for (const s of [-1, 1]) {
      wall([[-hx, s * hy, 0], [hx, s * hy, 0], [hx, s * hy, sill], [-hx, s * hy, sill]], [0, s, 0], 'brick')
      segs(netLattice(-hx, hx, sill, H, 0.9).map(([a, b, c, d]) => [[a, s * hy, b], [c, s * hy, d]]), 'net', { normal: [0, s, 0], structural: true, at: [0, s * hy, H / 2], w: 0.02, min: 0.5, alpha: 0.4, cutawayAlpha: 0.24 })
      wall([[s * hx, -hy, 0], [s * hx, hy, 0], [s * hx, hy, H], [s * hx, 0, R], [s * hx, -hy, H]], [s, 0, 0], 'plaster')
    }
    for (const x of [-hx, 0, hx]) for (const y of [-hy, hy]) segs([[[x, y, sill], [x, y, H]]], 'post', { normal: [0, Math.sign(y), 0], structural: true, at: [x, y, H / 2], w: 0.3, min: 1.2, cutawayAlpha: 0.4 })
    const x0 = -(cols * cw) / 2
    let cell = 0
    for (let r = 0; r < rows; r += 1) {
      const lane = (W - rows * cd) / (rows + 1)
      const front = -hy + lane + r * (cd + lane)
      for (let c = 0; c <= cols; c += 3) {
        const x = Math.min(x0 + c * cw, x0 + cols * cw)
        segs([[[x, front, 0], [x, front, legFt + tiers * ch]], [[x, front + cd, 0], [x, front + cd, legFt + tiers * ch]]], 'chain', { w: 0.09, min: 1 })
      }
      for (let t = 0; t < tiers; t += 1) {
        const za = legFt + t * ch
        const zb = za + ch - 0.18
        for (let c = 0; c < cols; c += 1) {
          const xa = x0 + c * cw
          const xb = xa + cw
          poly([[xa, front, za - 0.1], [xb, front, za - 0.1], [xb, front + cd, za - 0.1], [xa, front + cd, za - 0.1]], 'tin', { bias: 0.3, stroke: 'tinAlt' }) // dropping tray
          const frame = [[[xa, front, za], [xb, front, za]], [[xa, front, zb], [xb, front, zb]], [[xa, front, za], [xa, front, zb]], [[xb, front, za], [xb, front, zb]]]
          const bars = []
          const nb = Math.max(4, Math.round(cw / 0.22))
          for (let j = 1; j < nb; j += 1) bars.push([[xa + (cw * j) / nb, front, za], [xa + (cw * j) / nb, front, zb]])
          segs(frame, 'fanHub', { w: 0.05, min: 0.8, bias: -0.1 })
          segs(bars, 'fanHub', { w: 0.018, min: 0.45, alpha: 0.65, bias: -0.1 })
          segs([[[xa, front + cd, za], [xb, front + cd, za]], [[xa, front + cd, zb], [xb, front + cd, zb]], [[xa, front, zb], [xa, front + cd, zb]], [[xb, front, zb], [xb, front + cd, zb]], [[xa, front + cd, za], [xa, front + cd, zb]]], 'fanHub', { w: 0.03, min: 0.5, alpha: 0.8 })
          cyl(xa + cw * 0.76, front + cd * 0.66, za, 0.3, za + 0.2, 0.38, 'brick', { top: 'litter' }) // earthen nest bowl
          box(xa + 0.1, front - 0.22, za + 0.12, xa + cw * 0.45, front - 0.02, za + 0.34, 'feeder', { bias: -0.15 })
          box(xa + cw * 0.58, front - 0.2, za + 0.12, xa + cw * 0.86, front - 0.02, za + 0.36, 'pipe', { bias: -0.15 })
          if (cell < p.pairs) {
            bird([{ x: xa + cw * 0.3, y: front + cd * 0.4, face: -Math.PI / 2 + (hash01(cell, 71) - 0.5) * 1.6, mode: hash01(cell, 72) < 0.4 && !night ? 'feed' : 'rest' }], za + 0.02, { sits: night })
            bird([{ x: xa + cw * 0.76, y: front + cd * 0.66, face: -Math.PI / 2 + (hash01(cell, 73) - 0.5) * 2, mode: 'rest' }], za + 0.16, { sits: true })
          }
          cell += 1
        }
      }
      if (r === 0) {
        label([x0 + cw * 0.5, front, legFt + (tiers - 0.4) * ch], 'pgCage', p.cages, 6)
        label([x0 + cw * (Math.min(cols, 2) - 0.24), front + cd * 0.6, legFt + 0.2], 'pgBowl', null, 4)
        label([x0 + cw * (Math.min(cols, 3) - 0.73), front, legFt + 0.3], 'pgFeed', null, 2)
        size([x0, front, legFt], [x0 + cw, front, legFt], [0, -0.5, -0.3], 'pgCageW', cw)
        size([x0, front, 0], [x0, front, legFt], [-0.6, 0, 0], 'pgLeg', legFt)
      }
    }
    if (roof !== 'off') gable(-hx, hx, hy, H, R, 1.2, 'tin')
    size([-hx, -hy, EARTH], [hx, -hy, EARTH], [0, -1.8, 0], 'pgLength', L)
    size([hx, -hy, EARTH], [hx, hy, EARTH], [1.8, 0, 0], 'pgWidth', W)
  }

  return {
    items,
    flock: { species: 'Pigeon', model: PIGEON_MODEL, heat: 'ok', young: false, birds },
    roof: p.house === 'khop' ? 'full' : roof,
    presets: { reset: { yaw: p.house === 'khop' ? 334 : 326, pitch: p.house === 'khop' ? 14 : 27, zoom: 1, panX: 0, panY: 0, dist: 1, tx: 0 } },
    radius: 0.5 * Math.sqrt((L + 6) ** 2 + (W + 6 + outFt) ** 2 + R * R),
    targetZ: R / 2.4,
    targetY: -outFt / 2,
    halfLength: L / 2,
    meta: { lengthFt: L, widthFt: W, wallHeightFt: H, ridgeHeightFt: R, type: 'open', small: true, outHighFt: p.house === 'khop' ? 0.6 : H, outFt, outHalfFt: L / 2, birds: birds.length },
  }
}
