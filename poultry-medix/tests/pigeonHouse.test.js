import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CAGE_ROWS, PIGEON_HOUSES, PIGEON_SIZES, PIGEON_USES, USE_START, pigeonDrawing, pigeonNeeds, pigeonNotes, pigeonParts, pigeonPlan, pigeonRules, readPigeon } from '../src/lib/pigeonHouse.js'
import { PIGEON_COATS, PIGEON_MODEL, buildPigeonScene } from '../src/lib/pigeonScene.js'
import { SHED_PALETTE, buildRenderList, frameCamera } from '../src/lib/shed3dScene.js'
import { BIRD_MODELS, projectBird } from '../src/lib/shedBirds.js'

const PAIRS = [1, 2, 3, 5, 6, 12, 13, 25, 26, 50, 77, 100, 168, 400, 1000]
const every = PIGEON_HOUSES.flatMap((house) => PAIRS.map((pairs) => pigeonPlan({ house, pairs })))
const texts = (l) => JSON.parse(readFileSync(new URL(`../src/locales/${l}/translation.json`, import.meta.url), 'utf8'))

test('odd input becomes a safe choice', () => {
  for (const raw of [null, 5, 'x', [], {}, { use: 'zoo', pairs: NaN, house: 1, size: null }]) assert.deepEqual(readPigeon(raw), { use: 'family', ...USE_START.family, size: 'medium' })
  assert.equal(readPigeon({ pairs: -4 }).pairs, 1)
  assert.equal(readPigeon({ pairs: 1e9 }).pairs, 1000)
  for (const use of PIGEON_USES) assert.deepEqual(readPigeon({ use }), { use, ...USE_START[use], size: 'medium' })
})

test('every house keeps the sourced space for every pair', () => {
  for (const p of every) {
    const name = `${p.house} ${p.pairs}`
    if (p.house === 'khop') {
      assert.ok(p.boxes >= p.pairs * 2, name)
      assert.ok(p.tiers >= 1 && p.tiers <= 4 && p.cols * p.tiers <= 24, name)
    } else if (p.house === 'loft') {
      assert.ok(p.floorPerPair >= 4, name)
      assert.ok(p.perRoom <= 25 && p.perRoom * p.rooms >= p.pairs, name)
      assert.ok(p.nestCols * p.nestTiers >= p.perRoom * 2, name)
      assert.ok(p.nestCols * p.cellW <= p.roomL && 0.7 + p.nestTiers * p.cellH <= p.wallFt, name)
      assert.ok(p.penFt >= 15 && p.penFt <= 30, name)
      assert.ok(p.floorPerPair * (p.wallFt + 1.2) >= 27, `${name}: air`)
    } else {
      assert.ok(p.spare >= 1 && p.cages === p.pairs + p.spare, name)
      assert.ok(p.rows <= CAGE_ROWS && p.cols * p.cellW + 6 <= p.roomL, name)
    }
  }
})

test('feed and squabs', () => {
  assert.deepEqual(pigeonNeeds({ pairs: 5, size: 'medium' }), { feedKgDay: [0.35, 0.5], feedKgMonth: [10.5, 15], gritKgYear: 13.5, squabsYear: [50, 120] })
  assert.deepEqual(pigeonNeeds({ pairs: 1, size: 'small' }).feedKgDay, [0.04, 0.06])
})

test('drawing and 3D of every house are whole numbers of known things', () => {
  for (const p of every) {
    const name = `${p.house} ${p.pairs}`
    const d = pigeonDrawing(p)
    assert.ok(d.w > 0 && d.h > 0 && d.shapes.length < 400, name)
    for (const s of d.shapes) {
      assert.ok(!JSON.stringify(s).includes('null') || s.k === 'tag', name)
      for (const c of [s.fill, s.stroke]) if (c) assert.ok(SHED_PALETTE.day[c] && SHED_PALETTE.night[c], `${name} ${c}`)
    }
    const parts = pigeonParts(p)
    assert.ok(parts.flat >= 1 && parts.solid <= parts.all, name)
    for (const roof of ['cut', 'full', 'off']) {
      for (const night of [false, true]) {
        const scene = buildPigeonScene({ plan: p, roof, night })
        assert.ok(scene.flock.birds.length <= 700, `${name}: ${scene.flock.birds.length} birds`)
        assert.ok(scene.flock.birds.length <= p.birds, `${name}: more birds than the farmer has (${scene.flock.birds.length})`)
        if (night) assert.ok(!scene.flock.birds.some((b) => b.flies), `${name}: flies at night`)
        for (const it of scene.items) for (const c of [it.fill, it.stroke, it.color]) if (c) assert.ok(SHED_PALETTE.day[c], `${name} ${c}`)
        for (const [w, h] of [[340, 300], [900, 520]]) {
          const { list } = buildRenderList(scene, frameCamera(scene, 'reset', w, h), w, h, 4)
          assert.ok(list.length > 30, name)
          for (const r of list) for (const v of Object.values(r)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${name} ${r.type}`)
        }
      }
    }
  }
})

test('a pigeon has the fields of the other birds and flies with its wings out', () => {
  assert.deepEqual(Object.keys(PIGEON_MODEL).sort(), Object.keys(BIRD_MODELS.Sonali).sort())
  assert.ok(Math.abs(PIGEON_COATS.reduce((n, c) => n + c.share, 0) - 1) < 1e-9)
  const scene = buildPigeonScene({ plan: pigeonPlan({ house: 'khop', pairs: 12 }) })
  const bird = scene.flock.birds.find((b) => b.flies)
  const { view } = buildRenderList(scene, frameCamera(scene, 'reset', 900, 520), 900, 520, 0)
  const wide = []
  for (let time = 0; time < 2; time += 0.1) {
    const b = projectBird(view, scene.flock, bird, time)
    if (!b) continue
    assert.equal(b.shadow, null)
    assert.equal(b.legs, null)
    wide.push(b.key)
  }
  assert.ok(new Set(wide).size > 2, 'the wings beat')
})

test('no text is missing in either language', () => {
  for (const l of ['bn', 'en']) {
    const words = texts(l)
    const keys = [
      ...PIGEON_USES.map((x) => `pgUse_${x}`), ...PIGEON_SIZES.map((x) => `pgSize_${x}`),
      ...PIGEON_HOUSES.flatMap((x) => [`pgHouse_${x}`, `pgHouseCap_${x}`, `pgDraw_${x}`, `pgPart_${x}`]),
      ...every.flatMap((p) => [...pigeonNotes(p).map((x) => `pgNote_${x}`), ...pigeonRules(p).map((x) => `pgRule_${x}`)]),
      ...every.slice(0, 40).flatMap((p) => buildPigeonScene({ plan: p }).items.filter((it) => it.kind === 'label').map((it) => it.key)),
      ...every.flatMap((p) => pigeonDrawing(p).shapes.filter((s) => s.k === 'tag').map((s) => s.key)),
      ...['title', 'farmer', 'student', 'intern', 'vet'].map((x) => `rm_pigeon_${x}`),
    ]
    for (const k of new Set(keys)) assert.ok(words[k], `${l} ${k}`)
  }
})
