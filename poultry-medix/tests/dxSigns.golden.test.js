// Golden cases for the multilingual sign reader; Android runs the same cases (test/dx_signs_test.dart).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fitsFlock, followUpQuestions, offTopicReason, readSigns, scoreSigns } from '../src/lib/dxSigns.js'

const root = path.resolve(import.meta.dirname, '..')
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
const lexicon = read('src/data/dxSignLexicon.json')
const reference = read('src/data/diseaseReferenceSnapshot.json')

for (const item of read('tests/fixtures/dxSignCases.json')) {
  test(`reads: ${item.text}`, () => {
    const signs = readSigns(lexicon, item.text)
    for (const code of item.present) assert.ok(signs.present.includes(code), `${code} missing from ${signs.present}`)
    if (!item.present.length) assert.deepEqual(signs.present, [])
    for (const code of item.notPresent || []) assert.ok(!signs.present.includes(code), code)
    for (const slug of item.notMentioned || []) assert.ok(!signs.mentioned.includes(slug), slug)
    for (const slug of item.among || []) assert.ok(scoreSigns(lexicon, signs).slice(0, 2).some((d) => d.slug === slug), slug)
    if (!item.anyTop) assert.equal(scoreSigns(lexicon, signs)[0]?.slug ?? null, item.top)
  })
}

for (const item of read('tests/fixtures/dxTopicCases.json')) {
  test(`topic: ${item.text || '(empty)'}`, () => assert.equal(offTopicReason(lexicon, item.text), item.reason))
}

test('the lexicon covers every reference disease and uses only defined codes and groups', () => {
  assert.deepEqual(Object.keys(lexicon.diseases).sort(), Object.keys(reference.diseases).sort())
  const codes = new Set(lexicon.signs.map((sign) => sign.code))
  for (const [slug, entry] of Object.entries(lexicon.diseases)) for (const code of [...entry.key, ...entry.other]) assert.ok(codes.has(code), `${slug}: ${code}`)
  for (const q of lexicon.questions) for (const code of q.covers) assert.ok(codes.has(code), code)
  for (const slug of Object.keys(lexicon.names)) assert.ok(reference.diseases[slug], slug)
  for (const sign of lexicon.signs) {
    assert.ok(sign.en && sign.bn, sign.code)
    for (const term of sign.terms) for (const group of term.match(/@\w+/g) || []) assert.ok(lexicon.groups[group.slice(1)], `${sign.code}: ${group}`)
  }
})

test('species and age limits follow the reference', () => {
  assert.equal(fitsFlock(lexicon.diseases.duck_viral_hepatitis, { species: 'broiler' }), false)
  assert.equal(fitsFlock(lexicon.diseases.duck_viral_hepatitis, { species: 'broiler', duck: true, ageDays: 10 }), true)
  assert.equal(fitsFlock(lexicon.diseases.pullorum_disease, { species: 'layer', ageDays: 200 }), false)
  assert.equal(fitsFlock(lexicon.diseases.coccidiosis, {}), true)
})

test('follow-up questions skip what was already described', () => {
  const codes = followUpQuestions(lexicon, readSigns(lexicon, 'bloody droppings, no cough')).map((q) => q.code)
  assert.ok(!codes.includes('droppings') && !codes.includes('breathing') && codes.includes('deaths'))
})
