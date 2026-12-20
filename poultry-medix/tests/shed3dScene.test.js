// Farm Planner 360° shed engine (src/lib/shed3dScene.js); mirrored by Flutter test/shed3d_scene_test.dart.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  LAYER_BACK,
  LAYER_CUTAWAY,
  MAX_BIRD_MARKERS,
  PITCH_MAX,
  PITCH_MIN,
  VIEW_PRESETS,
  ZOOM_MAX,
  birdMarkerCount,
  buildRenderList,
  buildShedScene,
  clampPitch,
  compassNorthAngle,
  depthSort,
  gridStep,
  makeView,
  normalizeYaw,
  orbitCamera,
  panCamera,
  projectPoint,
  shadeColor,
  zoomCamera,
} from '../src/lib/shed3dScene.js'
import { calculateShedDesign } from '../src/lib/farmBlueprintData.js'

function sceneFor(flock, mode = 'auto') {
  const d = calculateShedDesign({ flockSize: flock, farmType: 'Broiler', shedMode: mode })
  return buildShedScene({
    lengthFt: d.lengthFt,
    widthFt: d.widthFt,
    wallHeightFt: d.wallHeightFt,
    ridgeHeightFt: d.ridgeHeightFt,
    overhangFt: d.overhangFt,
    flockSize: flock,
    feeders: d.feedersCount,
    drinkers: d.drinkersCount,
    brooders: d.brooderGuardsCount,
    fans: d.activeType === 'ec' ? d.exhaustFansCount : d.roofFansCount,
    type: d.activeType,
  })
}

function allFinite(list) {
  for (const it of list) {
    const nums = []
    if (it.type === 'poly') for (const p of it.pts) nums.push(p.x, p.y)
    if (it.type === 'line') nums.push(it.a.x, it.a.y, it.b.x, it.b.y)
    if (it.type === 'disc') nums.push(it.x, it.y, it.r)
    if (it.type === 'label') nums.push(it.x, it.y)
    nums.push(it.depth, it.layer)
    if (!nums.every(Number.isFinite)) return false
  }
  return true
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
  assert.equal(zoomCamera(VIEW_PRESETS.reset, 100).zoom, ZOOM_MAX)
  assert.equal(zoomCamera(VIEW_PRESETS.reset, -1).zoom, 1) // a bad factor is ignored
  assert.equal(panCamera(VIEW_PRESETS.reset, 10000, 0, 300).panX, 0.6)
  assert.deepEqual(panCamera(VIEW_PRESETS.reset, 10, 10, 0), { ...VIEW_PRESETS.reset })
})

test('projection: the target lands at the centre; the compass needle follows yaw', () => {
  const view = makeView(VIEW_PRESETS.reset, 50, 400, 300, 0)
  const c = projectPoint(view, [0, 0, 0])
  assert.ok(Math.abs(c.x - 200) < 1e-6 && Math.abs(c.y - 150) < 1e-6)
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
  assert.equal(big.meta.birdsPerMarker, 250)
  // Detailed low-poly shed (pillars, trusses, mesh, feeder tubes) stays within a fixed budget.
  assert.ok(big.items.length < 1200)
})

test('scenes for 0 / 1 / 85 / 100k birds and garbage input contain no NaN', () => {
  const cams = [VIEW_PRESETS.reset, VIEW_PRESETS.top, VIEW_PRESETS.front, VIEW_PRESETS.iso, { yaw: 271, pitch: 12, zoom: 3.5, panX: 0.4, panY: -0.6 }]
  const scenes = [
    buildShedScene({ flockSize: 0 }),
    sceneFor(1),
    sceneFor(85),
    sceneFor(100000),
    sceneFor(3000, 'ec'),
    buildShedScene({ lengthFt: Number.NaN, widthFt: 0, wallHeightFt: -4, ridgeHeightFt: Infinity, flockSize: -20, feeders: 1e12, fans: 'x' }),
    buildShedScene(undefined),
  ]
  for (const scene of scenes) {
    assert.ok(Number.isFinite(scene.radius) && scene.radius > 0)
    for (const cam of cams) {
      for (const [w, h] of [[360, 300], [1, 1], [0, 0]]) {
        const { list } = buildRenderList(scene, cam, w, h)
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
  const top = buildRenderList(scene, VIEW_PRESETS.top, 400, 300).list
  const roofs = top.filter((it) => it.type === 'poly' && it.fill === 'roof')
  assert.equal(roofs.length, 2)
  assert.ok(roofs.every((r) => r.alpha < 0.3)) // from above both roof slopes are see-through
})

test('grid spacing stays readable and colours shade safely', () => {
  assert.equal(gridStep(50), 5)
  assert.equal(gridStep(20), 2)
  assert.equal(gridStep(1000), 100)
  assert.equal(gridStep(0), 2)
  assert.equal(shadeColor('#1e7e53', 1, 1), 'rgba(30, 126, 83, 1)')
  assert.equal(shadeColor('bad', Number.NaN, 2), 'rgba(0, 0, 0, 1)')
})
