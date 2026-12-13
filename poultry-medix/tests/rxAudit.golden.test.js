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
