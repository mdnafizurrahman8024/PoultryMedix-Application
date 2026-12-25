import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  FARM_TYPES_ON_MAP, FIXED_TYPES, MAP_MAX, MAP_RULES,
  addToMap, arrange, gapBetween, itemNumber, landDecimal, landFor, mapIssues, mapSizes, newFarmMap, placeTags, readFarmMap, rectOf, resizeLand, settle, sizeOf, windOver,
} from '../src/lib/farmMap.js'
import { buildFarmScene } from '../src/lib/farmScene.js'
import { SHED_PALETTE, blockRanks, buildRenderList, frameCamera } from '../src/lib/shed3dScene.js'
import { calculateShedDesign } from '../src/lib/farmBlueprintData.js'
import { outdoorPlan } from '../src/lib/rearingSystem.js'

function sizesFor(farmType, flockSize, system = 'closed', ownPondDecimal = 0) {
  const d = calculateShedDesign({ flockSize, farmType, system })
  return mapSizes({ lengthFt: d.lengthFt, widthFt: d.widthFt, ec: d.activeType === 'ec', plan: outdoorPlan({ system, farmType, flock: flockSize, lengthFt: d.lengthFt, widthFt: d.widthFt, ownPondDecimal }) })
}
const CASES = [['Broiler', 200, 'closed'], ['Broiler', 1000, 'closed'], ['Layer', 1000, 'semi'], ['Duck', 200, 'pond'], ['Duck', 500, 'pond'], ['Duck', 2000, 'semi'], ['Layer', 10000, 'closed'], ['Quail', 300, 'semi']]

test('a new map keeps every distance, for small and big farms of every system', () => {
  for (const [type, flock, system] of CASES) {
    const sizes = sizesFor(type, flock, system)
    const { land, items } = newFarmMap(sizes)
    assert.deepEqual(mapIssues(items, land, sizes), [], `${type} ${flock} ${system}`)
    assert.equal(items.some((it) => it.type === 'pond'), system === 'pond')
    for (const it of items) {
      const r = rectOf(it, sizes)
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= land.l && r.y + r.h <= land.w, it.type)
    }
  }
})

test('two sheds, a chick house and a home: the suggested land keeps every distance', () => {
  for (const [type, flock, system] of CASES) {
    const sizes = sizesFor(type, flock, system)
    let map = newFarmMap(sizes)
    for (const add of ['shed', 'chick', 'home']) map = addToMap(map, add, sizes)
    const best = landFor(map.items, sizes)
    assert.ok(best.ok, `${type} ${flock} ${system}`)
    assert.deepEqual(mapIssues(best.items, best.land, sizes), [])
    assert.ok(landDecimal(best.land) >= landDecimal(newFarmMap(sizes).land))
  }
})

test('a pit beside the shed, an overlap and a turned shed are all told', () => {
  const sizes = sizesFor('Broiler', 1000)
  const land = { l: 400, w: 300 }
  const shed = { id: 'shed-1', type: 'shed', x: 100, y: 100, rot: false }
  const pit = { id: 'pit-1', type: 'pit', x: 160, y: 110, rot: false }
  const [gap] = mapIssues([shed, pit], land, sizes)
  assert.equal(gap.kind, 'gap')
  assert.equal(gap.rule, 'pitShed')
  assert.equal(gap.ft, 10)
  assert.equal(gap.need, 100)
  assert.equal(mapIssues([shed, { ...pit, x: 110 }], land, sizes)[0].kind, 'overlap')
  assert.deepEqual(mapIssues([{ ...shed, rot: true }], land, sizes).map((i) => i.kind), ['axis'])
  assert.deepEqual(mapIssues([{ ...shed, rot: true }], land, { ...sizes, ec: true }), [])
  assert.deepEqual(mapIssues([shed], { l: 40, w: 300 }, sizes).map((i) => i.kind), ['out'])
})

test('sheds are measured house to house, so a yard between them does not count as too close', () => {
  const sizes = sizesFor('Layer', 1000, 'semi')
  const land = { l: 400, w: 400 }
  const a = { id: 'shed-1', type: 'shed', x: 10, y: 10, rot: false }
  const b = { id: 'shed-2', type: 'shed', x: 10, y: 10 + sizes.widthFt + 59, rot: false }
  assert.deepEqual(mapIssues([a, b], land, sizes), [])
  assert.equal(mapIssues([a, { ...b, y: b.y - 5 }], land, sizes)[0].rule, 'shedShed')
})

test('wind: the south wind of summer and the north wind of winter', () => {
  const sizes = sizesFor('Broiler', 1000)
  const shed = { id: 's', type: 'shed', x: 100, y: 150, rot: false }
  const pit = (x, y) => ({ id: 'p', type: 'pit', x, y, rot: false })
  assert.equal(windOver(pit(110, 290), shed, sizes), 'summer')
  assert.equal(windOver(pit(110, 10), shed, sizes), 'winter')
  assert.equal(windOver(pit(10, 150), shed, sizes), null)
  assert.equal(windOver(shed, pit(110, 290), sizes), null)
})

test('arranging again leaves the gate, well, pond and home where the farmer has them', () => {
  const sizes = sizesFor('Duck', 200, 'pond')
  const start = newFarmMap(sizes)
  const map = addToMap(start, 'home', sizes)
  const moved = map.items.map((it) => (it.type === 'gate' ? settle({ ...it, x: 300, y: 40 }, map.land, sizes) : it))
  const out = arrange(moved, map.land, sizes)
  assert.deepEqual(out.map((it) => it.id), moved.map((it) => it.id))
  for (const it of moved) if (FIXED_TYPES.includes(it.type)) assert.deepEqual(out.find((p) => p.id === it.id), it)
})

test('a gate always sits on the nearest edge and things stay on the land', () => {
  const sizes = sizesFor('Broiler', 1000)
  const land = { l: 200, w: 150 }
  const gate = (x, y) => settle({ id: 'g', type: 'gate', x, y, rot: false }, land, sizes)
  assert.deepEqual([gate(90, 140).y, gate(90, 140).rot], [147, false])
  assert.deepEqual([gate(90, 2).y, gate(90, 2).rot], [0, false])
  assert.deepEqual([gate(1, 70).x, gate(1, 70).rot], [0, true])
  assert.deepEqual([gate(195, 70).x, gate(195, 70).rot], [197, true])
  const shed = settle({ id: 's', type: 'shed', x: 900, y: -40, rot: false }, land, sizes)
  assert.deepEqual([shed.x, shed.y], [land.l - sizes.lengthFt, 0])
})

test('land of another size: the gate keeps its side and nothing falls off', () => {
  const sizes = sizesFor('Broiler', 1000)
  const map = newFarmMap(sizes)
  const big = resizeLand(map, { l: 900, w: 700 }, sizes)
  const gate = big.items.find((it) => it.type === 'gate')
  assert.deepEqual([gate.y, gate.rot], [697, false])
  assert.deepEqual(big.items.filter((it) => it.type !== 'gate'), map.items.filter((it) => it.type !== 'gate'))
  assert.deepEqual(resizeLand(big, map.land, sizes), map)
  for (const it of resizeLand(map, { l: 90, w: 60 }, sizes).items) {
    const r = rectOf(it, sizes)
    assert.ok(r.x + r.w <= 90 && r.y + r.h <= 60, it.type)
  }
})

test('pond size: the ducks of every shed, or the figure of the farmer', () => {
  const sizes = sizesFor('Duck', 200, 'pond')
  const area = (it, sheds) => {
    const s = sizeOf(it, sizes, sheds)
    return (s.w * s.h) / 435.6
  }
  const pond = { id: 'p', type: 'pond', x: 0, y: 0, rot: false }
  assert.ok(Math.abs(area(pond, 1) - 83) < 1)
  assert.ok(Math.abs(area(pond, 2) - 166) < 1.5)
  assert.ok(Math.abs(area({ ...pond, dec: 25 }, 2) - 25) < 1)
})

test('there are never more things than the map allows, and numbers follow the order', () => {
  const sizes = sizesFor('Broiler', 200)
  let map = newFarmMap(sizes)
  for (let i = 0; i < 12; i += 1) map = addToMap(map, 'shed', sizes)
  for (const type of FARM_TYPES_ON_MAP) map = addToMap(map, type, sizes)
  for (const type of FARM_TYPES_ON_MAP) assert.ok(map.items.filter((it) => it.type === type).length <= MAP_MAX[type], type)
  assert.equal(itemNumber(map.items, 'shed-3'), 3)
  assert.equal(itemNumber(map.items, 'gate-1'), 0)
  assert.equal(new Set(map.items.map((it) => it.id)).size, map.items.length)
})

test('a broken saved map is never used', () => {
  for (const bad of [null, 5, {}, { items: [] }, { land: { l: 5, w: 5 }, items: [{ id: 'a', type: 'shed' }] }, { land: { l: 200, w: 200 }, items: [{ id: 'a', type: 'castle' }] }]) assert.equal(readFarmMap(bad), null)
  const good = readFarmMap(JSON.parse(JSON.stringify({ land: { l: 200, w: 200 }, items: [{ id: 'shed-1', type: 'shed', x: 'x', y: 4.6, rot: 1 }, { id: 'shed-1', type: 'pit' }, { id: 'pond-1', type: 'pond', x: 1, y: 1, dec: 12 }] })))
  assert.deepEqual(good.items, [{ id: 'shed-1', type: 'shed', x: 0, y: 5, rot: false }, { id: 'pond-1', type: 'pond', x: 1, y: 1, rot: false, dec: 12 }])
})

test('gap between rectangles and places of the names', () => {
  assert.equal(gapBetween({ x: 0, y: 0, w: 10, h: 10 }, { x: 13, y: 14, w: 5, h: 5 }).ft, 5)
  assert.equal(gapBetween({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 5, h: 5 }).ft, 0)
  const spots = placeTags([{ x: 50, y: 50, w: 30, h: 30, tw: 60, th: 15 }, { x: 50, y: 82, w: 30, h: 30, tw: 60, th: 15 }], 200, 200)
  assert.ok(spots.every(Boolean))
  const box = { x: 100, y: 100, w: 30, h: 30, tw: 20, th: 15 }
  assert.equal(placeTags([box], 200, 200)[0].y, 100)
  assert.ok(placeTags([{ ...box, mark: true }], 200, 200)[0].y > 120) // never over the icon of a mark
  assert.ok(Math.abs(spots[0].y - spots[1].y) >= 15 || Math.abs(spots[0].x - spots[1].x) >= 60)
})

test('3D: a store in front of a long shed is drawn after it, from every side', () => {
  const shed = { x0: 0, y0: 0, x1: 200, y1: 30 }
  const store = { x0: 180, y0: -20, x1: 194, y1: -8 }
  const south = blockRanks([shed, store], [20, -300, 200])
  assert.ok(south[1] > south[0])
  const north = blockRanks([shed, store], [20, 300, 200])
  assert.ok(north[1] < north[0])
  assert.deepEqual([...blockRanks([shed, store, shed], [0, -50, 9])].sort(), [0, 1, 2])
})

test('3D farm: only known colours, finite numbers, a label for every thing and no birds out at night', () => {
  for (const [type, flock, system] of CASES) {
    const sizes = sizesFor(type, flock, system)
    let map = newFarmMap(sizes)
    for (const add of ['shed', 'chick', 'home', 'pond']) map = addToMap(map, add, sizes)
    const scene = buildFarmScene({ map, sizes, wind: 'winter' })
    for (const [w, h] of [[340, 340], [900, 560]]) {
      const { list } = buildRenderList(scene, frameCamera(scene, 'reset', w, h), w, h, 2)
      assert.equal(list.filter((it) => it.type === 'label').length, map.items.length)
      assert.ok(list.some((it) => it.type === 'streak'))
      for (const it of list) {
        for (const c of [it.fill, it.color, it.stroke, it.top]) if (c) assert.ok(SHED_PALETTE.day[c] && SHED_PALETTE.night[c], c)
        for (const v of [...(it.pts ?? []).flatMap((p) => [p.x, p.y]), ...(it.xy ?? []), it.depth]) assert.ok(Number.isFinite(v))
      }
    }
    const balls = (s) => s.items.filter((it) => it.kind === 'ball').length
    if (sizes.yardFt > 0) assert.ok(balls(scene) > balls(buildFarmScene({ map, sizes, birdsOut: false })))
  }
})

test('every rule, thing and warning has a text in both languages', () => {
  for (const lang of ['bn', 'en']) {
    const words = JSON.parse(readFileSync(new URL(`../src/locales/${lang}/translation.json`, import.meta.url), 'utf8'))
    const keys = [...MAP_RULES.map((r) => `fpMapRule_${r.id}`), ...FARM_TYPES_ON_MAP.map((x) => `fpFarmItem_${x}`), ...['gap', 'overlap', 'out', 'axis', 'wind_summer', 'wind_winter'].map((x) => `fpIssue_${x}`), ...['title', 'farmer', 'student', 'intern', 'vet'].map((x) => `rm_farmmap_${x}`)]
    for (const k of keys) assert.ok(words[k], `${lang} ${k}`)
  }
})
