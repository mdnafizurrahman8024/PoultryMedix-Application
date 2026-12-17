/**
 * PoultryMedix Handbook "Suggest Edit" (সংশোধন প্রস্তাব) — the batch draft queue.
 *
 * A user collects one or more passages (from the reader's selection toolbar, or typed in), cites the
 * source for each and sends them together: one `public.book_contributions` row per passage, sharing a
 * client-generated batch_id (migration 202612220001_handbook_suggest_edit_items.sql). Reviewers accept
 * each passage on its own and the database trigger awards +5 per accepted passage.
 *
 * The draft persists per user in localStorage (`poultrymedix_suggest_edit_draft_v1` = { [userId]: draft })
 * so the user can close the form, open another chapter, select more text and append. Proof photos are
 * File objects and stay in memory (not in the stored draft).
 *
 * Pure helpers (storage is injected), unit-tested in tests/suggestEditDraft.test.js. Same rules as the
 * Android app.
 */

export const SUGGEST_EDIT_DRAFT_KEY = 'poultrymedix_suggest_edit_draft_v1'
export const SUGGEST_EDIT_DRAFT_UPDATED_EVENT = 'poultrymedix:suggest-edit-draft-updated'
export const SUGGEST_EDIT_REWARD_POINTS = 5
export const SUGGEST_EDIT_PROOF_MAX_BYTES = 8 * 1024 * 1024
export const SUGGEST_EDIT_PROOF_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp'])

/** Column limits from the migration's check constraints. */
export const SUGGEST_EDIT_LIMITS = Object.freeze({
  chapterKey: 120,
  chapterTitle: 300,
  sectionKey: 80,
  sectionLabel: 200,
  passage: 4000,
  suggested: 4000,
  refTitle: 300,
  refAuthor: 300,
  refShort: 20,
  notes: 2000,
  description: 5000,
  referenceSource: 500,
})

/** Required fields per passage, in form order (validation messages name them). */
export const SUGGEST_EDIT_REQUIRED_FIELDS = Object.freeze(['chapter', 'passage', 'suggested', 'refTitle', 'page'])

const str = (value) => String(value ?? '')
const trimmed = (value) => str(value).trim()
const intOrNull = (value) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.max(0, Math.floor(Number(value))) : null)

/** RFC 4122 v4 id (crypto.randomUUID when available). */
export function uuidV4(cryptoImpl = globalThis.crypto) {
  if (typeof cryptoImpl?.randomUUID === 'function') return cryptoImpl.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof cryptoImpl?.getRandomValues === 'function') cryptoImpl.getRandomValues(bytes)
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function newItemId() {
  return `sei-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** sharedRef: null = not chosen yet (turns on by default when a 2nd passage is added). */
export function emptyDraft() {
  return { items: [], sharedRef: null, shared: { refTitle: '', refAuthor: '' } }
}

function baseItem() {
  return {
    id: newItemId(),
    source: 'manual',
    chapterId: '',
    chapterTitle: '',
    sectionKey: '',
    sectionLabel: '',
    startOffset: null,
    endOffset: null,
    passageText: '',
    suggestedText: '',
    refTitle: '',
    refAuthor: '',
    refPage: '',
    refPara: '',
    refLine: '',
    notes: '',
    lang: 'en',
    createdAt: new Date().toISOString(),
  }
}

function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null
  const item = { ...baseItem(), ...raw }
  item.id = trimmed(raw.id) || newItemId()
  item.source = raw.source === 'selection' ? 'selection' : 'manual'
  item.startOffset = item.source === 'selection' ? intOrNull(raw.startOffset) : null
  item.endOffset = item.source === 'selection' ? intOrNull(raw.endOffset) : null
  item.lang = raw.lang === 'bn' ? 'bn' : 'en'
  for (const key of ['chapterId', 'chapterTitle', 'sectionKey', 'sectionLabel', 'passageText', 'suggestedText', 'refTitle', 'refAuthor', 'refPage', 'refPara', 'refLine', 'notes']) {
    item[key] = str(raw[key])
  }
  return item
}

export function normalizeDraft(raw) {
  if (!raw || typeof raw !== 'object') return emptyDraft()
  const items = (Array.isArray(raw.items) ? raw.items : []).map(normalizeItem).filter(Boolean)
  const sharedRef = raw.sharedRef === true || raw.sharedRef === false ? raw.sharedRef : null
  const shared = { refTitle: str(raw.shared?.refTitle), refAuthor: str(raw.shared?.refAuthor) }
  return { items, sharedRef, shared }
}

/** "Section key" as stored in the reader ("overview:en") → base key ("overview"). */
export function baseSectionKey(sectionKey) {
  return str(sectionKey).replace(/:(en|bn)$/, '')
}

/** A passage captured from a text selection in the reader. */
export function itemFromSelection({ chapterId, chapterTitle, sectionKey, sectionLabel, startOffset, endOffset, text, lang } = {}) {
  return normalizeItem({
    ...baseItem(),
    source: 'selection',
    chapterId: str(chapterId),
    chapterTitle: str(chapterTitle),
    sectionKey: baseSectionKey(sectionKey),
    sectionLabel: str(sectionLabel),
    startOffset,
    endOffset,
    passageText: trimmed(text).slice(0, SUGGEST_EDIT_LIMITS.passage),
    lang,
  })
}

/** An empty card typed in by hand ("+ Add another passage"); the chapter defaults to the open one. */
export function manualItem({ chapterId = '', chapterTitle = '', lang = 'en' } = {}) {
  return normalizeItem({ ...baseItem(), source: 'manual', chapterId, chapterTitle, lang })
}

/** Is the shared reference block in use (only with 2+ passages)? */
export function isSharedReferenceOn(draft) {
  return Boolean(draft?.sharedRef) && (draft?.items?.length || 0) >= 2
}

/**
 * Turns the shared reference on or off. On: the first passage's title / author are copied into the
 * shared block (when it has any). Off: passages without their own title / author keep the shared ones.
 * Each passage always keeps its own Page / Para / Line.
 */
export function setSharedReference(draft, on) {
  const current = normalizeDraft(draft)
  if (on) {
    const first = current.items[0]
    const shared = first && (trimmed(first.refTitle) || trimmed(first.refAuthor))
      ? { refTitle: first.refTitle, refAuthor: first.refAuthor }
      : current.shared
    return { ...current, sharedRef: true, shared }
  }
  const items = current.sharedRef
    ? current.items.map((item) => ({
        ...item,
        refTitle: trimmed(item.refTitle) ? item.refTitle : current.shared.refTitle,
        refAuthor: trimmed(item.refAuthor) ? item.refAuthor : current.shared.refAuthor,
      }))
    : current.items
  return { ...current, items, sharedRef: false }
}

/** Appends a passage (never overwrites existing ones). The 2nd passage turns the shared reference on by default. */
export function appendItem(draft, item) {
  const current = normalizeDraft(draft)
  const next = normalizeItem(item)
  if (!next) return current
  const appended = { ...current, items: [...current.items, next] }
  return appended.items.length >= 2 && appended.sharedRef === null ? setSharedReference(appended, true) : appended
}

export function updateItem(draft, itemId, patch = {}) {
  const current = normalizeDraft(draft)
  return {
    ...current,
    items: current.items.map((item) => (item.id === itemId ? normalizeItem({ ...item, ...patch, id: item.id, source: item.source }) : item)),
  }
}

export function removeItem(draft, itemId) {
  const current = normalizeDraft(draft)
  return { ...current, items: current.items.filter((item) => item.id !== itemId) }
}

export function updateSharedReference(draft, patch = {}) {
  const current = normalizeDraft(draft)
  return { ...current, shared: { ...current.shared, ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, str(v)])) } }
}

/** The title / author that will be sent for this passage (shared block or its own). */
export function effectiveReference(draft, item) {
  if (isSharedReferenceOn(draft)) return { refTitle: str(draft.shared?.refTitle), refAuthor: str(draft.shared?.refAuthor) }
  return { refTitle: str(item?.refTitle), refAuthor: str(item?.refAuthor) }
}

/** Missing required fields of one passage: subset of SUGGEST_EDIT_REQUIRED_FIELDS. */
export function validateItem(draft, item) {
  const missing = []
  const ref = effectiveReference(draft, item)
  if (!trimmed(item?.chapterId)) missing.push('chapter')
  if (!trimmed(item?.passageText)) missing.push('passage')
  if (!trimmed(item?.suggestedText)) missing.push('suggested')
  if (!trimmed(ref.refTitle)) missing.push('refTitle')
  if (!trimmed(item?.refPage)) missing.push('page')
  return missing
}

/** [{ index (0-based), itemId, missing }] for every passage with a gap; [] when the draft can be sent. */
export function validateDraft(draft) {
  const current = normalizeDraft(draft)
  if (current.items.length === 0) return [{ index: -1, itemId: '', missing: ['items'] }]
  return current.items
    .map((item, index) => ({ index, itemId: item.id, missing: validateItem(current, item) }))
    .filter((entry) => entry.missing.length > 0)
}

/** "<ref title> · <author/edition> · p. <page>, para <para>, line <line>" (empty parts left out), ≤ 500. */
export function buildReferenceSource({ refTitle, refAuthor, refPage, refPara, refLine } = {}) {
  const location = [
    trimmed(refPage) ? `p. ${trimmed(refPage)}` : '',
    trimmed(refPara) ? `para ${trimmed(refPara)}` : '',
    trimmed(refLine) ? `line ${trimmed(refLine)}` : '',
  ].filter(Boolean).join(', ')
  return [trimmed(refTitle), trimmed(refAuthor), location].filter(Boolean).join(' · ').slice(0, SUGGEST_EDIT_LIMITS.referenceSource)
}

/** Display citation: "Ref title · p. X · para Y · line Z" with localized labels. */
export function formatCitation({ refTitle, refPage, refPara, refLine } = {}, labels = {}) {
  const page = labels.page || 'p.'
  const para = labels.para || 'para'
  const line = labels.line || 'line'
  return [
    trimmed(refTitle),
    trimmed(refPage) ? `${page} ${trimmed(refPage)}` : '',
    trimmed(refPara) ? `${para} ${trimmed(refPara)}` : '',
    trimmed(refLine) ? `${line} ${trimmed(refLine)}` : '',
  ].filter(Boolean).join(' · ')
}

/** suggested text (+ "\n\nNotes: " + notes), ≤ 5000. */
export function buildDescription(item) {
  const suggested = trimmed(item?.suggestedText)
  const notes = trimmed(item?.notes)
  return (notes ? `${suggested}\n\nNotes: ${notes}` : suggested).slice(0, SUGGEST_EDIT_LIMITS.description)
}

function safeExt(name, type) {
  const fromName = str(name).toLowerCase().split('.').pop()
  if (['jpg', 'jpeg', 'png', 'webp'].includes(fromName)) return fromName
  if (type === 'image/png') return 'png'
  if (type === 'image/webp') return 'webp'
  return 'jpg'
}

/** Storage object path inside the private `book-contributions` bucket: "<uid>/<chapter_key>/<timestamp>-<n>.<ext>". */
export function proofObjectPath({ userId, chapterKey, timestamp = Date.now(), n = 1, fileName = '', fileType = '' } = {}) {
  const chapter = str(chapterKey).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'chapter'
  return `${str(userId)}/${chapter}/${timestamp}-${n}.${safeExt(fileName, fileType)}`
}

/** '' when the proof photo is fine; otherwise 'type' or 'size'. */
export function checkProofPhoto(file) {
  if (!file) return ''
  const type = str(file.type).toLowerCase()
  const ext = str(file.name).toLowerCase().split('.').pop()
  if (!SUGGEST_EDIT_PROOF_TYPES.includes(type) || !['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'type'
  if (Number(file.size) > SUGGEST_EDIT_PROOF_MAX_BYTES) return 'size'
  return ''
}

/**
 * Draft → `book_contributions` rows, one per passage, all with the same batch_id.
 * proofPaths: { [itemId]: "book-contributions/<uid>/..." } for passages with an uploaded proof photo.
 */
export function buildContributionRows(draft, { userId, batchId, proofPaths = {} } = {}) {
  const current = normalizeDraft(draft)
  const L = SUGGEST_EDIT_LIMITS
  return current.items.map((item) => {
    const ref = effectiveReference(current, item)
    const fromSelection = item.source === 'selection'
    return {
      user_id: userId,
      disease_id: null,
      contribution_type: 'correction',
      image_category: null,
      status: 'pending',
      points_awarded: SUGGEST_EDIT_REWARD_POINTS,
      description: buildDescription(item),
      reference_source: buildReferenceSource({ ...ref, refPage: item.refPage, refPara: item.refPara, refLine: item.refLine }),
      image_url: proofPaths[item.id] || null,
      chapter_key: trimmed(item.chapterId).slice(0, L.chapterKey),
      chapter_title: trimmed(item.chapterTitle).slice(0, L.chapterTitle),
      section_key: trimmed(item.sectionKey).slice(0, L.sectionKey),
      section_label: trimmed(item.sectionLabel).slice(0, L.sectionLabel),
      passage_text: trimmed(item.passageText).slice(0, L.passage),
      start_offset: fromSelection ? item.startOffset : null,
      end_offset: fromSelection ? item.endOffset : null,
      suggested_text: trimmed(item.suggestedText).slice(0, L.suggested),
      ref_title: trimmed(ref.refTitle).slice(0, L.refTitle),
      ref_author_edition: trimmed(ref.refAuthor).slice(0, L.refAuthor),
      ref_page: trimmed(item.refPage).slice(0, L.refShort),
      ref_para: trimmed(item.refPara).slice(0, L.refShort),
      ref_line: trimmed(item.refLine).slice(0, L.refShort),
      notes: trimmed(item.notes).slice(0, L.notes),
      batch_id: batchId,
      lang: item.lang === 'bn' ? 'bn' : 'en',
    }
  })
}

/**
 * The server doesn't have the Suggest Edit columns yet (migration not applied): PostgREST unknown
 * column PGRST204, Postgres undefined column 42703, or the old disease_id foreign key 23503.
 */
export function isSuggestEditSchemaError(error) {
  const code = str(error?.code)
  if (['PGRST204', '42703', '23503'].includes(code)) return true
  const message = str(error?.message).toLowerCase()
  return /could not find the '.*' column|column .* does not exist|violates foreign key constraint/.test(message)
}

// ---------------------------------------------------------------------------------------------------
// Review status → label (shared by Handbook My Contributions, History → Contributions and Contribute).

const STATUS_INFO = {
  pending: { key: 'pending', labelKey: 'contribStatusPending', tone: 'pending', points: 0 },
  accepted: { key: 'accepted', labelKey: 'contribStatusAccepted', tone: 'accepted', points: SUGGEST_EDIT_REWARD_POINTS },
  rejected: { key: 'rejected', labelKey: 'contribStatusRejected', tone: 'rejected', points: 0 },
  needs_revision: { key: 'needs_revision', labelKey: 'contribStatusNeedsRevision', tone: 'revision', points: 0 },
}

/** DB status ('pending' | 'approved' | 'verified' | 'rejected' | 'needs_revision') → chip info. */
export function contributionStatusInfo(status) {
  const value = str(status).toLowerCase()
  if (value === 'approved' || value === 'verified' || value === 'accepted') return STATUS_INFO.accepted
  if (value === 'rejected') return STATUS_INFO.rejected
  if (value === 'needs_revision') return STATUS_INFO.needs_revision
  return STATUS_INFO.pending
}

// ---------------------------------------------------------------------------------------------------
// Local persistence (storage = window.localStorage or a test double).

function readDraftMap(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(SUGGEST_EDIT_DRAFT_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

const draftOwner = (userId) => str(userId).trim() || 'local-device'

export function readSuggestEditDraft(storage, userId = '') {
  return normalizeDraft(readDraftMap(storage)[draftOwner(userId)])
}

/** Saves (or clears, with an empty draft) the user's draft; returns the normalized draft. */
export function writeSuggestEditDraft(storage, userId = '', draft = emptyDraft()) {
  const map = readDraftMap(storage)
  const next = normalizeDraft(draft)
  if (next.items.length === 0 && !trimmed(next.shared.refTitle) && !trimmed(next.shared.refAuthor)) delete map[draftOwner(userId)]
  else map[draftOwner(userId)] = next
  try {
    storage?.setItem(SUGGEST_EDIT_DRAFT_KEY, JSON.stringify(map))
  } catch {
    // Storage full: the draft lives on in memory for this session.
  }
  return next
}
