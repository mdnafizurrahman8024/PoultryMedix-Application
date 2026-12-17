/**
 * Handbook marks: what one saved span carries and what each toolbar button does to it.
 *
 * A mark (one highlight record) can carry, independently:
 *   - color      'yellow' | 'mint' | 'blue' | 'rose' (background highlight) or 'none'
 *   - bold       plain bold, no colour of its own
 *   - textColor  '' | 'red' | 'green' | 'blue' | 'orange' (the letters only, no background)
 *   - underline  legacy only (older saves); it can be removed but no longer added
 *   - note       sticky note text
 *
 * Old saves without the newer fields load as before: a missing colour was always a highlight
 * (yellow), a missing textColor means the default text colour.
 */

export const HIGHLIGHT_COLOR_IDS = ['yellow', 'mint', 'blue', 'rose']
export const DEFAULT_HIGHLIGHT_COLOR = 'yellow'

export const TEXT_COLORS = [
  { id: 'red', labelKey: 'handbookTextColorRed', hex: '#b91c1c', darkHex: '#fca5a5' },
  { id: 'green', labelKey: 'handbookTextColorGreen', hex: '#15803d', darkHex: '#86efac' },
  { id: 'blue', labelKey: 'handbookTextColorBlue', hex: '#1d4ed8', darkHex: '#93c5fd' },
  { id: 'orange', labelKey: 'handbookTextColorOrange', hex: '#c2410c', darkHex: '#fdba74' },
]
export const TEXT_COLOR_IDS = TEXT_COLORS.map((c) => c.id)

export function normalizeHighlightColor(color) {
  if (color === 'none') return 'none'
  return HIGHLIGHT_COLOR_IDS.includes(color) ? color : DEFAULT_HIGHLIGHT_COLOR
}

export function normalizeTextColor(textColor) {
  return TEXT_COLOR_IDS.includes(textColor) ? textColor : ''
}

/** The formatting of a saved record (or of nothing yet: a fresh selection has no marks). */
export function markState(record) {
  if (!record) return { color: 'none', bold: false, underline: false, textColor: '', note: '' }
  return {
    color: normalizeHighlightColor(record.color),
    bold: Boolean(record.bold),
    underline: Boolean(record.underline),
    textColor: normalizeTextColor(record.textColor),
    note: String(record.note || ''),
  }
}

export function hasHighlight(mark) {
  return normalizeHighlightColor(mark?.color) !== 'none'
}

/** True when nothing is left on the span (it should then be deleted, not saved). */
export function isEmptyMark(mark) {
  const state = markState(mark)
  return state.color === 'none' && !state.bold && !state.underline && !state.textColor && !state.note.trim()
}

/** CSS classes for a rendered mark (reader and My Highlights drawer). */
export function markClassName(record) {
  const state = markState(record)
  const classes = ['pmx-hb-mark', `is-${state.color}`]
  if (state.bold) classes.push('is-bold')
  if (state.underline) classes.push('is-underline')
  if (state.textColor) classes.push(`is-text-${state.textColor}`)
  return classes.join(' ')
}

/**
 * What a toolbar or popover action does to a mark. Returns the new state (never mutates).
 *   highlight            toggle: off → yellow at once (no colour sheet), on → none
 *   set-highlight-color  value = colour id
 *   bold                 toggle plain bold (the background colour is left as it is)
 *   text-color           value = text colour id, or '' for Default
 *   set-note             value = note text
 *   remove-highlight | remove-bold | remove-text-color | remove-underline | delete-note
 */
export function applyMarkAction(mark, action, value) {
  const state = markState(mark)
  switch (action) {
    case 'highlight':
      return { ...state, color: state.color === 'none' ? DEFAULT_HIGHLIGHT_COLOR : 'none' }
    case 'set-highlight-color':
      return { ...state, color: normalizeHighlightColor(value) }
    case 'bold':
      return { ...state, bold: !state.bold }
    case 'text-color':
      return { ...state, textColor: normalizeTextColor(value) }
    case 'set-note':
      return { ...state, note: String(value ?? '').slice(0, 600) }
    case 'remove-highlight':
      return { ...state, color: 'none' }
    case 'remove-bold':
      return { ...state, bold: false }
    case 'remove-text-color':
      return { ...state, textColor: '' }
    case 'remove-underline':
      return { ...state, underline: false }
    case 'delete-note':
      return { ...state, note: '' }
    default:
      return state
  }
}

/**
 * The reduced menu shown when an existing mark is tapped: only the actions for the marks that
 * span carries (no Bold / Underline / Sticky note / Suggest Edit / Copy here).
 */
export function markMenuItems(record) {
  const state = markState(record)
  const items = []
  if (state.color !== 'none') items.push('highlight-colors', 'remove-highlight')
  if (state.bold) items.push('remove-bold')
  if (state.textColor) items.push('text-colors', 'remove-text-color')
  if (state.underline) items.push('remove-underline')
  if (state.note.trim()) items.push('edit-note', 'delete-note')
  return items
}

/** Order of the selection toolbar buttons (Share only where the device can share). */
export function selectionToolbarItems({ canShare = false } = {}) {
  return [
    'highlight', 'bold', 'text-color', 'sticky-note',
    'copy', ...(canShare ? ['share'] : []), 'selection-suggest-edit', 'selection-undo', 'selection-redo', 'close',
  ]
}
