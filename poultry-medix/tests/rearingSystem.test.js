// Yard and pond of the Farm Planner (src/lib/rearingSystem.js); mirrored by Flutter test/rearing_system_test.dart.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { calculateShedDesign, FARM_TYPES } from '../src/lib/farmBlueprintData.js'
import { normalizeSystem, outdoorPlan, pondDrawing, systemsFor } from '../src/lib/rearingSystem.js'
import { buildRenderList, buildShedScene, fitCamera, makeView, projectPoint } from '../src/lib/shed3dScene.js'
import { birdPose } from '../src/lib/shedBirds.js'

function setup(farmType, system, flock, extra = {}) {
  const d = calculateShedDesign({ flockSize: flock, farmType, system, shedMode: 'ec' })
  const plan = outdoorPlan({ system, farmType, flock, lengthFt: d.lengthFt, widthFt: d.widthFt, ...extra })
  const pond = pondDrawing(plan)
  const scene = buildShedScene({
    ...d, type: d.activeType, species: farmType, ageDays: 140, feeders: d.feedersCount, drinkers: d.drinkersCount, brooders: d.brooderGuardsCount, fans: d.roofFansCount,
    yardDepthFt: plan?.yardDepthFt, yardSqFt: plan?.yardSqFt, pondLengthFt: pond.lengthFt, pondDepthFt: pond.depthFt, pondDecimal: plan?.pondShownDecimal, channel: plan?.channelFt > 0, netTop: plan?.netTop, ...extra,
  })
  return { d, plan, pond, scene }
}

test('only ducks may go on a pond; another bird falls back to a yard', () => {
  assert.deepEqual(systemsFor('Duck'), ['closed', 'semi', 'pond'])
  assert.deepEqual(systemsFor('Layer'), ['closed', 'semi'])
  assert.equal(normalizeSystem('pond', 'Layer'), 'semi')
  assert.equal(normalizeSystem('pond', 'Duck'), 'pond')
  assert.equal(normalizeSystem('nonsense', 'Duck'), 'closed')
})

test('birds that go out get an open night house of the sourced size', () => {
  assert.equal(calculateShedDesign({ flockSize: 5000, farmType: 'Layer', system: 'semi', shedMode: 'ec' }).activeType, 'open')
  assert.equal(calculateShedDesign({ flockSize: 500, farmType: 'Layer', system: 'semi' }).sqFtPerBird, 3.6)
  assert.equal(calculateShedDesign({ flockSize: 500, farmType: 'Duck', system: 'semi' }).sqFtPerBird, 3)
  assert.equal(calculateShedDesign({ flockSize: 500, farmType: 'Duck', system: 'pond' }).sqFtPerBird, 4)
  assert.equal(calculateShedDesign({ flockSize: 500, farmType: 'Duck' }).sqFtPerBird, 3)
  assert.equal(calculateShedDesign({ flockSize: 500, farmType: 'Broiler' }).sqFtPerBird, 1.25)
})

test('yard, channel and pond sizes follow the sources', () => {
  assert.equal(outdoorPlan({ system: 'closed', farmType: 'Duck', flock: 500, lengthFt: 50, widthFt: 20 }), null)
  for (const { id } of FARM_TYPES) {
    for (const flock of [10, 85, 1000, 20000]) {
      const { plan } = setup(id, 'semi', flock)
      assert.ok(plan.yardSqFt >= flock * plan.perBird.used, `${id} ${flock}`)
      assert.equal(plan.pondDecimal, 0)
    }
  }
  const semi = setup('Duck', 'semi', 500).plan
  assert.equal(semi.channelFt, semi.yardLengthFt)
  assert.equal(semi.grass, null)
  const hens = setup('Layer', 'semi', 100).plan
  assert.deepEqual(hens.grass, { minDecimal: 25, maxDecimal: 37 }) // 10–15 m² per hen
  const duck = setup('Duck', 'pond', 80).plan
  assert.equal(duck.pondDecimal, 33) // 80 ducks on one bigha
  assert.equal(duck.channelFt, 0)
})

test("the farmer's own pond says how many ducks it can take", () => {
  const small = setup('Duck', 'pond', 200, { ownPondDecimal: 33 }).plan
  assert.equal(small.ownPondDucks, 80)
  assert.equal(small.ownPondEnough, false)
  assert.equal(setup('Duck', 'pond', 80, { ownPondDecimal: 33 }).plan.ownPondEnough, true)
  assert.equal(setup('Duck', 'pond', 80).plan.ownPondEnough, null)
  assert.ok(small.landDecimal > 33 && small.landDecimal < 45)
})

test('3D: yard and pond add no broken numbers, all birds are kept and stay where they belong', () => {
  for (const [type, system, flock] of [['Layer', 'semi', 1000], ['Duck', 'semi', 300], ['Duck', 'pond', 300], ['Duck', 'pond', 10], ['Quail', 'semi', 1000], ['Broiler', 'semi', 100000]]) {
    const { scene, plan } = setup(type, system, flock)
    const m = scene.meta
    assert.equal(scene.flock.birds.length, m.birdMarkers)
    assert.ok(m.birdsOutside > 0)
    assert.equal(m.birdsSwimming > 0, system === 'pond')
    assert.ok(scene.items.length < 1700, `${scene.items.length}`)
    const south = -m.widthFt / 2
    for (const bird of scene.flock.birds) {
      for (const time of [0, 33, 170]) {
        const p = birdPose(bird, time)
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y))
        if (bird.swims) assert.ok(p.y < south - plan.yardDepthFt && p.y > south - m.outFt)
        else if (bird.yard) assert.ok(p.y < south && p.y > south - plan.yardDepthFt)
        else assert.ok(Math.abs(p.y) <= -south)
      }
    }
    for (const yaw of [0, 90, 180, 328]) {
      const cam = fitCamera(scene, { yaw, pitch: 27 }, 390, 300)
      const { list } = buildRenderList(scene, cam, 390, 300, 4)
      assert.ok(list.length > 100)
      // The far corners of the yard and pond are in the picture.
      const view = makeView(cam, scene.radius, 390, 300, scene.targetZ, scene.halfLength, scene.targetY)
      for (const sx of [-1, 1]) {
        const q = projectPoint(view, [sx * m.outHalfFt, south - m.outFt, 0])
        assert.ok(q.x > 0 && q.x < 390 && q.y > 0 && q.y < 300, `${type} ${yaw}`)
      }
    }
  }
})

test('3D: at night and under the brooder every bird is in the house; a closed shed is unchanged', () => {
  assert.equal(setup('Duck', 'pond', 300, { birdsOut: false }).scene.meta.birdsOutside, 0)
  const chicks = setup('Duck', 'pond', 300, { ageDays: 5 }).scene
  assert.equal(chicks.meta.birdsOutside + chicks.meta.birdsSwimming, 0)
  const closed = setup('Duck', 'closed', 300).scene
  assert.equal(closed.meta.outFt, 0)
  assert.ok(closed.targetY === 0 || Object.is(closed.targetY, -0))
  assert.ok(closed.flock.birds.every((b) => !b.yard))
})

test('the drawn pond is never bigger than the real one', () => {
  for (const flock of [10, 80, 500, 5000]) {
    const { pond, plan } = setup('Duck', 'pond', flock)
    assert.ok(pond.lengthFt * pond.depthFt <= plan.pondShownDecimal * 435.6 + 1e-6)
    assert.ok(pond.share > 0 && pond.share <= 1)
    assert.ok(pond.lengthFt > 15 && pond.depthFt > 15, `${flock}: ${pond.lengthFt} × ${pond.depthFt}`)
  }
})
