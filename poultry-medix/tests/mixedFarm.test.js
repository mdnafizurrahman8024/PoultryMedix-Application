import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  FEED_FACTS, MIXED_MAX, START_FLOCKS,
  addFlock, farmTotals, feedRules, flockPairs, flockPlan, flockVaccines, mixedReport, mixedSizes, pairAdvice, readFlocks, visitOrder,
} from '../src/lib/mixedFarm.js'
import { FARM_TYPES } from '../src/lib/farmBlueprintData.js'
import { addToMap, mapIssues, mapSizes, measure, newFarmMap, pondDecimalOf, readFarmMap, rectOf, sizeOf, syncFlocks } from '../src/lib/farmMap.js'
import { outdoorPlan } from '../src/lib/rearingSystem.js'
import { buildFarmScene } from '../src/lib/farmScene.js'
import { SPECIES_VACCINE_SCHEDULES } from '../src/lib/vaccineManager.js'
import { farmMapSvg, mixedReportHtml } from '../src/lib/mixedFarmPrint.js'

const flock = (id, type, n = 500, age = 1, system = 'closed') => ({ id, type, flock: n, age, system, prices: {} })
const sizesOf = (flocks) => mixedSizes(flocks.map(flockPlan))
const TYPES = FARM_TYPES.map((f) => f.id)
const texts = (l) => JSON.parse(readFileSync(new URL(`../src/locales/${l}/translation.json`, import.meta.url), 'utf8'))

test('every pair of birds gets one advice, the same both ways', () => {
  for (const a of TYPES) {
    for (const b of TYPES) {
      const p = pairAdvice(flock('g1', a), flock('g2', b))
      assert.deepEqual(p, pairAdvice(flock('g2', b), flock('g1', a)))
      if (a === b) assert.equal(p.level, 'same')
      else if (a === 'Duck' || b === 'Duck') assert.equal(p.level, 'avoid')
    }
  }
  assert.equal(pairAdvice(flock('g1', 'Broiler'), flock('g2', 'Layer')).level, 'avoid')
  assert.equal(pairAdvice(flock('g1', 'Broiler', 500, 1), flock('g2', 'Broiler', 500, 30)).why, 'ages')
})

test('pairs: the serious ones first; order: young first, ducks after the others', () => {
  const flocks = [flock('g1', 'Layer', 500, 200), flock('g2', 'Duck', 200, 3), flock('g3', 'Broiler', 500, 10)]
  assert.deepEqual(flockPairs(flocks).map((p) => p.level), ['avoid', 'avoid', 'avoid'])
  assert.equal(flockPairs([flock('g1', 'Sonali'), flock('g2', 'Sonali'), flock('g3', 'Duck')])[2].level, 'same')
  assert.deepEqual(visitOrder(flocks).map((g) => g.id), ['g3', 'g1', 'g2'])
})

test('vaccines follow the age; only one is next', () => {
  const list = flockVaccines(flock('g1', 'Sonali', 500, 11), SPECIES_VACCINE_SCHEDULES)
  assert.deepEqual(list.slice(0, 5).map((v) => v.state), ['past', 'past', 'now', 'next', 'later'])
  assert.deepEqual(flockVaccines(flock('g1', 'Quail'), SPECIES_VACCINE_SCHEDULES), [])
})

test('cost: own prices count, a flock without prices is left out and named', () => {
  const quail = flock('g2', 'Quail')
  const plans = [flock('g1', 'Broiler'), quail].map(flockPlan)
  const total = farmTotals(plans)
  assert.deepEqual(total.unpriced, ['g2'])
  assert.equal(total.cost, plans[0].cost.totalProductionCost)
  assert.equal(total.bags, plans[0].cost.feedBagsRounded + plans[1].cost.feedBagsRounded)
  const own = flockPlan({ ...quail, prices: { docPriceBdt: 10, feedBagPriceBdt: 3000 } })
  assert.equal(own.priced, true)
  assert.ok(own.cost.totalProductionCost > 0)
  assert.deepEqual(feedRules([quail]), ['bins'])
  assert.deepEqual(Object.keys(FEED_FACTS), ['Layer', 'Duck'])
})

test('saved flocks are checked before use', () => {
  assert.equal(readFlocks('x'), null)
  assert.equal(readFlocks([{ id: 'g1', type: 'Cat' }]), null)
  assert.deepEqual(readFlocks([{ id: 'g1', type: 'Broiler', flock: 5, age: 9999, system: 'pond', prices: { docPriceBdt: -1 } }]), [flock('g1', 'Broiler', 10, 700, 'semi')])
  assert.deepEqual(readFlocks(JSON.parse(JSON.stringify(START_FLOCKS))), START_FLOCKS.map((g) => ({ ...g, prices: {} })))
  let list = [flock('g1', 'Broiler')]
  for (let i = 0; i < 8; i += 1) list = addFlock(list)
  assert.equal(list.length, MIXED_MAX)
  assert.equal(new Set(list.map((g) => g.id)).size, MIXED_MAX)
})

test('map: one shed per flock with its own size and every distance kept', () => {
  const farms = [
    START_FLOCKS,
    [flock('g1', 'Broiler', 1000, 1), flock('g2', 'Layer', 1000, 150), flock('g3', 'Duck', 300, 60, 'pond')],
    [flock('g1', 'Broiler', 500), flock('g2', 'Sonali', 500, 20), flock('g3', 'Desi / Native', 200, 90, 'semi'), flock('g4', 'Duck', 200, 60, 'semi'), flock('g5', 'Quail', 500, 5)],
  ]
  for (const flocks of farms) {
    const sizes = sizesOf(flocks)
    const map = newFarmMap(sizes)
    assert.deepEqual(map.items.filter((it) => it.type === 'shed').map((it) => it.g), flocks.map((g) => g.id))
    assert.deepEqual(mapIssues(map.items, map.land, sizes), [])
    for (const it of map.items.filter((p) => p.g)) assert.equal(sizeOf(it, sizes).w, sizes.groups[it.g].lengthFt)
    const scene = buildFarmScene({ map, sizes, wind: 'summer' })
    assert.equal(scene.items.filter((i) => i.kind === 'label' && i.key === 'shed').length, flocks.length)
    assert.deepEqual(readFarmMap(JSON.parse(JSON.stringify(map))), map)
  }
})

test('map: other kinds keep 148 ft, the same flock age 59 ft, the duck pond stays away from chickens', () => {
  const at = (g) => ({ id: `shed-${g}`, type: 'shed', g, x: 0, y: 0, rot: false })
  const need = (flocks) => measure(at('g1'), { ...at('g2'), x: 500 }, sizesOf(flocks)).need
  assert.equal(need([flock('g1', 'Broiler'), flock('g2', 'Sonali')]), 148)
  assert.equal(need([flock('g1', 'Broiler', 500, 1), flock('g2', 'Broiler', 500, 40)]), 148)
  assert.equal(need([flock('g1', 'Broiler', 500, 1), flock('g2', 'Broiler', 500, 5)]), 59)
  const sizes = sizesOf([flock('g1', 'Broiler'), flock('g2', 'Duck', 300, 1, 'pond')])
  const pond = { id: 'pond-1', type: 'pond', x: 400, y: 0, rot: false }
  assert.equal(measure(pond, at('g1'), sizes).rule, 'mixedPond')
  assert.equal(measure(pond, at('g2'), sizes), null)
})

test('map: flocks that come and go leave the rest where it is', () => {
  const two = [flock('g1', 'Broiler'), flock('g2', 'Duck', 300, 1, 'pond')]
  const map = newFarmMap(sizesOf(two))
  const only = syncFlocks(map, sizesOf([two[0]]))
  assert.deepEqual(only.items.filter((it) => ['shed', 'pond'].includes(it.type)).map((it) => it.id), ['shed-g1'])
  const back = syncFlocks(only, sizesOf(two))
  assert.deepEqual(back.items.filter((it) => it.type === 'shed').map((it) => it.g), ['g1', 'g2'])
  assert.ok(back.items.some((it) => it.type === 'pond'))
  assert.deepEqual(back.items.find((it) => it.type === 'gate'), map.items.find((it) => it.type === 'gate'))
  const sizes = sizesOf(two)
  for (const it of back.items) {
    const r = rectOf(it, sizes, 2)
    assert.ok(r.x >= 0 && r.y >= 0)
  }
})

test('the printed guide has every part in both languages and no missing text', () => {
  const flocks = [flock('g1', 'Broiler', 500, 11), flock('g2', 'Layer', 500, 150), flock('g3', 'Duck', 300, 30, 'pond'), flock('g4', 'Quail', 500, 5), flock('g5', 'Desi / Native', 200, 60)]
  const sizes = sizesOf(flocks)
  const map = newFarmMap(sizes)
  for (const language of ['bn', 'en']) {
    const all = texts(language)
    const t = (key, v = {}) => {
      assert.ok(all[key], `${language}: ${key}`)
      return all[key].replace(/\{\{(\w+)\}\}/g, (_, k) => {
        assert.ok(v[k] !== undefined, `${key}: ${k}`)
        return v[k]
      })
    }
    const num = String
    const blocks = mixedReport(flocks, { t, num, bn: language === 'bn', bird: (x) => x, name: (id) => id, date: 'x', schedules: SPECIES_VACCINE_SCHEDULES, issues: ['<b>'], land: '1' })
    assert.equal(blocks.filter((b) => b.k === 'map').length, 1)
    for (const b of blocks.filter((p) => p.k === 'table')) for (const row of b.rows) assert.equal(row.length, b.head.length)
    const html = mixedReportHtml({ blocks, svg: farmMapSvg({ map, sizes, num, north: 'N' }), legend: map.items.map((it) => it.id), num, language, origin: '' })
    assert.ok(!/undefined|NaN|fpMix|\{\{/.test(html))
    assert.ok(html.includes('&lt;b&gt;'))
  }
})

test('review fixes: layer feed, hatched chicks, repeated vaccine, ponds', () => {
  const layer = flockPlan({ id: 'g1', type: 'Layer', flock: 500, age: 1, system: 'closed', prices: {} })
  const perBird = layer.cost.totalFeedKg / layer.cost.survivingBirds
  assert.ok(Math.abs(perBird - FEED_FACTS.Layer.layKg) < 0.1, `${perBird} kg per pullet`)

  const own = (prices) => flockPlan({ id: 'g1', type: 'Desi / Native', flock: 200, age: 1, system: 'closed', prices }).priced
  assert.equal(own({ docPriceBdt: 0 }), true, 'own hatch costs nothing')
  assert.equal(own({ feedBagPriceBdt: 0 }), false)
  assert.equal(flockPlan({ id: 'g1', type: 'Quail', flock: 200, age: 1, system: 'closed', prices: {} }).priced, false)

  const rdv = flockVaccines({ type: 'Desi / Native', age: 250 }, SPECIES_VACCINE_SCHEDULES).at(-1)
  assert.equal(rdv.state, 'repeat')

  // No duck needs a pond: one the farmer adds stays; ducks that need one keep the first at their size.
  const dry = mixedSizes(START_FLOCKS.map(flockPlan))
  const added = syncFlocks(addToMap(newFarmMap(dry), 'pond', dry), dry)
  assert.equal(added.items.find((it) => it.type === 'pond').dec, 10)
  const wet = mapSizes({ lengthFt: 50, widthFt: 25, plan: outdoorPlan({ system: 'pond', farmType: 'Duck', flock: 300, lengthFt: 50, widthFt: 25 }) })
  const two = addToMap(newFarmMap(wet), 'pond', wet).items.filter((it) => it.type === 'pond')
  assert.deepEqual(two.map((it) => it.dec), [undefined, 10])
  const mine = mapSizes({ lengthFt: 50, widthFt: 25, plan: outdoorPlan({ system: 'pond', farmType: 'Duck', flock: 300, lengthFt: 50, widthFt: 25, ownPondDecimal: 40 }) })
  assert.equal(pondDecimalOf({ type: 'pond' }, mine, 3), 40, 'one own pond for all sheds')
  assert.equal(pondDecimalOf({ type: 'pond' }, wet, 3), wet.pondDecimal * 3)
  for (const pond of [41.2, 41.3, 41.7, 42]) {
    const o = outdoorPlan({ system: 'pond', farmType: 'Duck', flock: 100, lengthFt: 50, widthFt: 25, ownPondDecimal: pond })
    assert.equal(o.ownPondEnough, o.ownPondDucks >= 100)
  }
})
