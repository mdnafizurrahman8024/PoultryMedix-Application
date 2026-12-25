/**
 * The whole farm in 3D: the land of lib/farmMap.js with its sheds, yards, pond, stores and trees,
 * drawn by the same engine as the shed (lib/shed3dScene.js). Mirrored by Flutter
 * lib/features/farm/planner/farm_scene.dart.
 *
 * World: x east, y north, z up, (0, 0) in the middle of the land. Every building is a block; the
 * engine works out which block stands in front of which.
 */
import { houseRect, pondDecimalOf, rectOf, shedSizes } from './farmMap.js'
import { LAYER_AIR, LAYER_GROUND, LAYER_ITEMS, netLattice, smoothPath } from './shed3dScene.js'

const BIRDS_PER_YARD = 46

/** Repeatable random number 0..1. */
function rnd(i, salt) {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453
  return v - Math.floor(v)
}

function unit(n) {
  const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2])
  return [n[0] / l, n[1] / l, n[2] / l]
}

/**
 * { map: { land, items }, sizes, wind: 'summer' | 'winter' | null, birdsOut } → a scene for
 * buildRenderList(). Labels carry the key of the item type and its number (0 = the only one).
 */
export function buildFarmScene({ map, sizes, wind = null, birdsOut = true }) {
  const { land, items: things } = map
  const X = (x) => x - land.l / 2
  const Y = (y) => land.w / 2 - y
  const hx = land.l / 2
  const hy = land.w / 2
  const items = []
  const blocks = []
  let block = null

  const add = (it) => items.push(block === null ? it : { ...it, block })
  const poly = (pts, fill, opts = {}) => add({ kind: 'poly', pts, fill, stroke: null, alpha: 1, lineWidth: 1, layer: LAYER_ITEMS, normal: null, cull: false, ...opts, ...(opts.normal ? { normal: unit(opts.normal) } : {}) })
  const segs = (list, color, opts = {}) => list.length && add({ kind: 'segs', list, color, w: 0.05, min: 0.5, alpha: 1, layer: LAYER_ITEMS, normal: null, cull: false, ...opts })
  const cyl = (x, y, z0, r0, z1, r1, fill, opts = {}) => add({ kind: 'cyl', x, y, z0, r0, z1, r1, fill, top: fill, topShade: 1.12, alpha: 1, layer: LAYER_ITEMS, ...opts })
  const ball = (x, y, z, r, fill, opts = {}) => add({ kind: 'ball', c: [x, y, z], r, fill, alpha: 1, layer: LAYER_ITEMS, ...opts })
  const ground = (x0, y0, x1, y1, z, fill, level, opts = {}) => poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], fill, { layer: LAYER_GROUND + level, ...opts })
  /** Everything drawn inside `draw` belongs to one building on this piece of ground. */
  const building = (x0, y0, x1, y1, draw) => {
    block = blocks.length
    blocks.push({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) })
    draw()
    block = null
  }
  const box = (x0, y0, z0, x1, y1, z1, fill, opts = {}) => {
    const q = (pts, n) => poly(pts, fill, { ...opts, normal: n, cull: true })
    q([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1])
    q([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0])
    q([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0])
    q([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0])
    q([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0])
  }
  /** A house with walls and a gable roof; the ridge runs along the longer side. */
  const house = (x0, y0, x1, y1, wall, ridge, { low = 0, wallFill = 'plaster', roofFill = 'tin', door = true } = {}) => {
    const along = x1 - x0 >= y1 - y0
    // u runs along the ridge, v across it.
    const [u0, u1, v0, v1] = along ? [x0, x1, y0, y1] : [y0, y1, x0, x1]
    const p = (u, v, z) => (along ? [u, v, z] : [v, u, z])
    const n = (u, v, z) => (along ? [u, v, z] : [v, u, z])
    const mid = (v0 + v1) / 2
    const base = low > 0 ? low : wall
    box(x0, y0, 0, x1, y1, base, wallFill)
    if (low > 0) {
      // Open shed: wire net between posts above the low wall, birds and dark inside.
      for (const [v, s] of [[v0, -1], [v1, 1]]) {
        poly([p(u0, v, low), p(u1, v, low), p(u1, v, wall), p(u0, v, wall)], 'fanDark', { normal: n(0, s, 0), cull: true, alpha: 0.72, bias: 0.05 })
        const posts = Math.max(2, Math.min(24, Math.round((u1 - u0) / 10)))
        for (let i = 0; i <= posts; i += 1) {
          const u = u0 + ((u1 - u0) * i) / posts
          const at = Math.min(u1 - 0.3, Math.max(u0 + 0.3, u))
          poly([p(at - 0.3, v, low), p(at + 0.3, v, low), p(at + 0.3, v, wall), p(at - 0.3, v, wall)], 'post', { normal: n(0, s, 0), cull: true, bias: -0.05 })
        }
      }
      for (const [u, s] of [[u0, -1], [u1, 1]]) poly([p(u, v0, low), p(u, v1, low), p(u, v1, wall), p(u, v0, wall)], 'panel', { normal: n(s, 0, 0), cull: true })
    }
    for (const [u, s] of [[u0, -1], [u1, 1]]) {
      poly([p(u, v0, wall), p(u, v1, wall), p(u, mid, ridge)], low > 0 ? 'panel' : wallFill, { normal: n(s, 0, 0), cull: true })
      if (door && s < 0) poly([p(u - 0.05, mid - 1.6, 0), p(u - 0.05, mid + 1.6, 0), p(u - 0.05, mid + 1.6, Math.min(6.6, wall)), p(u - 0.05, mid - 1.6, Math.min(6.6, wall))], 'door', { normal: n(s, 0, 0), cull: true, bias: -0.3 })
    }
    // Roof with an overhang; the slope away from the camera is drawn first by its depth.
    const over = low > 0 ? 2.5 : 1.2
    const fall = ((ridge - wall) / Math.max(1, (v1 - v0) / 2)) * over
    for (const [v, s] of [[v0, -1], [v1, 1]]) {
      poly([p(u0 - 1, v + s * over, wall - fall), p(u1 + 1, v + s * over, wall - fall), p(u1 + 1, mid, ridge), p(u0 - 1, mid, ridge)], roofFill, { normal: n(0, s * (ridge - wall), (v1 - v0) / 2), bias: -2, stroke: 'ridgeCap' })
    }
    segs([[p(u0 - 1, mid, ridge + 0.05), p(u1 + 1, mid, ridge + 0.05)]], 'ridgeCap', { w: 0.5, min: 1, bias: -3 })
  }
  const label = (x, y, z, key, value, lift) => items.push({ kind: 'label', group: 'names', p: [x, y, z], key, value, lift })
  /** Wire fence from a to b with posts. */
  const fence = (a, b, high) => {
    const len = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)
    if (!(len > 0.5)) return
    const n = Math.max(1, Math.min(16, Math.round(len / 12)))
    building(a[0] - 0.1, a[1] - 0.1, b[0] + 0.1, b[1] + 0.1, () => {
      for (let i = 0; i < n; i += 1) {
        const wide = len / n
        const on = (u, z) => [a[0] + ((b[0] - a[0]) * (i * wide + u)) / len, a[1] + ((b[1] - a[1]) * (i * wide + u)) / len, z]
        segs(netLattice(0, wide, 0, high, Math.max(1.4, wide / 7)).map(([u0, z0, u1, z1]) => [on(u0, z0), on(u1, z1)]), 'net', { w: 0.03, min: 0.5, alpha: 0.34 })
        segs([[on(0, 0), on(0, high + 0.3)], [on(wide, 0), on(wide, high + 0.3)]], 'fencePost', { w: 0.3, min: 1 })
        segs([[on(0, high), on(wide, high)]], 'fencePost', { w: 0.12, min: 0.7 })
      }
    })
  }

  // -------------------------------------------------------------------------------- the land
  const out = Math.max(24, Math.max(land.l, land.w) * 0.12)
  ground(-hx - out, -hy - out, hx + out, hy + out, -0.2, 'grassDark', 0)
  ground(-hx, -hy, hx, hy, 0, 'grass', 0.02)
  const blades = []
  for (let i = 0; i < 260; i += 1) {
    const x = -hx + land.l * rnd(i, 1)
    const y = -hy + land.w * rnd(i, 2)
    blades.push([[x, y, 0.02], [x + 1.2, y + 0.8 * rnd(i, 3), 0.02]])
  }
  segs(blades, 'grassDark', { layer: LAYER_GROUND + 0.03, w: 0.2, alpha: 0.5 })

  const sheds = things.filter((t) => t.type === 'shed').length
  const nth = (t) => {
    const same = things.filter((p) => p.type === t.type)
    return same.length > 1 ? same.indexOf(t) + 1 : 0
  }
  const at = things.map((t) => {
    const r = rectOf(t, sizes, sheds)
    return { t, x0: X(r.x), x1: X(r.x + r.w), y0: Y(r.y + r.h), y1: Y(r.y) }
  })
  const gate = at.find((p) => p.t.type === 'gate')

  // Paths from the gate to the houses.
  if (gate) {
    const gx = (gate.x0 + gate.x1) / 2
    const gy = (gate.y0 + gate.y1) / 2
    ground(gx - (gate.t.rot ? out : 5), gy - (gate.t.rot ? 5 : out), gx + (gate.t.rot ? out : 5), gy + (gate.t.rot ? 5 : out), -0.1, 'path', 0.01)
    for (const p of at) {
      if (!['shed', 'chick', 'store', 'change', 'home'].includes(p.t.type)) continue
      const tx = Math.min(p.x1, Math.max(p.x0, gx))
      const ty = Math.min(p.y1, Math.max(p.y0, gy))
      // Two straight pieces: along the edge of the gate first.
      const turn = gate.t.rot ? [tx, gy] : [gx, ty]
      const strip = (a, b) => ground(Math.min(a[0], b[0]) - 2, Math.min(a[1], b[1]) - 2, Math.max(a[0], b[0]) + 2, Math.max(a[1], b[1]) + 2, 0.02, 'path', 0.05)
      strip([gx, gy], turn)
      strip(turn, [tx, ty])
    }
  }

  // Fence round the land with a gap for the gate.
  const sides = [[[-hx, -hy], [hx, -hy], 0], [[-hx, hy], [hx, hy], 0], [[-hx, -hy], [-hx, hy], 1], [[hx, -hy], [hx, hy], 1]]
  for (const [a, b, axis] of sides) {
    const g = gate
    const on = g && (axis === 0 ? !g.t.rot && Math.abs((g.y0 + g.y1) / 2 - a[1]) < 4 : g.t.rot && Math.abs((g.x0 + g.x1) / 2 - a[0]) < 4)
    if (!on) fence(a, b, 6)
    else if (axis === 0) {
      fence(a, [g.x0, a[1]], 6)
      fence([g.x1, a[1]], b, 6)
    } else {
      fence(a, [a[0], g.y0], 6)
      fence([a[0], g.y1], b, 6)
    }
  }

  // ------------------------------------------------------------------------------- the things
  at.forEach(({ t, x0, x1, y0, y1 }, index) => {
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    const n = nth(t)
    if (t.type === 'shed') {
      const h = houseRect(t, sizes)
      const own = shedSizes(t, sizes)
      const [a0, a1, b0, b1] = [X(h.x), X(h.x + h.w), Y(h.y + h.h), Y(h.y)]
      const ridge = 9 + Math.min(7, Math.min(h.w, h.h) * 0.22)
      ground(a0 - 2.5, b0 - 2.5, a1 + 2.5, b1 + 2.5, 0.04, 'plinth', 0.08)
      building(a0, b0, a1, b1, () => house(a0, b0, a1, b1, 9, ridge, { low: own.ec ? 0 : 2.5, wallFill: own.ec ? 'panel' : 'brick', roofFill: 'tin' }))
      label((a0 + a1) / 2, (b0 + b1) / 2, ridge, 'shed', n, 6)
      if (own.yardFt > 0) {
        const [q0, q1, r0, r1] = t.rot ? [a1, x1, y0, y1] : [x0, x1, y0, b0]
        ground(q0, r0, q1, r1, 0.03, own.pondDecimal > 0 ? 'yardEarth' : 'yardStraw', 0.07)
        const corners = t.rot ? [[q0, r0], [q1, r0], [q1, r1], [q0, r1]] : [[q0, r1], [q0, r0], [q1, r0], [q1, r1]]
        for (let i = 0; i < 3; i += 1) fence(corners[i], corners[i + 1], own.pondDecimal > 0 ? 3.2 : 5)
        if (birdsOut) {
          building(q0 + 0.3, r0 + 0.3, q1 - 0.3, r1 - 0.3, () => {
            for (let i = 0; i < BIRDS_PER_YARD; i += 1) {
              const x = q0 + 2 + (q1 - q0 - 4) * rnd(i, 11 + index)
              const y = r0 + 2 + (r1 - r0 - 4) * rnd(i, 31 + index)
              ball(x, y, 0.7, 0.62, i % 3 ? 'fanGuard' : 'feed')
            }
          })
        }
      }
    } else if (t.type === 'pond') {
      const oval = (grow, z) => Array.from({ length: 36 }, (_, i) => {
        const a = (i / 36) * Math.PI * 2
        const soft = (v) => Math.sign(v) * Math.abs(v) ** 0.6
        return [cx + soft(Math.cos(a)) * ((x1 - x0) / 2 + grow), cy + soft(Math.sin(a)) * ((y1 - y0) / 2 + grow), z]
      })
      poly(oval(0, 0.05), 'bank', { layer: LAYER_GROUND + 0.1 })
      poly(oval(-3, -0.6), 'pond', { layer: LAYER_GROUND + 0.11 })
      poly(oval(-Math.min(x1 - x0, y1 - y0) * 0.16 - 3, -0.6), 'pondDeep', { layer: LAYER_GROUND + 0.12, alpha: 0.55 })
      const glints = []
      for (let i = 0; i < 40; i += 1) {
        const a = rnd(i, 41 + index) * Math.PI * 2
        const r = 0.84 * Math.sqrt(rnd(i, 42 + index))
        const x = cx + Math.cos(a) * r * ((x1 - x0) / 2)
        const y = cy + Math.sin(a) * r * ((y1 - y0) / 2)
        const len = 1.5 + 4 * rnd(i, 43)
        glints.push([[x - len, y, -0.55], [x + len, y + 0.2, -0.55]])
      }
      segs(glints, 'ripple', { layer: LAYER_GROUND + 0.13, w: 0.14, min: 0.6, alpha: 0.5 })
      if (birdsOut && sizes.pondDecimal > 0) {
        for (let i = 0; i < 40; i += 1) {
          const a = rnd(i, 51 + index) * Math.PI * 2
          const r = 0.7 * Math.sqrt(rnd(i, 52 + index))
          ball(cx + Math.cos(a) * r * ((x1 - x0) / 2), cy + Math.sin(a) * r * ((y1 - y0) / 2), -0.2, 0.75, 'fanGuard', { layer: LAYER_GROUND + 0.14 })
        }
      }
      label(cx, cy, 0, 'pond', pondDecimalOf(t, sizes, sheds), 12)
    } else if (t.type === 'gate') {
      building(x0, y0, x1, y1, () => {
        const along = !t.rot
        const [a, b] = along ? [x0, x1] : [y0, y1]
        const c = along ? cy : cx
        const p = (u, v, z) => (along ? [u, c + v, z] : [c + v, u, z])
        for (const u of [a, b]) box(...p(u - 0.7, -0.7, 0), ...p(u + 0.7, 0.7, 9), 'brick')
        box(...p(a - 0.7, -0.5, 9), ...p(b + 0.7, 0.5, 10.6), 'compass')
        const bars = []
        for (let i = 0; i <= 8; i += 1) bars.push([p(a + ((b - a) * i) / 8, 0, 0.4), p(a + ((b - a) * i) / 8, 0, 6)])
        bars.push([p(a, 0, 0.6), p(b, 0, 0.6)], [p(a, 0, 5.8), p(b, 0, 5.8)])
        segs(bars, 'door', { w: 0.25, min: 0.9 })
      })
      // Wheel bath in front of the gate, inside the land.
      const inX = t.rot ? Math.sign(-cx) * 9 : 0
      const inY = t.rot ? 0 : Math.sign(-cy) * 9
      ground(cx + inX - 4, cy + inY - 4, cx + inX + 4, cy + inY + 4, 0.06, 'footbath', 0.15)
      label(cx, cy, 10.6, 'gate', 0, 4)
    } else if (t.type === 'well') {
      ground(x0 - 1, y0 - 1, x1 + 1, y1 + 1, 0.05, 'plinth', 0.14)
      building(x0, y0, x1, y1, () => {
        cyl(cx, cy, 0, 0.4, 3, 0.35, 'compass')
        cyl(cx, cy, 3, 0.55, 4.1, 0.5, 'compass', { bias: -0.1 })
        segs([[[cx, cy, 3.9], [cx - 2.6, cy, 5]], [[cx, cy, 2.9], [cx + 1.5, cy, 2.5]]], 'compass', { w: 0.3, min: 1.2, bias: -0.2 })
      })
      label(cx, cy, 4, 'well', 0, 4)
    } else if (t.type === 'pit') {
      // Lined pit with a tight cover; the cover stands open a little.
      building(x0 - 0.8, y0 - 0.8, x1 + 0.8, y1 + 0.8, () => {
        box(x0 - 0.8, y0 - 0.8, 0, x1 + 0.8, y1 + 0.8, 1, 'brick')
        poly([[x0, y0, 1.02], [x1, y0, 1.02], [x1, y1, 1.02], [x0, y1, 1.02]], 'popHole', { bias: -0.6 })
        poly([[x0, y0, 1.1], [cx + 0.4, y0, 1.1], [cx + 0.4, y1, 1.1], [x0, y1, 1.1]], 'fanHub', { bias: -0.9, stroke: 'edge' })
      })
      label(cx, cy, 1, 'pit', 0, 6)
    } else if (t.type === 'litter') {
      building(x0, y0, x1, y1, () => {
        const r = Math.min(x1 - x0, y1 - y0) * 0.42
        cyl(cx, cy, 0, r, 3.6, r * 0.25, 'litterDark', { top: 'litter' })
        for (const [px, py] of [[x0 + 0.5, y0 + 0.5], [x1 - 0.5, y0 + 0.5], [x1 - 0.5, y1 - 0.5], [x0 + 0.5, y1 - 0.5]]) segs([[[px, py, 0], [px, py, 8]]], 'ramp', { w: 0.4, min: 1 })
        poly([[x0 - 1, y0 - 1, 8], [x1 + 1, y0 - 1, 8], [x1 + 1, y1 + 1, 9.4], [x0 - 1, y1 + 1, 9.4]], 'tinAlt', { normal: [0, -0.1, 1], bias: -4, stroke: 'edge' })
      })
      label(cx, cy, 9, 'litter', 0, 4)
    } else {
      const [wall, ridge, look] = {
        chick: [8, 12, { low: 2.5, wallFill: 'brick', roofFill: 'panelRoof' }],
        store: [9, 12.5, { wallFill: 'cap', roofFill: 'curtain' }],
        change: [8, 11, { wallFill: 'plaster', roofFill: 'mortar' }],
        home: [10, 16, { wallFill: 'plaster', roofFill: 'brick' }],
      }[t.type]
      ground(x0 - 1.5, y0 - 1.5, x1 + 1.5, y1 + 1.5, 0.05, 'plinth', 0.09)
      building(x0, y0, x1, y1, () => house(x0, y0, x1, y1, wall, ridge, look))
      label(cx, cy, ridge, t.type, n, 5)
    }
  })

  // Trees outside the fence: they mark the edge and stand in nobody's wind.
  const treeAt = [[-0.9, 1], [-0.35, 1], [0.3, 1], [0.85, 1], [-1, 0.45], [-1, -0.4], [1, 0.5], [1, -0.35]]
  const size = Math.max(1, Math.min(2.6, Math.max(land.l, land.w) / 220))
  treeAt.forEach(([u, v], i) => {
    const x = u * hx + (Math.abs(u) === 1 ? Math.sign(u) * out * 0.5 : 0)
    const y = v * hy + (Math.abs(v) === 1 ? Math.sign(v) * out * 0.5 : 0)
    const r = (4.2 + 1.6 * rnd(i, 61)) * size
    building(x - r, y - r, x + r, y + r, () => {
      cyl(x, y, 0, 0.7 * size, 8 * size, 0.4 * size, 'trunk', { bias: 1 })
      ball(x, y, 10.5 * size, r, 'leafDark')
      ball(x - r * 0.4, y - r * 0.2, 12 * size, r * 0.72, 'leaf', { bias: -1 })
      ball(x + r * 0.35, y + r * 0.1, 13 * size, r * 0.6, 'leafLight', { bias: -2 })
    })
  })

  // The wind of the season over the whole farm.
  if (wind) {
    const from = wind === 'winter' ? 1 : -1
    const lanes = 5
    for (let i = 0; i < lanes; i += 1) {
      const x = -hx + (land.l * (i + 0.5)) / lanes
      const path = smoothPath([[x, from * (hy + out * 0.8), 15], [x + 3, from * hy * 0.3, 17], [x - 3, -from * hy * 0.4, 17], [x, -from * (hy + out * 0.8), 15]])
      items.push({ kind: 'flow', path, speed: Math.max(12, land.w / 14), offset: i * 0.83, warm: wind !== 'winter', cooled: false, intake: 0, layer: LAYER_AIR })
    }
  }

  return {
    items,
    blocks,
    flock: { birds: [] },
    roof: 'full',
    presets: { reset: { yaw: 332, pitch: 40, zoom: 1, panX: 0, panY: 0, dist: 1, tx: 0 } },
    radius: 0.5 * Math.sqrt((land.l + 20) ** 2 + (land.w + 20) ** 2),
    targetZ: 3,
    targetY: 0,
    halfLength: hx,
    meta: { lengthFt: land.l, widthFt: land.w, wallHeightFt: 6, ridgeHeightFt: 10, type: 'open', outFt: 0, outHalfFt: 0 },
  }
}
