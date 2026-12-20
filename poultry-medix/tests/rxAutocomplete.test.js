// Search-box suggestions and the "antibiotic → ask why" classification, against the verified offline
// snapshot only (same rules as Android autocompleteMedicines / classifyMedicine). Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { autocompleteMedicines, buildIndex, classifyMedicine } from '../src/lib/rxAudit.js'

const kb = JSON.parse(readFileSync(new URL('../src/data/knowledgeBaseSnapshot.json', import.meta.url), 'utf8'))
const index = buildIndex(kb)
const names = (input) => autocompleteMedicines(index, input).map((item) => item.name.toLowerCase())

test('autocomplete: needs 2+ characters and ignores case and extra spaces', () => {
  assert.deepEqual(autocompleteMedicines(index, ''), [])
  assert.deepEqual(autocompleteMedicines(index, 'e'), [])
  const lower = names('enro')
  assert.ok(lower.includes('enrocin'), lower.join(', '))
  assert.deepEqual(names('  ENRO  '), lower)
})

test('autocomplete: brand suggestions carry the verified generic; prefix matches rank first', () => {
  const list = autocompleteMedicines(index, 'enrocin')
  assert.equal(list[0].name.toLowerCase(), 'enrocin')
  assert.equal(list[0].kind, 'brand')
  assert.ok(list[0].antimicrobial)
  assert.ok(list[0].genericNames.some((name) => /enrofloxacin/i.test(name)))
})

test('autocomplete: banned generics are flagged, unknown text gives nothing', () => {
  const colistin = autocompleteMedicines(index, 'colis').find((item) => item.kind === 'generic' && /colistin/i.test(item.name))
  assert.ok(colistin, 'colistin suggested')
  assert.equal(colistin.banned, true)
  assert.deepEqual(autocompleteMedicines(index, 'zzqxw'), [])
  assert.ok(autocompleteMedicines(index, 'a', { limit: 3 }).length <= 3)
})

test('classifyMedicine: antimicrobial / other / unknown from the database only', () => {
  assert.equal(classifyMedicine(index, 'Enrocin'), 'antimicrobial')
  assert.equal(classifyMedicine(index, 'Colistin'), 'antimicrobial')
  assert.equal(classifyMedicine(index, 'Renaspirin'), 'other')
  assert.equal(classifyMedicine(index, 'Totally Unknown Tonic'), 'unknown')
})
