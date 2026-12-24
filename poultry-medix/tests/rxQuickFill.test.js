import test from 'node:test'
import assert from 'node:assert/strict'
import { bdPlaceLabel, searchBdPlaces } from '../src/data/bangladeshLocations.js'
import { RX_SIGN_CODES, followUpDate, recentFarmers, recentMedicines, searchDiseases, searchMedicines } from '../src/lib/rxQuickFill.js'
import lexicon from '../src/data/dxSignLexicon.json' with { type: 'json' }

const ids = (query, limit) => searchBdPlaces(query, limit).map((p) => [p.upazila, p.district].filter(Boolean).join('/'))

test('places: one search finds districts and upazilas in both languages', () => {
  assert.equal(ids('bogra')[0], 'Bogura')
  assert.equal(ids('বগুড়া')[0], 'Bogura')
  assert.equal(ids('bog')[0], 'Bogura')
  assert.ok(ids('sherpur').includes('Sherpur'))
  assert.ok(ids('sherpur').includes('Sherpur/Bogura'))
  assert.equal(ids('sherpur bogura')[0], 'Sherpur/Bogura')
  assert.equal(ids('শেরপুর বগুড়া')[0], 'Sherpur/Bogura')
  assert.equal(ids('শেরপুর উপজেলা, বগুড়া জেলা')[0], 'Sherpur/Bogura')
  assert.ok(ids('bogura', 20).length > 5, 'a district is followed by its upazilas')
  assert.deepEqual(ids(''), [])
  assert.deepEqual(ids('zzzz'), [])
})

test('places: the label follows the language, typed places stay', () => {
  assert.equal(bdPlaceLabel('Bogura', 'Sherpur', 'en'), 'Sherpur, Bogura')
  assert.equal(bdPlaceLabel('Bogura', 'Sherpur', 'bn').normalize('NFC'), 'শেরপুর, বগুড়া'.normalize('NFC'))
  assert.equal(bdPlaceLabel('', 'Char Village', 'bn'), 'Char Village')
  assert.equal(bdPlaceLabel('', '', 'bn'), '')
})

const rows = [
  { created_at: '2026-12-01T00:00:00Z', patient_flock_data: { farmerName: 'Rahim', farmName: 'A Farm', district: 'Bogura', upazila: 'Sherpur', birdType: 'Broiler', flockSize: '900', age: '20 days' }, medications: [{ name: 'Drug A', dose: '5 mg/kg', duration: '3 Days', withdrawal: '5 days', frequency: 'Once daily', route: 'Drinking Water' }] },
  { created_at: '2026-12-10T00:00:00Z', patient_flock_data: { farmerName: 'Karim', birdType: 'Layer' }, medications: [{ name: 'Drug A', dosage: '9 mg/kg', duration: '7', durationType: 'Days' }, { name: 'Drug B', dosage: '1 g/L' }] },
  { timestamp: '2026-12-05T00:00:00Z', farmerName: 'rahim', farmName: 'a farm', birdType: 'Layer', medications: [] },
]

test('recent farmers: newest first, each once, without the numbers that change', () => {
  const list = recentFarmers(rows)
  assert.deepEqual(list.map((f) => f.farmerName), ['Karim', 'rahim'])
  assert.deepEqual(Object.keys(list[0]).sort(), ['birdType', 'district', 'farmName', 'farmerName', 'upazila'])
  assert.equal(recentFarmers(rows, 1).length, 1)
  assert.deepEqual(recentFarmers(null), [])
  assert.equal(recentFarmers([{ createdAt: '2026-12-02', prescription: { farmerName: 'Draft Farmer' } }])[0].farmerName, 'Draft Farmer')
})

test('recent medicines: a dose is reused only for the same kind of bird', () => {
  const broiler = recentMedicines(rows, { birdType: 'broiler' })
  assert.deepEqual([broiler[0].name, broiler[0].dosage, broiler[0].duration, broiler[0].withdrawal], ['Drug A', '5 mg/kg', '3', '5 days'])
  const b = broiler.find((m) => m.name === 'Drug B')
  assert.deepEqual([b.dosage, b.duration, b.withdrawal, b.sameBird], ['', '', '', false])
  assert.equal(recentMedicines(rows, { birdType: 'Layer' })[0].dosage, '9 mg/kg')
  assert.ok(recentMedicines(rows).every((m) => m.dosage === '' && m.withdrawal === ''), 'no bird chosen: no dose')
})

test('diseases and medicines are found by either name', () => {
  const diseases = { infectious_bursal_disease: { name_en: 'Infectious Bursal Disease', name_bn: 'গামবোরো (আইবিডি)', aliases: ['gumboro'] }, coccidiosis: { name_en: 'Coccidiosis', name_bn: 'ককসিডিওসিস' } }
  assert.equal(searchDiseases(diseases, 'gumb', 'bn')[0].name, 'গামবোরো (আইবিডি)')
  assert.equal(searchDiseases(diseases, 'bursal', 'en')[0].slug, 'infectious_bursal_disease')
  assert.deepEqual(searchDiseases(diseases, 'Coccidiosis', 'en'), [], 'already chosen')
  const meds = [{ tradeName: 'Zeta', genericName: 'Amoxicillin' }, { tradeName: 'Amoxi', genericName: 'Amoxicillin' }]
  assert.deepEqual(searchMedicines(meds, 'amox').map((m) => m.tradeName), ['Amoxi', 'Zeta'])
})

test('sign chips use codes of the shared word list; follow-up is a local date', () => {
  const codes = new Set(lexicon.signs.map((s) => s.code))
  assert.deepEqual(RX_SIGN_CODES.filter((c) => !codes.has(c)), [])
  assert.equal(followUpDate(7, new Date(2026, 11, 28, 23, 30)), '2027-01-04')
})
