// Home tool grid: exact card order per role (shared with the Android home), no card that duplicates
// the header or the bottom bar, EN + BN text and target for every card, one card palette, the dock.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import * as homeTools from '../src/lib/homeTools.js'
import {
  FOOTER_TABS,
  HOME_TOOL_ORDER,
  HOME_TOOL_TARGETS,
  TOOL_PALETTE,
  TOOL_PILLS,
  TOOL_TITLES,
  getActiveFooterIndex,
  getFooterTabs,
  getHeaderViews,
  getHomeToolOrder,
  getRoleViews,
} from '../src/lib/homeTools.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')

test('each role sees exactly its cards, in this order', () => {
  assert.deepEqual(HOME_TOOL_ORDER, {
    FARMER: ['diagnosis', 'rxscan', 'vaccines', 'sheds', 'withdrawal', 'planner', 'contribute', 'seminars', 'errata'],
    VET_STUDENT: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'dosecalc', 'errata', 'seminars', 'vaccines', 'sheds', 'planner'],
    INTERN_VET: ['diagnosis', 'rxscan', 'cases', 'cosign', 'dosecalc', 'formulary', 'quiz', 'errata', 'seminars', 'vaccines', 'sheds', 'planner'],
    REGISTERED_VET: ['diagnosis', 'rxscan', 'cosign', 'dosecalc', 'formulary', 'vaccines', 'sheds', 'planner', 'seminars', 'quiz', 'sponsor', 'errata'],
  })
  for (const [role, ids] of Object.entries(HOME_TOOL_ORDER)) {
    assert.ok(ids.includes('seminars'), 'Free Seminars is a Home card for every role')
    assert.deepEqual(ids.slice(0, 2), ['diagnosis', 'rxscan'], 'Disease Check and Prescription Check come first')
    for (const id of ['vaccines', 'sheds', 'planner', 'seminars', 'errata']) assert.ok(ids.includes(id), `${id} is in every role`)
    assert.equal(ids.includes('formulary'), role !== 'FARMER', `${role}: doses are for the vet roles only`)
    assert.ok(ids.includes('withdrawal') !== ids.includes('dosecalc'), 'the calculator is there once')
  }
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
    for (const view of getHeaderViews(role)) assert.ok(!footer.includes(view), `${role}: ${view} is both header and footer`)
  }
  // Drafts waiting for co-sign first; with none waiting, the prescription form itself.
  assert.deepEqual(HOME_TOOL_TARGETS.cosign.section, ['pmx-cosign-queue', 'prescription-builder-heading'])
})

test('role switching keeps only views the new role can reach', () => {
  assert.ok(getRoleViews('FARMER').has('blueprint'), 'farmer: Farm Planner card')
  for (const role of ['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET']) assert.ok(getRoleViews(role).has('blueprint'), `${role}: Farm Planner is for everyone`)
  assert.ok(!getRoleViews('VET_STUDENT').has('telemedicine'))
  assert.ok(getRoleViews('REGISTERED_VET').has('telemedicine'))
  assert.ok(getRoleViews('REGISTERED_VET').has('hospitals'))
  for (const role of Object.keys(HOME_TOOL_ORDER)) {
    for (const view of ['home', 'map', 'handbook', 'seminars']) assert.ok(getRoleViews(role).has(view), `${role}: ${view}`)
  }
  assert.ok(!getRoleViews('FARMER').has('vet-circle'), 'farmers have no Vet Circle')
  for (const role of ['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET']) assert.ok(getRoleViews(role).has('vet-circle'), `${role}: Vet Circle`)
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

test('every card has a title key and a known target', () => {
  const tools = new Set(['diagnosis', 'rxscan', 'sheds', 'vaccines', 'dosecalc', 'formulary'])
  const views = new Set(['telemedicine', 'blueprint', 'handbook', 'seminars', 'vet-circle', 'data'])
  for (const id of new Set(Object.values(HOME_TOOL_ORDER).flat())) {
    assert.ok(TOOL_TITLES[id], `${id}: title key`)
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
  assert.equal(en.toolContributeSub, 'Flock, photos, sound, location')
  assert.equal(bn.toolContributeSub, 'ফ্লক, ছবি, শব্দ, অবস্থান')
})

test('the History tab: "History" / "ইতিহাস", the Activity & History hub', () => {
  const en = JSON.parse(read('../src/locales/en/translation.json'))
  const bn = JSON.parse(read('../src/locales/bn/translation.json'))
  for (const role of ['FARMER', 'VET_STUDENT', 'INTERN_VET']) {
    const tab = getFooterTabs(role).find((item) => item.view === 'history')
    assert.equal(tab.labelKey, 'historyNav')
    assert.equal(tab.icon, 'history')
  }
  assert.equal(en.historyNav, 'History')
  assert.equal(bn.historyNav, 'ইতিহাস')
  assert.equal(en.clinicalHistoryNav, undefined, 'the old "Clinical Log" label is gone')
  assert.deepEqual(Object.keys(en).sort(), Object.keys(bn).sort(), 'EN and BN have the same keys')
})

test('the active footer tab index (Hospitals belongs to Consult Vet / Patient Queue)', () => {
  assert.equal(getActiveFooterIndex('FARMER', 'home'), 0)
  assert.equal(getActiveFooterIndex('FARMER', 'history'), 2)
  assert.equal(getActiveFooterIndex('FARMER', 'hospitals'), 3)
  assert.equal(getActiveFooterIndex('REGISTERED_VET', 'telemedicine'), 1)
  assert.equal(getActiveFooterIndex('VET_STUDENT', 'handbook'), -1, 'a header page has no active tab')
  assert.equal(getActiveFooterIndex('VET_STUDENT', 'history'), 3)
})

test('one clinical mint-emerald card palette, no per-card accents', () => {
  assert.equal(homeTools.TOOL_ACCENTS, undefined, 'no rainbow accent per card')
  assert.deepEqual({ ...TOOL_PALETTE.light }, { surface: '#F2F8F4', border: '#CFE5D7', title: '#14532D', iconFrom: '#1E7E53', iconTo: '#0F766E' })
  assert.deepEqual({ ...TOOL_PALETTE.dark }, { surface: '#16251D', border: '#25402F', title: '#E3F2E8', iconFrom: '#1E7E53', iconTo: '#0F766E' })
  assert.deepEqual({ ...TOOL_PALETTE.alert }, { text: '#B45309', background: '#FEF3C7' })
  const css = read('../src/components/ToolGrid.css').toLowerCase()
  for (const colour of ['#f2f8f4', '#cfe5d7', '#14532d', '#1e7e53', '#0f766e', '#16251d', '#25402f', '#e3f2e8', '#b45309', '#fef3c7']) {
    assert.ok(css.includes(colour), `ToolGrid.css uses ${colour}`)
  }
  assert.ok(!css.includes('--pm-tool-accent'), 'no per-card accent variable')
  assert.match(css, /@media \(min-width: 600px\)[^}]*repeat\(3,/, '3 columns from 600 px')
  assert.match(css, /@media \(min-width: 1024px\)[^}]*repeat\(4,/, '4 columns from 1024 px')
  assert.match(css, /\.pm-tool-grid \{[^}]*repeat\(2,/, '2 columns on phones')
  assert.ok(!read('../src/components/ToolGrid.jsx').includes('accent'), 'ToolGrid takes no accent')
  assert.match(css, /\.pm-tool-card__icon \{[^}]*var\(--pm-tool-badge/, 'the icon badge takes the tool colour')
  assert.match(css, /\.pm-tool-card__sub \{[^}]*padding-right: 24px/, 'subtitle keeps a gap before the arrow')
  const dashboard = read('../src/Dashboard.jsx')
  assert.ok(!/tone: [^,}]*'(danger|warning)'/.test(dashboard), 'Home alert pills use the one amber tone')
  for (const pill of Object.values(TOOL_PILLS)) assert.ok(['ai', 'amr'].includes(pill), 'fixed pills are AI / AMR Safe only')
})

test('footer dock: curved notch, sliding circle, safe area, reduced motion', () => {
  const css = read('../src/components/BottomDock.css')
  const jsx = read('../src/components/BottomDock.jsx')
  assert.match(css, /--pmx-dock-duration: 280ms/)
  assert.match(css, /\.pmx-dock__track \{[^}]*transform: translate3d\(calc\(var\(--pmx-dock-index[^}]*transition: transform var\(--pmx-dock-duration\) var\(--pmx-dock-ease\)/, 'one track slides with a transform')
  assert.match(css, /--pmx-dock-circle: #1e7e53/i)
  assert.match(css, /width: 52px;\s*height: 52px;/, '52 px circle')
  assert.match(css, /padding:[^;]*env\(safe-area-inset-bottom\)/, 'bottom safe area')
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[^@]*\.pmx-dock__track[^}]*transition: none/, 'no slide with reduced motion')
  assert.match(css, /html\.dark \.pmx-dock/, 'dark mode')
  assert.match(css, /\.pmx-dock__label \{[^}]*white-space: normal/, 'labels wrap instead of being cut')
  assert.ok(!/\.pmx-dock__label \{[^}]*(text-overflow: ellipsis|overflow: hidden)/.test(css), 'labels are never clipped')
  assert.match(jsx, /pmx-dock__track/)
  assert.match(jsx, /aria-current=\{isActive \? 'page' : undefined\}/)
  assert.ok(read('../src/Dashboard.jsx').includes('<BottomDock'), 'the dashboard uses the dock')
})

test('each tool has its own muted icon-badge colour (same hex as Android), unique within a role', () => {
  const expected = { diagnosis: '#137A5A', rxscan: '#3B5B92', vaccines: '#B44C62', sheds: '#C2642D', withdrawal: '#2F7D3E', planner: '#7A5B3E', contribute: '#1A7585', seminars: '#634B8A' }
  for (const [id, hex] of Object.entries(expected)) assert.equal(homeTools.TOOL_BADGE_COLORS[id], hex, id)
  for (const role of ['FARMER', 'VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET']) {
    const ids = homeTools.getHomeToolOrder(role)
    const colours = ids.map((id) => homeTools.TOOL_BADGE_COLORS[id])
    assert.ok(colours.every(Boolean), `${role}: every card has a badge colour`)
    assert.equal(new Set(colours).size, ids.length, `${role}: no two cards share a badge colour`)
  }
})
