// Handbook Undo / Redo: {before, after} per highlight change, exact restore, redo, scope per section.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  annotationChangeToApply,
  annotationScope,
  canRedo,
  canUndo,
  createAnnotationHistory,
  recordAnnotationChange,
  takeRedo,
  takeUndo,
} from '../src/lib/annotationHistory.js'

const hl = (over = {}) => ({
  id: 'hl-1',
  diseaseId: 'nd',
  sectionKey: 'overview:en',
  startOffset: 0,
  endOffset: 10,
  text: 'Newcastle',
  color: 'yellow',
  bold: false,
  underline: false,
  note: '',
  lang: 'en',
  updatedAt: '2026-12-17T00:00:00Z',
  ...over,
})

// A tiny store that applies changes the way DiseaseHandbook does (restore by id / delete by id).
function applyTo(store, change) {
  if (!change) return store
  if (change.type === 'delete') return store.filter((r) => r.id !== change.id)
  const exists = store.some((r) => r.id === change.record.id)
  return exists ? store.map((r) => (r.id === change.record.id ? change.record : r)) : [change.record, ...store]
}

test('create → undo deletes it → redo brings back the same record', () => {
  let history = createAnnotationHistory()
  assert.equal(canUndo(history), false)
  assert.equal(canRedo(history), false)
  const created = hl()
  let store = [created]
  history = recordAnnotationChange(history, { before: null, after: created })
  assert.equal(canUndo(history), true)

  const undo = takeUndo(history)
  store = applyTo(store, annotationChangeToApply(undo.entry, 'undo'))
  history = undo.history
  assert.deepEqual(store, [])
  assert.equal(canRedo(history), true)

  const redo = takeRedo(history)
  store = applyTo(store, annotationChangeToApply(redo.entry, 'redo'))
  history = redo.history
  assert.deepEqual(store, [created])
  assert.equal(canRedo(history), false)
})

test('edit (colour / note) and delete restore the exact previous record', () => {
  const before = hl({ color: 'yellow', note: '' })
  const after = hl({ color: 'green', note: 'check dose', updatedAt: 'later' })
  let store = [after, hl({ id: 'other', diseaseId: 'ib' })]
  let history = recordAnnotationChange(createAnnotationHistory(), { before, after })
  history = recordAnnotationChange(history, { before: after, after: null })
  store = store.filter((r) => r.id !== 'hl-1')

  let step = takeUndo(history)
  store = applyTo(store, annotationChangeToApply(step.entry, 'undo'))
  assert.deepEqual(store.find((r) => r.id === 'hl-1'), after, 'undo delete → edited record back with its id')
  step = takeUndo(step.history)
  store = applyTo(store, annotationChangeToApply(step.entry, 'undo'))
  assert.deepEqual(store.find((r) => r.id === 'hl-1'), before, 'undo edit → original colour and note')
  assert.ok(store.some((r) => r.id === 'other'), 'other records untouched')
})

test('a new change clears redo; no-op changes are not recorded; history is capped', () => {
  let history = recordAnnotationChange(createAnnotationHistory(), { before: null, after: hl() })
  history = takeUndo(history).history
  assert.equal(canRedo(history), true)
  history = recordAnnotationChange(history, { before: null, after: hl({ id: 'hl-2' }) })
  assert.equal(canRedo(history), false)
  const same = recordAnnotationChange(history, { before: hl({ id: 'hl-2' }), after: hl({ id: 'hl-2', updatedAt: 'x' }) })
  assert.equal(same, history, 'timestamp-only change ignored')
  let big = createAnnotationHistory()
  for (let i = 0; i < 60; i += 1) big = recordAnnotationChange(big, { before: null, after: hl({ id: `h${i}` }) })
  assert.equal(big.undo.length, 50)
})

test('scope: the selection toolbar undoes only its own section', () => {
  const a = hl({ id: 'a', diseaseId: 'nd', sectionKey: 'overview:en' })
  const b = hl({ id: 'b', diseaseId: 'ib', sectionKey: 'clinical_signs:en' })
  let history = recordAnnotationChange(createAnnotationHistory(), { before: null, after: a })
  history = recordAnnotationChange(history, { before: null, after: b })
  const scopeA = annotationScope(a)
  assert.equal(scopeA, 'nd|overview:en')
  assert.equal(canUndo(history, scopeA), true)
  assert.equal(canUndo(history, 'nd|pm_lesions:en'), false)
  const step = takeUndo(history, scopeA)
  assert.equal(step.entry.after.id, 'a', 'skips the newer change in another section')
  assert.equal(step.history.undo.length, 1)
  assert.equal(step.history.undo[0].after.id, 'b')
  assert.equal(canRedo(step.history, scopeA), true)
  assert.equal(canRedo(step.history, annotationScope(b)), false)
  assert.equal(takeUndo(createAnnotationHistory()), null)
  assert.equal(annotationChangeToApply(null), null)
})
