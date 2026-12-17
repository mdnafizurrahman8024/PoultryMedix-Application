// PoultryMedix contributor credit + Leaderboard: credit-icon placement, selection offsets that skip
// the icon, credit formatting, plurals, leaderboard mapping, Dev Guest acceptance, "server not ready"
// handling (mocked Supabase, no network) and the EN/BN copy.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  CREDIT_FIELDS,
  applyDevAccept,
  buildPublicCredit,
  creditProfileToRow,
  devLeaderboardRow,
  emptyCreditProfile,
  fillCreditFromProfile,
  formatCredit,
  isCreditProfileCleared,
  isCreditServerNotReady,
  localCreditItems,
  mapLeaderboard,
  mapLeaderboardRow,
  normalizeCreditProfile,
  placeCredits,
  plainTextWithin,
  splitSegmentsAtAnchors,
  textOffsetWithin,
} from '../src/lib/contributorCredit.js'
import { isSingular, localDigits, plural, pluralKey } from '../src/lib/plural.js'
import {
  fetchHandbookCredits,
  fetchLeaderboard,
  loadMyCreditProfile,
  readLocalCreditProfile,
  saveMyCreditProfile,
} from '../src/lib/contributorCreditStore.js'
import { splitTextWithAnnotations } from '../src/lib/handbookAnnotationsStore.js'
import {
  clearMemoryContributionsForTests,
  devAcceptLocalContribution,
  getLocalUserContributions,
  submitSuggestEditBatch,
} from '../src/lib/bookContributionsStore.js'
import { clearMemoryPointsForTests, getPointsTotal, setPointsSession } from '../src/lib/pointsStore.js'
import { appendItem, emptyDraft, itemFromSelection } from '../src/lib/suggestEditDraft.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
const USER = '11111111-2222-4333-8444-555555555555'

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data }
}

const SIGNS = 'Greenish diarrhoea and twisted necks are common. Greenish diarrhoea may also follow stress.'
const OVERVIEW = 'Newcastle disease is a viral disease of birds.'
const sections = [
  { key: 'overview', text: OVERVIEW },
  { key: 'clinical_signs', text: SIGNS },
]
const credit = (over = {}) => ({
  contribution_id: 'c1',
  chapter_key: 'newcastle-disease',
  section_key: 'clinical_signs',
  section_label: 'Clinical signs',
  passage_text: 'Greenish diarrhoea',
  suggested_text: '',
  start_offset: 0,
  end_offset: 18,
  lang: 'en',
  credit: { name: 'Dr. Rahman' },
  ...over,
})

// ---------------------------------------------------------------------------------------------------
// Placement

test('placement: suggested text found → anchor at the end of its first occurrence', () => {
  const { bySection, unanchored } = placeCredits([credit({ suggested_text: '  twisted necks  ', passage_text: 'old text' })], sections, 'en')
  assert.deepEqual(unanchored, [])
  const [anchor] = bySection.clinical_signs
  assert.equal(anchor.offset, SIGNS.indexOf('twisted necks') + 'twisted necks'.length)
  assert.equal(anchor.items[0].contribution_id, 'c1')
})

test('placement: passage fallback when the book is not updated yet', () => {
  const { bySection } = placeCredits([credit({ suggested_text: 'Text that is not in the book', start_offset: null })], sections, 'en')
  assert.equal(bySection.clinical_signs[0].offset, 'Greenish diarrhoea'.length)
})

test('placement: start_offset wins over the first occurrence (leading spaces of the selection allowed)', () => {
  const second = SIGNS.lastIndexOf('Greenish diarrhoea')
  const { bySection } = placeCredits([credit({ start_offset: second - 1 })], sections, 'en')
  assert.equal(SIGNS[second - 1], ' ')
  assert.equal(bySection.clinical_signs[0].offset, second + 'Greenish diarrhoea'.length)
  // A stale offset falls back to the first occurrence.
  const stale = placeCredits([credit({ start_offset: 7 })], sections, 'en')
  assert.equal(stale.bySection.clinical_signs[0].offset, 'Greenish diarrhoea'.length)
})

test('placement: only items in the reader language', () => {
  const items = [credit({ contribution_id: 'en1' }), credit({ contribution_id: 'bn1', lang: 'bn' })]
  const en = placeCredits(items, sections, 'en')
  assert.deepEqual(en.bySection.clinical_signs[0].items.map((i) => i.contribution_id), ['en1'])
  assert.deepEqual(en.unanchored, [], 'other-language items are not "unanchored" either')
  const bn = placeCredits(items, [{ key: 'clinical_signs', text: 'সবুজ পাতলা পায়খানা' }], 'bn')
  assert.deepEqual(bn.unanchored.map((i) => i.contribution_id), ['bn1'])
})

test('placement: empty section_key searches every section in order', () => {
  const { bySection } = placeCredits([credit({ section_key: '', passage_text: 'viral disease', start_offset: null })], sections, 'en')
  assert.equal(bySection.overview[0].offset, OVERVIEW.indexOf('viral disease') + 'viral disease'.length)
  assert.equal(bySection.clinical_signs, undefined)
})

test('placement: section_key limits the search; unmatched or too short → footer only', () => {
  const wrongSection = placeCredits([credit({ section_key: 'overview' })], sections, 'en')
  assert.equal(wrongSection.unanchored.length, 1, 'passage lives in another section')
  const tooShort = placeCredits([credit({ passage_text: 'Gr', suggested_text: 'ab' })], sections, 'en')
  assert.equal(tooShort.unanchored.length, 1)
  const hidden = placeCredits([credit()], [{ key: 'overview', text: OVERVIEW }], 'en')
  assert.equal(hidden.unanchored.length, 1, 'section not on screen')
  assert.equal(placeCredits([credit({ section_key: 'clinical_signs:en' })], sections, 'en').bySection.clinical_signs.length, 1, 'reader suffix ignored')
})

test('placement: several items at one anchor → one icon with all of them', () => {
  const { bySection } = placeCredits([credit({ contribution_id: 'a' }), credit({ contribution_id: 'b' })], sections, 'en')
  assert.equal(bySection.clinical_signs.length, 1)
  assert.deepEqual(bySection.clinical_signs[0].items.map((i) => i.contribution_id), ['a', 'b'])
})

// ---------------------------------------------------------------------------------------------------
// The credit icon never shifts offsets (highlights, bold, notes, Undo / Redo, Suggest Edit)

function txt(value) {
  return { nodeType: 3, nodeValue: value, childNodes: [], parentNode: null }
}
function el(tag, attributes = {}, children = []) {
  const node = {
    nodeType: 1,
    tag,
    attributes,
    childNodes: [],
    parentNode: null,
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attributes, name)
    },
  }
  for (const child of children) {
    const c = typeof child === 'string' ? txt(child) : child
    c.parentNode = node
    node.childNodes.push(c)
  }
  return node
}

/** Same DOM shape as the reader's AnnotatedTextBlock (span / mark segments, icon after the anchor). */
function renderParagraph(text, highlights, anchors) {
  const segments = splitSegmentsAtAnchors(splitTextWithAnnotations(text, highlights), anchors)
  const children = segments.map((seg) => {
    const parts = seg.parts.map((part) => (part.type === 'credit'
      // A text child on purpose: even a visible count would not be counted.
      ? el('button', { 'data-hb-credit': '', 'data-count': '2', contenteditable: 'false' }, [el('svg'), '2'])
      : txt(part.text)))
    if (seg.annotation?.note) parts.push(el('span', { class: 'pmx-hb-mark-note-pip' }, [el('svg')]))
    return el(seg.annotation ? 'mark' : 'span', {}, parts)
  })
  return el('p', { 'data-ann-section': 'clinical_signs:en' }, children)
}

function textNodes(root, out = []) {
  for (const child of root.childNodes) {
    if (child.nodeType === 1 && child.hasAttribute('data-hb-credit')) continue
    if (child.nodeType === 3) out.push(child)
    else textNodes(child, out)
  }
  return out
}

test('credit icon: selection offsets are the same with and without the icon', () => {
  const highlights = [{ id: 'h1', startOffset: 9, endOffset: 30, color: 'yellow', bold: true, note: 'check' }]
  const { bySection } = placeCredits([credit({ suggested_text: 'twisted necks' }), credit({ contribution_id: 'c2' })], sections, 'en')
  const anchors = bySection.clinical_signs
  assert.equal(anchors.length, 2)

  const withIcon = renderParagraph(SIGNS, highlights, anchors)
  const without = renderParagraph(SIGNS, highlights, [])
  assert.equal(plainTextWithin(withIcon), SIGNS, 'book text is unchanged')
  assert.equal(plainTextWithin(without), SIGNS)

  // Every boundary inside every text node maps to the same source offset in both trees.
  const check = (root) => {
    const seen = []
    let expected = 0
    for (const node of textNodes(root)) {
      for (let i = 0; i <= node.nodeValue.length; i += 1) {
        assert.equal(textOffsetWithin(root, node, i), expected + i)
        seen.push(expected + i)
      }
      expected += node.nodeValue.length
    }
    assert.equal(expected, SIGNS.length)
    return seen
  }
  check(withIcon)
  check(without)

  // A highlight saved from a selection covers exactly the same characters.
  const hl = highlights[0]
  assert.equal(plainTextWithin(withIcon).slice(hl.startOffset, hl.endOffset), SIGNS.slice(hl.startOffset, hl.endOffset))

  // A boundary on / inside the icon counts as the position just before it (= the anchor).
  const icon = (function find(node) {
    if (node.nodeType === 1 && node.hasAttribute('data-hb-credit')) return node
    for (const child of node.childNodes || []) {
      const hit = find(child)
      if (hit) return hit
    }
    return null
  })(withIcon)
  assert.equal(textOffsetWithin(withIcon, icon.childNodes[1], 1), anchors[0].offset)
  // Element boundary (container = paragraph, offset = child index) skips the icon as well.
  assert.equal(textOffsetWithin(withIcon, withIcon, withIcon.childNodes.length), SIGNS.length)
})

test('credit icon: segments keep their exact text', () => {
  const segs = splitSegmentsAtAnchors(splitTextWithAnnotations(SIGNS, []), [{ offset: 18, items: [] }, { offset: SIGNS.length, items: [] }])
  const joined = segs.flatMap((s) => s.parts).filter((p) => p.type === 'text').map((p) => p.text).join('')
  assert.equal(joined, SIGNS)
  assert.equal(segs[0].parts.filter((p) => p.type === 'credit').length, 2)
  assert.equal(segs[0].parts.at(-1).type, 'credit', 'icon at the very end of the paragraph')
})

test('reader: selection offsets come from textOffsetWithin, the icon is data-hb-credit / contenteditable=false', () => {
  const reader = read('../src/veterinary/DiseaseHandbook.jsx')
  assert.match(reader, /textOffsetWithin\(startBlock, range\.startContainer, range\.startOffset\)/)
  assert.match(reader, /textOffsetWithin\(startBlock, range\.endContainer, range\.endOffset\)/)
  assert.doesNotMatch(reader, /preRange\.toString\(\)/)
  const ui = read('../src/veterinary/ContributorCredit.jsx')
  assert.match(ui, /data-hb-credit=""/)
  assert.match(ui, /data-credit-ids=\{ids\}/)
  assert.match(ui, /contentEditable=\{false\}/)
  assert.match(ui, /data-hb="credit-sheet"/)
  assert.match(ui, /data-hb="credit-footer"/)
  const css = read('../src/veterinary/ContributorCredit.css')
  assert.match(css, /\.pmx-hb-credit-icon \{[^}]*user-select: none/)
  assert.match(css, /content: attr\(data-count\)/)
})

// ---------------------------------------------------------------------------------------------------
// Credit profile and formatting

test('credit formatting: only non-empty fields, in order; anonymous fallback; role only when present', () => {
  const full = formatCredit({ name: ' Dr. Rahman ', role: 'reg_vet', district: 'Gazipur', upazila: 'Kapasia', education: 'DVM', institution: 'BAU', profession: 'Upazila Livestock Officer', organization: 'ULO Kapasia', about: 'Poultry clinician.' })
  assert.equal(full.name, 'Dr. Rahman')
  assert.equal(full.isAnonymous, false)
  assert.deepEqual(full.rows.map((r) => r.field), ['role', 'profession', 'education', 'institution', 'organization', 'place', 'about'])
  assert.equal(full.rows[0].labelKey, 'creditRoleRegVet')
  assert.equal(full.rows.find((r) => r.field === 'place').text, 'Kapasia, Gazipur')

  const anonymous = formatCredit({ district: 'Bogura', education: '  ' })
  assert.equal(anonymous.isAnonymous, true)
  assert.equal(anonymous.name, '')
  assert.deepEqual(anonymous.rows, [{ field: 'place', text: 'Bogura' }])
  assert.deepEqual(formatCredit({}).rows, [])
  assert.deepEqual(formatCredit(null).rows, [])
})

test('public credit object mirrors contributor_credit_json: role only with show_role, {} when crediting is off', () => {
  const form = { ...emptyCreditProfile(), display_name: 'Nafiz', district: 'Dhaka', about: '' }
  assert.deepEqual(buildPublicCredit(form, 'VET_STUDENT'), { name: 'Nafiz', district: 'Dhaka' })
  assert.deepEqual(buildPublicCredit({ ...form, show_role: true }, 'VET_STUDENT'), { name: 'Nafiz', role: 'vet_student', district: 'Dhaka' })
  assert.deepEqual(buildPublicCredit({ ...form, credit_enabled: false }, 'FARMER'), {})
  const defaults = emptyCreditProfile()
  assert.equal(defaults.show_role, false)
  assert.equal(defaults.credit_enabled, true)
  assert.equal(defaults.show_on_leaderboard, true)
})

test('credit profile: limits, clear-all detection and the table row', () => {
  const long = normalizeCreditProfile({ display_name: 'x'.repeat(200), about: 'y'.repeat(400) })
  assert.equal(long.display_name.length, 80)
  assert.equal(long.about.length, 280)
  assert.deepEqual(CREDIT_FIELDS.map((f) => [f.key, f.max]), [['display_name', 80], ['district', 80], ['upazila', 80], ['education', 160], ['institution', 160], ['profession', 120], ['organization', 160], ['about', 280]])
  assert.equal(isCreditProfileCleared(emptyCreditProfile()), true)
  assert.equal(isCreditProfileCleared({ ...emptyCreditProfile(), show_role: true }), false)
  assert.equal(isCreditProfileCleared({ ...emptyCreditProfile(), district: 'Pabna' }), false)
  const row = creditProfileToRow({ display_name: '  Nafiz  ' }, USER)
  assert.equal(row.user_id, USER)
  assert.equal(row.display_name, 'Nafiz')
  assert.equal(row.credit_enabled, true)
})

test('"Fill from my profile" fills empty fields only', () => {
  const { form, filled } = fillCreditFromProfile(
    { ...emptyCreditProfile(), display_name: 'Typed name' },
    { full_name: 'Profile Name', district: 'Rajshahi', upazila: 'Paba', academic_degrees: ['DVM', 'MS'], university_name: 'RU', designation: 'Intern', farm_name: '', clinic_details: 'Paba Vet Clinic', phone: '01700000000', email: 'x@y.z' }
  )
  assert.equal(form.display_name, 'Typed name', 'typed value kept')
  assert.equal(form.education, 'DVM, MS')
  assert.equal(form.organization, 'Paba Vet Clinic', 'clinic when there is no farm name')
  assert.deepEqual(filled, ['district', 'upazila', 'education', 'institution', 'profession', 'organization'])
  assert.equal(JSON.stringify(form).includes('01700000000'), false, 'phone never copied')
  assert.equal(JSON.stringify(form).includes('x@y.z'), false, 'email never copied')
  assert.deepEqual(fillCreditFromProfile(form, {}).filled, [])
})

// ---------------------------------------------------------------------------------------------------
// Plural helper and digits

test('plural helper: English singular for exactly 1, Bangla one form', () => {
  assert.equal(pluralKey('ctbNClips', 1, 'en'), 'ctbNClipsOne')
  assert.equal(pluralKey('ctbNClips', 2, 'en'), 'ctbNClips')
  assert.equal(pluralKey('ctbNClips', 0, 'en'), 'ctbNClips')
  assert.equal(pluralKey('ctbNClips', 1, 'bn'), 'ctbNClips')
  assert.equal(plural(1, 'photo', 'photos'), 'photo')
  assert.equal(plural(3, 'photo', 'photos'), 'photos')
  assert.equal(isSingular('1', 'en'), true)
  assert.equal(localDigits(1250, 'bn'), '১২৫০')
  assert.equal(localDigits('2.5', 'en'), '2.5')

  const en = JSON.parse(read('../src/locales/en/translation.json'))
  const bn = JSON.parse(read('../src/locales/bn/translation.json'))
  const fill = (s, n) => s.replace('{n}', n).replace('{count}', n)
  assert.equal(fill(en[pluralKey('ctbNClips', 1, 'en')], 1), '1 clip')
  assert.equal(fill(en[pluralKey('ctbNClips', 2, 'en')], 2), '2 clips')
  assert.equal(fill(en[pluralKey('ctbNPhotos', 1, 'en')], 1), '1 photo')
  assert.equal(fill(en[pluralKey('suggestEditSubmit', 1, 'en')], 1), 'Submit 1 passage')
  assert.equal(fill(en[pluralKey('suggestEditSubmit', 3, 'en')], 3), 'Submit 3 passages')
  assert.match(en[pluralKey('suggestEditSubmitted', 1, 'en')], /^\{n\} passage sent/)
  assert.match(en[pluralKey('suggestEditSubmitted', 3, 'en')], /^\{n\} passages sent/)
  assert.equal(fill(en[pluralKey('lbAcceptedEdits', 1, 'en')], 1), '1 accepted edit')
  assert.equal(fill(bn[pluralKey('ctbNClips', 1, 'bn')], localDigits(1, 'bn')), '১টি ক্লিপ')
  for (const value of Object.values(en)) assert.equal(String(value).includes('passage(s)'), false, 'no "passage(s)" left')

  const hub = read('../src/veterinary/DataHub.jsx')
  assert.match(hub, /pluralKey\('ctbPhotoCounter', media\.photos\.count, language\)/)
  assert.match(hub, /pluralKey\('ctbClipCounter', media\.clips\.count, language\)/)
  assert.match(hub, /t\('ctbAttachedLine', \{ photos: countText\('ctbNPhotos'/)
})

// ---------------------------------------------------------------------------------------------------
// Leaderboard

test('leaderboard mapping: medals, anonymous flag, accepted edits, own row in place', () => {
  const rows = [
    { rank: 1, points: 40, label: 'Dr. Rahman', is_anonymous: false, role: 'reg_vet', district: 'Gazipur', accepted_edits: 3, is_me: false },
    { rank: 2, points: 25, label: 'Contributor 4F2A', is_anonymous: true, role: 'farmer', district: null, accepted_edits: 1, is_me: true },
    { rank: 4, points: 5, label: 'Contributor 77AB', is_anonymous: true, role: 'vet_student', district: '', accepted_edits: 0, is_me: false },
  ]
  const board = mapLeaderboard(rows, { language: 'en' })
  assert.equal(board.isEmpty, false)
  assert.equal(board.mePinned, false)
  assert.equal(board.rows.length, 3)
  assert.equal(board.rows[0].medal, 1)
  assert.equal(board.rows[2].medal, 0)
  assert.equal(board.rows[2].rankText, '4')
  assert.equal(board.rows[1].isAnonymous, true)
  assert.equal(board.rows[1].isMe, true)
  assert.equal(board.rows[1].acceptedKey, 'lbAcceptedEditsOne')
  assert.equal(board.rows[0].acceptedKey, 'lbAcceptedEdits')
  assert.equal(board.rows[2].acceptedKey, '', 'no accepted-edits text for 0')
  assert.equal(board.rows[0].roleKey, 'creditRoleRegVet')
  assert.equal(board.rows[0].pointsText, '+40')
})

test('leaderboard mapping: own row outside the top list is pinned below; BN digits', () => {
  const top = Array.from({ length: 50 }, (_, i) => ({ rank: i + 1, points: 500 - i, label: `Contributor ${i}`, is_anonymous: true, role: 'farmer', accepted_edits: 0, is_me: false }))
  const board = mapLeaderboard([...top, { rank: 73, points: 10, label: 'Me', is_anonymous: false, role: 'intern_vet', accepted_edits: 2, is_me: true }], { language: 'bn' })
  assert.equal(board.mePinned, true)
  assert.equal(board.rows.length, 50)
  assert.equal(board.rows.some((r) => r.isMe), false)
  assert.equal(board.me.rankText, '৭৩')
  assert.equal(board.me.pointsText, '+১০')
  assert.equal(board.me.acceptedText, '২')
  assert.equal(board.me.acceptedKey, 'lbAcceptedEdits', 'Bangla has one form')
  assert.equal(mapLeaderboard([], {}).isEmpty, true)
  assert.equal(mapLeaderboardRow({ rank: 3 }, 'en').medal, 3)
  assert.deepEqual(devLeaderboardRow(15, 'bn'), { isDev: true, isMe: true, points: 15, pointsText: '+১৫' })
})

test('leaderboard RPC: period / role arguments, not-ready and offline handling', async () => {
  const calls = []
  const client = { rpc: async (name, args) => { calls.push([name, args]); return { data: [{ rank: 1, points: 5 }], error: null } } }
  const ok = await fetchLeaderboard(client, { period: 'week', role: 'intern_vet' })
  assert.deepEqual(calls[0], ['leaderboard', { p_period: 'week', p_role: 'intern_vet', p_limit: 50 }])
  assert.equal(ok.rows.length, 1)
  await fetchLeaderboard(client, { period: 'year', role: 'everyone' })
  assert.deepEqual(calls[1][1], { p_period: 'all', p_role: null, p_limit: 50 }, 'unknown filters fall back to All time / Everyone')

  const missing = { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.leaderboard' } }) }
  const notReady = await fetchLeaderboard(missing, {})
  assert.equal(notReady.notReady, true)
  assert.deepEqual(notReady.rows, [])
  const thrown = await fetchLeaderboard({ rpc: async () => { throw new Error('offline') } }, {})
  assert.equal(thrown.notReady, false)
  assert.equal(thrown.error, 'offline')
})

test('schema-not-ready detection', () => {
  for (const code of ['PGRST202', 'PGRST205', '42P01', '42883', 'PGRST204', '42703']) {
    assert.equal(isCreditServerNotReady({ code }), true, code)
  }
  assert.equal(isCreditServerNotReady({ message: 'relation "public.contributor_public_profiles" does not exist' }), true)
  assert.equal(isCreditServerNotReady({ code: '42501', message: 'permission denied' }), false)
  assert.equal(isCreditServerNotReady(null), false)
})

// ---------------------------------------------------------------------------------------------------
// Public credit store (mock client) and Dev Guest

function creditClient({ error = null, row = null } = {}) {
  const log = []
  const builder = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => ({ data: row, error }),
      upsert: async (payload, opts) => { log.push(['upsert', table, payload, opts]); return { error } },
      delete: () => ({ eq: async (col, val) => { log.push(['delete', table, col, val]); return { error } } }),
    }
    return chain
  }
  return { from: builder, rpc: async () => { throw new Error('rpc must not be called') }, log }
}

test('public credit: signed-in save upserts by user_id; clear all deletes the row', async () => {
  const storage = memoryStorage()
  const client = creditClient()
  const res = await saveMyCreditProfile(client, { userId: USER }, { ...emptyCreditProfile(), display_name: 'Nafiz' }, storage)
  assert.equal(res.ok, true)
  assert.equal(client.log[0][0], 'upsert')
  assert.equal(client.log[0][2].user_id, USER)
  assert.deepEqual(client.log[0][3], { onConflict: 'user_id' })
  const cleared = await saveMyCreditProfile(client, { userId: USER }, emptyCreditProfile(), storage)
  assert.equal(cleared.cleared, true)
  assert.deepEqual(client.log[1], ['delete', 'contributor_public_profiles', 'user_id', USER])
})

test('public credit: server not ready keeps the device copy; no crash', async () => {
  const storage = memoryStorage()
  const client = creditClient({ error: { code: '42P01', message: 'relation does not exist' } })
  const saved = await saveMyCreditProfile(client, { userId: USER }, { ...emptyCreditProfile(), district: 'Khulna' }, storage)
  assert.equal(saved.ok, false)
  assert.equal(saved.notReady, true)
  assert.equal(readLocalCreditProfile({ userId: USER }, storage).district, 'Khulna')
  const loaded = await loadMyCreditProfile(client, { userId: USER }, storage)
  assert.equal(loaded.notReady, true)
  assert.equal(loaded.profile.district, 'Khulna')
})

test('Dev Guest: credit saved on this device only, never on Supabase', async () => {
  const storage = memoryStorage()
  const client = { from: () => { throw new Error('Dev Guest must not call Supabase') }, rpc: () => { throw new Error('no rpc') } }
  const identity = { userId: 'dev-guest-local', isDevGuest: true }
  const res = await saveMyCreditProfile(client, identity, { ...emptyCreditProfile(), display_name: 'Test Vet' }, storage)
  assert.deepEqual([res.ok, res.local], [true, true])
  const loaded = await loadMyCreditProfile(client, identity, storage)
  assert.equal(loaded.profile.display_name, 'Test Vet')
  const signedOut = await saveMyCreditProfile(null, { userId: '' }, { display_name: 'x' }, storage)
  assert.equal(signedOut.code, 'signin')
})

test('Dev Guest acceptance: accepted once, +5 test points exactly once, credit uses the local profile', async () => {
  clearMemoryContributionsForTests()
  clearMemoryPointsForTests()
  setPointsSession({ userId: '', isDevGuest: true })
  const item = { ...itemFromSelection({ chapterId: 'newcastle-disease', chapterTitle: 'Newcastle Disease', sectionKey: 'clinical_signs:en', sectionLabel: 'Clinical signs', startOffset: 0, endOffset: 18, text: 'Greenish diarrhoea', lang: 'en' }), suggestedText: 'Greenish diarrhoea and torticollis', refTitle: 'Diseases of Poultry', refPage: '112' }
  const submitted = await submitSuggestEditBatch({ isDevGuest: true, userId: 'dev-guest', draft: appendItem(emptyDraft(), item) })
  assert.equal(submitted.ok, true)
  const id = submitted.records[0].id
  assert.match(id, /^local-/)

  const before = getPointsTotal()
  const first = devAcceptLocalContribution(id, { role: 'VET_STUDENT' })
  const second = devAcceptLocalContribution(id, { role: 'VET_STUDENT' })
  assert.deepEqual([first.changed, first.awarded], [true, true])
  assert.deepEqual([second.changed, second.awarded], [false, false])
  assert.equal(getPointsTotal() - before, 5, '+5 once')
  const record = getLocalUserContributions('dev-guest').find((r) => r.id === id)
  assert.equal(record.status, 'approved')
  assert.ok(Date.parse(record.accepted_at))

  // Not local → refused; pure helper is idempotent too.
  assert.equal(applyDevAccept([{ id: 'srv-1', status: 'pending', syncedToSupabase: true }], 'srv-1').changed, false)
  assert.equal(applyDevAccept([{ ...record }], id).changed, false)

  // The credit icon data for Dev Guest: local accepted items + the locally saved credit profile.
  const storage = memoryStorage()
  await saveMyCreditProfile(null, { isDevGuest: true }, { ...emptyCreditProfile(), display_name: 'Dev Tester', show_role: true }, storage)
  const noRpc = { rpc: () => { throw new Error('Dev Guest must not call Supabase') } }
  const res = await fetchHandbookCredits(noRpc, 'newcastle-disease', { isDevGuest: true, role: 'VET_STUDENT', localRecords: getLocalUserContributions('dev-guest'), storage })
  assert.equal(res.items.length, 1)
  assert.deepEqual(res.items[0].credit, { name: 'Dev Tester', role: 'vet_student' })
  assert.equal(res.items[0].section_key, 'clinical_signs')
  assert.equal(localCreditItems(getLocalUserContributions('dev-guest'), 'other-chapter', {}).length, 0)
  clearMemoryPointsForTests()
  clearMemoryContributionsForTests()
})

test('handbook_credits RPC: chapter key argument and not-ready handling', async () => {
  const calls = []
  const client = { rpc: async (name, args) => { calls.push([name, args]); return { data: [{ contribution_id: 'x', lang: 'bn', start_offset: '4', credit: { name: 'A' } }], error: null } } }
  const res = await fetchHandbookCredits(client, 'fowl-pox')
  assert.deepEqual(calls[0], ['handbook_credits', { p_chapter_key: 'fowl-pox' }])
  assert.equal(res.items[0].lang, 'bn')
  assert.equal(res.items[0].start_offset, 4)
  const missing = await fetchHandbookCredits({ rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) }, 'fowl-pox')
  assert.deepEqual([missing.items.length, missing.notReady], [0, true])
})

// ---------------------------------------------------------------------------------------------------
// Copy, selectors and entry points

test('every new string exists in English and Bangla; role manual explains credit + Leaderboard', () => {
  const en = JSON.parse(read('../src/locales/en/translation.json'))
  const bn = JSON.parse(read('../src/locales/bn/translation.json'))
  const keys = [
    'creditMenuItem', 'creditTitle', 'creditFieldDisplayName', 'creditFieldDistrict', 'creditFieldUpazila', 'creditFieldEducation',
    'creditFieldInstitution', 'creditFieldProfession', 'creditFieldOrganization', 'creditFieldAbout', 'creditShowRole', 'creditEnabled',
    'creditShowOnLeaderboard', 'creditFill', 'creditPrivacyNote', 'creditSaved', 'creditDevNote', 'creditHowAppearsLink', 'creditSheetTitle',
    'creditAnonymous', 'creditRoleFarmer', 'creditRoleVetStudent', 'creditRoleInternVet', 'creditRoleRegVet', 'creditAcceptedOn', 'creditSource',
    'creditIconLabel', 'creditFooterHeading', 'walletTopPoints', 'walletTopLeaderboard', 'lbPeriodAll', 'lbPeriodMonth', 'lbPeriodWeek',
    'lbRoleAll', 'lbRoleFarmer', 'lbRoleVetStudent', 'lbRoleIntern', 'lbRoleVet', 'lbAcceptedEdits', 'lbAcceptedEditsOne', 'lbYou', 'lbDevRow',
    'lbDevNote', 'lbEmpty', 'lbFooterNote', 'lbEditCredit', 'lbServerNotReady', 'devAcceptBtn', 'rm_credit_title',
  ]
  for (const key of keys) {
    assert.ok(en[key], `en ${key}`)
    assert.ok(bn[key], `bn ${key}`)
  }
  assert.equal(en.creditMenuItem, 'Public credit & Leaderboard name')
  assert.equal(bn.creditMenuItem, 'পাবলিক ক্রেডিট ও লিডারবোর্ডে নাম')
  assert.equal(en.lbEmpty, 'No points yet in this period. Accepted reports and Handbook edits earn +5 each.')
  assert.equal(bn.lbDevNote, 'ডেভ মোড টেস্ট: আসল লিডারবোর্ড দেখতে সাইন-ইন লাগবে।')
  for (const role of ['farmer', 'student', 'intern', 'vet']) {
    assert.match(en[`rm_credit_${role}`], /Leaderboard/)
    assert.match(en[`rm_credit_${role}`], /Points Wallet/)
    assert.match(bn[`rm_credit_${role}`], /লিডারবোর্ড/)
    assert.match(en[`rm_handbook_${role}`], /award icon/)
    assert.match(bn[`rm_handbook_${role}`], /পদক আইকন/)
  }
  assert.match(read('../src/components/RoleManual.jsx'), /'handbook', 'credit'/)
})

test('entry points and selectors: menu, Suggest Edit link, wallet tabs, filters, rows, dev accept', () => {
  const dashboard = read('../src/Dashboard.jsx')
  assert.match(dashboard, /data-menu="public-credit"/)
  assert.match(dashboard, /data-menu="leaderboard"/)
  assert.match(dashboard, /setPointsWalletInitialTab\('leaderboard'\)/)
  assert.match(dashboard, /OPEN_PUBLIC_CREDIT_EVENT/)
  assert.match(read('../src/veterinary/SuggestEditForm.jsx'), /requestOpenPublicCredit/)
  const wallet = read('../src/veterinary/PointsWalletModal.jsx')
  assert.match(wallet, /data-pw-tab="points"/)
  assert.match(wallet, /data-pw-tab="leaderboard"/)
  const lb = read('../src/veterinary/LeaderboardPanel.jsx')
  for (const sel of ['data-lb-period={p.value}', 'data-lb-role={r.dataKey}', 'data-lb-row=""', 'data-rank={row.rank}', 'data-lb="empty"', 'data-lb="edit-credit"', "data-lb={row.isMe ? 'me' : undefined}"]) {
    assert.ok(lb.includes(sel), sel)
  }
  assert.doesNotMatch(lb, /Contributor [0-9A-F]{4}/, 'no invented people')
  const form = read('../src/veterinary/PublicCreditForm.jsx')
  for (const sel of ["data-credit-field={field.key}", "'data-credit-field': field.key", 'data-credit="fill"', 'data-credit="save"', 'data-credit="preview"', 'data-credit={sw.dataKey}']) {
    assert.ok(form.includes(sel), sel)
  }
  const panel = read('../src/veterinary/MyContributionsPanel.jsx')
  assert.match(panel, /data-dev-accept=\{item\.id\}/)
  assert.match(panel, /Boolean\(isDevGuest\) && isLocalTestBypassActive\(\)/, 'dev accept only while the local-test bypass is active')
})

test('Home "Sheds & Heat" card follows shed changes without reloading Home', () => {
  const sheds = read('../src/lib/shedManager.js')
  assert.match(sheds, /function persistSheds[\s\S]*dispatchEvent\(new CustomEvent\(POULTRYMEDIX_SHEDS_UPDATED_EVENT/)
  for (const fn of ['addShed', 'updateShed', 'deleteShed']) {
    assert.match(sheds, new RegExp(`export function ${fn}[\\s\\S]*?return persistSheds\\(`), fn)
  }
  const dashboard = read('../src/Dashboard.jsx')
  assert.match(dashboard, /window\.addEventListener\(POULTRYMEDIX_SHEDS_UPDATED_EVENT, syncSheds\)/)
  assert.match(dashboard, /sheds: \{ subtitle: sheds\.length \? t\('toolShedsSub'/)
})
