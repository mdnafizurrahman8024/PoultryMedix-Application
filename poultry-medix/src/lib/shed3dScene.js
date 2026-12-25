/**
 * Farm Planner 360° shed view — a small hand-rolled 3D engine (no three.js, no WebView).
 * Mirrored line-for-line by Flutter lib/features/farm/planner/shed3d_scene.dart so the phone and the
 * web draw the same scene from the same camera.
 *
 *  1. buildShedScene(design) → world-space primitives (feet; x = East, y = North, z = up; z 0 = litter).
 *  2. buildRenderList(scene, camera, w, h, time) → orbit camera, perspective projection, cut-away
 *     (walls and roof slope turned to the camera fade) and a painter's-algorithm sort.
 *  3. A thin renderer (web <canvas> / Flutter CustomPainter) strokes and fills the list as is.
 *
 * Moving parts (fan blades, water on the pads, air, birds) are worked out per frame from the time in
 * seconds, so a frame never rebuilds the static scene. Every count is capped so phones stay smooth.
 *
 * Shed facts and their sources:
 *  - Low solid wall up to 1 m with 18 mm wire mesh above it, corrugated steel roof, overhang ≥ 0.5 m,
 *    floor ≥ 150 mm above the ground, one bulb per 15 m² about 2.2 m up, curtain rolled on a pole
 *    under the eave: FAO, Rural structures in the tropics (i2433e), poultry housing.
 *  - Open sides with wire net and polythene curtains, foot bath at the door: broiler shed notes of
 *    Sher-e-Bangla Agricultural University (Dhaka).
 *  - East–west long axis, closed end walls, pan level with the birds' backs and at most one-third
 *    full: FAO, Small-scale poultry production (Y5169E). The same book advises against ridge
 *    ventilation in open sheds with free cross-flow, FAO i2433e expects it for layers: it is drawn as
 *    an option, not as a rule.
 *  - Pads on the end wall farthest from the fans, the rest across from each other on the side walls,
 *    at most 6 ft high: University of Kentucky, Poultry Production Manual ch. 9.
 *  - Yard, water channel and duck pond: sizes come from lib/rearingSystem.js (sources there); fence,
 *    pop holes, trees and the share of birds outside are only drawn to look right.
 */
import { evenFans } from './plannerMetrics.js'
import { fanPlacement, normalizeVentilationMode, padLayout, ventilationFlowPaths } from './shedVentilation.js'
import { birdBackHeight, birdScale, buildFlock, buildSwimmers, isBrooding, normalizeHeat, normalizeSpecies, projectBird, hash01 } from './shedBirds.js'

export const MAX_BIRD_MARKERS = 1600
export const MAX_FEEDER_MARKERS = 48
export const MAX_DRINKER_MARKERS = 36
export const MAX_NIPPLE_MARKERS = 90
export const MAX_BROODERS = 10
export const MAX_FANS = 8
export const MAX_LIGHTS = 24
export const MAX_BAYS = 16
/** Auto-rotate speed: one full turn in 30 s, calm enough for a screen recording. */
export const AUTO_ROTATE_DEG_PER_SEC = 12
export const PITCH_MIN = 3
export const PITCH_MAX = 89
export const ZOOM_MIN = 0.1
export const ZOOM_MAX = 60
export const PAN_LIMIT = 60 // only against bad numbers; fenceCamera keeps the shed in sight
/** Closest look: pixels per foot, so a bird fills a good part of the screen in any length of shed. */
export const CLOSE_PX_PER_FT = 90
/** How far from the middle of the canvas the shed may be pushed, as a part of its width and height. */
const FENCE_SLACK = 0.18
/** Length of the trough drawn for linear feeders (ft); birds eat from both sides. */
export const TROUGH_FT = 4

/** Draw layers, back to front. */
export const LAYER_GROUND = 0
export const LAYER_BACK = 1
export const LAYER_ITEMS = 2
export const LAYER_OVERHEAD = 2.5
export const LAYER_FAR_ROOF = 2.7
export const LAYER_CUTAWAY = 3
export const LAYER_NEAR_ROOF = 3.3
export const LAYER_AIR = 3.6
export const LAYER_LABELS = 4

export const VIEW_PRESETS = Object.freeze({
  reset: Object.freeze({ yaw: 328, pitch: 27, zoom: 1, panX: 0, panY: 0, dist: 1, tx: 0 }),
  top: Object.freeze({ yaw: 0, pitch: 89, zoom: 1, panX: 0, panY: 0, dist: 1, tx: 0 }),
  front: Object.freeze({ yaw: 0, pitch: 8, zoom: 1.05, panX: 0, panY: 0, dist: 1, tx: 0 }),
  iso: Object.freeze({ yaw: 45, pitch: 35.26, zoom: 1, panX: 0, panY: 0, dist: 1, tx: 0 }),
})

const LIGHT = normalize([-0.38, -0.52, 0.78])
const GROUND_Z = -0.6
const WATER_Z = -1.05 // pond level, under the bank
const NEAR = 0.6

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
function lerp3(a, b, k) {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

// ------------------------------------------------------------------------------------ camera

/** Yaw wraps continuously: 370 → 10, −30 → 330. */
export function normalizeYaw(deg) {
  const d = finite(deg, 0) % 360
  const out = d < 0 ? d + 360 : d
  return out === 0 ? 0 : out
}

/** Pitch from eye level (3°) to a near top-down bird's-eye (89°). */
export function clampPitch(deg) {
  return clamp(finite(deg, VIEW_PRESETS.reset.pitch), PITCH_MIN, PITCH_MAX)
}

export function clampZoom(z) {
  return clamp(finite(z, 1), ZOOM_MIN, ZOOM_MAX)
}

/** dist = distance to the target against the normal one; tx = target along the shed (−1 west … 1 east). */
export function normalizeCamera(cam) {
  const c = cam || {}
  return {
    yaw: normalizeYaw(c.yaw ?? VIEW_PRESETS.reset.yaw),
    pitch: clampPitch(c.pitch),
    zoom: clampZoom(c.zoom),
    panX: clamp(finite(c.panX, 0), -PAN_LIMIT, PAN_LIMIT),
    panY: clamp(finite(c.panY, 0), -PAN_LIMIT, PAN_LIMIT),
    dist: clamp(finite(c.dist, 1), 0.01, 1.5),
    tx: clamp(finite(c.tx, 0), -1, 1),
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
  return { ...c, yaw: normalizeYaw(c.yaw - finite(dxPx, 0) * 0.35), pitch: clampPitch(c.pitch + finite(dyPx, 0) * 0.28) }
}

/** Glide from the drawn camera toward the wanted one (shortest way round); returns the target when close. */
export function easeCamera(cur, target, dtSeconds, rate = 9) {
  const a = normalizeCamera(cur)
  const b = normalizeCamera(target)
  const k = 1 - Math.exp(-clamp(finite(dtSeconds, 0), 0, 0.1) * rate)
  let dy = b.yaw - a.yaw
  if (dy > 180) dy -= 360
  if (dy < -180) dy += 360
  const far = Math.abs(dy) > 0.02 || Math.abs(b.pitch - a.pitch) > 0.02 || Math.abs(b.zoom / a.zoom - 1) > 0.0005
    || Math.abs(b.panX - a.panX) > 0.0003 || Math.abs(b.panY - a.panY) > 0.0003 || Math.abs(b.dist / a.dist - 1) > 0.0005 || Math.abs(b.tx - a.tx) > 0.0003
  if (!far) return b
  return {
    yaw: normalizeYaw(a.yaw + dy * k),
    pitch: a.pitch + (b.pitch - a.pitch) * k,
    zoom: a.zoom * (b.zoom / a.zoom) ** k,
    panX: a.panX + (b.panX - a.panX) * k,
    panY: a.panY + (b.panY - a.panY) * k,
    dist: a.dist * (b.dist / a.dist) ** k,
    tx: a.tx + (b.tx - a.tx) * k,
  }
}

export function sameCamera(a, b) {
  return a.yaw === b.yaw && a.pitch === b.pitch && a.zoom === b.zoom && a.panX === b.panX && a.panY === b.panY && a.dist === b.dist && a.tx === b.tx
}

/** Stand at the west door at eye level and look down the shed toward the fans. */
export function insideCamera(scene) {
  const L = scene?.meta?.lengthFt ?? 50
  const radius = scene?.radius ?? 40
  const ahead = Math.min(18, L * 0.45)
  return { yaw: 263, pitch: 4 + clamp((44 - L) * 0.5, 0, 16), zoom: 0.62, panX: 0, panY: -0.04, dist: ahead / (radius * 3.2), tx: clamp((-L / 2 + 2.5 + ahead) / (L / 2), -1, 1) }
}

/**
 * `small` = a pigeon house: hardly any margin, and the first view keeps its direction on a phone.
 * Outline of the shed in feet: the ends of the ridge, the eaves and the feet of the walls, with or without a margin round it.
 */
function shedCorners(m, margin = true) {
  const over = margin ? (m.small ? 0.8 : m.type === 'ec' ? 2.5 : 4) : 0
  const edge = margin ? (m.small ? 0.25 : 1) : 0
  const out = []
  for (const sx of [-1, 1]) {
    const x = sx * (m.lengthFt / 2 + 2 * edge)
    out.push([x, 0, m.ridgeHeightFt])
    for (const sy of [-1, 1]) out.push([x, sy * (m.widthFt / 2 + over), m.wallHeightFt], [x, sy * (m.widthFt / 2 + edge), 0])
  }
  // The yard and pond lie south of the shed, as high as their fence.
  if (m.outFt > 0) {
    for (const sx of [-1, 1]) for (const z of [GROUND_Z, m.outHighFt ?? 5]) out.push([sx * (m.outHalfFt + 5 * edge), -(m.widthFt / 2 + m.outFt + 6 * edge), z])
  }
  return out
}

function sceneView(scene, cam, width, height) {
  return makeView(cam, scene.radius, width, height, scene.targetZ, scene.halfLength, scene.targetY)
}

/** The same direction, with the whole shed in sight and as large as it goes (never closer than maxZoom). */
export function fitCamera(scene, camera, width, height, maxZoom = ZOOM_MAX) {
  const cam = { ...normalizeCamera(camera), zoom: 1, panX: 0, panY: 0, dist: 1, tx: 0 }
  const m = scene?.meta
  if (!m || !(width > 0) || !(height > 0)) return cam
  const view = sceneView(scene, cam, width, height)
  const box = screenBox(scene, view)
  if (!box) return cam
  const [x0, x1, y0, y1] = box
  const zoom = clampZoom(Math.min(maxZoom, (width * 0.94) / Math.max(1e-6, x1 - x0), (height * 0.76) / Math.max(1e-6, y1 - y0)))
  const minDim = Math.min(width, height)
  return normalizeCamera({
    ...cam,
    zoom,
    panX: (width / 2 - (view.cx + ((x0 + x1) / 2 - view.cx) * zoom)) / minDim,
    panY: (height * 0.54 - (view.cy + ((y0 + y1) / 2 - view.cy) * zoom)) / minDim,
  })
}

/**
 * A preset view fitted to the canvas. On a square or tall canvas (a phone) the first view looks more
 * along the shed and the top view stands a long shed upright, so it stays big.
 */
export function frameCamera(scene, name, width, height) {
  if (name === 'inside') return insideCamera(scene)
  const cam = { ...(scene?.presets?.[name] ?? VIEW_PRESETS[name] ?? VIEW_PRESETS.reset) }
  if (!scene?.meta || !(width > 0) || !(height > 0)) return cam
  if ((name === 'reset' || !VIEW_PRESETS[name]) && width < height * 1.25 && !scene.meta.small) cam.yaw = 304
  const fitted = fitCamera(scene, cam, width, height)
  if (name !== 'top') return fitted
  const upright = fitCamera(scene, { ...cam, yaw: 90 }, width, height)
  return upright.zoom > fitted.zoom * 1.15 ? upright : fitted
}

/** Inside the shed the camera stands next to its target: the outline of the shed says nothing there. */
function standsInside(cam) {
  return cam.dist < 0.5
}

/** Smallest and largest useful zoom from this direction, whatever the length of the shed. */
export function zoomRange(scene, camera, width, height) {
  const c = normalizeCamera(camera)
  if (!scene?.meta || standsInside(c)) return [0.4, 6]
  const fit = fitCamera(scene, c, width, height).zoom
  const close = (CLOSE_PX_PER_FT * scene.radius) / Math.max(1, Math.min(width * 0.46, height * 0.66))
  return [clampZoom(fit * 0.6), clampZoom(Math.max(fit * 3, close))]
}

/** Point of a convex outline nearest to (0, 0); null when (0, 0) lies inside it. */
function nearestToOrigin(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list) => {
    const out = []
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  const hull = [...half(pts), ...half(pts.reverse())]
  if (hull.length > 2 && hull.every((a, i) => turn(a, hull[(i + 1) % hull.length], [0, 0]) >= 0)) return null
  let best = null
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const k = clamp(-(a[0] * dx + a[1] * dy) / Math.max(1e-12, dx * dx + dy * dy), 0, 1)
    const p = [a[0] + dx * k, a[1] + dy * k]
    if (!best || Math.hypot(p[0], p[1]) < Math.hypot(best[0], best[1])) best = p
  })
  return best
}

/** Screen box of the shed with its margin; null when a corner lies behind the camera. */
function screenBox(scene, view) {
  const pts = shedCorners(scene.meta).map((p) => projectPoint(view, p))
  if (pts.some((q) => !q)) return null
  const xs = pts.map((q) => q.x)
  const ys = pts.map((q) => q.y)
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
}

/**
 * The shed can be moved about but never lost: zoomed out it stays whole inside the canvas, zoomed in
 * any part of it can be brought to the middle. A turn keeps its pivot, so it asks only for the second.
 */
export function fenceCamera(scene, camera, width, height, turning = false) {
  let c = normalizeCamera(camera)
  if (!scene?.meta || !(width > 0) || !(height > 0)) return c
  if (standsInside(c)) return { ...c, panX: clamp(c.panX, -1.2, 1.2), panY: clamp(c.panY, -1.2, 1.2) }
  const minDim = Math.min(width, height)
  const box = screenBox(scene, sceneView(scene, c, width, height))
  if (!box) return c
  const free = turning ? Infinity : clamp(c.zoom / fitCamera(scene, c, width, height).zoom - 1, 0, 1) * 0.7
  const shift = (lo, hi, size) => {
    const room = size - (hi - lo)
    return clamp(lo, Math.min(0, room) - free * size, Math.max(0, room) + free * size) - lo
  }
  c = normalizeCamera({ ...c, panX: c.panX + shift(box[0], box[1], width) / minDim, panY: c.panY + shift(box[2], box[3], height) / minDim })
  if (free === 0) return c // whole and inside the canvas: any place is fine
  const view = sceneView(scene, c, width, height)
  const pts = []
  for (const p of shedCorners(scene.meta, false)) {
    const q = projectPoint(view, p)
    if (!q) return c
    pts.push([q.x / width - 0.5, q.y / height - 0.5])
  }
  const near = nearestToOrigin(pts)
  const far = near ? Math.hypot(near[0], near[1]) : 0
  if (far <= FENCE_SLACK) return c
  const back = FENCE_SLACK / far - 1
  return normalizeCamera({ ...c, panX: c.panX + (near[0] * back * width) / minDim, panY: c.panY + (near[1] * back * height) / minDim })
}

/**
 * Zoom and move in one: what lies under `from` (px) ends up under `to`. Fingers, wheel, double tap,
 * zoom buttons and a plain drag (factor 1) all go through here.
 */
export function zoomAt(scene, camera, factor, from, to, width, height) {
  const c = normalizeCamera(camera)
  if (!(width > 0) || !(height > 0) || ![from.x, from.y, to.x, to.y].every(Number.isFinite)) return c
  const f = finite(factor, 1)
  const [lo, hi] = zoomRange(scene, c, width, height)
  const zoom = clamp(c.zoom * (f > 0 ? f : 1), Math.min(lo, c.zoom), Math.max(hi, c.zoom))
  const k = zoom / c.zoom
  const minDim = Math.min(width, height)
  const cx = width / 2 + c.panX * minDim
  const cy = height * 0.51 + c.panY * minDim
  return fenceCamera(scene, {
    ...c,
    zoom,
    panX: (to.x - (from.x - cx) * k - width / 2) / minDim,
    panY: (to.y - (from.y - cy) * k - height * 0.51) / minDim,
  }, width, height)
}

/** The spot of the shed in the middle of the canvas: turning goes round it, so it stays in sight. */
export function pivotOf(scene, camera, width, height) {
  const c = normalizeCamera(camera)
  if (!scene?.meta || standsInside(c)) return null
  const view = sceneView(scene, c, width, height)
  const per = view.scale * view.D
  const a = (width / 2 - view.cx) / per
  const b = (view.cy - height / 2) / per
  const dir = [0, 1, 2].map((i) => view.f[i] + view.right[i] * a + view.up[i] * b)
  const down = dir[2] < -1e-6 ? (scene.targetZ - view.eye[2]) / dir[2] : view.D
  const at = down > 0 ? down : view.D
  const { lengthFt, widthFt, outFt, outHalfFt } = scene.meta
  const half = Math.max(lengthFt / 2, outHalfFt)
  return [clamp(view.eye[0] + dir[0] * at, -half, half), clamp(view.eye[1] + dir[1] * at, -widthFt / 2 - outFt, widthFt / 2), scene.targetZ]
}

/** Move `cam` so that the pivot is drawn at (x, y). */
function pinPivot(scene, cam, pivot, x, y, width, height) {
  const q = projectPoint(sceneView(scene, cam, width, height), pivot)
  if (!q) return cam
  const minDim = Math.min(width, height)
  return normalizeCamera({ ...cam, panX: cam.panX + (x - q.x) / minDim, panY: cam.panY + (y - q.y) / minDim })
}

/**
 * Turn from `before` to the direction of `after`. With `whole` the shed stays fitted to the canvas,
 * otherwise the zoom stays and the pivot keeps its place on the screen.
 */
export function turnCamera(scene, before, after, pivot, whole, width, height) {
  const a = normalizeCamera(before)
  const b = normalizeCamera(after)
  if (!scene?.meta || !(width > 0) || !(height > 0) || standsInside(a)) return b
  if (whole) return fitCamera(scene, b, width, height, frameCamera(scene, 'reset', width, height).zoom)
  const q = pivot ? projectPoint(sceneView(scene, a, width, height), pivot) : null
  return q ? fenceCamera(scene, pinPivot(scene, b, pivot, q.x, q.y, width, height), width, height, true) : b
}

/** easeCamera for a turn: the pivot itself glides in a straight line instead of swinging about. */
export function glideCamera(scene, cur, target, dtSeconds, rate, pivot, width, height) {
  const c = easeCamera(cur, target, dtSeconds, rate)
  if (!pivot || !scene?.meta || !(width > 0) || standsInside(c) || sameCamera(c, normalizeCamera(target))) return c
  const a = projectPoint(sceneView(scene, cur, width, height), pivot)
  const b = projectPoint(sceneView(scene, target, width, height), pivot)
  if (!a || !b) return c
  const k = 1 - Math.exp(-clamp(finite(dtSeconds, 0), 0, 0.1) * rate)
  return pinPivot(scene, c, pivot, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, width, height)
}

/** Orbit camera basis + projection constants for one frame. */
export function makeView(cam, radius, width, height, targetZ = 0, halfLength = 0, targetY = 0) {
  const c = normalizeCamera(cam)
  const w = width > 0 ? width : 1
  const h = height > 0 ? height : 1
  const r = radius > 0 && Number.isFinite(radius) ? radius : 1
  const D = r * 3.2 * c.dist
  const yaw = (c.yaw * Math.PI) / 180
  const pitch = (c.pitch * Math.PI) / 180
  // From outside the camera looks at the middle of shed and yard, inside it stands in the shed.
  const target = [c.tx * finite(halfLength, 0), finite(targetY, 0) * clamp(c.dist * 2 - 1, 0, 1), finite(targetZ, 0)]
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
    scale: (c.zoom * Math.min(w * 0.46, h * 0.66)) / (r * c.dist),
    cx: w / 2 + c.panX * minDim,
    cy: h * 0.51 + c.panY * minDim,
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

/** Cut a polygon at the near plane, so floor and walls stay whole when the camera is inside the shed. */
export function clipNear(view, pts, near = NEAR) {
  const ds = pts.map((p) => dot(sub(p, view.eye), view.f))
  if (ds.every((d) => d >= near)) return pts
  const out = []
  for (let i = 0; i < pts.length; i += 1) {
    const j = (i + 1) % pts.length
    if (ds[i] >= near) out.push(pts[i])
    if ((ds[i] >= near) !== (ds[j] >= near)) out.push(lerp3(pts[i], pts[j], (near - ds[i]) / (ds[j] - ds[i])))
  }
  return out
}

function clipLine(view, a, b, near = NEAR) {
  const da = dot(sub(a, view.eye), view.f)
  const db = dot(sub(b, view.eye), view.f)
  if (da >= near && db >= near) return [a, b]
  if (da < near && db < near) return null
  const m = lerp3(a, b, (near - da) / (db - da))
  return da < near ? [m, b] : [a, m]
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
  const type = s.type === 'ec' ? 'ec' : 'open'
  const species = normalizeSpecies(s.species)
  const fans = clampInt(s.fans, 0, 1000)
  return {
    lengthFt,
    widthFt,
    wallHeightFt,
    ridgeHeightFt: clampNum(s.ridgeHeightFt, wallHeightFt + 4, wallHeightFt, wallHeightFt + 25),
    overhangFt: clampNum(s.overhangFt, 2, 0, 6),
    flockSize: clampInt(s.flockSize, 0, 1000000),
    species,
    ageDays: clampInt(s.ageDays ?? 32, 1, 1000),
    layerColor: s.layerColor === 'white' ? 'white' : 'brown',
    feeders: clampInt(s.feeders, 0, 100000),
    feederType: s.feederType === 'linear' ? 'linear' : 'round',
    drinkers: clampInt(s.drinkers, 0, 100000),
    drinkerType: s.drinkerType === 'nipple' ? 'nipple' : 'bell',
    brooders: clampInt(s.brooders, 0, 10000),
    fans,
    fansOn: clampInt(s.fansOn ?? fans, 0, fans),
    padSqFt: clampNum(s.padSqFt, 0, 0, 100000),
    padsOn: Boolean(s.padsOn),
    curtainPct: clampNum(s.curtainPct, 100, 0, 100),
    heat: normalizeHeat(s.heat),
    type,
    ventMode: normalizeVentilationMode(s.ventMode, type),
    roof: ['cut', 'full', 'off'].includes(s.roof) ? s.roof : 'cut',
    yardDepthFt: type === 'open' ? clampNum(s.yardDepthFt, 0, 0, 1000) : 0,
    yardSqFt: clampNum(s.yardSqFt, 0, 0, 1e7),
    pondLengthFt: type === 'open' ? clampNum(s.pondLengthFt, 0, 0, 1500) : 0,
    pondDepthFt: clampNum(s.pondDepthFt, 0, 0, 1500),
    pondDecimal: clampNum(s.pondDecimal, 0, 0, 100000),
    channel: Boolean(s.channel),
    netTop: Boolean(s.netTop),
    birdsOut: s.birdsOut !== false,
  }
}

/**
 * How many birds to draw: every bird of a small flock, then ever fewer of the extra ones, so 500,
 * 2,000 and 5,000 birds look clearly different and 100,000 still never freezes the view.
 */
export function birdMarkerCount(flock) {
  const f = Math.max(0, Math.round(finite(flock, 0)))
  if (f <= 300) return f
  return Math.min(MAX_BIRD_MARKERS, Math.round(300 * (f / 300) ** 0.6))
}

/** Fan speed for the heat level: 0 = off … 1 = full. */
export function fanSpeed(heat) {
  return { cold: 0.12, ok: 0.35, low: 0.6, medium: 0.85, high: 1 }[normalizeHeat(heat)]
}

/** Diamond wire net clipped to a rectangle: [u0, v0, u1, v1] pieces. */
export function netLattice(u0, u1, v0, v1, step) {
  const out = []
  const w = u1 - u0
  const h = v1 - v0
  if (!(w > 0) || !(h > 0) || !(step > 0)) return out
  for (let c = step / 2 - h; c < w; c += step) {
    const t0 = Math.max(0, -c)
    const t1 = Math.min(h, w - c)
    if (t1 - t0 < 0.05) continue
    out.push([u0 + c + t0, v0 + t0, u0 + c + t1, v0 + t1])
    out.push([u1 - c - t0, v0 + t0, u1 - c - t1, v0 + t1])
  }
  return out
}

/** Smooth a polyline (Catmull-Rom) and measure it: { pts, lens (running length), total }. */
export function smoothPath(points, per = 7) {
  const n = points.length
  const pts = []
  if (n < 3) pts.push(...points)
  else {
    for (let i = 0; i < n - 1; i += 1) {
      const p0 = points[Math.max(0, i - 1)]
      const p1 = points[i]
      const p2 = points[i + 1]
      const p3 = points[Math.min(n - 1, i + 2)]
      for (let j = 0; j < per; j += 1) {
        const t = j / per
        const q = [0, 1, 2].map((a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t * t + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t * t * t))
        pts.push(q)
      }
    }
    pts.push(points[n - 1])
  }
  const lens = [0]
  for (let i = 1; i < pts.length; i += 1) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]))
  return { pts, lens, total: lens[lens.length - 1] || 0 }
}

function pointAt(path, d) {
  const { pts, lens, total } = path
  const at = clamp(d, 0, total)
  let i = 1
  while (i < lens.length - 1 && lens[i] < at) i += 1
  const span = lens[i] - lens[i - 1]
  return span > 0 ? lerp3(pts[i - 1], pts[i], (at - lens[i - 1]) / span) : pts[i - 1]
}

/** Air streaks travelling along a path: [{ pts: world points tail → head, u: place 0..1, fade }]. */
export function flowStreaks(path, time = 0, speed = 6) {
  const out = []
  if (!(path?.total > 0.5)) return out
  const spacing = Math.max(9, path.total / 8)
  const len = Math.min(5.5, spacing * 0.5)
  const shift = (((finite(time, 0) * speed) % spacing) + spacing) % spacing
  for (let head = shift; head < path.total + len; head += spacing) {
    const a = Math.max(0, head - len)
    const b = Math.min(path.total, head)
    if (b - a < 0.4) continue
    const pts = []
    for (let i = 0; i <= 4; i += 1) pts.push(pointAt(path, a + ((b - a) * i) / 4))
    out.push({ pts, u: b / path.total, fade: clamp(Math.min(head / 5, (path.total + len - head) / (len + 2)), 0, 1) })
  }
  return out
}

/** Fan blades (world quads) at a rotation angle; plane 'yz' = on a gable, 'xy' = under the ceiling. */
export function fanBlades(it, angle) {
  const out = []
  for (let b = 0; b < it.blades; b += 1) {
    const a = angle * (it.dir || 1) + (b * Math.PI * 2) / it.blades
    const wide = it.plane === 'yz' ? 0.36 : 0.13
    out.push([[-wide * 0.5, 0.18], [-wide, 0.98], [wide * 0.55, 1], [wide * 0.6, 0.18]].map(([da, rr]) => {
      const u = Math.cos(a + da) * rr * it.r
      const v = Math.sin(a + da) * rr * it.r
      return it.plane === 'yz' ? [it.c[0], it.c[1] + u, it.c[2] + v] : [it.c[0] + u, it.c[1] + v, it.c[2]]
    }))
  }
  return out
}

export function buildShedScene(design) {
  const s = sanitizeShedInput(design)
  const L = s.lengthFt
  const W = s.widthFt
  const H = s.wallHeightFt
  const R = s.ridgeHeightFt
  const ec = s.type === 'ec'
  const hx = L / 2
  const hy = W / 2
  const o = Math.min(s.overhangFt, 4)
  const mode = s.ventMode
  const items = []

  const poly = (pts, fill, opts = {}) => {
    items.push({ kind: 'poly', pts, fill, stroke: null, alpha: 1, lineWidth: 1, layer: LAYER_ITEMS, normal: null, structural: false, cull: false, mount: null, roofSide: 0, cutawayAlpha: 0.2, ...opts, ...(opts.normal ? { normal: normalize(opts.normal) } : {}) })
  }
  const segs = (list, color, opts = {}) => {
    if (list.length) items.push({ kind: 'segs', list, color, w: 0.05, min: 0.5, alpha: 1, layer: LAYER_ITEMS, normal: null, structural: false, cull: false, mount: null, roofSide: 0, cutawayAlpha: 0.2, ...opts })
  }
  // Upright round body: radius r0 at z0 to r1 at z1, with an optional top colour.
  const cyl = (x, y, z0, r0, z1, r1, fill, opts = {}) => {
    items.push({ kind: 'cyl', x, y, z0, r0, z1, r1, fill, top: fill, topShade: 1.12, alpha: 1, layer: LAYER_ITEMS, ...opts })
  }
  const flat = (x, y, z, r, fill, opts = {}) => {
    items.push({ kind: 'flat', c: [x, y, z], r, fill, stroke: null, alpha: 1, layer: LAYER_ITEMS, ...opts })
  }
  const ball = (x, y, z, r, fill, opts = {}) => {
    items.push({ kind: 'ball', c: [x, y, z], r, fill, alpha: 1, layer: LAYER_ITEMS, ...opts })
  }
  const glow = (x, y, z, r, color, opts = {}) => {
    items.push({ kind: 'glow', c: [x, y, z], r, color, alpha: 0.6, flat: false, night: false, layer: LAYER_ITEMS, ...opts })
  }
  const label = (group, p, key, value, lift = 0) => {
    items.push({ kind: 'label', group, p, key, value, lift })
  }
  /** Box from (x0, y0, z0) to (x1, y1, z1): only the faces turned to the camera are drawn. */
  const box = (x0, y0, z0, x1, y1, z1, fill, opts = {}) => {
    const q = (pts, n) => poly(pts, fill, { ...opts, normal: n, cull: true })
    q([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1])
    q([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0])
    q([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0])
    q([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0])
    q([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0])
  }

  // ---------------------------------------------------------------- yard, water channel, pond
  const yardWater = [] // where the birds outside drink
  const pondY = -hy - s.yardDepthFt - 6 - s.pondDepthFt / 2
  const oval = (grow, z) => Array.from({ length: 40 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2
    const soft = (v) => Math.sign(v) * Math.abs(v) ** 0.78
    return [soft(Math.cos(a)) * (s.pondLengthFt / 2 + grow), pondY + soft(Math.sin(a)) * (s.pondDepthFt / 2 + grow), z]
  })
  const fence = (a, b, high, gate) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = Math.round(clamp(len / 9, 1, 14))
    const at = (k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
    for (let i = 0; i < n; i += 1) {
      const p = at(i)
      const q = at(i + 1)
      const wide = len / n
      const on = (u, z) => [p[0] + ((q[0] - p[0]) * u) / wide, p[1] + ((q[1] - p[1]) * u) / wide, GROUND_Z + z]
      segs([[on(0, 0), on(0, high + 0.25)], [on(wide, 0), on(wide, high + 0.25)]], 'fencePost', { yard: true, w: 0.24, min: 1 })
      if (gate && i === 0) {
        const g = Math.min(4, wide)
        segs([[on(0, 0.3), on(g, 0.3)], [on(0, high * 0.92), on(g, high * 0.92)], [on(g, 0), on(g, high + 0.1)], [on(0, 0.3), on(g, high * 0.92)]], 'door', { yard: true, w: 0.22, min: 1 })
        if (wide - g > 0.6) segs(netLattice(g, wide, 0, high, 1.1).map(([u0, z0, u1, z1]) => [on(u0, z0), on(u1, z1)]), 'net', { yard: true, w: 0.03, min: 0.5, alpha: 0.42 })
      } else segs(netLattice(0, wide, 0, high, clamp(wide / 9, 0.8, 3)).map(([u0, z0, u1, z1]) => [on(u0, z0), on(u1, z1)]), 'net', { yard: true, w: 0.03, min: 0.5, alpha: 0.42 })
      segs([[on(0, high), on(wide, high)]], 'fencePost', { yard: true, w: 0.1, min: 0.8 })
    }
  }
  function buildOutside() {
    const duck = s.species === 'Duck'
    const y1 = -hy - 0.9
    poly([[-hx, yS, GROUND_Z + 0.01], [hx, yS, GROUND_Z + 0.01], [hx, y1, GROUND_Z + 0.01], [-hx, y1, GROUND_Z + 0.01]], duck ? 'yardEarth' : 'yardStraw', { layer: LAYER_GROUND + 0.052 })
    for (const [color, salt] of [[duck ? 'path' : 'litterLight', 111], [duck ? 'soil' : 'litterDark', 114]]) {
      const straw = []
      for (let i = 0; i < 240; i += 1) {
        const x = -hx + 0.5 + (L - 1) * hash01(i, salt)
        const y = yS + 0.5 + (yardFt - 1.6) * hash01(i, salt + 1)
        const a = hash01(i, salt + 2) * Math.PI
        const len = duck ? 0.3 : 0.7
        straw.push([[x, y, GROUND_Z + 0.02], [x + Math.cos(a) * len, y + Math.sin(a) * len, GROUND_Z + 0.02]])
      }
      segs(straw, color, { layer: LAYER_GROUND + 0.055, w: 0.09, alpha: 0.75 })
    }
    label('names', [-hx * 0.45, yS + yardFt * 0.35, GROUND_Z], 'yard', Math.round(s.yardSqFt || L * yardFt), 6)
    // Pop holes in the low wall with a ramp each.
    const holes = Math.round(clamp(L / 22, 1, 7))
    const half = duck ? 1.1 : 0.8
    for (let i = 0; i < holes; i += 1) {
      const x = -hx + (L * (i + 0.5)) / holes
      for (const off of [-0.05, 0.05]) {
        poly([[x - half, -hy + off, 0], [x + half, -hy + off, 0], [x + half, -hy + off, 1.7], [x - half, -hy + off, 1.7]], 'popHole', { normal: [0, Math.sign(off), 0], cull: true, mount: [0, -1, 0], mountAt: [x, -hy, 1], stroke: 'cap', lineWidth: 1.4 })
      }
      poly([[x - half, y1, 0.02], [x + half, y1, 0.02], [x + half, y1 - 2.6, GROUND_Z + 0.03], [x - half, y1 - 2.6, GROUND_Z + 0.03]], 'ramp', { layer: LAYER_GROUND + 0.36 })
      if (i === Math.floor(holes / 2)) label('names', [x, -hy, 1.4], 'popHole', null, 4)
    }
    if (s.channel) {
      // Shallow channel along the far end: ducks wash eyes and bill in it.
      const cy = yS + 2.6
      box(-hx + 1, cy - 1.05, GROUND_Z, hx - 1, cy + 1.05, GROUND_Z + 0.14, 'plinth', { layer: LAYER_GROUND + 0.37 })
      poly([[-hx + 1.25, cy - 0.8, GROUND_Z + 0.15], [hx - 1.25, cy - 0.8, GROUND_Z + 0.15], [hx - 1.25, cy + 0.8, GROUND_Z + 0.15], [-hx + 1.25, cy + 0.8, GROUND_Z + 0.15]], 'water', { layer: LAYER_GROUND + 0.38 })
      const parts = Math.max(1, Math.round((L - 3) / 10))
      for (let i = 0; i < parts; i += 1) yardWater.push({ x: -hx + 1.5 + ((L - 3) * (i + 0.5)) / parts, y: cy, r: 0.8, len: ((L - 3) / parts) * 0.94 })
      label('names', [hx * 0.5, cy, GROUND_Z + 0.2], 'channel', null, 8)
    } else {
      const n = Math.round(clamp(s.flockSize / 90, 1, 14))
      const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * L) / yardFt))))
      const rows = Math.ceil(n / cols)
      for (let i = 0; i < n; i += 1) {
        const x = -hx + (L * ((i % cols) + 0.5)) / cols
        const y = yS + (yardFt * (Math.floor(i / cols) + 0.5)) / rows
        flat(x, y, GROUND_Z + 0.05, 0.62, 'drinker', { yard: true })
        flat(x, y, GROUND_Z + 0.08, 0.54, 'water', { yard: true, bias: -0.02 })
        cyl(x, y, GROUND_Z + 0.06, 0.4, GROUND_Z + 1, 0.3, 'bottle', { yard: true, bias: -0.05 })
        yardWater.push({ x, y, r: 0.55, len: 0 })
      }
    }
    const high = duck ? 3.2 : 6
    if (hasPond) {
      const px = s.pondLengthFt / 2 + 3
      const far = pondY - s.pondDepthFt / 2 - 3
      const near = yS - 1
      fence([-hx, -hy], [-hx, near], high, true)
      if (px > hx + 1) fence([-hx, near], [-px, near], high, false)
      fence([-Math.max(px, hx), near], [-Math.max(px, hx), far], high, false)
      fence([-Math.max(px, hx), far], [Math.max(px, hx), far], high, false)
      fence([Math.max(px, hx), far], [Math.max(px, hx), near], high, false)
      if (px > hx + 1) fence([px, near], [hx, near], high, false)
      fence([hx, near], [hx, -hy], high, false)
      poly(oval(2.4, GROUND_Z + 0.01), 'bank', { layer: LAYER_GROUND + 0.3 })
      poly(oval(0, WATER_Z), 'pond', { layer: LAYER_GROUND + 0.31 })
      poly(oval(-Math.min(s.pondLengthFt, s.pondDepthFt) * 0.16, WATER_Z), 'pondDeep', { layer: LAYER_GROUND + 0.32, alpha: 0.55 })
      const glints = []
      for (let i = 0; i < 46; i += 1) {
        const a = hash01(i, 121) * Math.PI * 2
        const r = 0.86 * Math.sqrt(hash01(i, 122))
        const x = Math.cos(a) * r * (s.pondLengthFt / 2)
        const y = pondY + Math.sin(a) * r * (s.pondDepthFt / 2)
        const len = 0.8 + 1.8 * hash01(i, 123)
        glints.push([[x - len, y, WATER_Z], [x + len, y + 0.15, WATER_Z]])
      }
      segs(glints, 'ripple', { layer: LAYER_GROUND + 0.33, w: 0.09, min: 0.6, alpha: 0.5 })
      for (let i = 0; i < 26; i += 1) {
        // Floating plants in two corners.
        const side = i % 2 ? 1 : -1
        const a = side > 0 ? 0.5 + 0.5 * hash01(i, 124) : Math.PI + 0.5 + 0.5 * hash01(i, 124)
        const r = 0.84 + 0.1 * hash01(i, 125)
        flat(Math.cos(a) * r * (s.pondLengthFt / 2), pondY + Math.sin(a) * r * (s.pondDepthFt / 2), WATER_Z + 0.03, 0.35 + 0.45 * hash01(i, 126), i % 3 ? 'leaf' : 'leafDark', { layer: LAYER_GROUND + 0.34 })
      }
      const top = pondY + s.pondDepthFt / 2
      poly([[-1.6, top + 2.6, GROUND_Z + 0.03], [1.6, top + 2.6, GROUND_Z + 0.03], [1.6, top - 3, WATER_Z + 0.02], [-1.6, top - 3, WATER_Z + 0.02]], 'ramp', { layer: LAYER_GROUND + 0.36 })
      for (let i = 0; i < 4; i += 1) yardWater.push({ x: -hx * 0.7 + (hx * 1.4 * i) / 3, y: yS + 0.4, r: 0.2, len: 0 })
      label('names', [s.pondLengthFt * 0.2, pondY, WATER_Z], 'pond', s.pondDecimal, 10)
    } else {
      fence([-hx, -hy], [-hx, yS], high, true)
      fence([-hx, yS], [hx, yS], high, false)
      fence([hx, yS], [hx, -hy], high, false)
      if (s.netTop) {
        const net = []
        const step = clamp(L / 26, 1.5, 6)
        for (let x = -hx; x <= hx + 0.01; x += step) net.push([[x, -hy, GROUND_Z + high], [x, yS, GROUND_Z + high]])
        for (let y = -hy; y >= yS - 0.01; y -= step) net.push([[-hx, y, GROUND_Z + high], [hx, y, GROUND_Z + high]])
        segs(net, 'net', { yard: true, w: 0.04, min: 0.5, alpha: 0.42, bias: -30 })
        label('names', [hx * 0.4, yS + yardFt * 0.3, GROUND_Z + high], 'yardNet', null, 8)
      }
    }
    // Shade trees just outside the fence.
    for (const [tx, ty, big, id] of [[hx + 6.5, -hy - Math.min(yardFt * 0.45, 26), 1, 1], [-hx - 7.5, -hy - Math.min(yardFt * 0.75, 40), 0.85, 2]]) {
      cyl(tx, ty, GROUND_Z, 0.5 * big, 6.5 * big, 0.32 * big, 'trunk', { yard: true })
      flat(tx + 1, ty + 1, GROUND_Z + 0.02, 4.4 * big, 'shadow', { layer: LAYER_GROUND + 0.07, alpha: 0.2 })
      for (let i = 0; i < 11; i += 1) {
        const a = hash01(i, 130 + id) * Math.PI * 2
        const r = 2.7 * big * Math.sqrt(hash01(i, 140 + id))
        ball(tx + Math.cos(a) * r, ty + Math.sin(a) * r, (6.6 + 3.4 * (i / 10)) * big, (1.5 + 0.8 * hash01(i, 150 + id)) * big, i < 4 ? 'leafDark' : i < 8 ? 'leaf' : 'leafLight', { yard: true, bias: -i * 0.4 })
      }
    }
  }

  // ---------------------------------------------------------------- ground, plinth, litter
  // Outside the south wall: yard, then (ducks) a dyke and the pond.
  const yardFt = s.yardDepthFt
  const hasPond = yardFt > 0 && s.pondLengthFt > 0 && s.pondDepthFt > 0
  const dykeFt = 6
  const outFt = yardFt > 0 ? yardFt + (hasPond ? dykeFt + s.pondDepthFt + 3 : 0) : 0
  const outHalf = yardFt > 0 ? Math.max(hx, hasPond ? s.pondLengthFt / 2 + 3 : 0) : 0
  const yS = -hy - yardFt
  const gx0 = Math.min(-hx - 13, -outHalf - 5)
  const gx1 = Math.max(hx + 11, outHalf + 5)
  const gy = hy + 10
  const gs = yardFt > 0 ? hy + outFt + 6 : gy
  const soil = -2.4
  poly([[gx0, -gs, GROUND_Z], [gx1, -gs, GROUND_Z], [gx1, gy, GROUND_Z], [gx0, gy, GROUND_Z]], 'grass', { layer: LAYER_GROUND })
  for (const [a, b, n] of [[[gx0, -gs], [gx1, -gs], [0, -1, 0]], [[gx0, gy], [gx1, gy], [0, 1, 0]], [[gx0, -gs], [gx0, gy], [-1, 0, 0]], [[gx1, -gs], [gx1, gy], [1, 0, 0]]]) {
    poly([[a[0], a[1], soil], [b[0], b[1], soil], [b[0], b[1], GROUND_Z], [a[0], a[1], GROUND_Z]], 'soil', { layer: LAYER_GROUND, normal: n, cull: true })
  }
  const tufts = []
  for (let i = 0; i < 150; i += 1) {
    const x = gx0 + (gx1 - gx0) * hash01(i, 61)
    const y = (hash01(i, 62) < 0.5 ? -1 : 1) * (hy + 1.5 + (gy - hy - 2) * hash01(i, 63))
    tufts.push([[x, y, GROUND_Z], [x + 0.25, y + 0.1, GROUND_Z + 0.35]])
  }
  if (yardFt > 0) {
    for (let i = 0; i < 160; i += 1) {
      const x = gx0 + (gx1 - gx0) * hash01(i, 64)
      const y = -gs + (gs - hy) * hash01(i, 65)
      if (Math.abs(x) < hx + 0.5 && y > yS - 0.5) continue
      tufts.push([[x, y, GROUND_Z], [x + 0.25, y + 0.1, GROUND_Z + 0.4]])
    }
  }
  segs(tufts, 'grassDark', { layer: LAYER_GROUND + 0.05, w: 0.1, alpha: 0.7 })
  if (yardFt > 0) buildOutside()
  // Shade of the shed on the grass (sun from the south-west).
  poly([[-hx - o + 3, -hy - o + 5, GROUND_Z], [hx + o + 4, -hy - o + 5, GROUND_Z], [hx + o + 4, hy + o + 4, GROUND_Z], [-hx - o + 3, hy + o + 4, GROUND_Z]], 'shadow', { layer: LAYER_GROUND + 0.06, alpha: 0.2, day: true })
  // Path and foot bath at the west door.
  const doorHalf = Math.min(2, hy - 0.5)
  poly([[gx0, -2.2, GROUND_Z + 0.02], [-hx - 0.9, -2.2, GROUND_Z + 0.02], [-hx - 0.9, 2.2, GROUND_Z + 0.02], [gx0, 2.2, GROUND_Z + 0.02]], 'path', { layer: LAYER_GROUND + 0.08 })
  const lip = 0.9
  poly([[-hx - lip, -hy - lip, GROUND_Z], [hx + lip, -hy - lip, GROUND_Z], [hx + lip, -hy - lip, 0], [-hx - lip, -hy - lip, 0]], 'plinth', { layer: LAYER_GROUND + 0.1, normal: [0, -1, 0], cull: true })
  poly([[-hx - lip, hy + lip, GROUND_Z], [hx + lip, hy + lip, GROUND_Z], [hx + lip, hy + lip, 0], [-hx - lip, hy + lip, 0]], 'plinth', { layer: LAYER_GROUND + 0.1, normal: [0, 1, 0], cull: true })
  poly([[-hx - lip, -hy - lip, GROUND_Z], [-hx - lip, hy + lip, GROUND_Z], [-hx - lip, hy + lip, 0], [-hx - lip, -hy - lip, 0]], 'plinth', { layer: LAYER_GROUND + 0.1, normal: [-1, 0, 0], cull: true })
  poly([[hx + lip, -hy - lip, GROUND_Z], [hx + lip, hy + lip, GROUND_Z], [hx + lip, hy + lip, 0], [hx + lip, -hy - lip, 0]], 'plinth', { layer: LAYER_GROUND + 0.1, normal: [1, 0, 0], cull: true })
  poly([[-hx - lip, -hy - lip, 0], [hx + lip, -hy - lip, 0], [hx + lip, hy + lip, 0], [-hx - lip, hy + lip, 0]], 'plinth', { layer: LAYER_GROUND + 0.11 })
  poly([[-hx, -hy, 0.01], [hx, -hy, 0.01], [hx, hy, 0.01], [-hx, hy, 0.01]], 'litter', { layer: LAYER_GROUND + 0.2 })
  for (const [color, salt] of [['litterDark', 71], ['litterLight', 74]]) {
    const husk = []
    for (let i = 0; i < 260; i += 1) {
      const x = -hx + 0.4 + (L - 0.8) * hash01(i, salt)
      const y = -hy + 0.4 + (W - 0.8) * hash01(i, salt + 1)
      const a = hash01(i, salt + 2) * Math.PI
      husk.push([[x, y, 0.02], [x + Math.cos(a) * 0.32, y + Math.sin(a) * 0.32, 0.02]])
    }
    segs(husk, color, { layer: LAYER_GROUND + 0.25, w: 0.08, alpha: 0.7 })
  }
  const bathX = -hx - 5.6
  box(bathX, -2, GROUND_Z, bathX + 3.4, 2, GROUND_Z + 0.35, 'plinth', { layer: LAYER_GROUND + 0.3 })
  poly([[bathX + 0.3, -1.7, GROUND_Z + 0.36], [bathX + 3.1, -1.7, GROUND_Z + 0.36], [bathX + 3.1, 1.7, GROUND_Z + 0.36], [bathX + 0.3, 1.7, GROUND_Z + 0.36]], 'footbath', { layer: LAYER_GROUND + 0.32 })
  label('names', [bathX + 1.7, 0, GROUND_Z + 0.4], 'footbath', null)

  // ---------------------------------------------------------------- dimensions on the ground
  const dz = GROUND_Z + 0.03
  const dy = yardFt > 0 ? yS - 2.6 : -hy - o - 2.2
  const dx = hx + o + 2.4
  segs([[[-hx, dy, dz], [hx, dy, dz]], [[-hx, dy - 1, dz], [-hx, dy + 1, dz]], [[hx, dy - 1, dz], [hx, dy + 1, dz]], [[dx, -hy, dz], [dx, hy, dz]], [[dx - 1, -hy, dz], [dx + 1, -hy, dz]], [[dx - 1, hy, dz], [dx + 1, hy, dz]]], 'dim', { layer: LAYER_GROUND + 0.35, w: 0.12, min: 1.4, dims: true })
  if (yardFt > 0) {
    segs([[[dx, -hy, dz], [dx, yS, dz]], [[dx - 1, yS, dz], [dx + 1, yS, dz]]], 'dim', { layer: LAYER_GROUND + 0.35, w: 0.12, min: 1.4, dims: true })
    label('dims', [dx, (yS - hy) / 2, dz], 'yardDepth', yardFt)
  }
  label('dims', [0, dy, dz], 'length', L)
  label('dims', [dx, 0, dz], 'width', W)
  label('dims', [-hx * 0.55, -hy, H], 'wall', H)
  label('dims', [hx + o * 0.5, 0, R + 1], 'ridge', R)

  // ---------------------------------------------------------------- posts, roof frame
  const bays = clamp(Math.round(L / 10), 1, MAX_BAYS)
  const bayAt = (i) => -hx + (L * i) / bays
  const postHalf = 0.28
  for (let i = 0; i <= bays; i += 1) {
    const x = clamp(bayAt(i), -hx + postHalf, hx - postHalf)
    if (!ec) {
      for (const side of [-1, 1]) {
        const y = side * hy
        box(x - postHalf, y - postHalf, 0, x + postHalf, y + postHalf, H, 'post', { mount: [0, side, 0], mountAt: [x, y, H / 2] })
      }
    }
    segs([
      [[x, -hy, H], [x, 0, R - 0.15]], [[x, hy, H], [x, 0, R - 0.15]], [[x, -hy, H], [x, hy, H]],
      [[x, 0, H], [x, 0, R - 0.15]], [[x, -hy / 2, H], [x, -hy / 2, (H + R) / 2]], [[x, hy / 2, H], [x, hy / 2, (H + R) / 2]],
      [[x, 0, H], [x, -hy / 2, (H + R) / 2]], [[x, 0, H], [x, hy / 2, (H + R) / 2]],
    ], 'truss', { layer: LAYER_OVERHEAD, w: 0.13, min: 0.8 })
  }
  const purlins = []
  for (const side of [-1, 1]) for (const f of [0.02, 0.35, 0.68, 1]) purlins.push([[-hx - o, side * hy * f, R - (R - H) * f - 0.1], [hx + o, side * hy * f, R - (R - H) * f - 0.1]])
  segs(purlins, 'purlin', { layer: LAYER_OVERHEAD, w: 0.1, min: 0.6 })

  // ---------------------------------------------------------------- walls
  const dwarf = Math.min(2.5, H * 0.45)
  const netStep = clamp(L / 60, 0.55, 2)
  const openShare = s.curtainPct / 100
  for (const side of [-1, 1]) {
    const y = side * hy
    const n = [0, side, 0]
    if (ec) {
      poly([[-hx, y, 0], [hx, y, 0], [hx, y, H], [-hx, y, H]], 'panel', { structural: true, normal: n, stroke: 'edge', cutawayAlpha: 0.12 })
      const ribs = []
      const step = Math.max(3, L / 44)
      for (let x = -hx + step; x < hx - 0.5; x += step) ribs.push([[x, y, 0.1], [x, y, H]])
      segs(ribs, 'panelRib', { structural: true, normal: n, at: [0, y, H / 2], cutawayAlpha: 0.25, w: 0.08 })
      continue
    }
    for (let i = 0; i < bays; i += 1) {
      const x0 = bayAt(i)
      const x1 = bayAt(i + 1)
      const at = [(x0 + x1) / 2, y, dwarf / 2]
      poly([[x0, y, 0], [x1, y, 0], [x1, y, dwarf], [x0, y, dwarf]], 'brick', { structural: true, normal: n, cutawayAlpha: 0.72 })
      const mortar = []
      for (let r = 1; r < 5; r += 1) mortar.push([[x0, y, (dwarf * r) / 5], [x1, y, (dwarf * r) / 5]])
      for (let r = 0; r < 5; r += 1) for (let x = x0 + (r % 2 ? 0.75 : 1.5); x < x1; x += 1.5) mortar.push([[x, y, (dwarf * r) / 5], [x, y, (dwarf * (r + 1)) / 5]])
      segs(mortar, 'mortar', { structural: true, normal: n, at, cutawayAlpha: 0.5, alpha: 0.75, w: 0.04, min: 0.4 })
      poly([[x0, y - 0.3, dwarf], [x1, y - 0.3, dwarf], [x1, y + 0.3, dwarf], [x0, y + 0.3, dwarf]], 'cap', { mount: n, mountAt: at })
      const net = netLattice(x0, x1, dwarf, H - 0.15, netStep).map(([a, z0, b, z1]) => [[a, y, z0], [b, y, z1]])
      segs(net, 'net', { structural: true, normal: n, at: [at[0], y, (dwarf + H) / 2], alpha: 0.6, cutawayAlpha: 0.34, w: 0.02, min: 0.55 })
    }
    // Polythene curtain rolled on a pole under the eave; it comes down when it is cold.
    const drop = Math.max(0.35, (H - dwarf) * (1 - openShare))
    const cy = y + side * 0.36
    if (openShare < 0.99) {
      for (let i = 0; i < bays; i += 1) poly([[bayAt(i), cy, H - drop], [bayAt(i + 1), cy, H - drop], [bayAt(i + 1), cy, H], [bayAt(i), cy, H]], 'curtain', { structural: true, normal: n, alpha: 0.86, cutawayAlpha: 0.3 })
    }
    segs([[[-hx, cy, H - drop], [hx, cy, H - drop]]], 'curtainRoll', { mount: n, mountAt: [0, y, H], w: 0.42, min: 1.6 })
  }
  for (const side of [-1, 1]) {
    const x = side * hx
    const n = [side, 0, 0]
    if (ec) {
      poly([[x, -hy, 0], [x, hy, 0], [x, hy, H], [x, 0, R], [x, -hy, H]], 'panel', { structural: true, normal: n, stroke: 'edge', cutawayAlpha: 0.14 })
    } else {
      // Closed end walls, wire net in the triangle under the roof so hot air can leave.
      poly([[x, -hy, 0], [x, hy, 0], [x, hy, H], [x, -hy, H]], 'plaster', { structural: true, normal: n, stroke: 'edge', cutawayAlpha: 0.16 })
      poly([[x, -hy, 0], [x, hy, 0], [x, hy, dwarf], [x, -hy, dwarf]], 'brick', { structural: true, normal: n, cutawayAlpha: 0.4, bias: -0.01 })
      const net = []
      const st = Math.max(0.7, W / 26)
      for (let y = -hy + st; y < hy; y += st) net.push([[x, y, H], [x, y, H + (R - H) * (1 - Math.abs(y) / hy)]])
      net.push([[x, -hy * 0.5, (H + R) / 2], [x, hy * 0.5, (H + R) / 2]])
      segs(net, 'net', { structural: true, normal: n, at: [x, 0, (H + R) / 2], alpha: 0.7, cutawayAlpha: 0.4, w: 0.03, min: 0.6 })
    }
  }
  const doorH = Math.min(6.8, H - 0.6)
  for (const off of [-0.06, 0.06]) {
    const n = [off < 0 ? -1 : 1, 0, 0]
    poly([[-hx + off, -doorHalf, 0], [-hx + off, doorHalf, 0], [-hx + off, doorHalf, doorH], [-hx + off, -doorHalf, doorH]], 'door', { normal: n, cull: true, mount: [-1, 0, 0], mountAt: [-hx, 0, 3], stroke: 'edge' })
    segs([[[-hx + off * 1.4, 0, 0], [-hx + off * 1.4, 0, doorH]]], 'edge', { normal: n, cull: true, at: [-hx + off, 0, 3], mount: [-1, 0, 0], mountAt: [-hx, 0, 3], alpha: 0.6, w: 0.06 })
  }

  // ---------------------------------------------------------------- cooling pads (intake end)
  const place = fanPlacement(mode)
  const pads = ec && mode === 'extraction' ? padLayout({ lengthFt: L, widthFt: W, wallHeightFt: H, padSqFt: s.padSqFt, doorHalfFt: doorHalf }) : padLayout({})
  /** One pad bank: from corner (px, py) along (ux, uy) for len feet, standing outside a wall with normal (nx, ny). */
  const padBank = (px, py, ux, uy, len, nx, ny, id) => {
    const z0 = pads.z0
    const z1 = z0 + pads.heightFt
    const at = [px + (ux * len) / 2, py + (uy * len) / 2, (z0 + z1) / 2]
    const pt = (d, out, z) => [px + ux * d + nx * out, py + uy * d + ny * out, z]
    const mount = [nx, ny, 0]
    const flute = netLattice(0, len, z0, z1, clamp(len / 26, 0.42, 1.2)).filter((_, i) => i % 2 === 0)
    for (const face of [1, -1]) {
      const n = [nx * face, ny * face, 0]
      const out = face > 0 ? 0.5 : -0.04
      const opt = { normal: n, cull: true, mount, mountAt: at }
      poly([pt(0, out, z0), pt(len, out, z0), pt(len, out, z1), pt(0, out, z1)], s.padsOn ? 'padWet' : 'pad', opt)
      segs(flute.map(([a, za, b, zb]) => [pt(a, out, za), pt(b, out, zb)]), 'padFlute', { ...opt, at: pt(len / 2, out, at[2]), alpha: 0.8, w: 0.06, min: 0.5 })
      if (s.padsOn) items.push({ kind: 'drips', o: pt(0, out * 1.04, z0), u: [ux, uy], len, h: pads.heightFt, count: Math.round(clamp(len * 1.6, 6, 30)), seed: id, normal: n, cull: true, mount, mountAt: at, layer: LAYER_ITEMS })
      poly([pt(-0.25, out * 1.1, z0 - 0.42), pt(len + 0.25, out * 1.1, z0 - 0.42), pt(len + 0.25, out * 1.1, z0), pt(-0.25, out * 1.1, z0)], 'gutter', opt)
      poly([pt(-0.25, out * 1.1, z1), pt(len + 0.25, out * 1.1, z1), pt(len + 0.25, out * 1.1, z1 + 0.3), pt(-0.25, out * 1.1, z1 + 0.3)], 'padFrame', opt)
      segs([[pt(0, out * 1.1, z0), pt(0, out * 1.1, z1)], [pt(len, out * 1.1, z0), pt(len, out * 1.1, z1)]], 'padFrame', { ...opt, at: pt(len / 2, out, at[2]), w: 0.16, min: 1 })
    }
    poly([pt(-0.25, 0, z1 + 0.3), pt(len + 0.25, 0, z1 + 0.3), pt(len + 0.25, 0.55, z1 + 0.3), pt(-0.25, 0.55, z1 + 0.3)], 'padFrame', { normal: [0, 0, 1], cull: true, mount, mountAt: at })
  }
  if (pads.areaSqFt > 0) {
    for (const side of [1, -1]) padBank(-hx, side * (doorHalf + 0.5), 0, side, pads.endWidthFt, -1, 0, side + 2)
    if (pads.sideLengthFt > 0.8) for (const side of [1, -1]) padBank(-hx + 0.6, side * hy, 1, 0, pads.sideLengthFt, 0, side, side + 5)
    // Sump tank and the pipe that carries the water to the top of the pads.
    const ty = -(doorHalf + 1.4)
    cyl(-hx - 2.3, ty, GROUND_Z, 0.95, 1.1, 0.95, 'tank', { top: s.padsOn ? 'water' : 'tank' })
    segs([[[-hx - 2.3, ty, 1], [-hx - 0.75, ty, 1.4]], [[-hx - 0.75, ty, 1.4], [-hx - 0.75, ty, pads.z0 + pads.heightFt + 0.2]]], 'pipe', { w: 0.14, min: 1 })
    label('names', [-hx - 0.4, -(doorHalf + 0.5 + pads.endWidthFt * 0.55), pads.z0 + pads.heightFt], 'pad', Math.round(s.padSqFt), 18)
  }

  // ---------------------------------------------------------------- fans
  const speed = fanSpeed(s.heat)
  const gableFans = place !== 'ceiling'
  const fanR = 2
  const cell = fanR * 2 + 0.7
  let fans = Math.min(MAX_FANS, s.fans)
  if (gableFans && fans > 0) {
    const east = place === 'east'
    const gx = east ? hx : -hx
    const dir = east ? 1 : -1
    const free = east ? W - 1 : W - 2 * doorHalf - 2
    const perRow = Math.max(1, Math.floor(free / cell))
    const r = perRow === 1 ? Math.min(fanR, free / 2 - 0.3, (H - 1.2) / 2) : fanR
    fans = Math.min(fans, east ? perRow : Math.max(2, Math.floor((hy - doorHalf - 1) / cell) * 2))
    const zc = r + 0.8
    const turning = s.fans > 0 ? evenFans(Math.max(s.fansOn > 0 ? 1 : 0, Math.round((fans * s.fansOn) / s.fans)), fans) : 0
    for (let i = 0; i < fans; i += 1) {
      const y = east ? (i - (fans - 1) / 2) * Math.min(cell * 1.3, free / fans) : (i % 2 ? 1 : -1) * (doorHalf + 0.8 + cell * (Math.floor(i / 2) + 0.5))
      // The resting fans are the outer ones, the same on both sides of the ridge.
      const on = east ? Math.abs(2 * i - (fans - 1)) < turning : i < turning
      const h = r + 0.28
      const mount = [dir, 0, 0]
      const mountAt = [gx, y, zc]
      box(Math.min(gx, gx + dir * 1.1), y - h, zc - h, Math.max(gx, gx + dir * 1.1), y + h, zc + h, 'fanBox', { mount, mountAt })
      for (const face of [1, -1]) {
        const n = [dir * face, 0, 0]
        const x = face > 0 ? gx + dir * 1.14 : gx - dir * 0.05
        const opt = { normal: n, cull: true, mount, mountAt }
        const ring = (rr) => Array.from({ length: 22 }, (_, j) => [x, y + Math.cos((j / 22) * Math.PI * 2) * rr, zc + Math.sin((j / 22) * Math.PI * 2) * rr])
        if (face < 0) poly([[x, y - h, zc - h], [x, y + h, zc - h], [x, y + h, zc + h], [x, y - h, zc + h]], 'fanBox', opt)
        poly(ring(r), 'fanDark', { ...opt, stroke: 'edge', bias: -0.02 })
        items.push({ kind: 'rotor', c: [x, y, zc], r: r * 0.94, plane: 'yz', blades: 6, dir, speed: on ? 0.35 + speed * 1.9 : 0, seed: i, normal: n, cull: true, mount, mountAt, layer: LAYER_ITEMS, bias: -0.04 })
        const guard = []
        for (const rr of [0.5, 0.78]) for (let j = 0; j < 16; j += 1) guard.push([[x, y + Math.cos((j / 16) * Math.PI * 2) * r * rr, zc + Math.sin((j / 16) * Math.PI * 2) * r * rr], [x, y + Math.cos(((j + 1) / 16) * Math.PI * 2) * r * rr, zc + Math.sin(((j + 1) / 16) * Math.PI * 2) * r * rr]])
        if (face > 0) {
          // Shutter: closed slats when the fan is off, lifted when it runs.
          for (let j = 0; j < 7; j += 1) {
            const z = zc - h + 0.2 + ((2 * h - 0.4) * j) / 6
            guard.push([[x, y - h, z], [x, y + h, z]])
            if (!on && j < 6) poly([[x, y - h, z], [x, y + h, z], [x, y + h, z + (2 * h - 0.4) / 6], [x, y - h, z + (2 * h - 0.4) / 6]], 'fanBox', { ...opt, bias: -0.06, alpha: 0.92 })
          }
        }
        segs(guard, 'fanGuard', { ...opt, at: [x, y, zc], alpha: 0.75, w: 0.05, bias: -0.08 })
      }
    }
    label('names', [gx + dir * 1.1, east ? 0 : doorHalf + 2, zc + r + 0.3], east ? 'exhaust' : 'supplyFan', s.fans, 16)
  } else if (fans > 0) {
    const br = Math.min(2.2, W / 5)
    for (let i = 0; i < fans; i += 1) {
      const x = -hx + (L * (i + 0.5)) / fans
      const z = H - 0.7
      segs([[[x, 0, z], [x, 0, H]]], 'truss', { layer: LAYER_OVERHEAD, w: 0.1, min: 0.8 })
      items.push({ kind: 'rotor', c: [x, 0, z], r: br, plane: 'xy', blades: 3, dir: 1, speed: 0.15 + speed * 1.7, seed: i, normal: null, cull: false, mount: null, layer: LAYER_OVERHEAD + 0.02 })
      cyl(x, 0, z - 0.18, 0.32, z + 0.16, 0.36, 'fanHub', { layer: LAYER_OVERHEAD + 0.03 })
    }
    label('names', [-hx + (L * (Math.floor(fans / 2) + 0.5)) / fans, 0, H - 0.5], 'fan', s.fans, 14)
  }

  // ---------------------------------------------------------------- feeders, drinkers, brooders
  const back = birdBackHeight(s.species, s.ageDays)
  const size = birdScale(s.species, s.ageDays)
  const brooders = Math.min(MAX_BROODERS, s.brooders)
  const brooding = isBrooding(s.ageDays) && brooders > 0
  const feederSpots = []
  const drinkerSpots = []
  const rings = []
  const rowsF = W < 18 ? 1 : clamp(Math.round(W / 11), 2, 4)
  const rowsD = rowsF === 1 ? 1 : rowsF - 1
  const yF = (j) => (rowsF === 1 ? -W * 0.18 : -hy + (W * (j + 0.5)) / rowsF)
  const yD = (j) => (rowsF === 1 ? W * 0.2 : -hy + (W * (j + 1)) / rowsF)
  const x0 = -hx + 3
  const span = Math.max(1, L - 6)
  let feedersShown = 0
  let drinkersShown = 0

  if (brooders > 0) {
    const ringR = clamp(Math.min(6.5, hy - 1, L / (2 * brooders) - 0.4), 1.2, 6.5)
    for (let i = 0; i < brooders; i += 1) {
      const bx = -hx + (L * (i + 0.5)) / brooders
      const hoverR = Math.min(2, ringR * 0.42)
      const hz = brooding ? Math.max(1.7, back * 4.5) : H - 1.4
      if (brooding) {
        rings.push({ x: bx, y: 0, r: ringR })
        glow(bx, 0, 0.03, ringR * 0.98, 'heat', { flat: true, alpha: s.heat === 'high' ? 0.4 : 0.62, layer: LAYER_GROUND + 0.4, pulse: true })
        const seg = 24
        for (let j = 0; j < seg; j += 1) {
          const a = (j / seg) * Math.PI * 2
          const b = ((j + 1) / seg) * Math.PI * 2
          const p = [bx + Math.cos(a) * ringR, Math.sin(a) * ringR]
          const q = [bx + Math.cos(b) * ringR, Math.sin(b) * ringR]
          poly([[p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], 1.5], [p[0], p[1], 1.5]], 'guard', { normal: [Math.cos((a + b) / 2), Math.sin((a + b) / 2), 0], see: 0.5 })
        }
        // Chick trays and small fountains between the hover and the guard.
        const trays = clamp(Math.round(ringR * 1.5), 3, 9)
        for (let j = 0; j < trays; j += 1) {
          const a = ((j + 0.25) / trays) * Math.PI * 2
          const tx = bx + Math.cos(a) * ringR * 0.66
          const ty = Math.sin(a) * ringR * 0.66
          if (j % 3 === 2) {
            flat(tx, ty, 0.05, 0.42, 'drinker')
            flat(tx, ty, 0.07, 0.36, 'water')
            cyl(tx, ty, 0.06, 0.26, 0.72, 0.2, 'bottle', { alpha: 0.9 })
            drinkerSpots.push({ x: tx, y: ty, r: 0.38, len: 0 })
            drinkersShown += 1
          } else {
            cyl(tx, ty, 0.01, 0.6, 0.12, 0.66, 'feeder', { top: 'feed' })
            feederSpots.push({ x: tx, y: ty, r: 0.6, len: 0 })
            feedersShown += 1
          }
        }
        glow(bx, 0, hz - 0.1, hoverR * 0.8, 'heat', { alpha: 0.75, layer: LAYER_ITEMS, pulse: true })
      }
      // Hover on chains; after brooding it is pulled up under the roof.
      cyl(bx, 0, hz, hoverR, hz + hoverR * 0.42, hoverR * 0.22, 'hover', { layer: brooding ? LAYER_ITEMS : LAYER_OVERHEAD, bias: -0.3 })
      segs([[[bx, 0, hz + hoverR * 0.42], [bx, 0, H]]], 'chain', { layer: LAYER_OVERHEAD, w: 0.05, min: 0.7 })
    }
    if (brooding) {
      const mid = -hx + (L * (Math.floor(brooders / 2) + 0.5)) / brooders
      label('names', [mid, 0, Math.max(1.7, back * 4.5) + 0.6], 'brooder', s.brooders, 16)
      label('names', [mid + rings[0].r * 0.66, 0, 0.3], 'chickTray', null, 10)
    }
  }

  if (!brooding) {
    // Pan level with the birds' backs, feed at most one-third of the pan.
    const lipZ = Math.max(0.2, back)
    const shown = Math.min(MAX_FEEDER_MARKERS, s.feeders)
    const cols = Math.max(1, Math.ceil(shown / rowsF))
    const sp = span / cols
    const linear = s.feederType === 'linear'
    const small = clamp(size * (s.species === 'Quail' ? 0.75 : 1.15), 0.5, 1)
    const panR = Math.min(0.7 * small, sp * 0.36)
    for (let i = 0; i < shown; i += 1) {
      const x = x0 + sp * (Math.floor(i / rowsF) + 0.5)
      const y = yF(i % rowsF)
      if (linear) {
        const len = Math.min(TROUGH_FT, sp * 0.86)
        const d = 0.24 * Math.max(0.7, small)
        box(x - len / 2, y - d, lipZ - d * 1.3, x + len / 2, y + d, lipZ, 'feeder', { bias: 0.05 })
        poly([[x - len / 2 + 0.08, y - d + 0.06, lipZ + 0.01], [x + len / 2 - 0.08, y - d + 0.06, lipZ + 0.01], [x + len / 2 - 0.08, y + d - 0.06, lipZ + 0.01], [x - len / 2 + 0.08, y + d - 0.06, lipZ + 0.01]], 'feed')
        segs([[[x - len * 0.4, y, lipZ], [x - len * 0.4, y, H]], [[x + len * 0.4, y, lipZ], [x + len * 0.4, y, H]]], 'chain', { layer: LAYER_OVERHEAD, w: 0.03, min: 0.5, alpha: 0.7 })
        feederSpots.push({ x, y, r: d, len })
      } else {
        const depth = 0.34 * small
        cyl(x, y, lipZ - depth, panR * 0.78, lipZ, panR, 'feeder', { top: 'feederIn' })
        flat(x, y, lipZ - depth * 0.62, panR * 0.84, 'feed', { bias: -0.02 })
        // See-through hopper with the feed level inside.
        const hz = lipZ - depth * 0.4
        const top = hz + 1.25 * small
        const level = 0.25 + 0.65 * hash01(i, 51)
        cyl(x, y, hz, panR * 0.44, hz + (top - hz) * level, panR * 0.5, 'feed', { bias: -0.04 })
        cyl(x, y, hz, panR * 0.5, top, panR * 0.58, 'hopper', { alpha: 0.42, bias: -0.06 })
        segs([[[x, y, top], [x, y, H]]], 'chain', { layer: LAYER_OVERHEAD, w: 0.03, min: 0.5, alpha: 0.7 })
        feederSpots.push({ x, y, r: panR, len: 0 })
      }
    }
    feedersShown = shown
    if (shown > 0) {
      const i = Math.floor(shown / rowsF / 2) * rowsF
      label('names', [x0 + sp * (Math.floor(i / rowsF) + 0.5), yF(0), lipZ + 1], linear ? 'trough' : 'feeder', s.feeders, 18)
    }

    if (s.drinkerType === 'nipple') {
      drinkersShown = Math.min(MAX_NIPPLE_MARKERS, s.drinkers)
      const lines = drinkersShown > 0 ? rowsD : 0
      const per = lines > 0 ? Math.ceil(drinkersShown / lines) : 0
      const pz = Math.max(0.35, back * 1.42)
      let left = drinkersShown
      for (let l = 0; l < lines; l += 1) {
        const y = yD(l)
        segs([[[-hx + 2, y, pz], [hx - 2, y, pz]]], 'pipe', { w: 0.13, min: 1.4, key: 'nippleLine' })
        const ropes = []
        for (let i = 0; i <= bays; i += 1) ropes.push([[clamp(bayAt(i), -hx + 2, hx - 2), y, pz], [clamp(bayAt(i), -hx + 2, hx - 2), y, H]])
        segs(ropes, 'chain', { layer: LAYER_OVERHEAD, w: 0.03, min: 0.5, alpha: 0.7 })
        const step = (L - 5) / Math.max(1, per)
        for (let i = 0; i < per && left > 0; i += 1) {
          const x = -hx + 2.5 + step * (i + 0.5)
          cyl(x, y, pz - 0.2, 0.05, pz - 0.05, 0.08, 'nipple')
          flat(x, y, pz - 0.27, 0.15, 'drinker')
          drinkerSpots.push({ x, y, r: 0.05, len: 0 })
          left -= 1
        }
      }
      if (lines > 0) label('names', [hx * 0.35, yD(0), pz], 'nipple', s.drinkers, 14)
    } else {
      drinkersShown = Math.min(MAX_DRINKER_MARKERS, s.drinkers)
      const cd = Math.max(1, Math.ceil(drinkersShown / rowsD))
      const step = span / cd
      const br = Math.min(0.62 * clamp(size * 1.15, 0.5, 1), step * 0.32)
      for (let i = 0; i < drinkersShown; i += 1) {
        const x = x0 + step * (Math.floor(i / rowsD) + 0.5)
        const y = yD(i % rowsD)
        const z = Math.max(0.2, back * 0.96)
        cyl(x, y, z - 0.2, br * 0.86, z, br, 'drinker', { top: 'drinker' })
        flat(x, y, z + 0.01, br * 0.92, 'water', { bias: -0.02 })
        cyl(x, y, z - 0.02, br * 0.72, z + 0.72 * (br / 0.62), br * 0.16, 'drinker', { bias: -0.05 })
        segs([[[x, y, z + 0.7 * (br / 0.62)], [x, y, H]]], 'chain', { layer: LAYER_OVERHEAD, w: 0.04, min: 0.6, alpha: 0.8 })
        drinkerSpots.push({ x, y, r: br, len: 0 })
      }
      if (drinkersShown > 0) label('names', [x0 + step * (Math.floor(cd * 0.75) + 0.5), yD(0), back + 0.7], 'bell', s.drinkers, 16)
    }
  }

  // ---------------------------------------------------------------- lights: one bulb per 15 m²
  const bulbsNeeded = Math.ceil((L * W) / 161)
  const bulbRows = W > 20 ? 2 : 1
  const bulbCols = Math.max(1, Math.ceil(Math.min(MAX_LIGHTS, bulbsNeeded) / bulbRows))
  const bulbZ = Math.min(7.2, H - 0.8)
  for (let i = 0; i < bulbCols; i += 1) {
    for (let j = 0; j < bulbRows; j += 1) {
      const x = -hx + (L * (i + 0.5)) / bulbCols
      const y = bulbRows === 1 ? 0 : (j ? 1 : -1) * W * 0.25
      segs([[[x, y, bulbZ + 0.3], [x, y, H]]], 'chain', { layer: LAYER_OVERHEAD, w: 0.05, min: 0.6 })
      cyl(x, y, bulbZ + 0.12, 0.13, bulbZ + 0.36, 0.1, 'socket', { layer: LAYER_OVERHEAD + 0.05 })
      ball(x, y, bulbZ, 0.2, 'bulb', { layer: LAYER_OVERHEAD + 0.06 })
      glow(x, y, bulbZ, 1.5, 'lamp', { alpha: 0.85, layer: LAYER_OVERHEAD + 0.07, night: true, day: 0.3 })
      glow(x, y, 0.03, Math.min(W * 0.36, 9), 'lamp', { flat: true, alpha: 0.34, layer: LAYER_GROUND + 0.45, night: true, day: 0 })
    }
  }
  label('names', [-hx + (L * (Math.max(0, bulbCols - 1 - Math.floor(bulbCols / 4)) + 0.5)) / bulbCols, bulbRows === 1 ? 0 : -W * 0.25, bulbZ], 'light', bulbsNeeded, 12)

  // ---------------------------------------------------------------- water tank on a stand
  const tkx = -hx + Math.min(8, L * 0.2)
  const tky = hy + o + 3
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(tkx + a * 1.4 - 0.18, tky + b * 1.4 - 0.18, GROUND_Z, tkx + a * 1.4 + 0.18, tky + b * 1.4 + 0.18, 5.6, 'post', { layer: LAYER_BACK, tank: true })
  box(tkx - 1.8, tky - 1.8, 5.6, tkx + 1.8, tky + 1.8, 5.9, 'cap', { layer: LAYER_BACK, tank: true, bias: -2 })
  cyl(tkx, tky, 5.9, 1.6, 9, 1.6, 'tank', { layer: LAYER_BACK, tank: true, bias: -3 })
  cyl(tkx, tky, 9, 1.6, 9.5, 0.5, 'tank', { layer: LAYER_BACK, tank: true, bias: -4 })
  label('names', [tkx, tky, 9.4], 'tank', null, 12)

  // ---------------------------------------------------------------- roof
  const open = !ec
  const eaveZ = H - ((R - H) / hy) * o * 0.9
  const slot = open ? Math.min(0.9, hy * 0.12) : 0
  if (s.roof !== 'off') {
    const zAt = (y) => R - ((R - eaveZ) * y) / (hy + o)
    const n = [0, 0, hy + o]
    const stripes = clamp(Math.round(L / 1.6), 12, 56)
    for (const side of [-1, 1]) {
      const normal = normalize([0, side * (R - eaveZ), n[2]])
      const quad = (xa, xb) => [[xa, side * (hy + o), eaveZ], [xb, side * (hy + o), eaveZ], [xb, side * slot, zAt(slot)], [xa, side * slot, zAt(slot)]]
      const base = { normal, roofSide: side, roofAt: [0, side * hy * 0.6, zAt(hy * 0.6)], cutawayAlpha: 0.1 }
      poly(quad(-hx - o, hx + o), ec ? 'panelRoof' : 'tin', { ...base, bias: 500, stroke: 'edge' })
      const sw = (L + 2 * o) / stripes
      for (let i = 0; i < stripes; i += 2) poly(quad(-hx - o + sw * i, -hx - o + sw * (i + 1)), ec ? 'panelRoofAlt' : 'tinAlt', base)
    }
    if (open) {
      // Raised ridge cap: warm air slips out under it on both sides.
      const capY = slot + 1.1
      const capZ = R + 1.05
      const props = []
      for (let i = 0; i <= bays; i += 1) for (const side of [-1, 1]) props.push([[bayAt(i), side * slot, zAt(slot)], [bayAt(i), side * capY * 0.7, capZ - 0.45]])
      segs(props, 'truss', { layer: LAYER_FAR_ROOF - 0.05, w: 0.1, min: 0.8 })
      for (const side of [-1, 1]) {
        poly([[-hx - o, side * capY, capZ - 0.62], [hx + o, side * capY, capZ - 0.62], [hx + o, 0, capZ], [-hx - o, 0, capZ]], 'ridgeCap', { normal: normalize([0, side * 0.62, capY]), roofSide: side, roofAt: [0, side * 0.5, capZ], cutawayAlpha: 0.34, stroke: 'edge', bias: -400 })
      }
      label('names', [-hx * 0.35, 0, capZ], 'ridgeVent', null, 20)
    }
  }
  if (open) {
    const mx = bayAt(Math.max(0, Math.floor(bays * 0.7))) + L / bays / 2
    label('names', [Math.min(mx, hx - 2), -hy, dwarf + (H - dwarf) * 0.45], 'net', null, 0)
    label('names', [-hx + L * 0.12, -hy, dwarf * 0.6], 'halfWall', null, 0)
    label('names', [hx * 0.62, hy, H - 0.4], 'curtain', null, 14)
  } else {
    label('names', [hx * 0.4, hy, H * 0.75], 'panel', null, 10)
  }

  // King's method outlet shafts from near the floor up through the roof.
  const flow = ventilationFlowPaths(mode, { lengthFt: L, widthFt: W, wallHeightFt: H, ridgeHeightFt: R, dwarfFt: open ? dwarf : 0, padSqFt: pads.areaSqFt > 0 ? s.padSqFt : 0, doorHalfFt: doorHalf })
  for (const [kx, ky] of flow.ducts) {
    cyl(kx, ky, 0.9, 0.75, R + 2, 0.75, 'duct', { alpha: 0.9, layer: LAYER_OVERHEAD + 0.1 })
    cyl(kx, ky, R + 2.4, 1.2, R + 3, 0.1, 'duct', { layer: LAYER_OVERHEAD + 0.12 })
  }

  // ---------------------------------------------------------------- moving air
  const airSpeed = gableFans ? 4 + 9 * speed : 4 + 3.5 * speed
  flow.paths.forEach((p, i) => {
    const path = smoothPath(p)
    let intake = 0
    if (flow.intake > 0 && path.total > 0) {
      const at = Math.min(path.lens.length - 1, flow.intake * 7)
      intake = path.lens[at] / path.total
    }
    items.push({ kind: 'flow', path, speed: flow.warm[i] ? 3 : airSpeed, warm: flow.warm[i], intake, cooled: s.padsOn && intake > 0, offset: hash01(i, 81) * 9, layer: LAYER_AIR })
  })

  // ---------------------------------------------------------------- birds
  const birds = birdMarkerCount(s.flockSize)
  // By day most birds are outside; chicks under the brooder and birds at night stay in the house.
  const goOut = yardFt > 0 && s.birdsOut && !brooding && !isBrooding(s.ageDays)
  const swimming = goOut && hasPond ? Math.round(birds * 0.35) : 0
  const outside = goOut ? Math.round(birds * 0.7) - swimming : 0
  const flock = buildFlock({
    count: birds - swimming - outside,
    species: s.species,
    ageDays: s.ageDays,
    layerColor: s.layerColor,
    heat: s.heat,
    floor: { x0: -hx + 0.6, x1: hx - 0.6, y0: -hy + 0.5, y1: hy - 0.5 },
    feeders: feederSpots,
    drinkers: drinkerSpots,
    rings,
    coolEnd: pads.areaSqFt > 0,
  })
  if (outside > 0) {
    const pecks = Array.from({ length: Math.round(clamp(outside / 4, 3, 160)) }, (_, i) => ({ x: -hx + 1.5 + (L - 3) * hash01(i, 101), y: yS + 4 + Math.max(1, yardFt - 7) * hash01(i, 102), r: 0.1, len: 0 }))
    flock.birds.push(...buildFlock({
      count: outside,
      species: s.species,
      ageDays: s.ageDays,
      layerColor: s.layerColor,
      heat: s.heat,
      floor: { x0: -hx + 0.7, x1: hx - 0.7, y0: yS + 0.5, y1: -hy - 1.6 },
      feeders: pecks,
      drinkers: yardWater,
      rings: [],
      ground: GROUND_Z,
      yard: true,
      first: birds,
      drinkerHalfFt: s.channel ? 0.8 : 0.22,
    }).birds)
  }
  if (swimming > 0) {
    flock.birds.push(...buildSwimmers({ count: swimming, species: s.species, ageDays: s.ageDays, layerColor: s.layerColor, first: birds * 2, pond: { x: 0, y: pondY, rx: s.pondLengthFt / 2 - 1.5, ry: s.pondDepthFt / 2 - 1.5, z: WATER_Z } }))
  }

  return {
    items,
    flock,
    roof: s.roof,
    radius: 0.5 * Math.hypot(Math.max(L, outHalf * 2) + 16, W + 14 + outFt, R),
    targetZ: R / 3,
    targetY: -outFt / 2,
    halfLength: hx,
    meta: {
      lengthFt: L,
      widthFt: W,
      wallHeightFt: H,
      ridgeHeightFt: R,
      halfWallFt: ec ? 0 : dwarf,
      type: s.type,
      species: s.species,
      ageDays: s.ageDays,
      brooding,
      heat: s.heat,
      ventMode: mode,
      drinkerType: s.drinkerType,
      feederType: s.feederType,
      roof: s.roof,
      ridgeVent: open && s.roof !== 'off',
      birdMarkers: birds,
      birdsPerMarker: birds > 0 ? s.flockSize / birds : 0,
      feederMarkers: feedersShown,
      drinkerMarkers: drinkersShown,
      brooders,
      fans,
      fansTurning: gableFans ? items.filter((it) => it.kind === 'rotor' && it.speed > 0).length / 2 : fans,
      lights: bulbsNeeded,
      padBanks: pads.areaSqFt > 0 ? (pads.sideLengthFt > 0.8 ? 4 : 2) : 0,
      padSqFt: Math.round(pads.areaSqFt),
      padsWet: pads.areaSqFt > 0 && s.padsOn,
      flowPaths: flow.paths.length,
      outFt,
      outHalfFt: outHalf,
      yardFt,
      hasPond,
      birdsOutside: outside,
      birdsSwimming: swimming,
    },
  }
}

// ------------------------------------------------------------------------------------ frame

/** Roof slope opacity: whole on the far side, a ghost where it would hide the birds. */
function roofLook(view, it, roof) {
  const under = dot(it.normal, sub(view.eye, it.roofAt)) <= 0
  if (under) return { layer: LAYER_BACK + 0.5, alpha: it.alpha }
  if (roof === 'full') return { layer: LAYER_NEAR_ROOF, alpha: it.alpha }
  const ex = -view.f[0]
  const ey = -view.f[1]
  const flat = Math.hypot(ex, ey) || 1
  const toward = (ey / flat) * it.roofSide
  const steep = -view.f[2]
  const solid = clamp((-toward - 0.1) / 0.35, 0, 1) * clamp((0.8 - steep) / 0.14, 0, 1)
  return { layer: solid > 0.02 ? LAYER_FAR_ROOF : LAYER_NEAR_ROOF, alpha: it.alpha * (it.cutawayAlpha + (1 - it.cutawayAlpha) * solid) }
}

/**
 * Drawing order of the buildings of a farm, back to front: rank per block { x0, y0, x1, y1 }. A line
 * between two buildings decides which of them can stand in front of the other from where the eye is;
 * sorting by distance alone gets a small store beside a long shed wrong.
 */
export function blockRanks(blocks, eye) {
  const n = blocks.length
  const far = blocks.map((b) => Math.sqrt(((b.x0 + b.x1) / 2 - eye[0]) ** 2 + ((b.y0 + b.y1) / 2 - eye[1]) ** 2))
  /** Can block a hide a part of block b? */
  const hides = (a, b) => {
    let apart = false
    for (const [a0, a1, b0, b1, e] of [[a.x0, a.x1, b.x0, b.x1, eye[0]], [a.y0, a.y1, b.y0, b.y1, eye[1]]]) {
      if (a1 <= b0 + 0.3) {
        apart = true
        if (e >= b0) return false
      } else if (b1 <= a0 + 0.3) {
        apart = true
        if (e <= b1) return false
      }
    }
    return apart
  }
  const waits = blocks.map(() => 0) // buildings behind this one that are not drawn yet
  const front = blocks.map(() => [])
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (i !== j && hides(blocks[i], blocks[j])) {
        front[j].push(i)
        waits[i] += 1
      }
    }
  }
  const rank = new Array(n).fill(-1)
  for (let r = 0; r < n; r += 1) {
    let pick = -1
    for (let i = 0; i < n; i += 1) {
      if (rank[i] >= 0) continue
      if (pick < 0 || Math.min(waits[i], 1) < Math.min(waits[pick], 1) || (Math.min(waits[i], 1) === Math.min(waits[pick], 1) && far[i] > far[pick])) pick = i
    }
    rank[pick] = r
    for (const i of front[pick]) waits[i] -= 1
  }
  return rank
}

/**
 * Project, cut away and depth-sort a scene for one frame. Returns { list, view } where every list
 * entry is already in screen pixels:
 * poly | segs | cyl | ell | glow | streak | bird | label, each with layer and depth.
 */
export function buildRenderList(scene, cam, width, height, time = 0) {
  const view = makeView(cam, scene?.radius, width, height, scene?.targetZ, scene?.halfLength, scene?.targetY)
  const out = []
  const now = Math.max(0, finite(time, 0))
  const sinP = -view.f[2]
  const roof = scene?.roof ?? 'cut'
  const full = roof === 'full'
  const project = (p) => projectPoint(view, p)
  // Standing inside, the measurements on the ground outside would only be in the way.
  const close = normalizeCamera(cam).dist < 0.5
  // The tank stands north of the shed: in front of it when the camera looks from the north.
  const tankLayer = view.eye[1] > 0 ? LAYER_CUTAWAY + 0.25 : LAYER_BACK - 0.1
  // Yard and pond lie south of it: the other way round.
  const yardLayer = view.eye[1] < -(scene?.meta?.widthFt ?? 0) / 2 ? LAYER_CUTAWAY + 0.25 : LAYER_BACK - 0.1

  // A farm of many buildings: each one gets its own step inside the layer of things.
  const ranks = scene?.blocks ? blockRanks(scene.blocks, view.eye) : null

  for (const it of scene?.items || []) {
    if (close && (it.dims || it.group === 'dims')) continue
    let layer = it.tank ? tankLayer : it.yard ? yardLayer : it.layer
    if (ranks && it.block !== undefined && layer === LAYER_ITEMS) layer += ranks[it.block] * 0.001
    let alpha = it.alpha ?? 1
    let shade = 1
    const at = it.at || it.mountAt || (it.pts ? centroid(it.pts) : it.c)
    if (it.normal) {
      const facing = dot(it.normal, sub(view.eye, it.pts ? centroid(it.pts) : at)) > 0
      if (it.cull && !facing) continue
      if (it.structural) {
        layer = facing ? LAYER_CUTAWAY : LAYER_BACK
        if (facing && !full) alpha = Math.min(alpha, it.cutawayAlpha)
      }
      if (it.see && facing) alpha = it.see
      const lit = facing ? it.normal : [-it.normal[0], -it.normal[1], -it.normal[2]]
      shade = 0.72 + 0.3 * Math.max(0, dot(lit, LIGHT))
      if (!facing) shade *= 0.93
    }
    if (it.mount) layer = dot(it.mount, sub(view.eye, it.mountAt)) > 0 ? LAYER_CUTAWAY + 0.2 : LAYER_BACK + 0.2
    if (it.roofSide) {
      const look = roofLook(view, it, roof)
      layer = look.layer
      alpha = look.alpha
    }
    const bias = it.bias ?? 0

    if (it.kind === 'poly') {
      const clipped = clipNear(view, it.pts)
      if (clipped.length < 3) continue
      const proj = clipped.map(project)
      if (proj.some((q) => q === null)) continue
      out.push({
        type: 'poly',
        pts: proj.map((q) => ({ x: q.x, y: q.y })),
        fill: it.fill,
        stroke: it.stroke,
        alpha,
        shade,
        lineWidth: it.lineWidth,
        day: it.day === true,
        depth: proj.reduce((sum, q) => sum + q.depth, 0) / proj.length + bias,
        layer,
      })
    } else if (it.kind === 'segs') {
      const xy = []
      let depth = 0
      let k = 0
      for (const [a, b] of it.list) {
        const cut = clipLine(view, a, b)
        if (!cut) continue
        const p = project(cut[0])
        const q = project(cut[1])
        if (!p || !q) continue
        xy.push(p.x, p.y, q.x, q.y)
        depth += (p.depth + q.depth) / 2
        k += (p.k + q.k) / 2
      }
      const n = xy.length / 4
      if (n === 0) continue
      out.push({ type: 'segs', xy, color: it.color, width: clamp((it.w * k) / n, it.min, 14), alpha, dims: it.dims === true, depth: depth / n + bias, layer })
    } else if (it.kind === 'cyl') {
      const a = project([it.x, it.y, it.z0])
      const b = project([it.x, it.y, it.z1])
      if (!a || !b || a.depth < NEAR + it.r0 || b.depth < NEAR + it.r1) continue
      out.push({ type: 'cyl', x0: a.x, y0: a.y, rx0: it.r0 * a.k, ry0: it.r0 * a.k * Math.abs(sinP), x1: b.x, y1: b.y, rx1: it.r1 * b.k, ry1: it.r1 * b.k * Math.abs(sinP), above: sinP > 0, fill: it.fill, top: it.top, topShade: it.topShade, alpha, depth: (a.depth + b.depth) / 2 + bias, layer })
    } else if (it.kind === 'flat' || it.kind === 'ball') {
      const q = project(it.c)
      if (!q || q.depth < NEAR + it.r) continue
      const rx = it.r * q.k
      out.push({ type: 'ell', x: q.x, y: q.y, rx, ry: it.kind === 'ball' ? rx : rx * Math.abs(sinP), rot: 0, fill: it.fill, alpha, shade: 1, depth: q.depth + bias, layer })
    } else if (it.kind === 'glow') {
      const q = project(it.c)
      if (!q || q.depth < NEAR + 0.5) continue
      const beat = it.pulse ? 0.93 + 0.07 * Math.sin(now * 2.1 + it.c[0]) : 1
      const rx = it.r * q.k
      out.push({ type: 'glow', x: q.x, y: q.y, rx, ry: it.flat ? rx * Math.abs(sinP) : rx, color: it.color, alpha: alpha * beat, night: it.night, day: it.day ?? 1, depth: q.depth + bias, layer })
    } else if (it.kind === 'rotor') {
      const centre = project(it.c)
      if (!centre || centre.depth < NEAR + it.r) continue
      const angle = now * it.speed * Math.PI * 2 + it.seed * 0.7
      for (const quad of fanBlades(it, angle)) {
        const proj = quad.map(project)
        if (proj.some((q) => q === null)) continue
        out.push({ type: 'poly', pts: proj.map((q) => ({ x: q.x, y: q.y })), fill: 'fanBlade', stroke: null, alpha: it.speed > 1.4 ? 0.72 : 0.96, shade: 1, lineWidth: 0.6, depth: centre.depth + bias, layer })
      }
      if (it.speed > 1.1) {
        // Fast blades smear into a disc.
        const pts = []
        for (let j = 0; j < 20; j += 1) {
          const a = (j / 20) * Math.PI * 2
          const u = Math.cos(a) * it.r
          const v = Math.sin(a) * it.r
          pts.push(project(it.plane === 'yz' ? [it.c[0], it.c[1] + u, it.c[2] + v] : [it.c[0] + u, it.c[1] + v, it.c[2]]))
        }
        if (pts.every(Boolean)) out.push({ type: 'poly', pts: pts.map((q) => ({ x: q.x, y: q.y })), fill: 'fanBlade', stroke: null, alpha: clamp((it.speed - 1) * 0.28, 0, 0.36), shade: 1, lineWidth: 0.6, depth: centre.depth + bias, layer })
      }
    } else if (it.kind === 'drips') {
      const xy = []
      let depth = 0
      let k = 0
      for (let j = 0; j < it.count; j += 1) {
        const d = (it.len * (j + 0.5)) / it.count
        for (const lag of [0, 0.5]) {
          const fall = (now * 0.62 * (0.8 + 0.4 * hash01(j, it.seed)) + hash01(j, it.seed + 3) + lag) % 1
          const z1 = it.o[2] + it.h * (1 - fall)
          const z0 = Math.max(it.o[2], z1 - 1.1)
          const p = project([it.o[0] + it.u[0] * d, it.o[1] + it.u[1] * d, z1])
          const q = project([it.o[0] + it.u[0] * d, it.o[1] + it.u[1] * d, z0])
          if (!p || !q) continue
          xy.push(p.x, p.y, q.x, q.y)
          depth += p.depth
          k += p.k
        }
      }
      const n = xy.length / 4
      if (n > 0) out.push({ type: 'segs', xy, color: 'waterDrop', width: clamp((0.07 * k) / n, 0.8, 4), alpha: 0.6, dims: false, depth: depth / n - 0.05, layer })
    } else if (it.kind === 'flow') {
      for (const st of flowStreaks(it.path, now + it.offset, it.speed)) {
        const proj = st.pts.map(project)
        if (proj.some((q) => q === null || q.depth < 2)) continue
        // Hot outside air, cool right after a wet pad, a little warmer again at the fans.
        const heat = it.warm ? 1 : it.cooled ? (st.u <= it.intake ? 1 : 0.32 * ((st.u - it.intake) / Math.max(0.01, 1 - it.intake)) ** 2) : 0.3
        const mid = proj[2]
        out.push({ type: 'streak', pts: proj.map((q) => ({ x: q.x, y: q.y })), heat, alpha: 0.85 * st.fade, width: clamp(0.22 * mid.k, 1.4, 5), depth: mid.depth, layer })
      }
    } else if (it.kind === 'label') {
      const q = project(it.p)
      if (!q || q.depth < 3) continue
      out.push({ type: 'label', group: it.group, x: q.x, y: q.y, key: it.key, value: it.value, lift: it.lift, depth: q.depth, layer: LAYER_LABELS })
    }
  }

  const flock = scene?.flock
  if (flock) {
    for (const bird of flock.birds) {
      const b = projectBird(view, flock, bird, now)
      if (!b) continue
      if (b.shadow && !bird.swims) out.push({ type: 'ell', ...b.shadow, fill: 'shadow', alpha: 0.24, shade: 1, depth: b.depth, layer: LAYER_GROUND + 0.6 })
      else if (b.shadow) out.push({ type: 'ell', ...b.shadow, rx: b.shadow.rx * 1.55, ry: b.shadow.ry * 1.55, fill: 'ripple', alpha: 0.35, shade: 1, depth: b.depth, layer: LAYER_GROUND + 0.55 })
      out.push({ type: 'bird', x: b.x, y: b.y, px: b.px, key: b.key, parts: b.parts, legs: b.legs, depth: b.depth, layer: bird.yard ? yardLayer : LAYER_ITEMS })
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

/** Which names come first when there is room for only a few. */
const NAME_ORDER = Object.freeze(['pond', 'yard', 'channel', 'yardNet', 'popHole', 'pad', 'exhaust', 'supplyFan', 'brooder', 'feeder', 'trough', 'bell', 'nipple', 'fan', 'net', 'halfWall', 'ridgeVent', 'light', 'chickTray', 'curtain', 'footbath', 'tank', 'panel'])

/** Names worth showing on a canvas of this size, most useful first (about one per 21,000 px²; fewer next to `sizes` measurements). */
export function pickNames(labels, width, height, sizes = 0) {
  const room = Math.max(4 - Math.min(2, sizes), Math.round((width * height) / 21000) - Math.ceil(sizes / 2))
  const rank = (l) => {
    const i = NAME_ORDER.indexOf(l.key)
    return i < 0 ? NAME_ORDER.length : i
  }
  return labels.filter((l) => l.x >= 4 && l.x <= width - 4 && l.y >= 4 && l.y <= height - 4).sort((a, b) => rank(a) - rank(b)).slice(0, room)
}

/**
 * Equipment names with a pointer line: each box sits above its anchor, a little higher when the spot
 * is taken, and is left out (null) when there is no free place or its anchor is off screen.
 */
export function placeCallouts(boxes, width, height, taken = []) {
  const placed = taken.map((o) => ({ ...o }))
  const hit = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w + 6 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 4
  return boxes.map((b) => {
    if (b.x < 4 || b.x > width - 4 || b.y < 4 || b.y > height - 4) return null
    for (const up of [0, 16, 32, 48]) {
      for (const side of [0, -0.45, 0.45]) {
        const c = { x: clamp(b.x + side * b.w, b.w / 2 + 3, Math.max(b.w / 2 + 3, width - b.w / 2 - 3)), y: b.y - b.h / 2 - 10 - (b.lift || 0) - up, w: b.w, h: b.h }
        if (c.y < b.h / 2 + 2 || placed.some((p) => hit(c, p))) continue
        placed.push(c)
        return { x: c.x, y: c.y }
      }
    }
    return null
  })
}

// ------------------------------------------------------------------------------------ palette

/** Day and night (the lamps glow at night). Colours follow the real materials. */
export const SHED_PALETTE = Object.freeze({
  day: Object.freeze({
    skyTop: '#bfdcec', skyBottom: '#f3f6ea', grass: '#a7c07f', grassDark: '#86a463', soil: '#9b7d5a', path: '#d8c9a8', plinth: '#cdc8bd',
    litter: '#dcc08c', litterDark: '#bd9d64', litterLight: '#f0dcb2', shadow: '#2b2416', edge: '#55625a', dim: '#1e7e53',
    post: '#c4beb2', truss: '#6d767a', purlin: '#8b9498', brick: '#b7603f', mortar: '#e0bfa6', cap: '#dcd5c6', plaster: '#ddd3c0',
    net: '#4b5a52', curtain: '#3d86b8', curtainRoll: '#2c6a96', panel: '#e6ebec', panelRib: '#c2cccf', panelRoof: '#dbe3e5', panelRoofAlt: '#c6d1d4',
    door: '#7a5534', tin: '#b7c4ca', tinAlt: '#98a9b1', ridgeCap: '#8a9ca5', pad: '#b48a56', padWet: '#8a6238', padFlute: '#5f4226', padFrame: '#aeb9be',
    gutter: '#5b87a8', water: '#8fd2f2', waterDrop: '#d6f3ff', tank: '#2f3438', pipe: '#3b78c4', nipple: '#c7d0d6', fanBox: '#dfe5e8', fanDark: '#3a444b',
    fanBlade: '#aeb9c0', fanHub: '#59656d', fanGuard: '#f4f7f8', feeder: '#d63a2f', feederIn: '#a92a22', feed: '#c89a4e', hopper: '#fbf6ea',
    drinker: '#d8402f', bottle: '#dcecf2', hover: '#c3cace', guard: '#c79c5f', chain: '#5f666b', heat: '#ff8a2e', lamp: '#ffd978', bulb: '#fff6d6', socket: '#eef1f2',
    duct: '#8b979f', footbath: '#6fbfe3', airCool: '#1c9ad6', airWarm: '#ef7d33', label: '#14532d', labelBg: '#ffffff', compass: '#1e7e53', compassN: '#c2410c',
    yardStraw: '#d9c48c', yardEarth: '#c3a67c', bank: '#8f8455', pond: '#6fb3bf', pondDeep: '#3f8d9f', ripple: '#d8f0f0', popHole: '#3a2f26', ramp: '#a5794c', fencePost: '#8a7458',
    leaf: '#5f9a4c', leafDark: '#437a3a', leafLight: '#86b862', trunk: '#7a5a3c',
    ambient: 1,
  }),
  night: Object.freeze({
    skyTop: '#0b1420', skyBottom: '#1a2a30', grass: '#2b3f2c', grassDark: '#223423', soil: '#3b3126', path: '#5b5342', plinth: '#6f6b62',
    litter: '#a98c5c', litterDark: '#876c42', litterLight: '#c8ab78', shadow: '#0a0805', edge: '#8fa39a', dim: '#6ee7b7',
    post: '#8f8a80', truss: '#8c979c', purlin: '#707b80', brick: '#84452e', mortar: '#a8836c', cap: '#948e82', plaster: '#8f8776',
    net: '#9db0a6', curtain: '#2d6386', curtainRoll: '#3a7ba5', panel: '#8f999d', panelRib: '#758085', panelRoof: '#5f6c72', panelRoofAlt: '#525e64',
    door: '#5a3f28', tin: '#5b6a72', tinAlt: '#4a5860', ridgeCap: '#6b7c85', pad: '#8a6840', padWet: '#6b4b2b', padFlute: '#3f2c1a', padFrame: '#7f8b91',
    gutter: '#47708e', water: '#6bb7da', waterDrop: '#c4ecff', tank: '#15191c', pipe: '#6aa2e8', nipple: '#a9b4ba', fanBox: '#9aa5aa', fanDark: '#1b2227',
    fanBlade: '#8b979e', fanHub: '#434d54', fanGuard: '#c7d0d4', feeder: '#c5362c', feederIn: '#87211b', feed: '#b58841', hopper: '#efe6d2',
    drinker: '#c83a2b', bottle: '#a9c3cd', hover: '#9aa4a9', guard: '#9c7947', chain: '#98a1a6', heat: '#ff8a2e', lamp: '#ffd27a', bulb: '#fffbe8', socket: '#c9d0d3',
    duct: '#6c7880', footbath: '#3f8fb4', airCool: '#5cc8ff', airWarm: '#ff9a55', label: '#d1fae5', labelBg: '#10201a', compass: '#6ee7b7', compassN: '#fb923c',
    yardStraw: '#7d6f4c', yardEarth: '#6b5a42', bank: '#4b4731', pond: '#2f5d6b', pondDeep: '#1f4452', ripple: '#8fc3cc', popHole: '#15110d', ramp: '#6d5134', fencePost: '#6f5f4a',
    leaf: '#35592f', leafDark: '#264524', leafLight: '#4a7040', trunk: '#4a3726',
    ambient: 0.84,
  }),
})

/** "#rrggbb" × shade (0..1.3) at alpha → "rgba(...)" for the canvas. */
export function shadeColor(hex, shade = 1, alpha = 1) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))
  const v = m ? Number.parseInt(m[1], 16) : 0
  const k = clamp(finite(shade, 1), 0, 1.3)
  const r = clamp(Math.round(((v >> 16) & 255) * k), 0, 255)
  const g = clamp(Math.round(((v >> 8) & 255) * k), 0, 255)
  const b = clamp(Math.round((v & 255) * k), 0, 255)
  return `rgba(${r}, ${g}, ${b}, ${clamp(finite(alpha, 1), 0, 1)})`
}

/** Mix two "#rrggbb" colours. */
export function mixColor(a, b, k) {
  const x = Number.parseInt(String(a).slice(1), 16) || 0
  const y = Number.parseInt(String(b).slice(1), 16) || 0
  const t = clamp(finite(k, 0), 0, 1)
  const ch = (s) => Math.round(((x >> s) & 255) + (((y >> s) & 255) - ((x >> s) & 255)) * t)
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`
}

/** Dimension text: whole feet stay whole, others get one decimal. */
export function formatFeet(value) {
  const n = finite(value, 0)
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}
