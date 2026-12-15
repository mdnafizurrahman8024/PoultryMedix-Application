// Home tool grid: exact card order per role (shared with the Android home), no card that duplicates
// the header or the bottom bar, and EN + BN text, accent and target for every card.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  HOME_TOOL_ORDER,
  HOME_TOOL_TARGETS,
  TOOL_ACCENTS,
  TOOL_PILLS,
  TOOL_TITLES,
  getHomeToolOrder,
} from '../src/lib/homeTools.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')

test('each role sees exactly its cards, in this order', () => {
  assert.deepEqual(HOME_TOOL_ORDER, {
    FARMER: ['diagnosis', 'rxscan', 'vaccines', 'sheds', 'withdrawal', 'consult', 'planner'],
    VET_STUDENT: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'errata', 'seminars'],
    INTERN_VET: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'errata', 'seminars', 'cosign'],
    REGISTERED_VET: ['diagnosis', 'rxscan', 'queue', 'cosign', 'dosecalc', 'sponsor'],
  })
})

test('guests and unknown roles get the farmer cards', () => {
  assert.deepEqual(getHomeToolOrder(undefined), HOME_TOOL_ORDER.FARMER)
  assert.deepEqual(getHomeToolOrder('GUEST'), HOME_TOOL_ORDER.FARMER)
  assert.deepEqual(getHomeToolOrder('registered_vet'), HOME_TOOL_ORDER.REGISTERED_VET)
})

test('no Home card repeats a header or bottom-bar destination', () => {
  const headerOrFooter = new Set(['map', 'handbook', 'contribute', 'data', 'vetcircle', 'log', 'history', 'blueprint', 'prescriptions'])
  for (const [role, ids] of Object.entries(HOME_TOOL_ORDER)) {
    assert.equal(new Set(ids).size, ids.length, `${role} has no repeated card`)
    for (const id of ids) assert.ok(!headerOrFooter.has(id), `${role}: ${id} is already in the header or footer`)
  }
})

test('every card has a title key, an accent, and a known target', () => {
  const tools = new Set(['diagnosis', 'rxscan', 'sheds', 'vaccines', 'rxsearch'])
  const views = new Set(['telemedicine', 'blueprint', 'handbook', 'seminars', 'vet-circle'])
  for (const id of new Set(Object.values(HOME_TOOL_ORDER).flat())) {
    assert.ok(TOOL_TITLES[id], `${id}: title key`)
    assert.match(TOOL_ACCENTS[id], /^#[0-9A-F]{6}$/, `${id}: accent colour`)
    const target = HOME_TOOL_TARGETS[id]
    assert.ok(target, `${id}: target`)
    const ok = (target.tool && tools.has(target.tool))
      || (target.view && views.has(target.view))
      || target.wallet === 'challenges'
      || target.profileAction === 'contributions'
    assert.ok(ok, `${id}: target ${JSON.stringify(target)} is a screen that exists`)
  }
  assert.deepEqual(HOME_TOOL_TARGETS.sponsor, { view: 'vet-circle', vetCircleTab: 'workshops' })
  assert.equal(HOME_TOOL_TARGETS.withdrawal.tool, 'rxsearch', 'Withdrawal opens the Rx checker on drug search')
  assert.equal(HOME_TOOL_TARGETS.dosecalc.tool, 'rxsearch')
  for (const pill of Object.values(TOOL_PILLS)) assert.ok(['ai', 'amr', 'live'].includes(pill))
})

test('every card has an English and a Bangla title and subtitle', () => {
  for (const lang of ['en', 'bn']) {
    const strings = JSON.parse(read(`../src/locales/${lang}/translation.json`))
    for (const key of Object.values(TOOL_TITLES)) {
      for (const k of [key, `${key}Sub`]) {
        assert.equal(typeof strings[k], 'string', `${lang}: ${k}`)
        assert.ok(strings[k].trim().length > 0, `${lang}: ${k} is not empty`)
        if (lang === 'en') assert.ok(strings[k].length <= 36, `en: ${k} stays short ("${strings[k]}")`)
      }
    }
    for (const k of ['homeToolsTitle', 'homeToolsBack', 'homeWeatherDetails', 'toolPillAmrSafe', 'toolPillLive', 'toolShedsEmpty', 'toolVaccinesDue']) {
      assert.equal(typeof strings[k], 'string', `${lang}: ${k}`)
    }
  }
  const en = JSON.parse(read('../src/locales/en/translation.json'))
  assert.equal(en.toolRxScan, 'Prescription Check')
  assert.equal(en.toolPillAmrSafe, 'AMR Safe')
})
