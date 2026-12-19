// Handbook toolbar marks: highlight swatches + opacity, plain Bold, Text colour plate, the reduced
// tap-a-mark menu, and loading of older saves.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_HIGHLIGHT_OPACITY,
  HIGHLIGHT_COLOR_IDS,
  TEXT_COLOR_IDS,
  applyMarkAction,
  highlightNeedsDarkText,
  isEmptyMark,
  markClassName,
  markMenuItems,
  markState,
  markStyle,
  normalizeHighlightColor,
  normalizeHighlightOpacity,
  normalizeHighlightPrefs,
  normalizeTextColor,
  rgbaOf,
  selectionToolbarItems,
} from '../src/lib/handbookMarkLogic.js'

test('palettes: seven highlight swatches and six text colours', () => {
  assert.deepEqual(HIGHLIGHT_COLOR_IDS, ['yellow', 'mint', 'blue', 'lavender', 'rose', 'orange', 'teal'])
  assert.deepEqual(TEXT_COLOR_IDS, ['red', 'green', 'blue', 'orange', 'purple', 'slate'])
})

test('Highlight toggle uses the remembered colour / opacity; a swatch sets colour + opacity', () => {
  const on = applyMarkAction(null, 'highlight')
  assert.equal(on.color, 'yellow')
  assert.equal(on.opacity, DEFAULT_HIGHLIGHT_OPACITY)
  assert.equal(applyMarkAction(on, 'highlight').color, 'none')
  const remembered = applyMarkAction(null, 'highlight', { color: 'teal', opacity: 0.7 })
  assert.equal(remembered.color, 'teal')
  assert.equal(remembered.colorHex, '#2dd4bf')
  assert.equal(remembered.opacity, 0.7)
  assert.equal(applyMarkAction(on, 'set-highlight-color', 'mint').color, 'mint')
  const lavender = applyMarkAction(on, 'set-highlight-color', { color: 'lavender', opacity: 0.8 })
  assert.equal(lavender.color, 'lavender')
  assert.equal(lavender.opacity, 0.8)
  // A colour without an opacity keeps the mark's own.
  assert.equal(applyMarkAction(lavender, 'set-highlight-color', 'orange').opacity, 0.8)
  assert.equal(applyMarkAction(lavender, 'set-highlight-opacity', 0.3).opacity, 0.3)
  assert.equal(applyMarkAction(lavender, 'remove-highlight').color, 'none')
  assert.equal(applyMarkAction(lavender, 'remove-highlight').colorHex, '')
})

test('opacity is clamped to 20 % – 90 % and never NaN', () => {
  assert.equal(normalizeHighlightOpacity(0.05), 0.2)
  assert.equal(normalizeHighlightOpacity(1), 0.9)
  assert.equal(normalizeHighlightOpacity('0.555'), 0.56)
  for (const bad of [undefined, null, '', 'abc', NaN, Infinity, true, {}]) {
    assert.equal(normalizeHighlightOpacity(bad), DEFAULT_HIGHLIGHT_OPACITY, String(bad))
  }
  assert.equal(rgbaOf('#facc15', 0.45), 'rgba(250, 204, 21, 0.45)')
  assert.equal(rgbaOf('nope', 0.45), '')
})

test('remembered prefs: unreadable values fall back to yellow 45 %', () => {
  assert.deepEqual(normalizeHighlightPrefs(null), { color: 'yellow', opacity: 0.45 })
  assert.deepEqual(normalizeHighlightPrefs({ color: 'none', opacity: 'x' }), { color: 'yellow', opacity: 0.45 })
  assert.deepEqual(normalizeHighlightPrefs({ color: 'teal', opacity: 0.6 }), { color: 'teal', opacity: 0.6 })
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
  assert.deepEqual(markStyle(red), { '--hb-tc': '#be123c', '--hb-tc-dark': '#fda4af' })
  assert.equal(applyMarkAction(red, 'text-color', '').textColor, '')
  assert.equal(applyMarkAction(red, 'text-color', 'purple').textColor, 'purple')
  assert.equal(applyMarkAction(red, 'text-color', 'magenta').textColor, '')
})

test('old text-colour names map onto the new palette', () => {
  assert.equal(normalizeTextColor('red'), 'red')
  assert.equal(normalizeTextColor('Orange'), 'orange')
  assert.equal(normalizeTextColor('crimson'), 'red')
  assert.equal(normalizeTextColor('brown'), 'orange')
  assert.equal(normalizeTextColor('grey'), 'slate')
  assert.equal(normalizeTextColor('#c2410c'), 'orange')
  assert.equal(normalizeTextColor(null), '')
  assert.equal(normalizeTextColor(42), '')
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
    color: 'mint', colorHex: '#4ade80', opacity: 0.45, bold: true, underline: true, textColor: '', note: '',
  })
  // A record without a colour (or with a true / boolean flag) was always a yellow highlight.
  for (const legacy of [{ bold: false }, { color: true }, { color: 'true' }, { color: null }, { color: 'unknown' }]) {
    const state = markState(legacy)
    assert.equal(state.color, 'yellow', JSON.stringify(legacy))
    assert.equal(state.opacity, 0.45)
  }
  assert.equal(markState({ color: false }).color, 'none')
  // Old fill hexes and other spellings.
  assert.equal(normalizeHighlightColor('#FEF08A'), 'yellow')
  assert.equal(normalizeHighlightColor(undefined, '#bbf7d0'), 'mint')
  assert.equal(normalizeHighlightColor('pink'), 'rose')
  assert.equal(normalizeHighlightColor(undefined, '#2dd4bf'), 'teal')
  assert.equal(markClassName({ color: 'yellow', underline: true }), 'pmx-hb-mark is-yellow is-underline')
  assert.deepEqual(markStyle({ color: 'yellow' }), { backgroundColor: 'rgba(250, 204, 21, 0.45)' })
  assert.equal(markStyle({ color: 'none', bold: true }), undefined)
})

test('night mode: light letters on faint highlights, dark letters on strong ones', () => {
  assert.equal(highlightNeedsDarkText('#facc15', 0.2), false)
  assert.equal(highlightNeedsDarkText('#facc15', 0.9), true)
  assert.equal(markClassName({ color: 'yellow', opacity: 0.9 }), 'pmx-hb-mark is-yellow is-hl-strong')
  assert.equal(highlightNeedsDarkText('bad', 0.9), false)
})

test('selection toolbar order: Highlight, Bold, Text colour, Sticky note, then Copy …', () => {
  assert.deepEqual(selectionToolbarItems().slice(0, 5), ['highlight', 'bold', 'text-color', 'sticky-note', 'copy'])
  assert.equal(selectionToolbarItems().includes('share'), false)
  assert.equal(selectionToolbarItems({ canShare: true })[5], 'share')
  assert.equal(selectionToolbarItems().includes('underline'), false)
})
