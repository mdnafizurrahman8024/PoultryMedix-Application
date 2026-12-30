import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MEDICINE_CATEGORIES, buildMedicineList, dosesDiffer, filterMedicineList, showsMedicineList } from '../src/lib/medicineList.js'

const kb = JSON.parse(readFileSync(new URL('../src/data/knowledgeBaseSnapshot.json', import.meta.url), 'utf8'))
const list = buildMedicineList(kb)
const names = (rows) => rows.map((m) => m.name)

test('only the three vet roles get the list', () => {
  assert.deepEqual(['FARMER', '', undefined, 'GUEST', 'VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET'].map(showsMedicineList), [false, false, false, false, true, true, true])
})

test('every medicine is there once, in a known group, and every product is under one of them', () => {
  assert.equal(new Set(list.map((m) => m.key)).size, list.length)
  assert.ok(list.every((m) => m.name && MEDICINE_CATEGORIES.includes(m.category)))
  assert.equal(list.reduce((n, m) => n + m.brands.length, 0), kb.products.length)
  assert.ok(!names(list).some((n) => /not stated/i.test(n)))
})

test('banned medicines stand last and never carry a dose', () => {
  assert.deepEqual(names(list.slice(-3)), ['Chloramphenicol', 'Colistin', 'Nitrofurans'])
  assert.ok(list.slice(-3).every((m) => m.status === 'banned' && !m.dose && !m.brands.length))
  assert.deepEqual(names(filterMedicineList(list, '', 'banned')), names(list.slice(-3)))
})

test('found by generic, brand, company and Bangla name', () => {
  assert.deepEqual(names(filterMedicineList(list, 'renamox')), ['Amoxicillin'])
  assert.deepEqual(names(filterMedicineList(list, 'রেনামক্স')), ['Amoxicillin'])
  assert.ok(names(filterMedicineList(list, 'renata', 'anticoccidial')).includes('Toltrazuril'))
  assert.deepEqual(filterMedicineList(list, 'zzzz'), [])
})

test('doses that do not agree are flagged', () => {
  assert.equal(dosesDiffer('2.5 gm / L drinking water', '1 gm / 2 L D.W'), true)
  assert.equal(dosesDiffer('1 gm / 1–2 L', '1 gm / 2 L D.W'), false)
  assert.equal(dosesDiffer('0.05–0.1 ml / kg Body Weight', '1 gm / 2 L D.W'), true)
  assert.equal(dosesDiffer('1 ml / 2–4 L drinking water (10 mg/kg BW) for 3–5 days', '1 ml / 2 L D.W'), false)
  assert.deepEqual(names(list.filter((m) => m.differ)), ['Amoxicillin', 'Chlortetracycline', 'Doxycycline', 'Gentamicin', 'Neomycin', 'Tylosin', 'Tylvalosin'])
})
