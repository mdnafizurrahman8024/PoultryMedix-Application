// Medicine-use research (phase 3): the same totals on web and Android, and the privacy rules of the migration.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { RESEARCH_COLUMNS } from '../src/lib/outbreakReport.js'
import { fillMonths, readMedicineUse, topRows, USE_EXPORT_COLUMNS } from '../src/lib/medicineUse.js'
import { DATA_SOURCES, dataSourceKey } from '../src/lib/dataSources.js'
import { signCodesOf } from '../src/lib/dxSigns.js'
import { withEnglishMedicineName } from '../src/lib/medicineNamesBn.js'
import { buildPatientFlockData } from '../src/lib/prescriptionSync.js'
import { PRESCRIBER_TYPES, PRODUCTION_TYPES } from '../src/lib/rxAudit.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const { reply, expected } = JSON.parse(read('./fixtures/medicineUse.json'))

test('totals, share without a vet, WHO groups and months', () => {
  const use = readMedicineUse(reply)
  assert.equal(use.antibiotics, expected.antibiotics)
  assert.equal(use.medicines, expected.medicines)
  assert.deepEqual(use.withoutVet, expected.withoutVet)
  assert.equal(use.banned, expected.banned)
  assert.deepEqual(Object.fromEntries(use.tiers.map((tier) => [tier.key, tier.count])), expected.tiers)
  assert.deepEqual(Object.fromEntries(use.tiers.map((tier) => [tier.key, tier.percentage])), expected.tierPercent)
  assert.deepEqual(use.byAntibiotic.map((row) => row.key), expected.topAntibiotics)
  assert.equal(use.byAntibiotic.at(-1).count, expected.rest)
  assert.deepEqual(use.bySource.map((row) => row.key), ['app', 'vet', 'contribute'])
  assert.equal(use.bySign[0].key, 'rales')
  assert.deepEqual(use.byMonth.map((row) => [row.key, row.count]), expected.months)
})

test('no data or odd data never shows a number', () => {
  for (const raw of [null, undefined, {}, [], { antibiotic: 'x', total: [{ key: 'antibiotic', count: 'many' }] }]) {
    const use = readMedicineUse(raw)
    assert.equal(use.hasData, false)
    assert.equal(use.withoutVet.known, false)
    assert.deepEqual(use.byMonth, [])
  }
  // The groups without a vet may all be hidden ones: unknown as well.
  assert.equal(readMedicineUse({ total: [{ key: 'antibiotic', count: 4 }], prescriber: [{ key: 'registered_vet', count: 3 }] }).withoutVet.known, false)
  assert.deepEqual(readMedicineUse({ total: [{ key: 'antibiotic', count: 4 }], prescriber: [{ key: 'registered_vet', count: 4 }] }).withoutVet, { count: 0, percentage: 0, atLeast: false, known: true })
  // Only hidden prescriber groups: the share is unknown, not 0 %.
  assert.equal(readMedicineUse({ total: [{ key: 'antibiotic', count: 4 }] }).withoutVet.known, false)
})

test('a left-out month is a gap, also over the new year; nine rows need no "all others"', () => {
  assert.deepEqual(fillMonths([{ key: '2027-02', count: 3 }, { key: '2026-11', count: 4 }, { key: 'bad', count: 1 }]).map((row) => [row.key, row.count]), [['2026-11', 4], ['2026-12', null], ['2027-01', null], ['2027-02', 3]])
  const rows = Array.from({ length: 9 }, (_, i) => ({ key: `k${i}`, count: 9 - i }))
  assert.equal(topRows(rows).length, 9)
})

test('every shown group has a label in both languages', () => {
  const panel = read('../src/veterinary/MedicineUsePanel.jsx')
  for (const lang of ['bn', 'en']) {
    const texts = JSON.parse(read(`../src/locales/${lang}/translation.json`))
    const keys = [...new Set([...panel.matchAll(/'(mu[A-Z]\w*)'/g)].map((match) => match[1]))]
    assert.ok(keys.length > 20)
    for (const key of [...keys, ...PRESCRIBER_TYPES.map((type) => `rxPrescriber_${type}`), ...PRODUCTION_TYPES.map((type) => `rxProduction_${type}`), ...DATA_SOURCES.map(dataSourceKey), 'dataSourceTitle', 'rxProduction_layer', 'muDisease_other', 'muDisease_not_said', 'muKind_other', 'muKind_not_in_database', ...Array.from({ length: 12 }, (_, i) => `muMonth_${String(i + 1).padStart(2, '0')}`)]) {
      assert.ok(texts[key], `${lang} ${key}`)
    }
  }
})

test('signs of a prescription or contribution are kept as codes, never as text', () => {
  const lexicon = JSON.parse(read('../src/data/dxSignLexicon.json'))
  assert.deepEqual(signCodesOf(lexicon, ['bloody droppings'], 'gasping, no diarrhoea'), ['bloody_droppings', 'gasping'])
  assert.deepEqual(signCodesOf(lexicon, 'রক্তমিশ্রিত পায়খানা'), ['bloody_droppings'])
  assert.deepEqual(signCodesOf(null, 'gasping'), [])
  assert.deepEqual(signCodesOf(lexicon, [], ''), [])
  // Every sign chip of both languages is read back as its own code.
  for (const sign of lexicon.signs) for (const words of [sign.en, sign.bn]) assert.ok(signCodesOf(lexicon, [words]).includes(sign.code), `${sign.code}: ${words}`)
  assert.deepEqual(buildPatientFlockData({ signCodes: ['gasping', ''] }).signCodes, ['gasping'])
  assert.deepEqual(buildPatientFlockData({}).signCodes, [])
})

test('a medicine typed in Bangla gets its English name as well', () => {
  assert.equal(withEnglishMedicineName(' Doxycycline '), 'Doxycycline')
  assert.match(withEnglishMedicineName('ডক্সিসাইক্লিন'), /\(doxycycline\)$/)
  assert.equal(withEnglishMedicineName('অজানা ওষুধ'), 'অজানা ওষুধ')
})

test('migration: three sources, consenting people only, groups of 3, no rows for clients', () => {
  const sql = read('../supabase/migrations/202701010001_medicine_use_research.sql')
  const body = (name) => sql.slice(sql.indexOf(`function public.${name}(`), sql.indexOf('$$;', sql.indexOf(`function public.${name}(`)))
  const count = (name, pattern) => (body(name).match(pattern) || []).length
  // Every source asks for consent; a prescription also for the linked farmer's.
  assert.equal(count('rx_use_rows', /p\.research_consent/g), 3)
  assert.equal(count('rx_use_rows', /farmer_id is null or exists \(select 1 from public\.profiles q where q\.id = f\.farmer_id and q\.research_consent\)/g), 1)
  assert.equal(count('dx_case_rows', /p\.research_consent/g), 3)
  assert.equal(count('dx_case_rows', /q\.research_consent/g), 1)
  for (const name of ['rx_use_rows', 'dx_case_rows']) {
    assert.match(body(name), /r\.status = 'approved'/)
    assert.match(body(name), /c\.status = 'verified'/)
  }
  assert.match(body('rx_use_rows'), /c\.topic <> 'Bacterial Culture & AST Results'/)
  assert.match(body('dx_case_rows'), /not l\.is_local_test/)
  assert.match(body('dx_outbreak_summary'), /having count\(distinct c\.user_id\) >= 3/)
  assert.match(body('dx_research_export'), /having count\(distinct b\.user_id\) >= 3/)
  assert.match(body('dx_research_export'), /'service_role' or [\s\S]*= 'admin'/)
  assert.match(body('rx_use_rows'), /l\.purpose = 'treatment'\s+and l\.use_status = 'given'/)
  assert.match(body('rx_use_summary'), /having count\(distinct f\.user_id\) >= 3/)
  assert.match(body('rx_use_summary'), /join public\.profiles p on p\.id = l\.user_id and p\.research_consent/)
  assert.match(body('rx_use_export'), /having count\(distinct r\.user_id\) >= 3/)
  assert.match(body('rx_use_export'), /'service_role' or [\s\S]*= 'admin'/)
  for (const line of ['rx_use_rows(integer, text[], text)', 'dx_case_rows(integer, text)', 'dx_research_export(integer, text[])', 'rx_medicine_names()', 'rx_json_object(text)', 'rx_use_export(integer, text[])', 'rx_disease_slug(text)', 'rx_plain_text(text)']) {
    assert.ok(sql.includes(`revoke all on function public.${line} from public, anon, authenticated;`), line)
  }
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /upazila|latitude|longitude|transcription|search_query|email/)
  for (const column of RESEARCH_COLUMNS) assert.match(body('dx_research_export'), new RegExp(`\\n  ${column} `), column)
  for (const column of USE_EXPORT_COLUMNS) assert.match(body('rx_use_export'), new RegExp(`\\n  ${column} `), column)
  assert.match(body('set_research_consent'), /where id = auth\.uid\(\)/)
})
