/**
 * Handbook marks: what one saved span carries and what each toolbar button does to it.
 *
 * A mark (one highlight record) can carry, independently:
 *   - color      highlight colour id (HIGHLIGHT_PALETTE) or 'none' (no background)
 *   - colorHex   the swatch hex of that colour ('' for 'none'), stored for portability
 *   - opacity    highlight intensity, 0.20 – 0.90 (stored with every highlight)
 *   - bold       plain bold, no colour of its own
 *   - textColor  '' (Default / Auto) or a TEXT_COLORS id (the letters only, no background)
 *   - underline  legacy only (older saves); it can be removed but no longer added
 *   - note       sticky note text
 *
 * Old saves load without errors: a missing / true colour was always a yellow highlight, a missing
 * opacity is DEFAULT_HIGHLIGHT_OPACITY (the look of the old solid pastel fills), old fill hexes map
 * back to their colour, and old text-colour names (red / green / blue / orange) keep their ids.
 *
 * Android twin: lib/features/handbook/annotations.dart (same ids, hexes and defaults).
 */

export const HIGHLIGHT_OPACITY_MIN = 0.2
export const HIGHLIGHT_OPACITY_MAX = 0.9
export const HIGHLIGHT_OPACITY_STEP = 0.05
/** 0.45 of the swatch over white reproduces the old pastel fills (#fef08a, #bbf7d0 …). */
export const DEFAULT_HIGHLIGHT_OPACITY = 0.45
export const DEFAULT_HIGHLIGHT_COLOR = 'yellow'

export const HIGHLIGHT_PALETTE = [
  { id: 'yellow', labelKey: 'hbHlYellow', hex: '#facc15' },
  { id: 'mint', labelKey: 'hbHlMint', hex: '#4ade80' },
  { id: 'blue', labelKey: 'hbHlSky', hex: '#38bdf8' },
  { id: 'lavender', labelKey: 'hbHlLavender', hex: '#a78bfa' },
  { id: 'rose', labelKey: 'hbHlCoral', hex: '#fb7185' },
  { id: 'orange', labelKey: 'hbHlOrange', hex: '#fb923c' },
  { id: 'teal', labelKey: 'hbHlTeal', hex: '#2dd4bf' },
]
export const HIGHLIGHT_COLOR_IDS = HIGHLIGHT_PALETTE.map((c) => c.id)

// Older saves and other spellings → palette id.
const HIGHLIGHT_ALIASES = {
  green: 'mint', sky: 'blue', skyblue: 'blue', pink: 'rose', coral: 'rose', purple: 'lavender', violet: 'lavender', amber: 'orange',
  '#fef08a': 'yellow', '#bbf7d0': 'mint', '#bae6fd': 'blue', '#fecdd3': 'rose',
}

export const TEXT_COLORS = [
  { id: 'red', labelKey: 'hbColorCrimson', hex: '#be123c', darkHex: '#fda4af' },
  { id: 'green', labelKey: 'hbColorForest', hex: '#166534', darkHex: '#86efac' },
  { id: 'blue', labelKey: 'hbColorClinical', hex: '#1d4ed8', darkHex: '#93c5fd' },
  { id: 'orange', labelKey: 'hbColorAmber', hex: '#92400e', darkHex: '#fcd34d' },
  { id: 'purple', labelKey: 'hbColorPurple', hex: '#6b21a8', darkHex: '#d8b4fe' },
  { id: 'slate', labelKey: 'hbColorSlate', hex: '#475569', darkHex: '#cbd5e1' },
]
export const TEXT_COLOR_IDS = TEXT_COLORS.map((c) => c.id)

// Older names / hexes of the text colours → current id.
const TEXT_COLOR_ALIASES = {
  crimson: 'red', forest: 'green', clinical: 'blue', amber: 'orange', brown: 'orange', violet: 'purple',
  gray: 'slate', grey: 'slate',
  '#b91c1c': 'red', '#dc2626': 'red', '#15803d': 'green', '#1d4ed8': 'blue', '#c2410c': 'orange',
}

const HEX_RE = /^#[0-9a-f]{6}$/

function hexKey(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  return HEX_RE.test(raw) ? raw : ''
}

/** Palette id of a stored highlight colour ('none' = no background). */
export function normalizeHighlightColor(color, colorHex = '') {
  if (color === 'none' || color === false || color === 'false') return 'none'
  if (color === true || color === 'true') return DEFAULT_HIGHLIGHT_COLOR
  const raw = String(color ?? '').trim().toLowerCase()
  if (HIGHLIGHT_COLOR_IDS.includes(raw)) return raw
  if (HIGHLIGHT_ALIASES[raw]) return HIGHLIGHT_ALIASES[raw]
  for (const candidate of [raw, colorHex]) {
    const hex = hexKey(candidate)
    if (!hex) continue
    const match = HIGHLIGHT_PALETTE.find((c) => c.hex === hex)
    if (match) return match.id
    if (HIGHLIGHT_ALIASES[hex]) return HIGHLIGHT_ALIASES[hex]
  }
  return DEFAULT_HIGHLIGHT_COLOR
}

/** Swatch hex of a highlight colour id ('' for 'none' / unknown). */
export function highlightHex(color) {
  return HIGHLIGHT_PALETTE.find((c) => c.id === color)?.hex || ''
}

/** Opacity clamped to 0.20 – 0.90 and rounded to 2 decimals; anything unreadable → the default. */
export function normalizeHighlightOpacity(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return DEFAULT_HIGHLIGHT_OPACITY
  const num = Number(value)
  if (!Number.isFinite(num)) return DEFAULT_HIGHLIGHT_OPACITY
  const clamped = Math.min(HIGHLIGHT_OPACITY_MAX, Math.max(HIGHLIGHT_OPACITY_MIN, num))
  return Math.round(clamped * 100) / 100
}

export function normalizeTextColor(textColor) {
  const raw = String(textColor ?? '').trim().toLowerCase()
  if (TEXT_COLOR_IDS.includes(raw)) return raw
  return TEXT_COLOR_ALIASES[raw] || ''
}

export function textColorById(id) {
  return TEXT_COLORS.find((c) => c.id === id) || null
}

/** The last highlight colour / opacity picked on this device (default for the next highlight). */
export function normalizeHighlightPrefs(raw) {
  const color = normalizeHighlightColor(raw?.color)
  return {
    color: color === 'none' ? DEFAULT_HIGHLIGHT_COLOR : color,
    opacity: normalizeHighlightOpacity(raw?.opacity),
  }
}

/** The formatting of a saved record (or of nothing yet: a fresh selection has no marks). */
export function markState(record) {
  if (!record) {
    return { color: 'none', colorHex: '', opacity: DEFAULT_HIGHLIGHT_OPACITY, bold: false, underline: false, textColor: '', note: '' }
  }
  const color = normalizeHighlightColor(record.color, record.colorHex)
  return {
    color,
    colorHex: highlightHex(color),
    opacity: normalizeHighlightOpacity(record.opacity),
    bold: Boolean(record.bold),
    underline: Boolean(record.underline),
    textColor: normalizeTextColor(record.textColor),
    note: String(record.note || ''),
  }
}

export function hasHighlight(mark) {
  return markState(mark).color !== 'none'
}

/** True when nothing is left on the span (it should then be deleted, not saved). */
export function isEmptyMark(mark) {
  const state = markState(mark)
  return state.color === 'none' && !state.bold && !state.underline && !state.textColor && !state.note.trim()
}

function hexToRgb(hex) {
  const clean = hexKey(hex)
  if (!clean) return null
  return [1, 3, 5].map((i) => parseInt(clean.slice(i, i + 2), 16))
}

/** 'rgba(r, g, b, a)' of a swatch at an opacity ('' when the hex is not usable). */
export function rgbaOf(hex, opacity) {
  const rgb = hexToRgb(hex)
  if (!rgb) return ''
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${normalizeHighlightOpacity(opacity)})`
}

function channelLum(c) {
  const v = c / 255
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

function relativeLuminance([r, g, b]) {
  return 0.2126 * channelLum(r) + 0.7152 * channelLum(g) + 0.0722 * channelLum(b)
}

/** Night-mode reader surface (DiseaseHandbook.css dark chapter card). */
export const DARK_READER_SURFACE = '#17231b'

/**
 * Should a highlight use dark letters on the night background? The swatch is blended over the dark
 * surface and the text colour with the better contrast wins (light letters on faint highlights,
 * dark letters once the highlight is strong).
 */
export function highlightNeedsDarkText(hex, opacity, surface = DARK_READER_SURFACE) {
  const fg = hexToRgb(hex)
  const bg = hexToRgb(surface)
  if (!fg || !bg) return false
  const a = normalizeHighlightOpacity(opacity)
  const blended = fg.map((c, i) => Math.round(c * a + bg[i] * (1 - a)))
  const lum = relativeLuminance(blended)
  const darkText = (lum + 0.05) / (relativeLuminance([15, 23, 42]) + 0.05)
  const lightText = (relativeLuminance([248, 250, 252]) + 0.05) / (lum + 0.05)
  return darkText > lightText
}

/** CSS classes for a rendered mark (reader and My Highlights drawer). */
export function markClassName(record) {
  const state = markState(record)
  const classes = ['pmx-hb-mark', `is-${state.color}`]
  if (state.color !== 'none' && highlightNeedsDarkText(state.colorHex, state.opacity)) classes.push('is-hl-strong')
  if (state.bold) classes.push('is-bold')
  if (state.underline) classes.push('is-underline')
  if (state.textColor) classes.push(`is-text-${state.textColor}`)
  return classes.join(' ')
}

/**
 * Inline style of a rendered mark: the highlight background at its own opacity and the text colour
 * as CSS variables (--hb-tc for day / strong highlights, --hb-tc-dark for night).
 */
export function markStyle(record) {
  const state = markState(record)
  const style = {}
  if (state.color !== 'none') style.backgroundColor = rgbaOf(state.colorHex, state.opacity)
  const tc = textColorById(state.textColor)
  if (tc) {
    style['--hb-tc'] = tc.hex
    style['--hb-tc-dark'] = tc.darkHex
  }
  return Object.keys(style).length ? style : undefined
}

function colorPick(value) {
  if (value && typeof value === 'object') return { color: value.color, opacity: value.opacity }
  return { color: value, opacity: undefined }
}

/**
 * What a toolbar or popover action does to a mark. Returns the new state (never mutates).
 *   highlight               toggle: off → value.color / value.opacity (the remembered default), on → none
 *   set-highlight-color     value = colour id, or { color, opacity }
 *   set-highlight-opacity   value = 0.2 – 0.9 (kept on the mark; only painted while it is highlighted)
 *   bold                    toggle plain bold (the background colour is left as it is)
 *   text-color              value = text colour id, or '' for Default / Auto
 *   set-note                value = note text
 *   remove-highlight | remove-bold | remove-text-color | remove-underline | delete-note
 */
export function applyMarkAction(mark, action, value) {
  const state = markState(mark)
  switch (action) {
    case 'highlight': {
      if (state.color !== 'none') return { ...state, color: 'none', colorHex: '' }
      const prefs = normalizeHighlightPrefs(value)
      return { ...state, color: prefs.color, colorHex: highlightHex(prefs.color), opacity: prefs.opacity }
    }
    case 'set-highlight-color': {
      const pick = colorPick(value)
      const color = normalizeHighlightColor(pick.color)
      if (color === 'none') return { ...state, color: 'none', colorHex: '' }
      const opacity = pick.opacity === undefined ? state.opacity : normalizeHighlightOpacity(pick.opacity)
      return { ...state, color, colorHex: highlightHex(color), opacity }
    }
    case 'set-highlight-opacity':
      return { ...state, opacity: normalizeHighlightOpacity(value) }
    case 'bold':
      return { ...state, bold: !state.bold }
    case 'text-color':
      return { ...state, textColor: normalizeTextColor(value) }
    case 'set-note':
      return { ...state, note: String(value ?? '').slice(0, 600) }
    case 'remove-highlight':
      return { ...state, color: 'none', colorHex: '' }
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
