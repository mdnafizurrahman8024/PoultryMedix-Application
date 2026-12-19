/**
 * Local-First Study Annotations & Bookmarks Store for the PoultryMedix Handbook
 *
 * Persists user-scoped highlights (a colour of HIGHLIGHT_PALETTE + its hex and opacity, or none),
 * plain bold, text colour, legacy underline, sticky notes, and disease chapter bookmarks inside
 * `localStorage` without mutating medical reference text. The last highlight colour / opacity
 * picked on this device is kept separately (loadHighlightPrefs / saveHighlightPrefs).
 */

import {
  HIGHLIGHT_PALETTE,
  highlightHex,
  markState,
  normalizeHighlightColor,
  normalizeHighlightOpacity,
  normalizeHighlightPrefs,
  normalizeTextColor,
  rgbaOf,
  textColorById,
} from './handbookMarkLogic.js'

export const HANDBOOK_ANNOTATIONS_PREFIX = 'poultrymedix_handbook_annotations_v1'
export const HANDBOOK_ANNOTATIONS_UPDATED_EVENT = 'poultrymedix:handbook-annotations-updated'
export const HANDBOOK_HIGHLIGHT_PREFS_KEY = 'poultrymedix_handbook_highlight_prefs_v1'

/** The highlight swatches (kept under the older export name). */
export const HIGHLIGHT_COLORS = HIGHLIGHT_PALETTE

const memoryFallback = new Map()

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Last highlight colour / opacity picked on this device (default for the next highlight). */
export function loadHighlightPrefs() {
  const storage = getStorage()
  let raw = memoryFallback.get(HANDBOOK_HIGHLIGHT_PREFS_KEY) || null
  if (storage) {
    try {
      const stored = storage.getItem(HANDBOOK_HIGHLIGHT_PREFS_KEY)
      if (stored) raw = JSON.parse(stored)
    } catch {
      // Unreadable: defaults below.
    }
  }
  return normalizeHighlightPrefs(raw)
}

export function saveHighlightPrefs(prefs) {
  const next = normalizeHighlightPrefs(prefs)
  memoryFallback.set(HANDBOOK_HIGHLIGHT_PREFS_KEY, next)
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(HANDBOOK_HIGHLIGHT_PREFS_KEY, JSON.stringify(next))
    } catch {
      // Memory mirror keeps it for this session.
    }
  }
  return next
}

export function resolveAnnotationUserId(profile, fallbackId = 'local-device') {
  const raw = String(profile?.id || fallbackId || 'local-device').trim()
  return raw || 'local-device'
}

export function getAnnotationStorageKey(userId) {
  return `${HANDBOOK_ANNOTATIONS_PREFIX}_${resolveAnnotationUserId({ id: userId })}`
}

function emptyStore() {
  return { bookmarks: {}, highlights: [] }
}

function normalizeStore(raw) {
  if (!raw || typeof raw !== 'object') return emptyStore()
  const bookmarks = raw.bookmarks && typeof raw.bookmarks === 'object' ? raw.bookmarks : {}
  const highlights = Array.isArray(raw.highlights)
    ? raw.highlights.filter((h) => h && typeof h === 'object' && h.id && h.diseaseId && h.sectionKey)
    : []
  return { bookmarks, highlights }
}

function dispatchUpdate(userId, nextState) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(HANDBOOK_ANNOTATIONS_UPDATED_EVENT, {
        detail: { userId, state: nextState },
      })
    )
  }
}

export function loadHandbookAnnotations(userId) {
  const key = getAnnotationStorageKey(userId)
  const storage = getStorage()
  if (!storage) {
    return normalizeStore(memoryFallback.get(key))
  }
  try {
    const raw = storage.getItem(key)
    return raw ? normalizeStore(JSON.parse(raw)) : emptyStore()
  } catch {
    return normalizeStore(memoryFallback.get(key))
  }
}

function saveHandbookAnnotations(userId, nextState) {
  const normalized = normalizeStore(nextState)
  const key = getAnnotationStorageKey(userId)
  const storage = getStorage()
  memoryFallback.set(key, normalized)
  if (storage) {
    try {
      storage.setItem(key, JSON.stringify(normalized))
    } catch {
      // Keep memory mirror if quota fails
    }
  }
  dispatchUpdate(userId, normalized)
  return normalized
}

export function toggleChapterBookmark(userId, chapter) {
  if (!chapter?.id) return loadHandbookAnnotations(userId)
  const current = loadHandbookAnnotations(userId)
  const bookmarks = { ...current.bookmarks }
  if (bookmarks[chapter.id]) {
    delete bookmarks[chapter.id]
  } else {
    bookmarks[chapter.id] = {
      diseaseId: chapter.id,
      category: chapter.category || '',
      titleEn: chapter.title_en || '',
      titleBn: chapter.title_bn || '',
      savedAt: new Date().toISOString(),
    }
  }
  return saveHandbookAnnotations(userId, { ...current, bookmarks })
}

/** Stored colour fields: id + swatch hex + opacity (hex '' and opacity null when there is no highlight). */
export function highlightFields(color, opacity) {
  const resolved = normalizeHighlightColor(color)
  if (resolved === 'none') return { color: 'none', colorHex: '', opacity: null }
  return { color: resolved, colorHex: highlightHex(resolved), opacity: normalizeHighlightOpacity(opacity) }
}

export function upsertHighlightAnnotation(userId, payload) {
  const {
    id,
    diseaseId,
    diseaseTitleEn = '',
    diseaseTitleBn = '',
    sectionKey,
    sectionLabel = '',
    startOffset,
    endOffset,
    text = '',
    color = 'yellow',
    opacity,
    bold = false,
    underline = false,
    textColor = '',
    note = '',
    lang = 'en',
  } = payload || {}

  if (!diseaseId || !sectionKey) return loadHandbookAnnotations(userId)
  const start = Number(startOffset)
  const end = Number(endOffset)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return loadHandbookAnnotations(userId)
  }

  const current = loadHandbookAnnotations(userId)
  // 'none' = no background (bold / text colour / note only); unknown → yellow as in older saves.
  const resolvedColor = normalizeHighlightColor(color)
  const colorFields = highlightFields(resolvedColor, opacity)
  const resolvedTextColor = normalizeTextColor(textColor)
  const nowIso = new Date().toISOString()

  let updated = false
  const nextHighlights = current.highlights.map((item) => {
    const sameId = id && item.id === id
    const sameSpan = !id && item.diseaseId === diseaseId && item.sectionKey === sectionKey
      && item.startOffset === start && item.endOffset === end
    if (!sameId && !sameSpan) return item
    updated = true
    return {
      ...item,
      // An edit without an opacity keeps the record's own.
      ...highlightFields(resolvedColor, opacity ?? item.opacity),
      bold: Boolean(bold),
      underline: Boolean(underline),
      textColor: resolvedTextColor,
      note: String(note ?? item.note ?? '').slice(0, 600),
      updatedAt: nowIso,
    }
  })

  if (!updated) {
    nextHighlights.unshift({
      id: id || `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      diseaseId,
      diseaseTitleEn,
      diseaseTitleBn,
      sectionKey,
      sectionLabel,
      startOffset: start,
      endOffset: end,
      text: String(text || '').slice(0, 500),
      ...colorFields,
      bold: Boolean(bold),
      underline: Boolean(underline),
      textColor: resolvedTextColor,
      note: String(note || '').slice(0, 600),
      lang: lang === 'bn' ? 'bn' : 'en',
      createdAt: nowIso,
      updatedAt: nowIso,
    })
  }

  return saveHandbookAnnotations(userId, { ...current, highlights: nextHighlights })
}

export function deleteHighlightAnnotation(userId, annotationId) {
  if (!annotationId) return loadHandbookAnnotations(userId)
  const current = loadHandbookAnnotations(userId)
  const highlights = current.highlights.filter((item) => item.id !== annotationId)
  return saveHandbookAnnotations(userId, { ...current, highlights })
}

/** The highlight record with this id (or null). */
export function findHighlightAnnotation(userId, annotationId) {
  if (!annotationId) return null
  return loadHandbookAnnotations(userId).highlights.find((item) => item.id === annotationId) || null
}

/**
 * Undo / Redo (lib/annotationHistory.js): puts back one highlight record exactly as it was, with its
 * own id, replacing the record with that id (or adding it). Nothing else in the store changes.
 */
export function restoreHighlightAnnotation(userId, record) {
  if (!record?.id || !record.diseaseId || !record.sectionKey) return loadHandbookAnnotations(userId)
  const current = loadHandbookAnnotations(userId)
  const exists = current.highlights.some((item) => item.id === record.id)
  const highlights = exists
    ? current.highlights.map((item) => (item.id === record.id ? { ...record } : item))
    : [{ ...record }, ...current.highlights]
  return saveHandbookAnnotations(userId, { ...current, highlights })
}

/**
 * Splits plain text into ordered segments matching persisted highlight character ranges
 * (`startOffset`..`endOffset`). Resolves any overlapping spans deterministically so
 * characters are never duplicated or dropped.
 */
export function splitTextWithAnnotations(plainText, annotations = []) {
  const source = String(plainText || '')
  if (!source) return []
  const valid = (Array.isArray(annotations) ? annotations : [])
    .filter((a) => Number.isFinite(a?.startOffset) && Number.isFinite(a?.endOffset))
    .map((a) => ({
      ...a,
      startOffset: Math.max(0, Math.min(source.length, Math.floor(a.startOffset))),
      endOffset: Math.max(0, Math.min(source.length, Math.floor(a.endOffset))),
    }))
    .filter((a) => a.endOffset > a.startOffset)
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset)

  if (valid.length === 0) {
    return [{ text: source, annotation: null }]
  }

  const segments = []
  let cursor = 0

  for (const ann of valid) {
    if (ann.endOffset <= cursor) continue
    const start = Math.max(cursor, ann.startOffset)
    if (start > cursor) {
      segments.push({ text: source.slice(cursor, start), annotation: null })
    }
    segments.push({ text: source.slice(start, ann.endOffset), annotation: ann })
    cursor = ann.endOffset
  }

  if (cursor < source.length) {
    segments.push({ text: source.slice(cursor), annotation: null })
  }

  return segments
}

export function clearMemoryAnnotationsForTests() {
  memoryFallback.clear()
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function buildStudyNotesMarkdown({ annotations, language = 'en', userName = '' }) {
  const isBn = language === 'bn'
  const store = normalizeStore(annotations)
  const bookmarkList = Object.values(store.bookmarks)
  const lines = [
    `# ${isBn ? 'পোল্ট্রিমেডিক্স স্টাডি নোটস ও হাইলাইটস' : 'PoultryMedix Study Notes & Highlights'}`,
    userName ? `${isBn ? 'ব্যবহারকারী' : 'Reader'}: ${userName}` : '',
    `${isBn ? 'তারিখ' : 'Exported'}: ${new Date().toLocaleDateString()}`,
    '',
    `## ${isBn ? 'বুকমার্ক করা অধ্যায়' : 'Bookmarked Chapters'} (${bookmarkList.length})`,
    ...(bookmarkList.length > 0
      ? bookmarkList.map((b) => `- **${isBn ? (b.titleBn || b.titleEn) : b.titleEn}** (${b.category || 'Reference'})`)
      : [`- ${isBn ? 'কোনো বুকমার্ক নেই' : 'None saved'}`]),
    '',
    `## ${isBn ? 'সংরক্ষিত হাইলাইট ও স্টিকি নোট' : 'Saved Highlights & Sticky Notes'} (${store.highlights.length})`,
    ...(store.highlights.length > 0
      ? store.highlights.map((h) => {
          const title = isBn ? (h.diseaseTitleBn || h.diseaseTitleEn) : h.diseaseTitleEn
          const noteTxt = h.note ? `\n  - ${isBn ? 'নোট' : 'Note'}: ${h.note}` : ''
          const mark = markState(h)
          const colorTxt = mark.color === 'none' ? 'none' : `${mark.color} ${Math.round(mark.opacity * 100)}%`
          return `- **${title}** (${h.sectionLabel || h.sectionKey} · ${colorTxt}): "${h.text}"${noteTxt}`
        })
      : [`- ${isBn ? 'কোনো হাইলাইট নেই' : 'None saved'}`]),
    '',
  ].filter((x) => x !== undefined)

  return lines.join('\n')
}

export function buildStudyNotesPrintHtml({ annotations, language = 'en', userName = '' }) {
  const isBn = language === 'bn'
  const store = normalizeStore(annotations)
  const bookmarks = Object.values(store.bookmarks)

  const bookmarkHtml = bookmarks.length > 0
    ? `<ul>${bookmarks.map((b) => `<li><strong>${escapeHtml(isBn ? (b.titleBn || b.titleEn) : b.titleEn)}</strong> — <span>${escapeHtml(b.category)}</span></li>`).join('')}</ul>`
    : `<p class="muted">${escapeHtml(isBn ? 'কোনো অধ্যায় বুকমার্ক করা হয়নি।' : 'No chapters bookmarked yet.')}</p>`

  const highlightHtml = store.highlights.length > 0
    ? store.highlights.map((h) => {
        const mark = markState(h)
        const bg = mark.color === 'none' ? '' : rgbaOf(mark.colorHex, mark.opacity)
        const title = isBn ? (h.diseaseTitleBn || h.diseaseTitleEn) : h.diseaseTitleEn
        const styleParts = bg ? [`background:${bg}`, 'padding:2px 4px', 'border-radius:4px'] : []
        const tc = textColorById(mark.textColor)
        if (tc) styleParts.push(`color:${tc.hex}`)
        if (mark.bold) styleParts.push('font-weight:700')
        if (mark.underline) styleParts.push('text-decoration:underline')
        return `<div class="card">`
          + `<div class="meta"><strong>${escapeHtml(title)}</strong> · ${escapeHtml(h.sectionLabel || h.sectionKey)}</div>`
          + `<blockquote><span style="${styleParts.join(';')}">${escapeHtml(h.text)}</span></blockquote>`
          + (h.note ? `<p class="note"><strong>${escapeHtml(isBn ? 'নোট:' : 'Note:')}</strong> ${escapeHtml(h.note)}</p>` : '')
          + `</div>`
      }).join('')
    : `<p class="muted">${escapeHtml(isBn ? 'কোনো হাইলাইট বা নোট সংরক্ষণ করা হয়নি।' : 'No highlights or sticky notes saved yet.')}</p>`

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(isBn ? 'পোল্ট্রিমেডিক্স স্টাডি নোটস' : 'PoultryMedix Study Notes')}</title>`
    + `<style>body{font-family:system-ui,Segoe UI,sans-serif;max-width:780px;margin:28px auto;padding:0 18px;color:#1f2937}h1{font-size:20px;color:#14532d;margin:0 0 6px}h2{font-size:15px;border-bottom:1px solid #d1d5db;padding-bottom:6px;margin-top:22px}.sub{font-size:12px;color:#4b5563;margin:0 0 18px}.card{border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px;margin-bottom:10px}.meta{font-size:12px;color:#4b5563;margin-bottom:6px}blockquote{margin:0;font-size:14px;line-height:1.55}.note{margin:8px 0 0;font-size:12.5px;color:#374151;background:#f9fafb;padding:7px 9px;border-radius:6px}.muted{color:#6b7280;font-size:13px}@media print{body{margin:10mm}}</style></head><body>`
    + `<h1>${escapeHtml(isBn ? 'পোল্ট্রিমেডিক্স স্টাডি নোটস ও বুকমার্কস' : 'PoultryMedix Study Notes & Bookmarks')}</h1>`
    + `<p class="sub">${userName ? `${escapeHtml(userName)} · ` : ''}${escapeHtml(new Date().toLocaleDateString())}</p>`
    + `<h2>${escapeHtml(isBn ? 'বুকমার্ক করা অধ্যায়' : 'Bookmarked Chapters')} (${bookmarks.length})</h2>${bookmarkHtml}`
    + `<h2>${escapeHtml(isBn ? 'হাইলাইট ও স্টিকি নোট' : 'Highlights & Sticky Notes')} (${store.highlights.length})</h2>${highlightHtml}`
    + `</body></html>`
}
