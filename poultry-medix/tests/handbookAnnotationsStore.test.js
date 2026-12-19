// Handbook annotation store: highlights persist colour id + hex + opacity; prefs remember the last pick.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildStudyNotesPrintHtml,
  clearMemoryAnnotationsForTests,
  highlightFields,
  loadHandbookAnnotations,
  loadHighlightPrefs,
  restoreHighlightAnnotation,
  saveHighlightPrefs,
  upsertHighlightAnnotation,
} from '../src/lib/handbookAnnotationsStore.js'

const span = { diseaseId: 'nd', sectionKey: 'overview:en', startOffset: 0, endOffset: 9, text: 'Newcastle' }

test('a highlight stores its colour hex and opacity; an edit without opacity keeps it', () => {
  clearMemoryAnnotationsForTests()
  let state = upsertHighlightAnnotation('u1', { ...span, color: 'teal', opacity: 0.7 })
  const [created] = state.highlights
  assert.equal(created.color, 'teal')
  assert.equal(created.colorHex, '#2dd4bf')
  assert.equal(created.opacity, 0.7)

  state = upsertHighlightAnnotation('u1', { ...span, id: created.id, color: 'lavender', bold: true })
  assert.equal(state.highlights[0].color, 'lavender')
  assert.equal(state.highlights[0].colorHex, '#a78bfa')
  assert.equal(state.highlights[0].opacity, 0.7, 'opacity kept')

  state = upsertHighlightAnnotation('u1', { ...span, id: created.id, color: 'none', bold: true })
  assert.deepEqual(
    { color: state.highlights[0].color, colorHex: state.highlights[0].colorHex, opacity: state.highlights[0].opacity },
    { color: 'none', colorHex: '', opacity: null },
  )
  assert.equal(state.highlights.length, 1)
})

test('out-of-range opacity and unknown colours are normalised when saved', () => {
  assert.deepEqual(highlightFields('mint', 5), { color: 'mint', colorHex: '#4ade80', opacity: 0.9 })
  assert.deepEqual(highlightFields('???', 'x'), { color: 'yellow', colorHex: '#facc15', opacity: 0.45 })
  assert.deepEqual(highlightFields('none', 0.5), { color: 'none', colorHex: '', opacity: null })
})

test('a legacy record (no colour hex / opacity) loads, renders and restores without errors', () => {
  clearMemoryAnnotationsForTests()
  const legacy = { id: 'old-1', ...span, color: 'yellow', bold: false, underline: true, note: '' }
  restoreHighlightAnnotation('u2', legacy)
  const [loaded] = loadHandbookAnnotations('u2').highlights
  assert.deepEqual(loaded, legacy, 'stored as it was')
  const html = buildStudyNotesPrintHtml({ annotations: loadHandbookAnnotations('u2') })
  assert.match(html, /background:rgba\(250, 204, 21, 0\.45\)/)
  assert.match(html, /text-decoration:underline/)
})

test('last highlight colour / opacity is remembered on this device', () => {
  clearMemoryAnnotationsForTests()
  assert.deepEqual(loadHighlightPrefs(), { color: 'yellow', opacity: 0.45 })
  assert.deepEqual(saveHighlightPrefs({ color: 'rose', opacity: 0.65 }), { color: 'rose', opacity: 0.65 })
  assert.deepEqual(loadHighlightPrefs(), { color: 'rose', opacity: 0.65 })
  saveHighlightPrefs({ color: 'none', opacity: 2 })
  assert.deepEqual(loadHighlightPrefs(), { color: 'yellow', opacity: 0.9 })
})
