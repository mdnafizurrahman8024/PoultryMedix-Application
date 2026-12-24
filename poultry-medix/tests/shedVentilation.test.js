import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VENTILATION_MODES,
  airSpacePerBird,
  airSpaceStatus,
  coolingPadAreaSqFt,
  defaultVentilationMode,
  fanPlacement,
  normalizeVentilationMode,
  padLayout,
  shedVolumeCuFt,
  ventilationFlowPaths,
  ventilationPlan,
} from '../src/lib/shedVentilation.js'
import { LECTURE_STANDARDS, isDisplayable } from '../src/lib/provisionalLectureStandards.js'
import {
  AUTO_ROTATE_DEG_PER_SEC,
  VIEW_PRESETS,
  autoRotateCamera,
  buildRenderList,
  buildShedScene,
  resolveLabelOverlaps,
} from '../src/lib/shed3dScene.js'

const dims = { lengthFt: 100, widthFt: 30, wallHeightFt: 9, ridgeHeightFt: 13 }

test('shed volume = floor × wall height + gable triangle', () => {
  assert.equal(shedVolumeCuFt(dims), 100 * 30 * 9 + (100 * 30 * 4) / 2)
  assert.equal(shedVolumeCuFt({ ...dims, ridgeHeightFt: 5 }), 100 * 30 * 9) // ridge below wall → flat
  assert.equal(shedVolumeCuFt({ ...dims, lengthFt: 0 }), 0)
  assert.equal(shedVolumeCuFt({ ...dims, widthFt: Number.NaN }), 0)
  assert.equal(shedVolumeCuFt({}), 0)
})

test('air space per bird never divides by zero or returns NaN', () => {
  assert.equal(airSpacePerBird(dims, 1000), 33)
  assert.equal(airSpacePerBird(dims, 0), null)
  assert.equal(airSpacePerBird(dims, -5), null)
  assert.equal(airSpacePerBird(dims, Number.NaN), null)
  assert.equal(airSpacePerBird(dims, 'abc'), null)
  assert.equal(airSpacePerBird({ ...dims, lengthFt: 0 }, 500), null)
  assert.equal(airSpaceStatus(null), 'unknown')
  assert.equal(airSpaceStatus(Number.NaN), 'unknown')
  assert.equal(airSpaceStatus(14.9), 'low')
  assert.equal(airSpaceStatus(15), 'ok')
  assert.equal(airSpaceStatus(41), 'high')
})

test('lecture figures carry a status; vet-review items are never displayable', () => {
  for (const [key, entry] of Object.entries(LECTURE_STANDARDS)) {
    assert.ok(['verified', 'provisional', 'needs_vet_review'].includes(entry.status), key)
    assert.ok(entry.source_label, key)
    assert.ok('value' in entry && 'unit' in entry && 'note' in entry, key)
  }
  assert.equal(LECTURE_STANDARDS.airSpacePerBird.status, 'provisional')
  assert.equal(isDisplayable(LECTURE_STANDARDS.shedHeight), false)
  assert.equal(isDisplayable(LECTURE_STANDARDS.formaldehydeSafetyPpm), false)
  assert.equal(isDisplayable(LECTURE_STANDARDS.leadLimit), false)
})

test('default mode: extraction for EC, natural for open; unknown modes fall back', () => {
  assert.equal(VENTILATION_MODES.length, 6)
  assert.equal(defaultVentilationMode('ec'), 'extraction')
  assert.equal(defaultVentilationMode('open'), 'natural')
  assert.equal(normalizeVentilationMode('bogus', 'ec'), 'extraction')
  assert.equal(normalizeVentilationMode('kings', 'ec'), 'kings')
  assert.equal(fanPlacement('extraction'), 'east')
  assert.equal(fanPlacement('plenum'), 'west')
  assert.equal(fanPlacement('natural'), 'ceiling')
})

test('switching ventilation mode changes the 2D and 3D airflow', () => {
  const seen2d = new Set()
  const seen3d = new Set()
  for (const mode of VENTILATION_MODES) {
    const plan = ventilationPlan(mode)
    assert.ok(plan.arrows.length > 0, mode)
    for (const path of plan.arrows) for (const [u, v] of path) assert.ok(Number.isFinite(u) && Number.isFinite(v))
    seen2d.add(JSON.stringify(plan))
    const flow = ventilationFlowPaths(mode, dims)
    assert.ok(flow.paths.length > 0, mode)
    for (const path of flow.paths) for (const p of path) assert.ok(p.every(Number.isFinite), mode)
    seen3d.add(JSON.stringify(flow))
  }
  assert.equal(seen2d.size, VENTILATION_MODES.length)
  assert.equal(seen3d.size, VENTILATION_MODES.length)
  // Extraction ends at the east gable (exhaust), plenum starts at the west gable (supply).
  const ex = ventilationFlowPaths('extraction', dims).paths[0]
  assert.ok(ex[ex.length - 1][0] > ex[0][0])
  assert.equal(ventilationFlowPaths('kings', dims).ducts.length, 2)
  // Bangladesh's hot-season wind comes from the south: natural and cross flow run south → north.
  for (const mode of ['natural', 'horizontal']) {
    const p = ventilationFlowPaths(mode, dims).paths[0]
    assert.ok(p[0][1] < 0 && p[p.length - 1][1] > 0, mode)
    const [[, v0], [, v1]] = ventilationPlan(mode).arrows[0]
    assert.ok(v0 > v1, mode)
  }
  // Scene meta follows the mode, and a bad mode falls back to the type default.
  assert.equal(buildShedScene({ ...dims, type: 'ec' }).meta.ventMode, 'extraction')
  assert.equal(buildShedScene({ ...dims, type: 'open', ventMode: 'vertical' }).meta.ventMode, 'vertical')
})

test('only the selected drinker type is modelled', () => {
  const base = { ...dims, flockSize: 2000, drinkers: 40, feeders: 30 }
  const bell = buildShedScene({ ...base, drinkerType: 'bell' })
  const nipple = buildShedScene({ ...base, drinkerType: 'nipple' })
  const pipes = (s) => s.items.filter((it) => it.key === 'nippleLine').length
  assert.equal(bell.meta.drinkerType, 'bell')
  assert.equal(pipes(bell), 0)
  assert.ok(pipes(nipple) >= 1 && pipes(nipple) <= 4)
  assert.equal(nipple.meta.drinkerMarkers, 40)
  assert.equal(buildShedScene({ ...base, drinkers: 0, drinkerType: 'nipple' }).meta.drinkerMarkers, 0)
})

test('fans spin and the air moves with time', () => {
  const scene = buildShedScene({ ...dims, type: 'ec', fans: 4 })
  const a = buildRenderList(scene, VIEW_PRESETS.iso, 400, 300, 0).list
  const b = buildRenderList(scene, VIEW_PRESETS.iso, 400, 300, 0.13).list
  const blades = (l) => l.filter((it) => it.fill === 'fanBlade')
  assert.ok(blades(a).length >= 4 * 6)
  assert.notDeepEqual(blades(a)[0].pts, blades(b)[0].pts)
  assert.ok(a.some((it) => it.type === 'streak'))
  for (const it of [...a, ...b]) assert.ok(Number.isFinite(it.depth))
})

test('pad area follows the air the fans pull; the end wall fills first, both sides share the rest', () => {
  assert.equal(coolingPadAreaSqFt(4), 229) // 4 × 20,000 ft³/min ÷ 350 ft/min
  assert.equal(coolingPadAreaSqFt(0), 0)
  assert.equal(coolingPadAreaSqFt(Number.NaN), 0)
  const small = padLayout({ lengthFt: 100, widthFt: 38, wallHeightFt: 8, padSqFt: 60 })
  assert.equal(small.sideLengthFt, 0)
  const big = padLayout({ lengthFt: 132, widthFt: 38, wallHeightFt: 8, padSqFt: 229 })
  assert.equal(big.endWidthFt, 16) // as far as the door allows
  assert.ok(big.sideLengthFt > 0 && big.heightFt <= 6)
  assert.ok(Math.abs(big.areaSqFt - 229) < 1)
  assert.equal(padLayout({}).areaSqFt, 0)
})

test('auto-rotate turns the camera and clamps big frame gaps', () => {
  const c = autoRotateCamera({ ...VIEW_PRESETS.reset, yaw: 358 }, 0.25)
  assert.equal(c.yaw, (358 + AUTO_ROTATE_DEG_PER_SEC * 0.25) % 360) // wraps past 360°
  const paused = autoRotateCamera(VIEW_PRESETS.reset, 30) // a tab left in the background
  assert.ok(Math.abs(paused.yaw - VIEW_PRESETS.reset.yaw) <= AUTO_ROTATE_DEG_PER_SEC * 0.25 + 1e-9)
  assert.equal(autoRotateCamera(VIEW_PRESETS.reset, Number.NaN).yaw, VIEW_PRESETS.reset.yaw)
})

test('labels that collide on a narrow phone are moved apart', () => {
  // "Wall 9 ft" and "Width 25 ft" projected onto the same spot on a 320 px canvas.
  const boxes = [
    { x: 250, y: 180, w: 70, h: 18 },
    { x: 262, y: 184, w: 80, h: 18 },
    { x: 100, y: 60, w: 60, h: 18 },
  ]
  const out = resolveLabelOverlaps(boxes, 320, 240)
  const hit = (i, j) => Math.abs(out[i].x - out[j].x) * 2 < boxes[i].w + boxes[j].w && Math.abs(out[i].y - out[j].y) * 2 < boxes[i].h + boxes[j].h
  assert.equal(hit(0, 1), false)
  assert.deepEqual(out[2], { x: 100, y: 60 }) // untouched when free
  for (const [i, p] of out.entries()) {
    assert.ok(p.x - boxes[i].w / 2 >= 0 && p.x + boxes[i].w / 2 <= 320)
    assert.ok(p.y - boxes[i].h / 2 >= 0 && p.y + boxes[i].h / 2 <= 240)
  }
  assert.deepEqual(resolveLabelOverlaps([], 320, 240), [])
})
