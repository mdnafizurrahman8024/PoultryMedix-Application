/**
 * Farm Planner 360° shed view — a small hand-rolled 3D engine (no three.js, no WebView).
 * Mirrored line-for-line by Flutter lib/features/farm/planner/shed3d_scene.dart so the phone and the
 * web draw the same scene from the same camera.
 *
 *  1. buildShedScene(design) → world-space primitives (feet; x = East, y = North, z = up).
 *  2. buildRenderList(scene, camera, w, h) → orbit camera, perspective projection, cut-away walls
 *     (faces turned to the camera fade out) and a painter's-algorithm sort (layer, then far → near).
 *  3. A thin renderer (web <canvas> / Flutter CustomPainter) strokes and fills the list as is.
 */

export const MAX_BIRD_MARKERS = 400
export const MAX_FEEDER_MARKERS = 60
export const MAX_DRINKER_MARKERS = 60
export const MAX_BROODERS = 12
export const MAX_FANS = 8
export const PITCH_MIN = 5
export const PITCH_MAX = 89
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 4
export const PAN_LIMIT = 0.6

/** Draw layers: ground decals → inner (far) faces → equipment & birds → cut-away near faces → labels. */
export const LAYER_GROUND = 0
export const LAYER_BACK = 1
export const LAYER_ITEMS = 2
export const LAYER_CUTAWAY = 3
export const LAYER_LABELS = 4

export const VIEW_PRESETS = Object.freeze({
  reset: Object.freeze({ yaw: 35, pitch: 32, zoom: 1, panX: 0, panY: 0 }),
  top: Object.freeze({ yaw: 0, pitch: 89, zoom: 1, panX: 0, panY: 0 }),
  front: Object.freeze({ yaw: 0, pitch: 6, zoom: 1, panX: 0, panY: 0 }),
  iso: Object.freeze({ yaw: 45, pitch: 35.26, zoom: 1, panX: 0, panY: 0 }),
})

const LIGHT = normalize([-0.35, -0.55, 0.76])

function finite(v, fallback) {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}
function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}
function clampNum(v, fallback, lo, hi) {
  return clamp(finite(v, fallback), lo, hi)
}
function clampInt(v, lo, hi) {
  return Math.round(clampNum(v, 0, lo, hi))
}
function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
function normalize(a) {
  const l = Math.hypot(a[0], a[1], a[2])
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]
}
function centroid(pts) {
  let x = 0
  let y = 0
  let z = 0
  for (const p of pts) {
    x += p[0]
    y += p[1]
    z += p[2]
  }
  const n = pts.length || 1
  return [x / n, y / n, z / n]
}

// ------------------------------------------------------------------------------------ camera

/** Yaw wraps continuously: 370 → 10, −30 → 330. */
export function normalizeYaw(deg) {
  const d = finite(deg, 0) % 360
  const out = d < 0 ? d + 360 : d
  return out === 0 ? 0 : out
}

/** Pitch from a low side elevation (5°) to a near top-down bird's-eye (89°). */
export function clampPitch(deg) {
  return clamp(finite(deg, VIEW_PRESETS.reset.pitch), PITCH_MIN, PITCH_MAX)
}

export function clampZoom(z) {
  return clamp(finite(z, 1), ZOOM_MIN, ZOOM_MAX)
}

export function normalizeCamera(cam) {
  const c = cam || {}
  return {
    yaw: normalizeYaw(c.yaw ?? VIEW_PRESETS.reset.yaw),
    pitch: clampPitch(c.pitch),
    zoom: clampZoom(c.zoom),
    panX: clamp(finite(c.panX, 0), -PAN_LIMIT, PAN_LIMIT),
    panY: clamp(finite(c.panY, 0), -PAN_LIMIT, PAN_LIMIT),
  }
}

/** One-finger / mouse drag: right → the shed turns right; down → look more from above. */
export function orbitCamera(cam, dxPx, dyPx) {
  const c = normalizeCamera(cam)
  return { ...c, yaw: normalizeYaw(c.yaw - finite(dxPx, 0) * 0.45), pitch: clampPitch(c.pitch + finite(dyPx, 0) * 0.35) }
}

export function zoomCamera(cam, factor) {
  const c = normalizeCamera(cam)
  const f = finite(factor, 1)
  return { ...c, zoom: clampZoom(c.zoom * (f > 0 ? f : 1)) }
}

/** Two-finger / shift / right-drag pan, stored as a fraction of the view's short side. */
export function panCamera(cam, dxPx, dyPx, minDim) {
  const c = normalizeCamera(cam)
  if (!(minDim > 0)) return c
  return {
    ...c,
    panX: clamp(c.panX + finite(dxPx, 0) / minDim, -PAN_LIMIT, PAN_LIMIT),
    panY: clamp(c.panY + finite(dyPx, 0) / minDim, -PAN_LIMIT, PAN_LIMIT),
  }
}

/** Orbit camera basis + projection constants for one frame. */
export function makeView(cam, radius, width, height, targetZ = 0) {
  const c = normalizeCamera(cam)
  const w = width > 0 ? width : 1
  const h = height > 0 ? height : 1
  const r = radius > 0 && Number.isFinite(radius) ? radius : 1
  const D = r * 3.2
  const yaw = (c.yaw * Math.PI) / 180
  const pitch = (c.pitch * Math.PI) / 180
  const target = [0, 0, finite(targetZ, 0)]
  const eye = [
    target[0] + D * Math.cos(pitch) * Math.sin(yaw),
    target[1] - D * Math.cos(pitch) * Math.cos(yaw),
    target[2] + D * Math.sin(pitch),
  ]
  const f = normalize(sub(target, eye))
  let right = normalize(cross(f, [0, 0, 1]))
  if (dot(right, right) < 0.5) right = [Math.cos(yaw), Math.sin(yaw), 0]
  const up = cross(right, f)
  const minDim = Math.min(w, h)
  return {
    eye,
    target,
    f,
    right,
    up,
    D,
    scale: (c.zoom * minDim * 0.46) / r,
    cx: w / 2 + c.panX * minDim,
    cy: h / 2 + c.panY * minDim,
    width: w,
    height: h,
  }
}

/** World point → screen {x, y, depth, k} (k = pixels per foot at that depth); null behind the eye. */
export function projectPoint(view, p) {
  const v = sub(p, view.eye)
  const depth = dot(v, view.f)
  if (!(depth > 1e-6)) return null
  const k = (view.scale * view.D) / depth
  const x = view.cx + dot(v, view.right) * k
  const y = view.cy - dot(v, view.up) * k
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y, depth, k }
}

/** Screen angle (radians, y down) the compass "N" needle points to: world +y projected. */
export function compassNorthAngle(view) {
  const n = [0, 1, 0]
  const dx = dot(n, view.right)
  const dy = -dot(n, view.up)
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return -Math.PI / 2
  return Math.atan2(dy, dx)
}

/** Painter's algorithm: lower layer first, then far → near; ties keep scene order (stable). */
export function depthSort(items) {
  return items
    .map((it, i) => [it, i])
    .sort((a, b) => (a[0].layer - b[0].layer) || (b[0].depth - a[0].depth) || (a[1] - b[1]))
    .map((pair) => pair[0])
}

// ------------------------------------------------------------------------------------ scene

/** Clamp every input so 0 / NaN / huge values can never produce NaN geometry. */
export function sanitizeShedInput(input) {
  const s = input || {}
  const lengthFt = clampNum(s.lengthFt, 50, 10, 1000)
  const widthFt = clampNum(s.widthFt, 25, 8, 200)
  const wallHeightFt = clampNum(s.wallHeightFt, 9, 4, 30)
  const ridgeHeightFt = clampNum(s.ridgeHeightFt, wallHeightFt + 4, wallHeightFt, wallHeightFt + 25)
  return {
    lengthFt,
    widthFt,
    wallHeightFt,
    ridgeHeightFt,
    overhangFt: clampNum(s.overhangFt, 2, 0, 6),
    flockSize: clampInt(s.flockSize, 0, 1000000),
    feeders: clampInt(s.feeders, 0, 100000),
    drinkers: clampInt(s.drinkers, 0, 100000),
    brooders: clampInt(s.brooders, 0, 10000),
    fans: clampInt(s.fans, 0, 1000),
    type: s.type === 'ec' ? 'ec' : 'open',
    orientationDeg: normalizeYaw(s.orientationDeg ?? 0),
  }
}

/** Grid spacing (ft) so the floor never gets more than ~14 lines a side. */
export function gridStep(spanFt) {
  const span = Math.max(1, finite(spanFt, 1))
  for (const step of [2, 5, 10, 20, 25, 50, 100]) {
    if (span / step <= 14) return step
  }
  return 200
}

/** Deterministic 0..1 noise so bird markers do not jump between frames. */
function hash01(i, salt) {
  const x = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453
  return x - Math.floor(x)
}

/** How many bird markers to draw: never more than MAX_BIRD_MARKERS, whatever the flock. */
export function birdMarkerCount(flock) {
  const f = Math.max(0, Math.round(finite(flock, 0)))
  return Math.min(MAX_BIRD_MARKERS, f)
}

export function buildShedScene(design) {
  const s = sanitizeShedInput(design)
  const L = s.lengthFt
  const W = s.widthFt
  const H = s.wallHeightFt
  const R = s.ridgeHeightFt
  const hx = L / 2
  const hy = W / 2
  const o = Math.min(s.overhangFt, 4)
  const rad = (s.orientationDeg * Math.PI) / 180
  const cr = Math.cos(rad)
  const sr = Math.sin(rad)
  const P = (x, y, z) => [x * cr - y * sr, x * sr + y * cr, z]
  const items = []

  const poly = (pts, fill, opts = {}) => {
    items.push({
      kind: 'poly',
      pts: pts.map((p) => P(p[0], p[1], p[2])),
      fill,
      stroke: opts.stroke ?? null,
      alpha: opts.alpha ?? 1,
      lineWidth: opts.lineWidth ?? 1,
      layer: opts.layer ?? LAYER_ITEMS,
      normal: opts.normal ? normalize(P(opts.normal[0], opts.normal[1], opts.normal[2])) : null,
      structural: Boolean(opts.structural),
      cutawayAlpha: opts.cutawayAlpha ?? 0.2,
    })
  }
  const line = (a, b, color, opts = {}) => {
    items.push({ kind: 'line', a: P(a[0], a[1], a[2]), b: P(b[0], b[1], b[2]), color, width: opts.width ?? 1, alpha: opts.alpha ?? 1, dash: Boolean(opts.dash), layer: opts.layer ?? LAYER_ITEMS })
  }
  const disc = (c, r, fill, opts = {}) => {
    items.push({ kind: 'disc', c: P(c[0], c[1], c[2]), r, fill, stroke: opts.stroke ?? null, alpha: opts.alpha ?? 1, layer: opts.layer ?? LAYER_ITEMS })
  }
  const label = (p, key, value) => {
    items.push({ kind: 'label', p: P(p[0], p[1], p[2]), key, value, layer: LAYER_LABELS })
  }
  const ngon = (cx, cy, cz, r, n, plane) => {
    const pts = []
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2
      if (plane === 'yz') pts.push([cx, cy + Math.cos(a) * r, cz + Math.sin(a) * r])
      else pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz])
    }
    return pts
  }

  // Ground pad (room for the footbath at the west door), litter floor and the foot grid.
  poly([[-hx - 10, -hy - 5, 0], [hx + 5, -hy - 5, 0], [hx + 5, hy + 5, 0], [-hx - 10, hy + 5, 0]], 'ground', { layer: LAYER_GROUND })
  poly([[-hx, -hy, 0.01], [hx, -hy, 0.01], [hx, hy, 0.01], [-hx, hy, 0.01]], 'floor', { layer: LAYER_GROUND + 0.1, stroke: 'edge', lineWidth: 1.2 })
  const step = gridStep(Math.max(L, W))
  for (let x = Math.ceil(-hx / step) * step; x <= hx + 1e-9; x += step) line([x, -hy, 0.02], [x, hy, 0.02], 'grid', { layer: LAYER_GROUND + 0.2 })
  for (let y = Math.ceil(-hy / step) * step; y <= hy + 1e-9; y += step) line([-hx, y, 0.02], [hx, y, 0.02], 'grid', { layer: LAYER_GROUND + 0.2 })

  // Dimension lines on the ground with their real sizes.
  line([-hx, -hy - 3, 0.03], [hx, -hy - 3, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([-hx, -hy - 2, 0.03], [-hx, -hy - 4, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([hx, -hy - 2, 0.03], [hx, -hy - 4, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([hx + 3, -hy, 0.03], [hx + 3, hy, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([hx + 2, -hy, 0.03], [hx + 4, -hy, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([hx + 2, hy, 0.03], [hx + 4, hy, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  label([0, -hy - 3, 0.05], 'length', L)
  label([hx + 3, 0, 0.05], 'width', W)
  label([hx, -hy, H], 'wall', H)
  label([-hx - o, 0, R + 0.6], 'ridge', R)

  // Entry disinfection zone: footbath / vehicle dip in front of the west door.
  const doorHalf = Math.min(2, hy - 0.5)
  const bathHalf = Math.min(3, hy)
  poly([[-hx - 6, -bathHalf, 0.04], [-hx - 1, -bathHalf, 0.04], [-hx - 1, bathHalf, 0.04], [-hx - 6, bathHalf, 0.04]], 'footbath', { layer: LAYER_GROUND + 0.4, stroke: 'footbathEdge', lineWidth: 1.4, alpha: 0.9 })
  label([-hx - 3.5, 0, 0.3], 'footbath', null)

  // Brooder guard rings on the litter.
  const brooders = Math.min(MAX_BROODERS, s.brooders)
  const ringR = brooders > 0 ? Math.max(1, Math.min(5, hy / 2 - 0.5, L / (2 * brooders) - 0.5)) : 0
  for (let i = 0; i < brooders; i += 1) {
    const bx = -hx + (L * (i + 0.5)) / brooders
    poly(ngon(bx, 0, 0.05, ringR, 18, 'xy'), 'brooderFill', { layer: LAYER_GROUND + 0.5, stroke: 'brooder', lineWidth: 1.4, alpha: 0.35 })
    disc([bx, 0, Math.min(3.5, H - 1)], 0.8, 'heater', { stroke: 'brooder' })
  }

  // Long walls: open-sided = 2 ft dwarf brick wall + curtain/mesh; EC = closed insulated panel.
  const dwarf = Math.min(2, H)
  for (const side of [-1, 1]) {
    const y = side * hy
    const n = [0, side, 0]
    if (s.type === 'open') {
      poly([[-hx, y, 0], [hx, y, 0], [hx, y, dwarf], [-hx, y, dwarf]], 'brick', { structural: true, normal: n, stroke: 'edge', cutawayAlpha: 0.45 })
      poly([[-hx, y, dwarf], [hx, y, dwarf], [hx, y, H], [-hx, y, H]], 'curtain', { structural: true, normal: n, stroke: 'edge', alpha: 0.55, cutawayAlpha: 0.12 })
    } else {
      poly([[-hx, y, 0], [hx, y, 0], [hx, y, H], [-hx, y, H]], 'wall', { structural: true, normal: n, stroke: 'edge', cutawayAlpha: 0.16 })
    }
  }
  // Gables (pentagons up to the ridge) and the west door.
  for (const side of [-1, 1]) {
    const x = side * hx
    poly([[x, -hy, 0], [x, hy, 0], [x, hy, H], [x, 0, R], [x, -hy, H]], 'wall', { structural: true, normal: [side, 0, 0], stroke: 'edge', cutawayAlpha: 0.18 })
  }
  const doorH = Math.min(7, H - 0.5)
  poly([[-hx - 0.08, -doorHalf, 0], [-hx - 0.08, doorHalf, 0], [-hx - 0.08, doorHalf, doorH], [-hx - 0.08, -doorHalf, doorH]], 'door', { structural: true, normal: [-1, 0, 0], stroke: 'edge', cutawayAlpha: 0.4 })

  // Ventilation: EC = tunnel fans on the east gable + cooling pads at the west end; open = stir fans.
  const fans = Math.min(MAX_FANS, s.fans)
  if (s.type === 'ec') {
    if (fans > 0) {
      const cols = Math.min(fans, Math.max(1, Math.floor((W - 2) / 4.5)))
      const rows = Math.ceil(fans / cols)
      const fr = Math.max(0.6, Math.min(1.8, (W - 2) / (cols * 2.4), (H - 1) / (rows * 2.4)))
      for (let i = 0; i < fans; i += 1) {
        const col = i % cols
        const row = Math.floor(i / cols)
        const fy = -hy + 1 + ((W - 2) * (col + 0.5)) / cols
        const fz = 0.8 + ((H - 1.6) * (row + 0.5)) / rows
        poly(ngon(hx + 0.12, fy, fz, fr, 12, 'yz'), 'fan', { stroke: 'edge', lineWidth: 1 })
        disc([hx + 0.15, fy, fz], fr * 0.25, 'fanHub')
      }
    }
    const padLen = Math.max(4, Math.min(L / 3, 14))
    for (const side of [-1, 1]) {
      const y = side * (hy - 0.12)
      poly([[-hx + 1, y, 1], [-hx + 1 + padLen, y, 1], [-hx + 1 + padLen, y, H - 1], [-hx + 1, y, H - 1]], 'pad', { alpha: 0.8 })
    }
  } else {
    for (let i = 0; i < fans; i += 1) {
      const fx = -hx + (L * (i + 0.5)) / fans
      poly(ngon(fx, 0, H - 0.6, 1.5, 12, 'xy'), 'fan', { stroke: 'edge', alpha: 0.9 })
    }
  }

  // Feeders (two lines) and drinkers (centre line); capped so a huge flock stays light.
  const feeders = Math.min(MAX_FEEDER_MARKERS, s.feeders)
  const perRow = Math.max(1, Math.ceil(feeders / 2))
  const feederSpacing = Math.max(0.5, (L - 6) / perRow)
  for (let i = 0; i < feeders; i += 1) {
    const row = i % 2 === 0 ? -1 : 1
    const k = Math.floor(i / 2)
    disc([-hx + 3 + feederSpacing * (k + 0.5), row * (W / 4), 0.8], Math.min(1, feederSpacing * 0.35), 'feeder', { stroke: 'edge' })
  }
  const drinkers = Math.min(MAX_DRINKER_MARKERS, s.drinkers)
  const drinkerSpacing = drinkers > 0 ? Math.max(0.5, (L - 6) / drinkers) : 1
  for (let i = 0; i < drinkers; i += 1) {
    disc([-hx + 3 + drinkerSpacing * (i + 0.5), W / 8, 0.6], Math.min(0.75, drinkerSpacing * 0.3), 'drinker', { stroke: 'edge' })
  }

  // Bird distribution: a jittered grid of at most MAX_BIRD_MARKERS markers.
  const birds = birdMarkerCount(s.flockSize)
  if (birds > 0) {
    const ix0 = -hx + 1.5
    const iy0 = -hy + 1.2
    const iw = Math.max(1, L - 3)
    const ih = Math.max(1, W - 2.4)
    const cols = Math.max(1, Math.round(Math.sqrt((birds * iw) / ih)))
    const rows = Math.max(1, Math.ceil(birds / cols))
    const cw = iw / cols
    const ch = ih / rows
    const br = clamp(Math.min(cw, ch) * 0.28, 0.25, 0.6)
    for (let i = 0; i < birds; i += 1) {
      const col = i % cols
      const row = Math.floor(i / cols)
      const bx = ix0 + cw * (col + 0.5 + (hash01(i, 1) - 0.5) * 0.7)
      const by = iy0 + ch * (row + 0.5 + (hash01(i, 2) - 0.5) * 0.7)
      disc([bx, by, 0.4], br, 'bird', { stroke: 'birdEdge' })
    }
  }

  // Roof: two slopes (cut away when they face the camera) and the ridge line.
  const eaveZ = Math.max(dwarf, H - 0.3)
  for (const side of [-1, 1]) {
    const ey = side * (hy + o)
    poly(
      [[-hx - o, ey, eaveZ], [hx + o, ey, eaveZ], [hx + o, 0, R], [-hx - o, 0, R]],
      'roof',
      { structural: true, normal: [0, side * (R - eaveZ), hy + o], stroke: 'edge', alpha: 0.95, cutawayAlpha: 0.14 },
    )
  }
  line([-hx - o, 0, R], [hx + o, 0, R], 'ridge', { width: 2 })

  const flock = s.flockSize
  return {
    items,
    radius: 0.5 * Math.hypot(L + 15, W + 10, R),
    targetZ: R / 3,
    meta: {
      lengthFt: L,
      widthFt: W,
      wallHeightFt: H,
      ridgeHeightFt: R,
      type: s.type,
      birdMarkers: birds,
      birdsPerMarker: birds > 0 ? flock / birds : 0,
      feederMarkers: feeders,
      drinkerMarkers: drinkers,
      brooders,
      fans,
    },
  }
}

/**
 * Project, cut away and depth-sort a scene for one frame. Returns { list, view } where every list
 * entry is already in screen pixels: { type: 'poly'|'line'|'disc'|'label', ... , layer, depth }.
 */
export function buildRenderList(scene, cam, width, height) {
  const view = makeView(cam, scene?.radius, width, height, scene?.targetZ)
  const out = []
  for (const it of scene?.items || []) {
    if (it.kind === 'poly') {
      const proj = it.pts.map((p) => projectPoint(view, p))
      if (proj.some((q) => q === null)) continue
      let layer = it.layer
      let alpha = it.alpha
      let shade = 1
      if (it.normal) {
        const facing = dot(it.normal, sub(view.eye, centroid(it.pts))) > 0
        if (it.structural) {
          layer = facing ? LAYER_CUTAWAY : LAYER_BACK
          if (facing) alpha = it.cutawayAlpha
        }
        shade = 0.74 + 0.26 * Math.max(0, dot(it.normal, LIGHT))
        if (!facing) shade *= 0.88
      }
      out.push({
        type: 'poly',
        pts: proj.map((q) => ({ x: q.x, y: q.y })),
        fill: it.fill,
        stroke: it.stroke,
        alpha,
        shade,
        lineWidth: it.lineWidth,
        depth: proj.reduce((sum, q) => sum + q.depth, 0) / proj.length,
        layer,
      })
    } else if (it.kind === 'line') {
      const a = projectPoint(view, it.a)
      const b = projectPoint(view, it.b)
      if (!a || !b) continue
      out.push({ type: 'line', a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, color: it.color, width: it.width, alpha: it.alpha, dash: it.dash, depth: (a.depth + b.depth) / 2, layer: it.layer })
    } else if (it.kind === 'disc') {
      const q = projectPoint(view, it.c)
      if (!q) continue
      const r = it.r * q.k
      if (!(r > 0) || !Number.isFinite(r)) continue
      out.push({ type: 'disc', x: q.x, y: q.y, r: Math.max(0.8, r), fill: it.fill, stroke: it.stroke, alpha: it.alpha, depth: q.depth, layer: it.layer })
    } else if (it.kind === 'label') {
      const q = projectPoint(view, it.p)
      if (!q) continue
      out.push({ type: 'label', x: q.x, y: q.y, key: it.key, value: it.value, depth: q.depth, layer: LAYER_LABELS })
    }
  }
  return { list: depthSort(out), view }
}

// ------------------------------------------------------------------------------------ palette

export const SHED_PALETTE = Object.freeze({
  light: Object.freeze({
    bg: '#f3f8f4', ground: '#dde9e0', floor: '#efe7d3', grid: '#cdbf9f', edge: '#35503f', dim: '#1e7e53',
    wall: '#e4ece6', brick: '#c58a5f', curtain: '#8fc7a8', roof: '#4f8a69', ridge: '#24563c', door: '#8a6a4a',
    footbath: '#9ed8f5', footbathEdge: '#0284c7', fan: '#5b6b75', fanHub: '#e2e8f0', pad: '#4fd1c5',
    feeder: '#e0892b', drinker: '#2b7fd6', brooder: '#d9573a', brooderFill: '#f7b39a', heater: '#ef4444',
    bird: '#ffffff', birdEdge: '#a77b3d', label: '#14532d', labelBg: '#ffffff', compass: '#1e7e53', compassN: '#c2410c',
  }),
  dark: Object.freeze({
    bg: '#0f1a14', ground: '#18271e', floor: '#3a3428', grid: '#5b5140', edge: '#9fbfac', dim: '#6ee7b7',
    wall: '#3a4a40', brick: '#8a5236', curtain: '#2f7a55', roof: '#2f6a4c', ridge: '#a7e3c2', door: '#a57d55',
    footbath: '#0e6a8a', footbathEdge: '#38bdf8', fan: '#cbd5e1', fanHub: '#1f2937', pad: '#14b8a6',
    feeder: '#f59e0b', drinker: '#60a5fa', brooder: '#f87171', brooderFill: '#7f2d1d', heater: '#f87171',
    bird: '#fdf3d7', birdEdge: '#b7862f', label: '#d1fae5', labelBg: '#132219', compass: '#6ee7b7', compassN: '#fb923c',
  }),
})

/** "#rrggbb" × shade (0..1) at alpha → "rgba(...)" for the canvas. */
export function shadeColor(hex, shade = 1, alpha = 1) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))
  const v = m ? Number.parseInt(m[1], 16) : 0
  const k = clamp(finite(shade, 1), 0, 1.2)
  const r = clamp(Math.round(((v >> 16) & 255) * k), 0, 255)
  const g = clamp(Math.round(((v >> 8) & 255) * k), 0, 255)
  const b = clamp(Math.round((v & 255) * k), 0, 255)
  return `rgba(${r}, ${g}, ${b}, ${clamp(finite(alpha, 1), 0, 1)})`
}

/** Dimension text: whole feet stay whole, others get one decimal. */
export function formatFeet(value) {
  const n = finite(value, 0)
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}
