/**
 * Farm Planner 360° shed view — a small hand-rolled 3D engine (no three.js, no WebView).
 * Mirrored line-for-line by Flutter lib/features/farm/planner/shed3d_scene.dart so the phone and the
 * web draw the same scene from the same camera.
 *
 *  1. buildShedScene(design) → world-space primitives (feet; x = East, y = North, z = up).
 *  2. buildRenderList(scene, camera, w, h) → orbit camera, perspective projection, cut-away walls
 *     (faces turned to the camera fade out) and a painter's-algorithm sort (layer, then far → near).
 *  3. A thin renderer (web <canvas> / Flutter CustomPainter) strokes and fills the list as is.
 *
 * Animated parts (spinning fan blades, moving airflow dashes) are expanded per frame from a phase
 * 0..1, so a frame never rebuilds the static scene. Everything is clamped so phones stay smooth.
 */
import { fanPlacement, normalizeVentilationMode, ventilationFlowPaths } from './shedVentilation.js'

export const MAX_BIRD_MARKERS = 400
export const MAX_FEEDER_MARKERS = 60
export const MAX_DRINKER_MARKERS = 60
export const MAX_BROODERS = 12
export const MAX_FANS = 8
export const MAX_PILLARS_PER_SIDE = 30
export const MAX_NIPPLE_MARKERS = 80
export const MAX_FLOW_DASHES = 12
/** Auto-rotate speed: one full turn in 15 s. */
export const AUTO_ROTATE_DEG_PER_SEC = 24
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

/** Auto-rotate step: yaw advances by dtSeconds × speed, wrapping past 360°. */
export function autoRotateCamera(cam, dtSeconds, degPerSec = AUTO_ROTATE_DEG_PER_SEC) {
  const c = normalizeCamera(cam)
  const dt = clamp(finite(dtSeconds, 0), 0, 0.25)
  return { ...c, yaw: normalizeYaw(c.yaw + dt * finite(degPerSec, AUTO_ROTATE_DEG_PER_SEC)) }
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
    drinkerType: s.drinkerType === 'nipple' ? 'nipple' : 'bell',
    ventMode: normalizeVentilationMode(s.ventMode, s.type === 'ec' ? 'ec' : 'open'),
    showRoof: s.showRoof !== false,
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
  // Fan blades spin at render time (plane 'yz' = on a gable, 'xy' = hanging from the ceiling).
  const spinner = (c, r, plane, dir) => {
    items.push({ kind: 'spinner', c: P(c[0], c[1], c[2]), r, plane, dir, cr, sr, layer: LAYER_ITEMS })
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

  // Ground pad (room for the footbath at the west door), concrete floor and its joint grid.
  poly([[-hx - 10, -hy - 5, 0], [hx + 5, -hy - 5, 0], [hx + 5, hy + 5, 0], [-hx - 10, hy + 5, 0]], 'ground', { layer: LAYER_GROUND })
  poly([[-hx, -hy, 0.01], [hx, -hy, 0.01], [hx, hy, 0.01], [-hx, hy, 0.01]], 'floor', { layer: LAYER_GROUND + 0.1, stroke: 'edge', lineWidth: 1.2 })
  const step = gridStep(Math.max(L, W))
  for (let x = Math.ceil(-hx / step) * step; x <= hx + 1e-9; x += step) line([x, -hy, 0.02], [x, hy, 0.02], 'grid', { layer: LAYER_GROUND + 0.2 })
  for (let y = Math.ceil(-hy / step) * step; y <= hy + 1e-9; y += step) line([-hx, y, 0.02], [hx, y, 0.02], 'grid', { layer: LAYER_GROUND + 0.2 })

  // Dimension lines on the ground with their real sizes. The wall-height label sits at the west
  // quarter of the south wall, away from the width label at the east end (no overlap on phones).
  line([-hx, -hy - 3, 0.03], [hx, -hy - 3, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([-hx, -hy - 2, 0.03], [-hx, -hy - 4, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([hx, -hy - 2, 0.03], [hx, -hy - 4, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([hx + 3, -hy, 0.03], [hx + 3, hy, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([hx + 2, -hy, 0.03], [hx + 4, -hy, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  line([hx + 2, hy, 0.03], [hx + 4, hy, 0.03], 'dim', { width: 1.6, layer: LAYER_GROUND + 0.3 })
  label([0, -hy - 3, 0.05], 'length', L)
  label([hx + 3, 0, 0.05], 'width', W)
  label([-hx * 0.5, -hy, H], 'wall', H)
  label([-hx - o, 0, R + 0.6], 'ridge', R)

  // Entry disinfection zone: footbath / vehicle dip in front of the west door.
  const doorHalf = Math.min(2, hy - 0.5)
  const bathHalf = Math.min(3, hy)
  poly([[-hx - 6, -bathHalf, 0.04], [-hx - 1, -bathHalf, 0.04], [-hx - 1, bathHalf, 0.04], [-hx - 6, bathHalf, 0.04]], 'footbath', { layer: LAYER_GROUND + 0.4, stroke: 'footbathEdge', lineWidth: 1.4, alpha: 0.9 })
  label([-hx - 3.5, 0, 0.3], 'footbath', null)

  // Brooder guards (ring on the litter + the guard's top edge) under warm heater canopies.
  const brooders = Math.min(MAX_BROODERS, s.brooders)
  const ringR = brooders > 0 ? Math.max(1, Math.min(5, hy / 2 - 0.5, L / (2 * brooders) - 0.5)) : 0
  const canopyZ = Math.max(1.8, Math.min(3.2, H - 1.2))
  for (let i = 0; i < brooders; i += 1) {
    const bx = -hx + (L * (i + 0.5)) / brooders
    poly(ngon(bx, 0, 0.05, ringR, 18, 'xy'), 'brooderFill', { layer: LAYER_GROUND + 0.5, stroke: 'brooder', lineWidth: 1.4, alpha: 0.35 })
    poly(ngon(bx, 0, 1.4, ringR, 18, 'xy'), 'brooderFill', { stroke: 'brooder', lineWidth: 1.4, alpha: 0.1 })
    line([bx, 0, canopyZ], [bx, 0, H], 'truss', { width: 1 })
    poly(ngon(bx, 0, canopyZ, Math.min(1.6, ringR * 0.55), 10, 'xy'), 'canopy', { stroke: 'edge', alpha: 0.95 })
    disc([bx, 0, canopyZ - 0.15], 0.6, 'heater', { stroke: 'brooder' })
  }

  // Pillars at every bay along both long walls, plus roof trusses on them.
  const bays = Math.max(1, Math.min(MAX_PILLARS_PER_SIDE - 1, Math.round(L / 10)))
  const dwarf = Math.min(2, H)
  for (let i = 0; i <= bays; i += 1) {
    const x = -hx + (L * i) / bays
    for (const side of [-1, 1]) line([x, side * hy, 0], [x, side * hy, H], 'pillar', { width: 2.4 })
    line([x, -hy, H], [x, 0, R], 'truss', { width: 1.2 })
    line([x, hy, H], [x, 0, R], 'truss', { width: 1.2 })
    line([x, -hy, H], [x, hy, H], 'truss', { width: 1 })
    line([x, 0, H], [x, 0, R], 'truss', { width: 1 })
  }

  // Long walls: open-sided = low brick wall + wire mesh + roll-up curtain; EC = insulated panel.
  for (const side of [-1, 1]) {
    const y = side * hy
    const n = [0, side, 0]
    if (s.type === 'open') {
      poly([[-hx, y, 0], [hx, y, 0], [hx, y, dwarf], [-hx, y, dwarf]], 'brick', { structural: true, normal: n, stroke: 'edge', cutawayAlpha: 0.45 })
      poly([[-hx, y, dwarf], [hx, y, dwarf], [hx, y, H], [-hx, y, H]], 'mesh', { structural: true, normal: n, stroke: 'edge', alpha: 0.28, cutawayAlpha: 0.08 })
      const meshStep = Math.max(2, L / 30)
      for (let x = -hx + meshStep; x < hx - 1e-6; x += meshStep) line([x, y, dwarf], [x, y, H], 'meshWire', { width: 0.6, alpha: 0.55 })
      line([-hx, y, dwarf + (H - dwarf) / 2], [hx, y, dwarf + (H - dwarf) / 2], 'meshWire', { width: 0.6, alpha: 0.55 })
      // Curtain half raised from the brick wall, with its roll on top.
      const top = dwarf + Math.min(1.2, (H - dwarf) * 0.35)
      poly([[-hx, y * 1.002, dwarf], [hx, y * 1.002, dwarf], [hx, y * 1.002, top], [-hx, y * 1.002, top]], 'curtain', { structural: true, normal: n, alpha: 0.75, cutawayAlpha: 0.2 })
      line([-hx, y * 1.01, top], [hx, y * 1.01, top], 'curtainRoll', { width: 3.2 })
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

  // Fans follow the ventilation mode: exhaust on the east gable (extraction), supply on the west
  // gable beside the door (plenum), else circulation fans hanging from the ceiling. Blades spin.
  const mode = s.ventMode
  const place = fanPlacement(mode)
  const fans = Math.min(MAX_FANS, s.fans)
  if (fans > 0 && place !== 'ceiling') {
    const east = place === 'east'
    const gx = east ? hx + 0.12 : -hx - 0.12
    const ys = []
    if (east) {
      const cols = Math.min(fans, Math.max(1, Math.floor((W - 2) / 4.5)))
      const rows = Math.ceil(fans / cols)
      const fr = Math.max(0.6, Math.min(1.8, (W - 2) / (cols * 2.4), (H - 1) / (rows * 2.4)))
      for (let i = 0; i < fans; i += 1) {
        const col = i % cols
        const row = Math.floor(i / cols)
        ys.push([-hy + 1 + ((W - 2) * (col + 0.5)) / cols, 0.8 + ((H - 1.6) * (row + 0.5)) / rows, fr])
      }
    } else {
      // Two bands either side of the door; fans stack upward in each band.
      const band = Math.max(1, hy - doorHalf - 1)
      const fr = Math.max(0.6, Math.min(1.6, band / 2.4))
      for (let i = 0; i < fans; i += 1) {
        const side = i % 2 === 0 ? -1 : 1
        const k = Math.floor(i / 2)
        const z = Math.min(H - fr - 0.3, 1 + fr + k * fr * 2.3)
        ys.push([side * (doorHalf + 0.5 + band / 2), Math.max(fr + 0.2, z), fr])
      }
    }
    for (const [fy, fz, fr] of ys) {
      poly(ngon(gx, fy, fz, fr, 12, 'yz'), 'fan', { stroke: 'edge', lineWidth: 1, alpha: 0.85 })
      spinner([gx + (east ? 0.04 : -0.04), fy, fz], fr * 0.92, 'yz', east ? 1 : -1)
      disc([gx + (east ? 0.06 : -0.06), fy, fz], fr * 0.22, 'fanHub')
    }
  } else if (fans > 0) {
    for (let i = 0; i < fans; i += 1) {
      const fx = -hx + (L * (i + 0.5)) / fans
      line([fx, 0, H - 0.6], [fx, 0, H], 'truss', { width: 1 })
      spinner([fx, 0, H - 0.6], 1.5, 'xy', 1)
      disc([fx, 0, H - 0.62], 0.35, 'fanHub', { stroke: 'edge' })
    }
  }
  if (s.type === 'ec') {
    const padLen = Math.max(4, Math.min(L / 3, 14))
    for (const side of [-1, 1]) {
      const y = side * (hy - 0.12)
      poly([[-hx + 1, y, 1], [-hx + 1 + padLen, y, 1], [-hx + 1 + padLen, y, H - 1], [-hx + 1, y, H - 1]], 'pad', { alpha: 0.8 })
    }
  }

  // Pan feeders on two lines: pan on the litter, feed tube up to a hopper. Capped for big flocks.
  const feeders = Math.min(MAX_FEEDER_MARKERS, s.feeders)
  const perRow = Math.max(1, Math.ceil(feeders / 2))
  const feederSpacing = Math.max(0.5, (L - 6) / perRow)
  const panR = Math.min(1, feederSpacing * 0.35)
  for (let i = 0; i < feeders; i += 1) {
    const row = i % 2 === 0 ? -1 : 1
    const k = Math.floor(i / 2)
    const fx = -hx + 3 + feederSpacing * (k + 0.5)
    const fy = row * (W / 4)
    disc([fx, fy, 0.35], panR, 'feeder', { stroke: 'edge' })
    line([fx, fy, 0.4], [fx, fy, 2.2], 'feederTube', { width: 2 })
    disc([fx, fy, 2.3], panR * 0.45, 'feederTube', { stroke: 'edge' })
  }

  // Only the chosen drinker type: hanging bell drinkers, or nipple lines (pipe + nipples).
  const drinkerTotal = s.drinkers
  let drinkers = 0
  if (s.drinkerType === 'nipple') {
    const lines = drinkerTotal > 0 ? Math.max(1, Math.min(4, Math.ceil(drinkerTotal / Math.max(1, Math.floor(L - 6))))) : 0
    const shown = Math.min(MAX_NIPPLE_MARKERS, drinkerTotal)
    const perLine = lines > 0 ? Math.max(1, Math.ceil(shown / lines)) : 0
    for (let l = 0; l < lines; l += 1) {
      const ly = -hy + (W * (l + 1)) / (lines + 1) + (lines === 1 ? W / 8 : 0)
      line([-hx + 2, ly, 1.3], [hx - 2, ly, 1.3], 'pipe', { width: 2.2 })
      line([-hx + 2, ly, 1.3], [-hx + 2, ly, H], 'pipe', { width: 1.2 })
      const sp = (L - 4) / perLine
      for (let i = 0; i < perLine && drinkers < shown; i += 1) {
        disc([-hx + 2 + sp * (i + 0.5), ly, 1.15], 0.18, 'drinker')
        drinkers += 1
      }
    }
  } else {
    drinkers = Math.min(MAX_DRINKER_MARKERS, drinkerTotal)
    const drinkerSpacing = drinkers > 0 ? Math.max(0.5, (L - 6) / drinkers) : 1
    for (let i = 0; i < drinkers; i += 1) {
      const dx = -hx + 3 + drinkerSpacing * (i + 0.5)
      disc([dx, W / 8, 0.6], Math.min(0.75, drinkerSpacing * 0.3), 'drinker', { stroke: 'edge' })
      line([dx, W / 8, 0.7], [dx, W / 8, H], 'pipe', { width: 0.8, alpha: 0.7 })
    }
  }

  // Low-poly birds: one instanced marker each (body + head drawn by the renderer), clamped.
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
      items.push({ kind: 'bird', c: P(bx, by, 0.4), r: br, facing: hash01(i, 3) < 0.5 ? -1 : 1, layer: LAYER_ITEMS })
    }
  }

  // King's method outlet shafts from near the floor up through the roof.
  const flow = ventilationFlowPaths(mode, { lengthFt: L, widthFt: W, wallHeightFt: H, ridgeHeightFt: R, dwarfFt: s.type === 'open' ? dwarf : 0 })
  for (const [dx, dy] of flow.ducts) line([dx, dy, 0.8], [dx, dy, R + 2], 'duct', { width: 6 })

  // Roof (optional): two slopes, cut away when they face the camera, and the ridge line.
  if (s.showRoof) {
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
  }

  // Airflow for the active mode: dashes move along each path at render time.
  for (const path of flow.paths) items.push({ kind: 'flow', pts: path.map((p) => P(p[0], p[1], p[2])), layer: LAYER_CUTAWAY + 0.5 })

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
      ventMode: mode,
      drinkerType: s.drinkerType,
      showRoof: s.showRoof,
      birdMarkers: birds,
      birdsPerMarker: birds > 0 ? flock / birds : 0,
      feederMarkers: feeders,
      drinkerMarkers: drinkers,
      brooders,
      fans,
      flowPaths: flow.paths.length,
    },
  }
}

/** Dash segments [a, b] (world points) moving along a polyline; phase 0..1 = one spacing. */
export function flowDashes(pts, phase = 0) {
  const segs = []
  let total = 0
  const lens = []
  for (let i = 1; i < pts.length; i += 1) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])
    lens.push(l)
    total += l
  }
  if (!(total > 0)) return segs
  const spacing = Math.max(4, total / MAX_FLOW_DASHES)
  const dash = Math.min(2.4, spacing * 0.5)
  const at = (d) => {
    let rest = clamp(d, 0, total)
    for (let i = 0; i < lens.length; i += 1) {
      if (rest <= lens[i] || i === lens.length - 1) {
        const k = lens[i] > 0 ? rest / lens[i] : 0
        const a = pts[i]
        const b = pts[i + 1]
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
      }
      rest -= lens[i]
    }
    return pts[pts.length - 1]
  }
  const p = ((finite(phase, 0) % 1) + 1) % 1
  for (let d = (p - 1) * spacing; d < total; d += spacing) {
    const s0 = Math.max(0, d)
    const s1 = Math.min(total, d + dash)
    if (s1 - s0 > 0.2) segs.push([at(s0), at(s1)])
  }
  return segs
}

/** Three fan blades (world triangles) at a rotation angle. */
export function fanBlades(it, angle) {
  const out = []
  for (let b = 0; b < 3; b += 1) {
    const a = angle * (it.dir || 1) + (b * Math.PI * 2) / 3
    const tri = [0, -0.32, 0.32].map((da, j) => {
      const rr = j === 0 ? 0 : it.r
      const u = Math.cos(a + da) * rr
      const v = Math.sin(a + da) * rr
      if (it.plane === 'yz') {
        // local y → world (rotated by the shed orientation), local z = up
        return [it.c[0] - u * (it.sr ?? 0), it.c[1] + u * (it.cr ?? 1), it.c[2] + v]
      }
      return [it.c[0] + u * (it.cr ?? 1) - v * (it.sr ?? 0), it.c[1] + u * (it.sr ?? 0) + v * (it.cr ?? 1), it.c[2]]
    })
    out.push(tri)
  }
  return out
}

/**
 * Project, cut away and depth-sort a scene for one frame. Returns { list, view } where every list
 * entry is already in screen pixels: { type: 'poly'|'line'|'disc'|'label', ... , layer, depth }.
 */
export function buildRenderList(scene, cam, width, height, phase = 0) {
  const view = makeView(cam, scene?.radius, width, height, scene?.targetZ)
  const out = []
  const ph = finite(phase, 0)
  for (const it of scene?.items || []) {
    if (it.kind === 'spinner') {
      for (const tri of fanBlades(it, ph * Math.PI * 2)) {
        const proj = tri.map((p) => projectPoint(view, p))
        if (proj.some((q) => q === null)) continue
        out.push({ type: 'poly', pts: proj.map((q) => ({ x: q.x, y: q.y })), fill: 'fanBlade', stroke: 'edge', alpha: 0.95, shade: 1, lineWidth: 0.6, depth: proj.reduce((sum, q) => sum + q.depth, 0) / 3, layer: it.layer })
      }
    } else if (it.kind === 'flow') {
      for (const [a3, b3] of flowDashes(it.pts, ph)) {
        const a = projectPoint(view, a3)
        const b = projectPoint(view, b3)
        if (!a || !b) continue
        out.push({ type: 'arrow', a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, color: 'air', width: 2.2, alpha: 0.9, depth: (a.depth + b.depth) / 2, layer: it.layer })
      }
    } else if (it.kind === 'bird') {
      const q = projectPoint(view, it.c)
      if (!q) continue
      const r = it.r * q.k
      if (!(r > 0) || !Number.isFinite(r)) continue
      out.push({ type: 'bird', x: q.x, y: q.y, r: Math.max(0.8, r), facing: it.facing, depth: q.depth, layer: it.layer })
    } else if (it.kind === 'poly') {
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

/**
 * Screen-space label placement: boxes {x, y, w, h} (centres) are nudged up / down in label-height
 * steps until none overlaps another or a fixed obstacle (e.g. the compass), and kept on screen.
 * Returns [{x, y}] in input order. Deterministic, so labels do not jitter between frames.
 */
export function resolveLabelOverlaps(boxes, width, height, obstacles = []) {
  const W = finite(width, 0)
  const H = finite(height, 0)
  const pad = 3
  const placed = obstacles.map((o) => ({ ...o }))
  const hit = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w + pad && Math.abs(a.y - b.y) * 2 < a.h + b.h + pad
  const order = boxes.map((b, i) => i).sort((i, j) => (boxes[i].y - boxes[j].y) || (i - j))
  const out = boxes.map((b) => ({ x: b.x, y: b.y }))
  for (const i of order) {
    const b = boxes[i]
    const x = W > b.w + 4 ? clamp(b.x, b.w / 2 + 2, W - b.w / 2 - 2) : b.x
    const step = b.h + pad
    let best = null
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
      const y = b.y + k * step
      if (H > b.h + 4 && (y < b.h / 2 + 1 || y > H - b.h / 2 - 1)) continue
      const cand = { x, y, w: b.w, h: b.h }
      if (!placed.some((p) => hit(cand, p))) {
        best = cand
        break
      }
    }
    const fin = best || { x, y: H > b.h + 4 ? clamp(b.y, b.h / 2 + 1, H - b.h / 2 - 1) : b.y, w: b.w, h: b.h }
    placed.push(fin)
    out[i] = { x: fin.x, y: fin.y }
  }
  return out
}

// ------------------------------------------------------------------------------------ palette

export const SHED_PALETTE = Object.freeze({
  light: Object.freeze({
    bg: '#f3f8f4', ground: '#dde9e0', floor: '#e4e1da', grid: '#bdb7aa', edge: '#35503f', dim: '#1e7e53',
    pillar: '#7c7468', truss: '#8b7355', mesh: '#cfe3d6', meshWire: '#6b7f73', curtainRoll: '#2f7a55', canopy: '#f59e0b',
    feederTube: '#b45309', pipe: '#1d4ed8', duct: '#64748b', fanBlade: '#94a3b8', air: '#0284c7', comb: '#dc2626',
    wall: '#e4ece6', brick: '#c58a5f', curtain: '#8fc7a8', roof: '#4f8a69', ridge: '#24563c', door: '#8a6a4a',
    footbath: '#9ed8f5', footbathEdge: '#0284c7', fan: '#5b6b75', fanHub: '#e2e8f0', pad: '#4fd1c5',
    feeder: '#e0892b', drinker: '#2b7fd6', brooder: '#d9573a', brooderFill: '#f7b39a', heater: '#ef4444',
    bird: '#ffffff', birdEdge: '#a77b3d', label: '#14532d', labelBg: '#ffffff', compass: '#1e7e53', compassN: '#c2410c',
  }),
  dark: Object.freeze({
    bg: '#0f1a14', ground: '#18271e', floor: '#34332f', grid: '#4d4a42', edge: '#9fbfac', dim: '#6ee7b7',
    pillar: '#a8a092', truss: '#b89a74', mesh: '#24382c', meshWire: '#8fb3a0', curtainRoll: '#4fbf86', canopy: '#fbbf24',
    feederTube: '#f59e0b', pipe: '#93c5fd', duct: '#94a3b8', fanBlade: '#e2e8f0', air: '#38bdf8', comb: '#f87171',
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
