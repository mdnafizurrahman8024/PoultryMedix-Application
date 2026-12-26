// WHO importance classes and the "not an antibiotic" rule. The same cases run on Android
// (test/stewardship_test.dart).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { isSupplementName, medicineTier, miaTier } from '../src/lib/stewardship.js'

const cases = JSON.parse(readFileSync(new URL('./fixtures/stewardshipCases.json', import.meta.url), 'utf8'))
const kb = JSON.parse(readFileSync(new URL('../src/data/knowledgeBaseSnapshot.json', import.meta.url), 'utf8'))

test('each antibiotic has the class printed in the WHO list; anything else has none', () => {
  for (const [name, tier] of cases.tiers) assert.equal(miaTier(name), tier, name)
})

test('every antibiotic of the medicine database is classed, no anticoccidial is', () => {
  const none = kb.antimicrobials.filter((item) => !miaTier(item.generic_name)).map((item) => item.slug).sort()
  assert.deepEqual(none, cases.databaseWithoutTier)
})

test('a combination takes the class of its most important antibiotic', () => {
  assert.equal(medicineTier({ antimicrobials: [{ genericName: 'Doxycycline' }, { genericName: 'Colistin sulfate' }] }), 'HPCIA')
  assert.equal(medicineTier({ genericNames: ['Tylosin'] }), 'CIA')
  assert.equal(medicineTier({ genericNames: ['Paracetamol'] }), '')
  assert.equal(medicineTier({}), '')
})

test('only a name made wholly of vitamin / mineral words counts as a supplement', () => {
  for (const name of cases.supplements) assert.equal(isSupplementName(name), true, name)
  for (const name of cases.notSupplements) assert.equal(isSupplementName(name), false, name)
})
