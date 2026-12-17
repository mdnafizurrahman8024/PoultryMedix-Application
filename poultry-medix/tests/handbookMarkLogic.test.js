// Handbook toolbar marks: Highlight at once, plain Bold, Text colour, and the reduced tap-a-mark menu.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  applyMarkAction,
  isEmptyMark,
  markClassName,
  markMenuItems,
  markState,
  selectionToolbarItems,
} from '../src/lib/handbookMarkLogic.js'

test('Highlight applies yellow at once and toggles off', () => {
  const on = applyMarkAction(null, 'highlight')
  assert.equal(on.color, 'yellow')
  assert.equal(applyMarkAction(on, 'highlight').color, 'none')
  assert.equal(applyMarkAction(on, 'set-highlight-color', 'mint').color, 'mint')
})

test('Bold is plain bold: no background colour of its own', () => {
  const bold = applyMarkAction(null, 'bold')
  assert.equal(bold.bold, true)
  assert.equal(bold.color, 'none')
  assert.equal(bold.textColor, '')
  assert.equal(markClassName(bold), 'pmx-hb-mark is-none is-bold')
  // Bold on a highlight keeps the highlight as it is.
  assert.equal(applyMarkAction({ color: 'blue' }, 'bold').color, 'blue')
})

test('Text colour sets the letters only; Default clears it', () => {
  const red = applyMarkAction(null, 'text-color', 'red')
  assert.equal(red.textColor, 'red')
  assert.equal(red.color, 'none')
  assert.equal(markClassName(red), 'pmx-hb-mark is-none is-text-red')
  assert.equal(applyMarkAction(red, 'text-color', '').textColor, '')
  assert.equal(applyMarkAction(red, 'text-color', 'purple').textColor, '')
})

test('tap-a-mark menu lists only the actions of that mark', () => {
  assert.deepEqual(markMenuItems({ color: 'yellow' }), ['highlight-colors', 'remove-highlight'])
  assert.deepEqual(markMenuItems({ color: 'none', bold: true }), ['remove-bold'])
  assert.deepEqual(markMenuItems({ color: 'none', textColor: 'green' }), ['text-colors', 'remove-text-color'])
  assert.deepEqual(markMenuItems({ color: 'none', note: 'check dose' }), ['edit-note', 'delete-note'])
  assert.deepEqual(markMenuItems({ color: 'none', underline: true }), ['remove-underline'])
  const all = markMenuItems({ color: 'rose', bold: true, textColor: 'blue', note: 'n' })
  for (const forbidden of ['bold', 'underline', 'sticky-note', 'selection-suggest-edit', 'copy', 'highlight']) {
    assert.equal(all.includes(forbidden), false, forbidden)
  }
})

test('removing the last mark leaves an empty span (deleted, not saved)', () => {
  assert.equal(isEmptyMark(applyMarkAction({ color: 'none', bold: true }, 'remove-bold')), true)
  assert.equal(isEmptyMark(applyMarkAction({ color: 'yellow', bold: true }, 'remove-highlight')), false)
  assert.equal(isEmptyMark(applyMarkAction({ color: 'none', note: 'x' }, 'delete-note')), true)
})

test('old saves without the newer fields load as before', () => {
  assert.deepEqual(markState({ color: 'mint', bold: true, underline: true }), {
    color: 'mint', bold: true, underline: true, textColor: '', note: '',
  })
  // A record without a colour was always a yellow highlight.
  assert.equal(markState({ bold: false }).color, 'yellow')
  assert.equal(markClassName({ color: 'yellow', underline: true }), 'pmx-hb-mark is-yellow is-underline')
})

test('selection toolbar order: Highlight, Bold, Text colour, Sticky note, then Copy …', () => {
  assert.deepEqual(selectionToolbarItems().slice(0, 5), ['highlight', 'bold', 'text-color', 'sticky-note', 'copy'])
  assert.equal(selectionToolbarItems().includes('share'), false)
  assert.equal(selectionToolbarItems({ canShare: true })[5], 'share')
  assert.equal(selectionToolbarItems().includes('underline'), false)
})
