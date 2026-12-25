// Farm Planner 360° shed engine (src/lib/shed3dScene.js); mirrored by Flutter test/shed3d_scene_test.dart.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  LAYER_BACK,
  LAYER_CUTAWAY,
  LAYER_FAR_ROOF,
  MAX_BIRD_MARKERS,
  PITCH_MAX,
  PITCH_MIN,
  SHED_PALETTE,
  VIEW_PRESETS,
  ZOOM_MAX,
  birdMarkerCount,
  buildRenderList,
  buildShedScene,
  clampPitch,
  clipNear,
  compassNorthAngle,
  depthSort,
  easeCamera,
  fenceCamera,
  flowStreaks,
  frameCamera,
  glideCamera,
  insideCamera,
  makeView,
  mixColor,
  netLattice,
  normalizeYaw,
  orbitCamera,
  pickNames,
  pivotOf,
  placeCallouts,
  projectPoint,
  sameCamera,
  shadeColor,
  smoothPath,
  turnCamera,
  zoomAt,
  zoomRange,
} from '../src/lib/shed3dScene.js'
import { calculateShedDesign } from '../src/lib/farmBlueprintData.js'

function sceneFor(flock, mode = 'auto', extra = {}) {
  const farmType = extra.species || 'Broiler'
  const d = calculateShedDesign({ flockSize: flock, farmType, shedMode: mode })
  return buildShedScene({
    ...d,
    species: farmType,
    feeders: d.feedersCount,
    drinkers: d.drinkersCount,
    brooders: d.brooderGuardsCount,
    fans: d.activeType === 'ec' ? d.exhaustFansCount : d.roofFansCount,
    padSqFt: d.coolingPadSqFt,
    type: d.activeType,
    ...extra,
  })
}

function allFinite(list) {
  const deep = (v) => (typeof v === 'number' ? Number.isFinite(v) : Array.isArray(v) ? v.every(deep) : v && typeof v === 'object' ? Object.values(v).every(deep) : true)
  // A label may carry a null value; everything numeric must be a real number.
  return list.every((it) => deep(it))
}

test('yaw wraps continuously at 360 and pitch clamps to bird’s-eye / side limits', () => {
  assert.equal(normalizeYaw(360), 0)
  assert.equal(normalizeYaw(370), 10)
  assert.equal(normalizeYaw(-30), 330)
  assert.equal(normalizeYaw(720 + 45), 45)
  assert.equal(normalizeYaw(Number.NaN), 0)
  assert.equal(clampPitch(120), PITCH_MAX)
  assert.equal(clampPitch(-10), PITCH_MIN)
  assert.equal(clampPitch(45), 45)
  let cam = VIEW_PRESETS.reset
  for (let i = 0; i < 40; i += 1) cam = orbitCamera(cam, 100, 0) // drag right many times
  assert.ok(cam.yaw >= 0 && cam.yaw < 360)
  assert.equal(orbitCamera(VIEW_PRESETS.reset, 0, 10000).pitch, PITCH_MAX)
})

test('projection: the target lands at the centre; the compass needle follows yaw', () => {
  const view = makeView(VIEW_PRESETS.reset, 50, 400, 300, 0)
  const c = projectPoint(view, [0, 0, 0])
  assert.ok(Math.abs(c.x - 200) < 1e-6 && Math.abs(c.y - 153) < 1e-6)
  const top = makeView({ ...VIEW_PRESETS.top, yaw: 0 }, 50, 400, 300)
  assert.ok(Math.abs(compassNorthAngle(top) + Math.PI / 2) < 0.02) // north points up
  const east = makeView({ yaw: 90, pitch: 30, zoom: 1 }, 50, 400, 300)
  assert.ok(Math.abs(compassNorthAngle(east)) < 0.02) // looking west, north is to the right
  const behind = makeView(VIEW_PRESETS.reset, 50, 400, 300)
  assert.equal(projectPoint(behind, behind.eye), null)
})

test('depth sort: layers first, then far → near, stable for ties', () => {
  const sorted = depthSort([
    { id: 'near', layer: 2, depth: 5 },
    { id: 'label', layer: 4, depth: 99 },
    { id: 'far', layer: 2, depth: 50 },
    { id: 'floor', layer: 0, depth: 1 },
    { id: 'tieA', layer: 2, depth: 20 },
    { id: 'tieB', layer: 2, depth: 20 },
  ])
  assert.deepEqual(sorted.map((s) => s.id), ['floor', 'far', 'tieA', 'tieB', 'near', 'label'])
})

test('bird markers are capped so 100k birds never freezes the view', () => {
  assert.equal(birdMarkerCount(0), 0)
  assert.equal(birdMarkerCount(1), 1)
  assert.equal(birdMarkerCount(100000), MAX_BIRD_MARKERS)
  assert.equal(birdMarkerCount(Number.NaN), 0)
  const big = sceneFor(100000)
  assert.equal(big.meta.birdMarkers, MAX_BIRD_MARKERS)
  assert.equal(big.meta.birdsPerMarker, 100000 / MAX_BIRD_MARKERS)
  // Every small flock is drawn bird by bird; bigger flocks always look fuller.
  assert.equal(birdMarkerCount(300), 300)
  assert.ok(birdMarkerCount(500) < birdMarkerCount(2000) && birdMarkerCount(2000) < birdMarkerCount(5000))
  assert.ok(big.items.length < 1300)
})

test('scenes for 0 / 1 / 85 / 100k birds and garbage input contain no NaN', () => {
  const cams = [VIEW_PRESETS.reset, VIEW_PRESETS.top, VIEW_PRESETS.front, VIEW_PRESETS.iso, { yaw: 271, pitch: 12, zoom: 3.5, panX: 0.4, panY: -0.6 }, 'inside']
  const scenes = [
    buildShedScene({ flockSize: 0 }),
    sceneFor(1),
    sceneFor(85),
    sceneFor(100000),
    sceneFor(3000, 'ec'),
    sceneFor(3000, 'ec', { heat: 'high', padsOn: true, drinkerType: 'nipple', feederType: 'linear' }),
    sceneFor(900, 'open', { species: 'Quail', ageDays: 5, heat: 'cold', curtainPct: 15 }),
    buildShedScene({ lengthFt: Number.NaN, widthFt: 0, wallHeightFt: -4, ridgeHeightFt: Infinity, flockSize: -20, feeders: 1e12, fans: 'x', species: 'Dodo', ageDays: 'x', padSqFt: Infinity }),
    buildShedScene(undefined),
  ]
  for (const scene of scenes) {
    assert.ok(Number.isFinite(scene.radius) && scene.radius > 0)
    for (const cam of cams) {
      for (const [w, h] of [[360, 300], [1, 1], [0, 0]]) {
        const { list } = buildRenderList(scene, cam === 'inside' ? insideCamera(scene) : cam, w, h, 7.3)
        assert.ok(list.length > 0)
        assert.ok(allFinite(list), `NaN in scene ${scene.meta.birdMarkers} birds, ${JSON.stringify(cam)}, ${w}×${h}`)
      }
    }
  }
  assert.equal(buildShedScene({ flockSize: 0 }).meta.birdsPerMarker, 0)
})

test('cut-away: walls facing the camera fade, the far walls stay solid', () => {
  const scene = sceneFor(1000)
  const { list } = buildRenderList(scene, VIEW_PRESETS.front, 400, 300)
  assert.ok(list.some((it) => it.layer === LAYER_CUTAWAY && it.alpha < 0.5))
  assert.ok(list.some((it) => it.layer === LAYER_BACK && it.alpha >= 0.5))
  const slopes = (cam, sc = scene) => buildRenderList(sc, cam, 400, 300).list.filter((it) => it.type === 'poly' && it.fill === 'tin')
  // From above both slopes are see-through; from the south the far (north) slope is whole.
  assert.ok(slopes(VIEW_PRESETS.top).length === 2 && slopes(VIEW_PRESETS.top).every((q) => q.alpha < 0.3))
  const low = slopes(VIEW_PRESETS.reset)
  assert.ok(low.some((q) => q.alpha > 0.8 && q.layer === LAYER_FAR_ROOF) && low.some((q) => q.alpha < 0.3))
  assert.ok(slopes(VIEW_PRESETS.reset, sceneFor(1000, 'open', { roof: 'full' })).every((q) => q.alpha === 1))
  assert.equal(slopes(VIEW_PRESETS.reset, sceneFor(1000, 'open', { roof: 'off' })).length, 0)
})

test('standing inside: walls are cut at the eye, nothing explodes, the floor stays', () => {
  const scene = sceneFor(5000)
  const view = makeView(insideCamera(scene), scene.radius, 800, 500, scene.targetZ, scene.halfLength)
  assert.ok(view.eye[0] > -scene.halfLength && view.eye[0] < 0 && Math.abs(view.eye[1]) < scene.meta.widthFt / 2)
  assert.ok(view.eye[2] > 3 && view.eye[2] < scene.meta.wallHeightFt)
  const { list } = buildRenderList(scene, insideCamera(scene), 800, 500, 3)
  assert.ok(list.some((it) => it.fill === 'litter'))
  assert.ok(list.filter((it) => it.type === 'bird').length > 100)
  assert.ok(!list.some((it) => it.group === 'dims'))
  assert.equal(clipNear(view, [[-900, 0, 0], [-901, 0, 0], [-900, 1, 0]]).length, 0)
})

test('preset views fill the canvas on a phone, in full screen and on a desktop', () => {
  for (const scene of [sceneFor(300), sceneFor(1000), sceneFor(5000, 'ec'), sceneFor(2000, 'open', { species: 'Quail' })]) {
    const m = scene.meta
    for (const [w, h] of [[336, 336], [360, 760], [800, 380], [1280, 620]]) {
      for (const name of ['reset', 'top', 'front', 'iso']) {
        const cam = frameCamera(scene, name, w, h)
        const view = makeView(cam, scene.radius, w, h, scene.targetZ, scene.halfLength)
        const pts = [-1, 1].flatMap((sx) => [[(sx * m.lengthFt) / 2, 0, m.ridgeHeightFt], ...[-1, 1].flatMap((sy) => [[(sx * m.lengthFt) / 2, sy * (m.widthFt / 2 + (m.type === 'ec' ? 2.5 : 4)), m.wallHeightFt], [(sx * m.lengthFt) / 2, (sy * m.widthFt) / 2, 0]])]).map((p) => projectPoint(view, p))
        assert.ok(pts.every((p) => p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h), `${name} ${w}×${h}`)
        const span = (k) => Math.max(...pts.map((p) => p[k])) - Math.min(...pts.map((p) => p[k]))
        assert.ok(cam.zoom === ZOOM_MAX || span('x') > w * 0.8 || span('y') > h * 0.62, `${name} ${w}×${h} is too small`)
      }
    }
  }
  assert.deepEqual(frameCamera(null, 'top', 300, 300), { ...VIEW_PRESETS.top })
  assert.deepEqual(frameCamera(sceneFor(1000), 'reset', 0, 0), { ...VIEW_PRESETS.reset })
})

const SHEDS = () => [sceneFor(100), sceneFor(1000), sceneFor(9000), sceneFor(5000, 'ec')]
const CANVASES = [[336, 336], [360, 760], [760, 470], [1280, 620]]
const viewOf = (s, c, w, h) => makeView(c, s.radius, w, h, s.targetZ, s.halfLength)
/** Distance from the middle of the canvas to the shed (walls and roof, a convex body), in canvas sizes: the best separating line. */
function away(scene, cam, w, h) {
  const view = viewOf(scene, cam, w, h)
  const { lengthFt: L, widthFt: W, wallHeightFt, ridgeHeightFt } = scene.meta
  const pts = [-L / 2, L / 2].flatMap((x) => [[x, 0, ridgeHeightFt], ...[-W / 2, W / 2].flatMap((y) => [[x, y, 0], [x, y, wallHeightFt]])])
    .map((p) => projectPoint(view, p)).map((q) => [q.x / w - 0.5, q.y / h - 0.5])
  let best = 0
  for (let a = 0; a < 720; a += 1) {
    const [c, s] = [Math.cos((a * Math.PI) / 360), Math.sin((a * Math.PI) / 360)]
    best = Math.max(best, Math.min(...pts.map((p) => p[0] * c + p[1] * s)))
  }
  return best
}

/** Every corner of the shed is on the canvas. */
function inSight(scene, cam, w, h) {
  const view = viewOf(scene, cam, w, h)
  const { lengthFt, widthFt } = scene.meta
  return [-0.5, 0.5].every((x) => [-0.5, 0.5].every((y) => {
    const q = projectPoint(view, [x * lengthFt, y * widthFt, 0])
    return q.x >= -0.01 && q.x <= w + 0.01 && q.y >= -0.01 && q.y <= h + 0.01
  }))
}

test('zoom: the spot under the fingers stays under them, in every shed and on every canvas', () => {
  for (const scene of SHEDS()) for (const [w, h] of CANVASES) {
    const first = frameCamera(scene, 'reset', w, h)
    let cam = zoomAt(scene, first, 2, { x: w / 2, y: h / 2 }, { x: w / 2, y: h / 2 }, w, h)
    const spot = [scene.meta.lengthFt * 0.3, 2, scene.targetZ]
    for (let i = 0; i < 6; i += 1) {
      const from = projectPoint(viewOf(scene, cam, w, h), spot)
      const to = { x: w * (0.4 + i * 0.03), y: h * 0.5 }
      cam = zoomAt(scene, cam, 1.5, from, to, w, h)
      const q = projectPoint(viewOf(scene, cam, w, h), spot)
      assert.ok(Math.hypot(q.x - to.x, q.y - to.y) < 0.01)
    }
    const [lo, hi] = zoomRange(scene, cam, w, h)
    assert.ok(lo < hi)
    assert.ok(Math.abs(zoomAt(scene, cam, 1e6, { x: 0, y: 0 }, { x: 0, y: 0 }, w, h).zoom - hi) < 1e-9)
    assert.ok(Math.abs(zoomAt(scene, cam, 1e-6, { x: 0, y: 0 }, { x: 0, y: 0 }, w, h).zoom - lo) < 1e-9)
    // Close enough to look at one bird, in a 20 ft shed as well as in a 290 ft one.
    const near = zoomAt(scene, cam, 1e6, { x: w / 2, y: h / 2 }, { x: w / 2, y: h / 2 }, w, h)
    assert.ok(projectPoint(viewOf(scene, near, w, h), [0, 0, 0]).k > 55)
    assert.deepEqual(zoomAt(scene, cam, NaN, { x: 1, y: 1 }, { x: 1, y: 1 }, w, h).zoom, cam.zoom)
    assert.deepEqual(zoomAt(scene, cam, 2, { x: NaN, y: 1 }, { x: 1, y: 1 }, w, h), cam)
  }
})

test('the shed can be moved about but never lost, also after a random run of gestures', () => {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const scene of SHEDS()) for (const [w, h] of CANVASES) {
    let cam = frameCamera(scene, 'reset', w, h)
    for (const [dx, dy] of [[1e5, 0], [0, 1e5], [-1e5, -1e5]]) assert.ok(inSight(scene, zoomAt(scene, cam, 1, { x: 0, y: 0 }, { x: dx, y: dy }, w, h), w, h))
    for (let i = 0; i < 80; i += 1) {
      const from = { x: rnd() * w, y: rnd() * h }
      if (rnd() < 0.5) cam = zoomAt(scene, cam, 0.4 + rnd() * 2, from, { x: rnd() * w, y: rnd() * h }, w, h)
      else cam = turnCamera(scene, cam, orbitCamera(cam, (rnd() - 0.5) * 400, (rnd() - 0.5) * 300), pivotOf(scene, cam, w, h), false, w, h)
      assert.ok(Object.values(cam).every(Number.isFinite))
      assert.ok(inSight(scene, cam, w, h) || away(scene, cam, w, h) < 0.181, `step ${i} on ${w}×${h}: ${away(scene, cam, w, h)}`)
    }
    // Zoomed out it is whole, wherever the fingers push it.
    const out = zoomAt(scene, zoomAt(scene, cam, 1e-6, { x: 0, y: 0 }, { x: 0, y: 0 }, w, h), 1, { x: 0, y: 0 }, { x: -1e4, y: -1e4 }, w, h)
    assert.ok(inSight(scene, out, w, h))
  }
  assert.deepEqual(fenceCamera(null, VIEW_PRESETS.reset, 300, 300), { ...VIEW_PRESETS.reset })
})

test('turning goes round what is in the middle; a whole shed stays whole', () => {
  for (const scene of SHEDS()) for (const [w, h] of CANVASES) {
    const end = [scene.meta.lengthFt * 0.45, 0, scene.targetZ]
    let cam = frameCamera(scene, 'reset', w, h)
    cam = zoomAt(scene, cam, 3, projectPoint(viewOf(scene, cam, w, h), end), { x: w / 2, y: h / 2 }, w, h)
    const pivot = pivotOf(scene, cam, w, h)
    assert.ok(Math.hypot(pivot[0] - end[0], pivot[1] - end[1]) < 0.01)
    let drawn = cam
    for (let i = 0; i < 40; i += 1) {
      cam = turnCamera(scene, cam, orbitCamera(cam, 25, i < 20 ? 3 : -3), pivot, false, w, h)
      drawn = glideCamera(scene, drawn, cam, 0.016, 20, pivot, w, h)
      for (const c of [cam, drawn]) {
        const q = projectPoint(viewOf(scene, c, w, h), pivot)
        assert.ok(Math.hypot(q.x - w / 2, q.y - h / 2) < 1, 'the end of the shed stays in the middle')
      }
    }
    let whole = frameCamera(scene, 'reset', w, h)
    const { lengthFt, widthFt } = scene.meta
    for (let i = 0; i < 36; i += 1) {
      whole = turnCamera(scene, whole, orbitCamera(whole, 29, 0), null, true, w, h)
      const view = viewOf(scene, whole, w, h)
      for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) {
        const q = projectPoint(view, [sx * lengthFt, sy * widthFt, 0])
        assert.ok(q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h)
      }
    }
  }
})

test('camera glide: takes the short way round and settles exactly on the target', () => {
  let cam = { ...VIEW_PRESETS.reset, yaw: 350 }
  const to = { ...VIEW_PRESETS.reset, yaw: 20, zoom: 2 }
  const next = easeCamera(cam, to, 0.016)
  assert.ok(next.yaw > 350 || next.yaw < 20)
  for (let i = 0; i < 400; i += 1) cam = easeCamera(cam, to, 0.016)
  assert.ok(sameCamera(cam, easeCamera(cam, to, 0.016)))
  assert.equal(cam.yaw, 20)
  assert.equal(cam.zoom, 2)
})

test('open shed: half wall, wire net, ridge vent; the EC shed has none of them', () => {
  const kinds = (s) => new Set(s.items.map((it) => it.fill || it.color))
  const open = kinds(sceneFor(1000, 'open'))
  const ec = kinds(sceneFor(5000, 'ec'))
  for (const part of ['brick', 'net', 'curtainRoll', 'ridgeCap', 'truss', 'tin']) {
    assert.ok(open.has(part), part)
    if (part !== 'truss') assert.ok(!ec.has(part), part)
  }
  const half = sceneFor(1000, 'open').meta.halfWallFt
  assert.ok(half >= 2 && half <= 3)
  // Cold weather lets the curtain down.
  assert.ok(!sceneFor(1000, 'open').items.some((it) => it.fill === 'curtain'))
  assert.ok(sceneFor(1000, 'open', { curtainPct: 15 }).items.some((it) => it.fill === 'curtain'))
})

test('cooling pads stand on the intake end and the fans on the opposite end wall', () => {
  const scene = sceneFor(5000, 'ec', { padsOn: true, heat: 'high' })
  const L = scene.meta.lengthFt
  const pads = scene.items.filter((it) => it.fill === 'padWet')
  assert.ok(pads.length > 0)
  for (const p of pads) for (const [x] of p.pts) assert.ok(x < -L / 2 + L * 0.36, 'pad must stay at the west end')
  assert.ok(pads.some((p) => p.pts.every(([x]) => x <= -L / 2 + 0.05)), 'pads on the end wall itself')
  const rotors = scene.items.filter((it) => it.kind === 'rotor')
  assert.ok(rotors.length > 0 && rotors.every((it) => it.c[0] >= L / 2 - 0.1))
  // The air runs in at the pads and out at the fans.
  for (const f of scene.items.filter((it) => it.kind === 'flow')) {
    assert.ok(f.path.pts.at(-1)[0] > L / 2)
    assert.ok(f.intake > 0 && f.cooled)
  }
  // Pads work only with exhaust fans, never in an open shed or another mode.
  for (const other of [sceneFor(5000, 'open', { padsOn: true }), sceneFor(5000, 'ec', { padsOn: true, ventMode: 'plenum' })]) {
    assert.equal(other.meta.padBanks, 0)
    assert.ok(!other.items.some((it) => it.fill === 'padWet' || it.fill === 'pad'))
  }
})

test('heat drives the shed: water on the pads and faster fans', () => {
  const calm = sceneFor(5000, 'ec', { heat: 'ok', fansOn: 2 })
  const hot = sceneFor(5000, 'ec', { heat: 'high', fansOn: 4, padsOn: true })
  const speed = (s) => Math.max(...s.items.filter((it) => it.kind === 'rotor').map((it) => it.speed))
  assert.ok(speed(hot) > speed(calm) * 1.5)
  assert.ok(hot.items.some((it) => it.kind === 'drips') && !calm.items.some((it) => it.kind === 'drips'))
  assert.equal(calm.meta.fansTurning, 2)
  assert.equal(hot.meta.fansTurning, 4)
  // Whatever the weather, the turning fans mirror each other across the ridge.
  for (const fansOn of [1, 2, 3, 4]) {
    const ys = sceneFor(5000, 'ec', { heat: 'ok', fansOn }).items.filter((it) => it.kind === 'rotor' && it.speed > 0).map((it) => it.c[1])
    assert.ok(ys.length > 0 && Math.abs(ys.reduce((a, b) => a + b, 0)) < 1e-6, `lopsided with ${fansOn}`)
  }
  assert.equal(hot.meta.padsWet, true)
})

test('brooding: guard rings, a low glowing hover and chick trays; later the hover hangs high', () => {
  const day5 = sceneFor(1000, 'open', { ageDays: 5 })
  const day32 = sceneFor(1000, 'open', { ageDays: 32 })
  assert.equal(day5.meta.brooding, true)
  assert.ok(day5.items.some((it) => it.kind === 'glow' && it.color === 'heat'))
  assert.ok(day5.items.some((it) => it.fill === 'guard'))
  assert.equal(day32.meta.brooding, false)
  assert.ok(!day32.items.some((it) => it.kind === 'glow' && it.color === 'heat'))
  const hover = (s) => s.items.find((it) => it.kind === 'cyl' && it.fill === 'hover').z0
  assert.ok(hover(day32) > hover(day5) + 3)
})

test('labels: names that find no free place are left out, never stacked', () => {
  const boxes = Array.from({ length: 30 }, () => ({ x: 100, y: 100, w: 80, h: 20 }))
  const placed = placeCallouts(boxes, 200, 200).filter(Boolean)
  assert.ok(placed.length > 0 && placed.length < 30)
  for (let i = 0; i < placed.length; i += 1) for (let j = i + 1; j < placed.length; j += 1) assert.ok(Math.abs(placed[i].x - placed[j].x) >= 80 || Math.abs(placed[i].y - placed[j].y) >= 20)
  const all = ['tank', 'light', 'pad', 'feeder', 'net', 'bell', 'curtain'].map((key) => ({ key, x: 50, y: 50 }))
  assert.deepEqual(pickNames(all, 300, 280).map((l) => l.key), ['pad', 'feeder', 'bell', 'net'])
  assert.equal(pickNames(all, 1000, 600).length, 7)
  assert.deepEqual(placeCallouts([{ x: -50, y: 10, w: 40, h: 20 }], 200, 200), [null])
})

test('paths, net and colours survive odd input', () => {
  const path = smoothPath([[0, 0, 0], [10, 0, 0], [20, 5, 0], [40, 5, 0]])
  assert.ok(path.total >= 40 && path.lens.length === path.pts.length)
  for (const t of [0, 0.4, 9.7, Number.NaN]) for (const st of flowStreaks(path, t)) assert.ok(st.u >= 0 && st.u <= 1 && st.fade >= 0 && st.fade <= 1 && st.pts.length === 5)
  assert.deepEqual(flowStreaks(smoothPath([[1, 1, 1], [1, 1, 1]]), 1), [])
  for (const [u0, v0, u1, v1] of netLattice(2, 9, 1, 4, 0.7)) for (const [u, v] of [[u0, v0], [u1, v1]]) assert.ok(u >= 2 - 1e-9 && u <= 9 + 1e-9 && v >= 1 - 1e-9 && v <= 4 + 1e-9)
  assert.deepEqual(netLattice(0, 0, 0, 5, 1), [])
  assert.equal(mixColor('#000000', '#ffffff', 0.5), '#808080')
  assert.deepEqual(Object.keys(SHED_PALETTE.day).sort(), Object.keys(SHED_PALETTE.night).sort())
  // Every colour name used by a scene exists in the palette.
  for (const sc of [sceneFor(1000), sceneFor(5000, 'ec', { padsOn: true }), sceneFor(1000, 'open', { ageDays: 5, curtainPct: 15, ventMode: 'kings' })]) {
    for (const it of buildRenderList(sc, VIEW_PRESETS.reset, 800, 500, 1).list) for (const name of [it.fill, it.color, it.stroke, it.top]) if (name) assert.ok(name in SHED_PALETTE.day, name)
  }
  assert.equal(shadeColor('#1e7e53', 1, 1), 'rgba(30, 126, 83, 1)')
  assert.equal(shadeColor('bad', Number.NaN, 2), 'rgba(0, 0, 0, 1)')
})
