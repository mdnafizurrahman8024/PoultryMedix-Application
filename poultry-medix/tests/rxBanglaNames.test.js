// Medicine names typed in Bangla: found by sound, always asked, never matched by themselves.
// The Android app has the same cases in test/rx_bangla_names_test.dart. Run: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { MEDICINE_NAMES_BN } from '../src/lib/medicineNamesBn.js'
import { autocompleteMedicines, buildIndex, matchMedicine, previewMatch, suggestMedicines } from '../src/lib/rxAudit.js'

const index = buildIndex(JSON.parse(readFileSync(new URL('../src/data/knowledgeBaseSnapshot.json', import.meta.url), 'utf8')))

test('every database name has a Bangla spelling and is found by it', () => {
  for (const name of [...index.tradeLabels.values(), ...index.kb.antimicrobials.map((item) => item.generic_name)]) {
    for (const spelling of MEDICINE_NAMES_BN[name.toLowerCase()] || ['']) {
      assert.ok(suggestMedicines(index, spelling).some((item) => item.name === name), `${name}: ${spelling}`)
    }
  }
})

test('near Bangla spellings offer the right name first', () => {
  assert.equal(suggestMedicines(index, 'ডক্সিভেট')[0]?.name, 'Doxivet')
  assert.equal(suggestMedicines(index, 'ডক্সিভেত')[0]?.name, 'Doxivet')
  assert.equal(suggestMedicines(index, 'ডোক্সি ভেট')[0]?.name, 'Doxivet')
  assert.equal(suggestMedicines(index, 'এনরোসিন')[0]?.name, 'Enrocin')
  assert.equal(suggestMedicines(index, 'ইনরোসিন')[0]?.name, 'Enrocin')
  assert.equal(suggestMedicines(index, 'নাপা')[0]?.name, 'Napa Vet')
  assert.equal(suggestMedicines(index, 'এমোক্সিসিলিন')[0]?.name, 'Amoxicillin')
  assert.equal(suggestMedicines(index, 'ক্লোরামফেনিকল')[0]?.name, 'Chloramphenicol')
  assert.equal(suggestMedicines(index, 'ডক্সিসাইকিন')[0]?.name, 'Doxycycline')
})

test('other Bangla words offer nothing', () => {
  for (const word of ['পানি', 'ভিটামিন', 'আমার মুরগি', 'ভেট', '']) assert.deepEqual(suggestMedicines(index, word), [], word)
})

test('a Bangla name is offered in Bangla and never matched without asking', () => {
  assert.equal(matchMedicine(index, 'ডক্সিভেট').method, 'none')
  const preview = previewMatch(index, 'ডক্সিভেট')
  assert.equal(preview.method, 'none')
  assert.equal(preview.suggestions.length, 1)
  assert.equal(preview.suggestions[0].nameBn, 'ডক্সিভেট')
  assert.deepEqual(preview.suggestions[0].genericNamesBn, ['ডক্সিসাইক্লিন'])
  assert.deepEqual(preview.suggestions[0].genericNames, ['Doxycycline'])
  assert.equal(previewMatch(index, 'Doxvit').suggestions[0].nameBn, undefined)
})

test('typing in Bangla lists names, banned ones marked', () => {
  assert.ok(autocompleteMedicines(index, 'ডক্সি').some((item) => item.name === 'Doxivet' && item.nameBn === 'ডক্সিভেট'))
  assert.equal(autocompleteMedicines(index, 'ক্লোরামফে')[0].banned, true)
  assert.deepEqual(autocompleteMedicines(index, 'ভেট'), [])
})
