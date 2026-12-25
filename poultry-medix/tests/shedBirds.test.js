// Birds of the 3D shed (src/lib/shedBirds.js) and the climate link (src/lib/shedClimate.js);
// mirrored by Flutter test/shed_birds_test.dart.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BIRD_MODELS, BIRD_SPECIES, BIRD_STAGES, birdBackHeight, birdPose, birdScale, buildFlock, coatsFor, isBrooding } from '../src/lib/shedBirds.js'
import { shedClimate } from '../src/lib/shedClimate.js'
import { FARM_TYPES, calculateShedDesign } from '../src/lib/farmBlueprintData.js'

const floor = { x0: -40, x1: 40, y0: -12, y1: 12 }
const feeders = [{ x: -20, y: 5, r: 0.7, len: 0 }, { x: 20, y: 5, r: 0.24, len: 4 }]
const drinkers = [{ x: 0, y: -5, r: 0.6, len: 0 }]
const base = { count: 200, species: 'Broiler', ageDays: 32, heat: 'ok', floor, feeders, drinkers, rings: [] }

test('every farm type has a body, coats and ages', () => {
  assert.deepEqual(FARM_TYPES.map((f) => f.id), [...BIRD_SPECIES])
  for (const sp of BIRD_SPECIES) {
    assert.ok(BIRD_MODELS[sp].a > 0)
    assert.equal(BIRD_STAGES[sp].length, 3)
    assert.ok(isBrooding(BIRD_STAGES[sp][0]) && !isBrooding(BIRD_STAGES[sp][1]))
    for (const age of BIRD_STAGES[sp]) {
      const sum = coatsFor(sp, age).reduce((n, c) => n + c.share, 0)
      assert.ok(Math.abs(sum - 1) < 1e-9, sp)
    }
    assert.ok(calculateShedDesign({ flockSize: 1000, farmType: sp }).totalAreaSqFt > 0)
  }
  assert.notDeepEqual(coatsFor('Layer', 140, 'white'), coatsFor('Layer', 140, 'brown'))
})

test('birds grow with age and quail stay the smallest', () => {
  for (const sp of BIRD_SPECIES) {
    const [a, b, c] = BIRD_STAGES[sp].map((d) => birdScale(sp, d))
    assert.ok(a < b && b < c && c <= 1, sp)
  }
  const grown = (sp) => birdBackHeight(sp, BIRD_STAGES[sp][2])
  for (const sp of BIRD_SPECIES) if (sp !== 'Quail') assert.ok(grown('Quail') < grown(sp) * 0.6)
})

test('birds stay on the floor, keep moving between rest, feeder and drinker, and are repeatable', () => {
  const flock = buildFlock(base)
  const again = buildFlock(base)
  const modes = new Set()
  for (const [i, b] of flock.birds.entries()) {
    for (const t of [0, 13, 60, 500, 1e6]) {
      const p = birdPose(b, t)
      assert.ok(p.x >= floor.x0 && p.x <= floor.x1 && p.y >= floor.y0 && p.y <= floor.y1)
      assert.deepEqual(p, birdPose(again.birds[i], t))
      modes.add(p.mode)
    }
  }
  assert.deepEqual([...modes].sort(), ['drink', 'feed', 'rest', 'walk'])
  assert.equal(buildFlock({ ...base, count: 0 }).birds.length, 0)
  assert.equal(birdPose(buildFlock({ ...base, count: 1, feeders: [], drinkers: [] }).birds[0], 5).mode, 'rest')
})

test('in the heat birds feed less and drink more; cold chicks huddle, hot chicks move to the guard', () => {
  const share = (heat, mode) => {
    const f = buildFlock({ ...base, count: 400, heat })
    let n = 0
    for (const b of f.birds) for (let t = 0; t < 300; t += 30) if (birdPose(b, t).mode === mode) n += 1
    return n
  }
  assert.ok(share('high', 'feed') < share('ok', 'feed'))
  assert.ok(share('high', 'drink') > share('ok', 'drink'))
  const rings = [{ x: 0, y: 0, r: 6 }]
  const spread = (heat) => {
    const f = buildFlock({ ...base, ageDays: 5, heat, rings, feeders: [], drinkers: [] })
    return f.birds.reduce((n, b) => n + Math.hypot(b.legs[0].x, b.legs[0].y), 0) / f.birds.length
  }
  assert.ok(spread('cold') < spread('ok') && spread('ok') < spread('high'))
})

test('climate link: hot EC shed runs all fans and wet pads, cold open shed lets the curtain down', () => {
  const hot = shedClimate({ species: 'Broiler', ageDays: 32, tempC: 38, humidity: 75, type: 'ec', fans: 4 })
  assert.deepEqual([hot.heat, hot.fansOn, hot.padsOn], ['high', 4, true])
  assert.equal(shedClimate({ species: 'Broiler', ageDays: 32, tempC: 38, humidity: 75, type: 'ec', fans: 4, ventMode: 'plenum' }).padsOn, false)
  // Chicks need about 32–35 °C: no water on the pads, only the smallest air change.
  const chicks = shedClimate({ species: 'Broiler', ageDays: 5, tempC: 33, humidity: 60, type: 'ec', fans: 4 })
  assert.deepEqual([chicks.heat, chicks.fansOn, chicks.padsOn], ['ok', 2, false])
  const cold = shedClimate({ species: 'Broiler', ageDays: 5, tempC: 18, humidity: 60, type: 'open', fans: 3 })
  assert.deepEqual([cold.heat, cold.fansOn, cold.curtainPct], ['cold', 0, 15])
  assert.equal(shedClimate({ species: 'Quail', ageDays: 42, tempC: Number.NaN, humidity: 60, type: 'open', fans: 3 }).heat, 'ok')
  const quail = (ageDays, tempC) => shedClimate({ species: 'Quail', ageDays, tempC, humidity: 60, type: 'open', fans: 3 })
  assert.deepEqual([quail(5, 35).minC, quail(5, 35).maxC, quail(5, 35).heat], [34, 37, 'ok'])
  assert.deepEqual([quail(42, 25).minC, quail(42, 25).maxC, quail(42, 25).heat], [18, 26, 'ok'])
})
