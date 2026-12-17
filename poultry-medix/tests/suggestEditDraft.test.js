// PoultryMedix Handbook → Suggest Edit: draft queue, shared reference, validation, row mapping,
// status labels and the batch submit (mocked Supabase client, no network).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  SUGGEST_EDIT_DRAFT_KEY,
  appendItem,
  buildContributionRows,
  buildReferenceSource,
  checkProofPhoto,
  contributionStatusInfo,
  effectiveReference,
  emptyDraft,
  isSharedReferenceOn,
  isSuggestEditSchemaError,
  itemFromSelection,
  manualItem,
  proofObjectPath,
  readSuggestEditDraft,
  removeItem,
  setSharedReference,
  updateItem,
  updateSharedReference,
  uuidV4,
  validateDraft,
  writeSuggestEditDraft,
} from '../src/lib/suggestEditDraft.js'
import { submitSuggestEditBatch } from '../src/lib/bookContributionsStore.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data }
}

const selection = (over = {}) => itemFromSelection({
  chapterId: 'newcastle-disease',
  chapterTitle: 'Newcastle Disease',
  sectionKey: 'clinical_signs:en',
  sectionLabel: 'Clinical signs',
  startOffset: 12,
  endOffset: 48,
  text: '  Greenish diarrhoea and twisted necks.  ',
  lang: 'en',
  ...over,
})

function filled(item, over = {}) {
  return { ...item, suggestedText: 'Greenish diarrhoea, torticollis and paralysis.', refTitle: 'Diseases of Poultry', refAuthor: 'Swayne, 14th ed.', refPage: '112', ...over }
}

test('selection → passage with chapter, base section key, offsets and language', () => {
  const item = selection()
  assert.equal(item.source, 'selection')
  assert.equal(item.chapterId, 'newcastle-disease')
  assert.equal(item.sectionKey, 'clinical_signs', 'the reader language suffix is dropped')
  assert.equal(item.sectionLabel, 'Clinical signs')
  assert.equal(item.startOffset, 12)
  assert.equal(item.endOffset, 48)
  assert.equal(item.passageText, 'Greenish diarrhoea and twisted necks.')
  assert.equal(itemFromSelection({ lang: 'bn' }).lang, 'bn')
  const manual = manualItem({ chapterId: 'ib', chapterTitle: 'IB' })
  assert.equal(manual.source, 'manual')
  assert.equal(manual.startOffset, null)
})

test('queue: append never overwrites, update / remove by id; 2nd passage turns the shared reference on', () => {
  let draft = emptyDraft()
  const first = filled(selection())
  draft = appendItem(draft, first)
  assert.equal(draft.items.length, 1)
  assert.equal(draft.sharedRef, null)
  assert.equal(isSharedReferenceOn(draft), false, 'never with one passage')

  draft = appendItem(draft, selection({ startOffset: 60, endOffset: 90, text: 'Second line' }))
  assert.equal(draft.items.length, 2)
  assert.equal(draft.items[0].passageText, first.passageText, 'first passage kept')
  assert.equal(isSharedReferenceOn(draft), true, 'default on with 2+ passages')
  assert.deepEqual(draft.shared, { refTitle: 'Diseases of Poultry', refAuthor: 'Swayne, 14th ed.' }, 'copied from passage 1')

  const secondId = draft.items[1].id
  draft = updateItem(draft, secondId, { suggestedText: 'Fixed', refPage: '113', source: 'manual', id: 'hijack' })
  assert.equal(draft.items[1].suggestedText, 'Fixed')
  assert.equal(draft.items[1].id, secondId, 'id cannot change')
  assert.equal(draft.items[1].source, 'selection', 'source cannot change')

  draft = appendItem(draft, manualItem({ chapterId: 'ib', chapterTitle: 'Infectious Bronchitis' }))
  assert.equal(draft.items.length, 3)
  draft = removeItem(draft, secondId)
  assert.deepEqual(draft.items.map((i) => i.chapterId), ['newcastle-disease', 'ib'])
})

test('shared reference: on → one title / author for all; off → each passage keeps a value', () => {
  let draft = appendItem(appendItem(emptyDraft(), filled(selection())), selection({ text: 'B' }))
  draft = updateSharedReference(draft, { refTitle: 'Merck Veterinary Manual' })
  assert.deepEqual(effectiveReference(draft, draft.items[1]), { refTitle: 'Merck Veterinary Manual', refAuthor: 'Swayne, 14th ed.' })
  draft = setSharedReference(draft, false)
  assert.equal(isSharedReferenceOn(draft), false)
  assert.equal(draft.items[1].refTitle, 'Merck Veterinary Manual', 'empty passage takes the shared title when turned off')
  assert.equal(draft.items[0].refTitle, 'Diseases of Poultry', 'own title kept')
  // Once the user turned it off, adding a 3rd passage does not switch it back on.
  draft = appendItem(draft, selection({ text: 'C' }))
  assert.equal(isSharedReferenceOn(draft), false)
})

test('validation names each passage and its missing fields', () => {
  assert.deepEqual(validateDraft(emptyDraft()), [{ index: -1, itemId: '', missing: ['items'] }])
  let draft = appendItem(emptyDraft(), filled(selection()))
  assert.deepEqual(validateDraft(draft), [])
  draft = appendItem(draft, manualItem({}))
  draft = setSharedReference(draft, false)
  let problems = validateDraft(draft)
  assert.equal(problems.length, 1)
  assert.equal(problems[0].index, 1)
  assert.deepEqual(problems[0].missing, ['chapter', 'passage', 'suggested', 'page'], 'turning shared off copied the title into passage 2')
  draft = updateItem(draft, draft.items[1].id, { refTitle: '' })
  problems = validateDraft(draft)
  assert.deepEqual(problems[0].missing, ['chapter', 'passage', 'suggested', 'refTitle', 'page'])
  // With the shared reference on, the shared title counts for every passage.
  draft = setSharedReference(draft, true)
  draft = updateItem(draft, draft.items[1].id, { chapterId: 'ib', passageText: 'x', suggestedText: 'y', refPage: '4' })
  assert.deepEqual(validateDraft(draft), [])
  draft = updateSharedReference(draft, { refTitle: ' ' })
  assert.deepEqual(validateDraft(draft).map((p) => p.missing), [['refTitle'], ['refTitle']])
})

test('rows: one per passage, shared batch_id, reference_source citation, offsets only for selections', () => {
  let draft = appendItem(emptyDraft(), filled(selection(), { refPara: '2', refLine: '5', notes: 'See table 4.1' }))
  draft = appendItem(draft, filled(manualItem({ chapterId: 'ib', chapterTitle: 'Infectious Bronchitis', lang: 'bn' }), { passageText: 'Typed passage', refPage: '40' }))
  draft = setSharedReference(draft, false)
  const batchId = uuidV4()
  assert.match(batchId, UUID_V4)
  assert.match(uuidV4({ getRandomValues: (b) => b.fill(7) }), UUID_V4, 'fallback without randomUUID')
  const rows = buildContributionRows(draft, { userId: 'u-1', batchId, proofPaths: { [draft.items[0].id]: 'book-contributions/u-1/newcastle-disease/1-1.jpg' } })
  assert.equal(rows.length, 2)
  assert.ok(rows.every((row) => row.batch_id === batchId && row.user_id === 'u-1'))
  assert.ok(rows.every((row) => row.contribution_type === 'correction' && row.status === 'pending' && row.disease_id === null && row.points_awarded === 5))
  const [a, b] = rows
  assert.equal(a.chapter_key, 'newcastle-disease')
  assert.equal(a.section_key, 'clinical_signs')
  assert.equal(a.start_offset, 12)
  assert.equal(a.end_offset, 48)
  assert.equal(a.passage_text, 'Greenish diarrhoea and twisted necks.')
  assert.equal(a.suggested_text, 'Greenish diarrhoea, torticollis and paralysis.')
  assert.equal(a.reference_source, 'Diseases of Poultry · Swayne, 14th ed. · p. 112, para 2, line 5')
  assert.equal(a.description, 'Greenish diarrhoea, torticollis and paralysis.\n\nNotes: See table 4.1')
  assert.equal(a.image_url, 'book-contributions/u-1/newcastle-disease/1-1.jpg')
  assert.equal(a.lang, 'en')
  assert.equal(b.start_offset, null)
  assert.equal(b.end_offset, null)
  assert.equal(b.image_url, null)
  assert.equal(b.lang, 'bn')
  assert.equal(buildReferenceSource({ refTitle: 'X', refPage: '9' }), 'X · p. 9')
  assert.equal(proofObjectPath({ userId: 'u-1', chapterKey: 'nd/../x', timestamp: 5, n: 2, fileName: 'a.PNG' }), 'u-1/ndx/5-2.png')
})

test('proof photo: one JPG / PNG / WEBP up to 8 MB', () => {
  assert.equal(checkProofPhoto({ type: 'image/jpeg', name: 'a.jpg', size: 1000 }), '')
  assert.equal(checkProofPhoto({ type: 'image/webp', name: 'a.webp', size: 1000 }), '')
  assert.equal(checkProofPhoto({ type: 'image/gif', name: 'a.gif', size: 1000 }), 'type')
  assert.equal(checkProofPhoto({ type: 'image/png', name: 'a.png', size: 9 * 1024 * 1024 }), 'size')
})

test('status → label: pending / accepted (verified, approved) / rejected / needs revision', () => {
  assert.equal(contributionStatusInfo('pending').labelKey, 'contribStatusPending')
  assert.equal(contributionStatusInfo('verified').labelKey, 'contribStatusAccepted')
  assert.equal(contributionStatusInfo('approved').key, 'accepted')
  assert.equal(contributionStatusInfo('approved').points, 5)
  assert.equal(contributionStatusInfo('rejected').labelKey, 'contribStatusRejected')
  assert.equal(contributionStatusInfo('needs_revision').labelKey, 'contribStatusNeedsRevision')
  assert.equal(contributionStatusInfo('needs_revision').tone, 'revision')
  assert.equal(contributionStatusInfo(undefined).key, 'pending')
  for (const lang of ['en', 'bn']) {
    const strings = JSON.parse(read(`../src/locales/${lang}/translation.json`))
    for (const key of ['contribStatusPending', 'contribStatusAccepted', 'contribStatusRejected', 'contribStatusNeedsRevision', 'suggestEditTitle', 'suggestEditSubmit', 'suggestEditServerNotReady', 'rm_handbook_title', 'rm_handbook_vet']) {
      assert.equal(typeof strings[key], 'string', `${lang}: ${key}`)
    }
  }
})

test('draft persists per user under poultrymedix_suggest_edit_draft_v1; empty drafts are dropped', () => {
  const storage = memoryStorage()
  const draft = appendItem(emptyDraft(), selection())
  writeSuggestEditDraft(storage, 'user-1', draft)
  assert.ok(storage.data.has(SUGGEST_EDIT_DRAFT_KEY))
  assert.equal(readSuggestEditDraft(storage, 'user-1').items[0].passageText, draft.items[0].passageText)
  assert.equal(readSuggestEditDraft(storage, 'user-2').items.length, 0)
  writeSuggestEditDraft(storage, 'user-1', emptyDraft())
  assert.deepEqual(JSON.parse(storage.data.get(SUGGEST_EDIT_DRAFT_KEY)), {})
  storage.setItem(SUGGEST_EDIT_DRAFT_KEY, '{not json')
  assert.equal(readSuggestEditDraft(storage, 'user-1').items.length, 0)
})

function mockClient({ insertError = null, uploadError = null, session = 'auth-user' } = {}) {
  const calls = { inserts: [], uploads: [], removed: [] }
  return {
    calls,
    auth: { getSession: async () => ({ data: { session: session ? { user: { id: session } } : null } }) },
    storage: {
      from: () => ({
        upload: async (path) => { calls.uploads.push(path); return { error: uploadError } },
        remove: async (paths) => { calls.removed.push(...paths); return { error: null } },
      }),
    },
    from: (table) => ({
      insert: (rows) => {
        calls.inserts.push({ table, rows })
        return { select: async () => (insertError ? { data: null, error: insertError } : { data: rows.map((row, i) => ({ ...row, id: `row-${i}`, created_at: '2026-12-17T00:00:00Z' })), error: null }) }
      },
    }),
  }
}

test('submit: one insert with one row per passage; schema errors keep the draft with a clear code', async () => {
  let draft = appendItem(emptyDraft(), filled(selection()))
  draft = appendItem(draft, filled(selection({ text: 'Second' })))

  const invalid = await submitSuggestEditBatch({ supabaseClient: mockClient(), userId: 'u', draft: emptyDraft() })
  assert.equal(invalid.code, 'invalid')

  const noSession = await submitSuggestEditBatch({ supabaseClient: mockClient({ session: '' }), userId: 'u', draft })
  assert.equal(noSession.code, 'signin')

  const client = mockClient()
  const proof = { name: 'proof.jpg', type: 'image/jpeg', size: 10 }
  const ok = await submitSuggestEditBatch({ supabaseClient: client, userId: 'auth-user', draft, proofFiles: { [draft.items[0].id]: proof } })
  assert.equal(ok.ok, true)
  assert.equal(client.calls.inserts.length, 1, 'a single insert')
  assert.equal(client.calls.inserts[0].table, 'book_contributions')
  assert.equal(client.calls.inserts[0].rows.length, 2)
  assert.equal(new Set(client.calls.inserts[0].rows.map((r) => r.batch_id)).size, 1)
  assert.match(client.calls.inserts[0].rows[0].batch_id, UUID_V4)
  assert.equal(client.calls.uploads.length, 1)
  assert.match(client.calls.uploads[0], /^auth-user\/newcastle-disease\/\d+-1\.jpg$/)
  assert.equal(ok.records.length, 2)

  const schemaClient = mockClient({ insertError: { code: 'PGRST204', message: "Could not find the 'batch_id' column" } })
  const schema = await submitSuggestEditBatch({ supabaseClient: schemaClient, userId: 'auth-user', draft, proofFiles: { [draft.items[0].id]: proof } })
  assert.equal(schema.ok, false)
  assert.equal(schema.code, 'schema')
  assert.equal(schemaClient.calls.removed.length, 1, 'uploaded proof removed again')
  assert.equal(isSuggestEditSchemaError({ code: '42703' }), true)
  assert.equal(isSuggestEditSchemaError({ code: '23503' }), true)
  assert.equal(isSuggestEditSchemaError({ code: '42501' }), false)

  const otherError = await submitSuggestEditBatch({ supabaseClient: mockClient({ insertError: { code: '42501', message: 'denied' } }), userId: 'auth-user', draft })
  assert.equal(otherError.code, 'insert')
})

test('Dev Guest saves on the device only — no network, no points', async () => {
  const client = mockClient()
  const draft = appendItem(emptyDraft(), filled(selection()))
  const result = await submitSuggestEditBatch({ supabaseClient: client, isDevGuest: true, draft })
  assert.equal(result.ok, true)
  assert.equal(result.local, true)
  assert.equal(client.calls.inserts.length, 0)
  assert.equal(client.calls.uploads.length, 0)
  const src = read('../src/veterinary/SuggestEditForm.jsx') + read('../src/lib/bookContributionsStore.js')
  assert.equal(/addPoints|awardContributionPoints|record_clinical_point_reward/.test(src), false)
})

test('Handbook: header order title → Suggest Edit → Bookmark → My Contributions; no old correction button', () => {
  const src = read('../src/veterinary/DiseaseHandbook.jsx')
  const header = src.slice(src.indexOf('className="pmx-hb-title-line"'), src.indexOf('className="pmx-hb-utility-controls"'))
  const order = ['id="handbook-page-title"', 'data-hb-action="suggest-edit"', 'data-hb-action="bookmark-filter"', 'data-hb-action="my-contributions"']
  const at = order.map((needle) => header.indexOf(needle))
  assert.ok(at.every((i) => i >= 0), 'all header parts present')
  assert.deepEqual([...at].sort((x, y) => x - y), at, 'in order')
  assert.match(header, /data-hb="suggest-edit-badge"/)
  const chapter = src.slice(src.indexOf('className="pmx-hb-chapter-title-row"'))
  const chapterOrder = ['data-hb-action="chapter-suggest-edit"', 'data-hb-action="chapter-bookmark"', 'data-hb-action="chapter-my-contributions"'].map((n) => chapter.indexOf(n))
  assert.ok(chapterOrder.every((i, k) => i >= 0 && (k === 0 || i > chapterOrder[k - 1])), 'chapter header in the same order')
  assert.equal(src.includes('handbookSuggestCorrectionBtn'), false)
  assert.match(src, /data-hb-action="copy"/)
  assert.match(src, /data-hb-action="selection-suggest-edit"/)
  assert.match(src, /data-hb-action="selection-undo"/)
  assert.match(src, /data-hb-action="undo"[\s\S]*aria-disabled=\{!readerCanUndo\}/)
  const en = JSON.parse(read('../src/locales/en/translation.json'))
  const bn = JSON.parse(read('../src/locales/bn/translation.json'))
  assert.equal(en.guidelinesTitle, 'PoultryMedix Handbook')
  assert.equal(bn.guidelinesTitle, 'পোল্ট্রিমেডিক্স হ্যান্ডবুক')
  assert.equal(en.suggestEditTitle, 'Suggest Edit')
  assert.equal(bn.suggestEditTitle, 'সংশোধন প্রস্তাব')
  assert.match(read('../src/components/RoleManual.jsx'), /'contribute', 'handbook'/)
})
