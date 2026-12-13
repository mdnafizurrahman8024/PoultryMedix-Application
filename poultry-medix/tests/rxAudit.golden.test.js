// Golden cases for deterministic matching and the withdrawal audit, run against the offline snapshot
// (the same data as the Supabase seed). Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { auditAntimicrobial, buildIndex, matchMedicine, summarizeAudit } from '../src/lib/rxAudit.js'

const kb = JSON.parse(readFileSync(new URL('../src/data/knowledgeBaseSnapshot.json', import.meta.url), 'utf8'))
const index = buildIndex(kb)
const match = (name) => matchMedicine(index, name)
const slugOf = (name) => match(name).antimicrobials.map((item) => item.slug)
const auditFor = (name, productionType) => auditAntimicrobial(match(name).antimicrobials[0], { productionType })

test('banned drugs: colistin, nitrofurans and chloramphenicol are BANNED with no withdrawal days', () => {
  for (const name of ['Colistin', 'Colistin Sulphate', 'Furazolidone', 'Nitrofurazone', 'Chloramphenicol']) {
    const result = match(name)
    assert.notEqual(result.method, 'none', name)
    const audit = auditAntimicrobial(result.antimicrobials[0], { productionType: 'broiler' })
    assert.equal(audit.status, 'banned_bd', name)
    assert.equal(audit.alerts[0].code, 'banned_dgda', name)
    assert.equal(audit.withdrawal.meat, null, name)
    assert.match(summarizeAudit(audit, 'en'), /BANNED/)
    assert.match(summarizeAudit(audit, 'bn'), /নিষিদ্ধ/)
  }
})

test('trade names map deterministically to generics', () => {
  assert.deepEqual(slugOf('Enrocin'), ['enrofloxacin'])
  assert.equal(match('Enrocin').method, 'trade_exact')
  assert.deepEqual(slugOf('ENROCIN 10% Oral Solution Vet'), ['enrofloxacin'])
  assert.deepEqual(slugOf('Doxivet'), ['doxycycline'])
  assert.deepEqual(slugOf('Renamox'), ['amoxicillin'])
  assert.deepEqual(slugOf('Augment Vet'), ['amoxicillin_clavulanate'])
  assert.deepEqual(slugOf('Tylovet'), ['tylosin'])
  assert.deepEqual(slugOf('Renazuril'), ['toltrazuril'])
})

test('generic names, salts and combinations match', () => {
  assert.deepEqual(slugOf('Doxycycline Hyclate'), ['doxycycline'])
  assert.deepEqual(slugOf('tylosin tartrate'), ['tylosin'])
  assert.deepEqual(slugOf('Amoxicillin + Clavulanic Acid'), ['amoxicillin_clavulanate'])
  assert.deepEqual(slugOf('Trimethoprim + Sulfamethoxazole'), ['sulfamethoxazole_trimethoprim'])
})

test('handwriting slips match only when unambiguous', () => {
  const result = match('Doxycyclin')
  assert.equal(result.method, 'fuzzy')
  assert.deepEqual(result.antimicrobials.map((item) => item.slug), ['doxycycline'])
  assert.equal(match('Xq').method, 'none')
})

test('layer restrictions', () => {
  const enroLayer = auditFor('Enrofloxacin', 'layer_laying')
  assert.equal(enroLayer.status, 'kb_bd')
  assert.ok(enroLayer.alerts.some((item) => item.code === 'layer_prohibited'))
  assert.deepEqual(enroLayer.relevantTissues, ['meat', 'egg'])

  const enroBroiler = auditFor('Enrofloxacin', 'broiler')
  assert.ok(!enroBroiler.alerts.some((item) => item.code.startsWith('layer_')))
  assert.deepEqual(enroBroiler.relevantTissues, ['meat'])

  const enroPullet = auditFor('Enrofloxacin', 'layer_non_laying')
  assert.ok(enroPullet.alerts.some((item) => item.code === 'layer_rule_when_laying'))

  const gentaLayer = auditFor('Gentamicin', 'layer_laying')
  assert.ok(gentaLayer.alerts.some((item) => item.code === 'layer_not_recommended'))
})

test('withdrawal values come from the BD seed and are flagged for vet sign-off', () => {
  const tylosin = auditFor('Tylosin', 'broiler')
  assert.equal(tylosin.withdrawal.meat.days_min, 1)
  assert.equal(tylosin.withdrawal.meat.days_max, 3)
  assert.equal(summarizeAudit(tylosin, 'en'), 'Meat: 1–3 days · Eggs: 0 days (zero)')
  assert.equal(summarizeAudit(tylosin, 'bn'), 'মাংস: ১–৩ দিন · ডিম: ০ দিন (শূন্য)')
  assert.ok(tylosin.alerts.some((item) => item.code === 'awaiting_vet_signoff'))
})

test('unknown drugs and drugs without local withdrawal data', () => {
  assert.equal(match('Xyzomycin Forte').method, 'none')
  assert.equal(auditFor('Florfenicol', 'broiler').status, 'no_local_data')
  const napa = match('Napa Vet')
  assert.equal(napa.method, 'trade_exact')
  assert.equal(napa.product.is_antimicrobial, false)
  assert.deepEqual(napa.antimicrobials, [])
})

// ---- Withdrawal date calculator (Phase 3) ----
import { addDaysIso, computeWithdrawalDates, formatSafeDate } from '../src/lib/rxAudit.js'

const audited = (name, productionType) => {
  const result = match(name)
  return {
    inputName: name,
    withdrawalStatus: result.antimicrobials.length ? auditAntimicrobial(result.antimicrobials[0], { productionType }).status.replace('no_local_data', 'not_found') : (result.method === 'none' ? 'unknown_drug' : 'not_antimicrobial'),
    antimicrobials: result.antimicrobials.map((item) => {
      const audit = auditAntimicrobial(item, { productionType })
      return { genericName: item.generic_name, status: audit.status === 'no_local_data' ? 'not_found' : audit.status, withdrawal: audit.withdrawal }
    }),
  }
}

test('date arithmetic crosses months and years', () => {
  assert.equal(addDaysIso('2026-12-28', 10), '2027-01-07')
  assert.equal(addDaysIso('2028-02-25', 5), '2028-03-01')
  assert.equal(addDaysIso('bad', 3), null)
  assert.equal(formatSafeDate('2027-01-07', 'en'), '7 January 2027')
  assert.match(formatSafeDate('2027-01-07', 'bn'), /২০২৭/)
})

test('broiler: meat safe date uses the upper end of the range', () => {
  const dates = computeWithdrawalDates([audited('Enrocin', 'broiler')], { lastDoseIso: '2026-12-15', productionType: 'broiler' })
  assert.deepEqual(dates.tissues, ['meat'])
  assert.equal(dates.overall.meat.kind, 'date')
  assert.equal(dates.overall.meat.date, '2026-12-25') // enrofloxacin 7–10 days → +10
  assert.equal(dates.overall.meat.incomplete, false)
})

test('laying hens: prohibited egg rule means never, meat still gets a date', () => {
  const dates = computeWithdrawalDates([audited('Enrofloxacin', 'layer_laying')], { lastDoseIso: '2026-12-15', productionType: 'layer_laying' })
  assert.equal(dates.overall.egg.kind, 'never')
  assert.equal(dates.overall.meat.date, '2026-12-25')
})

test('whole prescription takes the latest date; zero-day eggs are same day', () => {
  const dates = computeWithdrawalDates([audited('Tylovet', 'layer_laying'), audited('Doxycycline', 'layer_laying')], { lastDoseIso: '2026-12-15', productionType: 'layer_laying' })
  const tylosinOnly = computeWithdrawalDates([audited('Tylovet', 'layer_laying')], { lastDoseIso: '2026-12-15', productionType: 'layer_laying' })
  assert.equal(tylosinOnly.overall.egg.date, '2026-12-15')
  assert.equal(tylosinOnly.overall.meat.date, '2026-12-18')
  assert.ok(dates.overall.meat.date >= tylosinOnly.overall.meat.date)
})

test('banned drug blocks every tissue; unknown drug marks the result incomplete', () => {
  const banned = computeWithdrawalDates([audited('Colistin', 'broiler'), audited('Tylovet', 'broiler')], { lastDoseIso: '2026-12-15', productionType: 'broiler' })
  assert.equal(banned.overall.meat.kind, 'never')
  const unknown = computeWithdrawalDates([audited('Xyzomycin', 'broiler'), audited('Tylovet', 'broiler')], { lastDoseIso: '2026-12-15', productionType: 'broiler' })
  assert.equal(unknown.overall.meat.date, '2026-12-18')
  assert.equal(unknown.overall.meat.incomplete, true)
  const onlyUnknown = computeWithdrawalDates([audited('Florfenicol', 'broiler')], { lastDoseIso: '2026-12-15', productionType: 'broiler' })
  assert.equal(onlyUnknown.overall.meat.kind, 'none')
  const paracetamol = computeWithdrawalDates([audited('Napa Vet', 'broiler')], { lastDoseIso: '2026-12-15', productionType: 'broiler' })
  assert.equal(paracetamol.perMedicine[0].note, 'not_antimicrobial')
})

// ---- Brand vs generic matching and suggestions (Phase 3 refinement) ----
import { previewMatch, suggestMedicines } from '../src/lib/rxAudit.js'

test('a brand name is a brand with its generic, never a misspelling of the generic', () => {
  const preview = previewMatch(index, 'Doxivet')
  assert.equal(preview.method, 'trade_exact')
  assert.equal(preview.kind, 'brand')
  assert.equal(preview.matchedName, 'Doxivet')
  assert.deepEqual(preview.genericNames, ['Doxycycline'])
  assert.deepEqual(preview.suggestions, [])
  const generic = previewMatch(index, 'Doxycycline')
  assert.equal(generic.kind, 'generic')
  assert.equal(generic.matchedName, 'Doxycycline')
})

test('typos and unclear OCR get the brand AND its generic as a suggestion', () => {
  const ocr = previewMatch(index, 'Doxivit WSP')
  assert.equal(ocr.method, 'fuzzy')
  assert.equal(ocr.suggestions[0].name, 'Doxivet')
  assert.equal(ocr.suggestions[0].kind, 'brand')
  assert.deepEqual(ocr.suggestions[0].genericNames, ['Doxycycline'])
  const typo = previewMatch(index, 'Doxvit')
  assert.equal(typo.method, 'none')
  assert.equal(typo.suggestions[0].name, 'Doxivet')
  assert.ok(suggestMedicines(index, 'Cipro').some((item) => item.kind === 'brand' && item.genericNames.includes('Ciprofloxacin')))
  assert.deepEqual(suggestMedicines(index, 'Xyzomycin'), [])
})
