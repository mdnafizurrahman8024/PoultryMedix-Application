/**
 * Undo / Redo for Handbook highlights (colour + opacity, bold, text colour, underline, sticky note,
 * clearing a highlight, delete).
 *
 * One history per reader (DiseaseHandbook instance). Every change to ONE highlight record pushes
 * { scope, before, after } — before = null on create, after = null on delete; scope = the record's
 * chapter + section ("<chapterId>|<sectionKey>") so the selection toolbar can undo only what happened
 * in the section it sits on, while the reader buttons undo the latest change anywhere.
 *
 * Undo restores `before` exactly (delete when it is null, otherwise put back that record with its own
 * id); Redo re-applies `after`. Only that record is touched — bookmarks, other notes and the Suggest
 * Edit draft never change. A new change clears the redo stack.
 *
 * Immutable and UI-free; unit-tested in tests/annotationHistory.test.js (Android:
 * lib/features/handbook/annotation_history.dart).
 */

export const ANNOTATION_HISTORY_LIMIT = 50

export function createAnnotationHistory() {
  return { undo: [], redo: [] }
}

/** Scope of a highlight record: "<chapterId>|<sectionKey>". */
export function annotationScope(record) {
  if (!record) return ''
  return `${record.diseaseId || ''}|${record.sectionKey || ''}`
}

const COMPARED_FIELDS = [
  'id', 'diseaseId', 'sectionKey', 'startOffset', 'endOffset', 'text',
  'color', 'colorHex', 'opacity', 'bold', 'underline', 'textColor', 'note', 'lang',
]

// Fields where '' and a missing value mean the same thing.
const BLANK_EQUAL = new Set(['note', 'textColor', 'colorHex'])

/** Same record content (timestamps ignored)? */
export function sameAnnotation(a, b) {
  if (!a || !b) return a === b
  return COMPARED_FIELDS.every((key) => (a[key] ?? null) === (b[key] ?? null)
    || (BLANK_EQUAL.has(key) && (a[key] || '') === (b[key] || '')))
}

// Entries hold frozen copies, so nothing outside can change a snapshot after it is recorded.
function snapshot(record) {
  return record ? Object.freeze({ ...record }) : null
}

/** Records one change; a no-op (before equals after) is ignored. Clears the redo stack. */
export function recordAnnotationChange(history, { before = null, after = null } = {}, { limit = ANNOTATION_HISTORY_LIMIT } = {}) {
  const current = history || createAnnotationHistory()
  if (!before && !after) return current
  if (before && after && sameAnnotation(before, after)) return current
  const entry = Object.freeze({
    scope: annotationScope(after || before),
    before: snapshot(before),
    after: snapshot(after),
  })
  return { undo: [...current.undo, entry].slice(-limit), redo: [] }
}

function lastIndexFor(stack, scope) {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (!scope || stack[i].scope === scope) return i
  }
  return -1
}

export function canUndo(history, scope = '') {
  return lastIndexFor(history?.undo || [], scope) >= 0
}

export function canRedo(history, scope = '') {
  return lastIndexFor(history?.redo || [], scope) >= 0
}

/** Takes the latest undoable change (optionally within one scope): { history, entry } or null. */
export function takeUndo(history, scope = '') {
  const index = lastIndexFor(history?.undo || [], scope)
  if (index < 0) return null
  const entry = history.undo[index]
  return {
    entry,
    history: { undo: history.undo.filter((_, i) => i !== index), redo: [...history.redo, entry] },
  }
}

/** Takes the latest redoable change (optionally within one scope): { history, entry } or null. */
export function takeRedo(history, scope = '') {
  const index = lastIndexFor(history?.redo || [], scope)
  if (index < 0) return null
  const entry = history.redo[index]
  return {
    entry,
    history: { undo: [...history.undo, entry], redo: history.redo.filter((_, i) => i !== index) },
  }
}

/**
 * What to write to the annotation store for an undo or redo of `entry`:
 * { type: 'delete', id } or { type: 'restore', record }.
 */
export function annotationChangeToApply(entry, direction = 'undo') {
  if (!entry) return null
  const target = direction === 'redo' ? entry.after : entry.before
  const other = direction === 'redo' ? entry.before : entry.after
  if (target) return { type: 'restore', record: { ...target } }
  return other?.id ? { type: 'delete', id: other.id } : null
}
