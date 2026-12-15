// Home tool grid: exact card order per role (shared with the Android home), no card that duplicates
// the header or the bottom bar, and EN + BN text, accent and target for every card.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  FOOTER_TABS,
  HEADER_VIEWS,
  HOME_TOOL_ORDER,
  HOME_TOOL_TARGETS,
  TOOL_ACCENTS,
  TOOL_PILLS,
  TOOL_TITLES,
  getFooterTabs,
  getHomeToolOrder,
  getRoleViews,
} from '../src/lib/homeTools.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')

test('each role sees exactly its cards, in this order', () => {
  assert.deepEqual(HOME_TOOL_ORDER, {
    FARMER: ['diagnosis', 'rxscan', 'vaccines', 'sheds', 'withdrawal', 'planner', 'contribute', 'seminars'],
    VET_STUDENT: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'errata', 'seminars'],
    INTERN_VET: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'errata', 'cosign', 'seminars'],
    REGISTERED_VET: ['diagnosis', 'rxscan', 'cosign', 'dosecalc', 'sponsor', 'seminars'],
  })
  for (const ids of Object.values(HOME_TOOL_ORDER)) assert.ok(ids.includes('seminars'), 'Free Seminars is a Home card for every role')
})

test('footer: exactly 4 tabs per role, in the spec order', () => {
  const views = (role) => getFooterTabs(role).map((tab) => tab.view)
  assert.deepEqual(views('FARMER'), ['home', 'map', 'history', 'telemedicine'])
  assert.deepEqual(views('VET_STUDENT'), ['home', 'map', 'data', 'history'])
  assert.deepEqual(views('INTERN_VET'), ['home', 'map', 'data', 'history'])
  assert.deepEqual(views('REGISTERED_VET'), ['home', 'telemedicine', 'map', 'data'])
  assert.deepEqual(views(undefined), views('FARMER'), 'guests get the farmer tabs')
  for (const tabs of Object.values(FOOTER_TABS)) {
    assert.equal(tabs.length, 4)
    for (const tab of tabs) assert.ok(!['blueprint', 'seminars'].includes(tab.view), 'Blueprint and Seminars are not footer tabs')
  }
})

test('a registered vet sees "Patient Queue", never "Consult a Vet"', () => {
  const vetTabs = getFooterTabs('REGISTERED_VET')
  assert.equal(vetTabs[1].labelKey, 'patientQueueNav')
  assert.ok(!vetTabs.some((tab) => tab.labelKey === 'consultVetNav'))
  assert.ok(!HOME_TOOL_ORDER.REGISTERED_VET.includes('consult'))
  assert.equal(getFooterTabs('FARMER')[3].labelKey, 'consultVetNav')
  const en = JSON.parse(read('../src/locales/en/translation.json'))
  const bn = JSON.parse(read('../src/locales/bn/translation.json'))
  assert.equal(en.patientQueueNav, 'Patient Queue')
  assert.equal(bn.patientQueueNav, 'রোগীর সারি')
  for (const tabs of Object.values(FOOTER_TABS)) {
    for (const tab of tabs) {
      assert.equal(typeof en[tab.labelKey], 'string', tab.labelKey)
      assert.equal(typeof bn[tab.labelKey], 'string', tab.labelKey)
    }
  }
})

test('zero duplicates between header, footer and Home cards (per role)', () => {
  for (const role of Object.keys(HOME_TOOL_ORDER)) {
    const footer = getFooterTabs(role).map((tab) => tab.view)
    const cardViews = getHomeToolOrder(role).map((id) => HOME_TOOL_TARGETS[id].view).filter(Boolean)
    for (const view of cardViews) {
      if (view === 'telemedicine' && role === 'REGISTERED_VET') continue // Co-sign opens its own queue section
      assert.ok(!footer.includes(view), `${role}: card view ${view} is also a footer tab`)
    }
    for (const view of HEADER_VIEWS) assert.ok(!footer.includes(view), `${role}: ${view} is both header and footer`)
  }
  assert.equal(HOME_TOOL_TARGETS.cosign.section, 'pmx-cosign-queue')
})

test('role switching keeps only views the new role can reach', () => {
  assert.ok(getRoleViews('FARMER').has('blueprint'), 'farmer: Farm Planner card')
  assert.ok(!getRoleViews('VET_STUDENT').has('blueprint'))
  assert.ok(!getRoleViews('VET_STUDENT').has('telemedicine'))
  assert.ok(getRoleViews('REGISTERED_VET').has('telemedicine'))
  assert.ok(getRoleViews('REGISTERED_VET').has('hospitals'))
  for (const role of Object.keys(HOME_TOOL_ORDER)) {
    for (const view of ['home', 'map', 'vet-circle', 'handbook', 'seminars']) assert.ok(getRoleViews(role).has(view), `${role}: ${view}`)
  }
})

test('guests and unknown roles get the farmer cards', () => {
  assert.deepEqual(getHomeToolOrder(undefined), HOME_TOOL_ORDER.FARMER)
  assert.deepEqual(getHomeToolOrder('GUEST'), HOME_TOOL_ORDER.FARMER)
  assert.deepEqual(getHomeToolOrder('registered_vet'), HOME_TOOL_ORDER.REGISTERED_VET)
})

test('no Home card repeats a header or bottom-bar destination', () => {
  const headerOrFooter = new Set(['map', 'handbook', 'data', 'vetcircle', 'log', 'history', 'blueprint', 'prescriptions', 'queue', 'consult'])
  for (const [role, ids] of Object.entries(HOME_TOOL_ORDER)) {
    assert.equal(new Set(ids).size, ids.length, `${role} has no repeated card`)
    for (const id of ids) assert.ok(!headerOrFooter.has(id), `${role}: ${id} is already in the header or footer`)
  }
})

test('every card has a title key, an accent, and a known target', () => {
  const tools = new Set(['diagnosis', 'rxscan', 'sheds', 'vaccines', 'dosecalc'])
  const views = new Set(['telemedicine', 'blueprint', 'handbook', 'seminars', 'vet-circle', 'data'])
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
  assert.equal(HOME_TOOL_TARGETS.withdrawal.tool, 'dosecalc', 'Withdrawal opens the Dose & Withdrawal Calculator')
  assert.equal(HOME_TOOL_TARGETS.dosecalc.tool, 'dosecalc')
  assert.deepEqual(HOME_TOOL_TARGETS.contribute, { view: 'data' })
  assert.equal(TOOL_ACCENTS.contribute, '#0B7285')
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
  const bn = JSON.parse(read('../src/locales/bn/translation.json'))
  assert.equal(en.toolContribute, 'Contribute Data')
  assert.equal(bn.toolContribute, 'তথ্য দিন')
  assert.equal(en.toolContributeSub, 'Photo, sound, book fix, location')
  assert.equal(bn.toolContributeSub, 'ছবি, শব্দ, বইয়ের সংশোধন, অবস্থান')
})
