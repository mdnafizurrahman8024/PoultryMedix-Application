/**
 * Community Handbook Contribution Store (+5 Points Moderation Queue)
 *
 * Connects the PoultryMedix Handbook's "Suggest Edit" batches (one row per passage, see
 * lib/suggestEditDraft.js) and the "Contribute Case Image" flow to Supabase Storage +
 * `public.book_contributions`, with a local status cache so "My Contributions" stays responsive.
 * Points are never added here: the database trigger awards +5 when a reviewer accepts an item.
 */

import { activityFromBookContribution, recordActivities, recordActivity } from './activityStore.js'
import { applyDevAccept, isLocalContribution } from './contributorCredit.js'
import { awardDevTestAcceptancePoints } from './pointsStore.js'
import {
  buildContributionRows,
  isSuggestEditSchemaError,
  normalizeDraft,
  proofObjectPath,
  uuidV4,
  validateDraft,
} from './suggestEditDraft.js'

export const BOOK_CONTRIBUTIONS_STORAGE_KEY = 'poultrymedix_book_contributions_v1'
export const BOOK_CONTRIBUTIONS_UPDATED_EVENT = 'poultrymedix:book-contributions-updated'
export const CONTRIBUTION_REWARD_POINTS = 5
export const CONTRIBUTION_BUCKET = 'book-contributions'

export const CONTRIBUTION_ENTRY_TYPES = [
  { id: 'correction', dbType: 'correction', imageCategory: null },
  { id: 'clinical_image', dbType: 'image', imageCategory: 'clinical' },
  { id: 'pm_image', dbType: 'image', imageCategory: 'pm' },
]

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp'])
const MAX_CONTRIBUTION_IMAGE_BYTES = 8 * 1024 * 1024

let memoryContributions = []

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function mapEntryTypeToDbColumns(entryType) {
  const found = CONTRIBUTION_ENTRY_TYPES.find((item) => item.id === entryType)
  return found || CONTRIBUTION_ENTRY_TYPES[0]
}

export function validateBookContributionImageFile(file, language = 'en') {
  const isBn = language === 'bn'
  if (!file) return { ok: true }
  const mime = String(file.type || '').toLowerCase()
  const name = String(file.name || '').toLowerCase()
  const ext = name.includes('.') ? name.split('.').pop() : ''

  if (!ALLOWED_IMAGE_MIME_TYPES.has(mime) || !ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: isBn
        ? 'শুধুমাত্র JPG, PNG বা WEBP ফরম্যাটের ছবি আপলোড করা যাবে।'
        : 'Only JPG, PNG, or WEBP clinical/PM images are permitted.',
    }
  }
  if (Number(file.size) > MAX_CONTRIBUTION_IMAGE_BYTES) {
    return {
      ok: false,
      error: isBn
        ? 'ছবির আকার সর্বোচ্চ ৮ মেগাবাইটের মধ্যে হতে হবে।'
        : 'Contribution image size must be 8 MB or less.',
    }
  }
  return { ok: true }
}

export function validateBookContributionInput({ entryType, description, referenceSource, file, hasImagePreviewUrl }, language = 'en') {
  const isBn = language === 'bn'
  const mapping = mapEntryTypeToDbColumns(entryType)
  const desc = String(description || '').trim()
  const ref = String(referenceSource || '').trim()

  if (desc.length < 8) {
    return {
      ok: false,
      error: isBn
        ? 'অনুগ্রহ করে কমপক্ষে ৮ অক্ষরের বিস্তারিত তথ্য বা সংশোধনী লিখুন।'
        : 'Please write a detailed description or proposed update (at least 8 characters).',
    }
  }
  if (ref.length < 3) {
    return {
      ok: false,
      error: isBn
        ? 'বৈজ্ঞানিক রেফারেন্স / তথ্যসূত্র উল্লেখ করা বাধ্যতামূলক।'
        : 'Scientific Reference / Source is mandatory (e.g., textbook edition, WOAH manual, or peer-reviewed paper).',
    }
  }
  if (mapping.dbType === 'image' && !file && !hasImagePreviewUrl) {
    return {
      ok: false,
      error: isBn
        ? 'ছবি অবদানের জন্য ক্লিনিক্যাল বা পিএম ছবি আপলোড করা আবশ্যক।'
        : 'Please attach a clinical sign or post-mortem lesion image for this contribution type.',
    }
  }
  if (file) {
    const fileCheck = validateBookContributionImageFile(file, language)
    if (!fileCheck.ok) return fileCheck
  }
  return { ok: true, mapping }
}

export function getContributionStatusMeta(status) {
  if (status === 'approved') {
    return { key: 'approved', badgeTone: 'green', pointsAwarded: CONTRIBUTION_REWARD_POINTS }
  }
  if (status === 'needs_revision' || status === 'rejected') {
    return { key: 'needs_revision', badgeTone: 'red', pointsAwarded: 0 }
  }
  return { key: 'pending', badgeTone: 'amber', pointsAwarded: 0 }
}

function readLocalCache() {
  const storage = getStorage()
  if (!storage) return memoryContributions
  try {
    const raw = storage.getItem(BOOK_CONTRIBUTIONS_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return memoryContributions
  }
}

function writeLocalCache(records) {
  const list = Array.isArray(records) ? records.slice(0, 60) : []
  // Reading the server list again is no news: telling the pages would make them read it again, without end.
  const text = JSON.stringify(list)
  const changed = text !== JSON.stringify(readLocalCache())
  memoryContributions = list
  const storage = getStorage()
  if (storage && changed) {
    try {
      storage.setItem(BOOK_CONTRIBUTIONS_STORAGE_KEY, text)
    } catch {
      // Ignore storage quota errors
    }
  }
  if (changed && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(BOOK_CONTRIBUTIONS_UPDATED_EVENT, { detail: list }))
  }
  return list
}

export function getLocalUserContributions(userId = '') {
  const all = readLocalCache()
  if (!userId) return all
  return all.filter((item) => !item.user_id || item.user_id === userId)
}

function safeExt(file) {
  const name = String(file?.name || '').toLowerCase()
  const ext = name.includes('.') ? name.split('.').pop() : 'jpg'
  return ALLOWED_IMAGE_EXTENSIONS.has(ext) ? ext : 'jpg'
}

export async function submitBookContribution({
  supabaseClient,
  userId = '',
  disease,
  entryType = 'correction',
  description,
  referenceSource,
  file = null,
  imageDataUrl = null,
  language = 'en',
}) {
  const validation = validateBookContributionInput(
    { entryType, description, referenceSource, file, hasImagePreviewUrl: Boolean(imageDataUrl) },
    language
  )
  if (!validation.ok) {
    return { ok: false, error: validation.error }
  }
  if (!disease?.id) {
    return { ok: false, error: 'Missing target disease chapter.' }
  }

  const { mapping } = validation
  let resolvedImageUrl = imageDataUrl || null
  let uploadedStoragePath = null
  let remoteSaved = false
  let insertedRecord = null

  const cleanUserId = String(userId || '').trim()
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cleanUserId)

  if (supabaseClient && isUuid) {
    try {
      const { data: sessionRes } = await supabaseClient.auth.getSession()
      const authUserId = sessionRes?.session?.user?.id

      if (authUserId) {
        if (file) {
          const storagePath = `${authUserId}/${disease.id}/${Date.now()}.${safeExt(file)}`
          const { error: uploadErr } = await supabaseClient.storage
            .from(CONTRIBUTION_BUCKET)
            .upload(storagePath, file, { contentType: file.type, upsert: false })
          if (uploadErr) throw uploadErr
          uploadedStoragePath = storagePath
          resolvedImageUrl = `${CONTRIBUTION_BUCKET}/${storagePath}`
        }

        const payload = {
          user_id: authUserId,
          disease_id: disease.id,
          contribution_type: mapping.dbType,
          image_category: mapping.imageCategory,
          description: description.trim(),
          reference_source: referenceSource.trim(),
          image_url: resolvedImageUrl,
          status: 'pending',
          points_awarded: CONTRIBUTION_REWARD_POINTS,
        }

        const { data: inserted, error: insertErr } = await supabaseClient
          .from('book_contributions')
          .insert(payload)
          .select('*')
          .single()

        if (insertErr) {
          if (uploadedStoragePath) {
            await supabaseClient.storage.from(CONTRIBUTION_BUCKET).remove([uploadedStoragePath]).catch(() => {})
          }
          throw insertErr
        }
        insertedRecord = inserted
        remoteSaved = true
      }
    } catch (err) {
      return { ok: false, error: err?.message || 'Failed to submit contribution to Supabase.' }
    }
  }

  const localRecord = {
    id: insertedRecord?.id || `local-contrib-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    user_id: insertedRecord?.user_id || cleanUserId || 'local-user',
    disease_id: disease.id,
    disease_title_en: disease.title_en || '',
    disease_title_bn: disease.title_bn || '',
    disease_category: disease.category || '',
    contribution_type: mapping.dbType,
    image_category: mapping.imageCategory,
    entry_type: mapping.id,
    description: description.trim(),
    reference_source: referenceSource.trim(),
    image_url: resolvedImageUrl,
    status: insertedRecord?.status || 'pending',
    admin_feedback: insertedRecord?.admin_feedback || '',
    points_awarded: insertedRecord?.points_awarded ?? CONTRIBUTION_REWARD_POINTS,
    created_at: insertedRecord?.created_at || new Date().toISOString(),
    syncedToSupabase: remoteSaved,
  }

  writeLocalCache([localRecord, ...readLocalCache().filter((item) => item.id !== localRecord.id)])
  recordActivity(activityFromBookContribution(localRecord))

  return { ok: true, record: localRecord, syncedToSupabase: remoteSaved }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const LEGACY_SELECT = 'id, user_id, disease_id, contribution_type, image_category, description, reference_source, image_url, status, admin_feedback, points_awarded, created_at'
export const SUGGEST_EDIT_SELECT = `${LEGACY_SELECT}, chapter_key, chapter_title, section_key, section_label, passage_text, start_offset, end_offset, suggested_text, ref_title, ref_author_edition, ref_page, ref_para, ref_line, notes, batch_id, lang`

/** Server / inserted row → the record shape the lists use (chapter title from the row or the baseline). */
export function normalizeBookContributionRow(row, chapterById = new Map()) {
  const chapterKey = row?.chapter_key || row?.disease_id || ''
  const ch = chapterById.get(chapterKey) || chapterById.get(row?.disease_id)
  const rowTitle = String(row?.chapter_title || '').trim()
  return {
    ...row,
    chapter_key: chapterKey,
    disease_title_en: rowTitle || ch?.title_en || 'Disease Chapter',
    disease_title_bn: (row?.lang === 'bn' && rowTitle) || ch?.title_bn || rowTitle || ch?.title_en || 'রোগের অধ্যায়',
    disease_category: ch?.category || '',
    entry_type:
      row?.contribution_type === 'image'
        ? (row?.image_category === 'pm' ? 'pm_image' : 'clinical_image')
        : 'correction',
    syncedToSupabase: true,
  }
}

/**
 * The user's own rows, newest first. Signed in: Supabase (new Suggest Edit columns; falls back to the
 * old columns while the migration isn't live) merged with unsynced local items. Otherwise (Dev Guest,
 * guests): this device's cache.
 */
export async function fetchMyBookContributions(supabaseClient, userId = '', baselineChapters = []) {
  const localItems = getLocalUserContributions(userId)
  const chapterById = new Map((baselineChapters || []).map((ch) => [ch.id, ch]))

  const cleanUserId = String(userId || '').trim()
  if (!supabaseClient || !UUID_RE.test(cleanUserId)) {
    return localItems
  }

  const query = (columns) => supabaseClient
    .from('book_contributions')
    .select(columns)
    .eq('user_id', cleanUserId)
    .order('created_at', { ascending: false })

  try {
    let { data, error } = await query(SUGGEST_EDIT_SELECT)
    if (error && isSuggestEditSchemaError(error)) {
      ;({ data, error } = await query(LEGACY_SELECT))
    }
    if (error || !Array.isArray(data)) return localItems

    const remoteNormalized = data.map((row) => normalizeBookContributionRow(row, chapterById))
    const remoteIds = new Set(remoteNormalized.map((r) => r.id))
    const merged = [...remoteNormalized, ...localItems.filter((l) => !remoteIds.has(l.id) && !l.syncedToSupabase)]
    writeLocalCache(merged)
    return merged
  } catch {
    return localItems
  }
}

/**
 * Sends a Suggest Edit draft: proof photos first (private bucket, owner folder), then ONE insert with
 * one row per passage sharing a client batch_id. Any failure removes the uploaded photos and keeps the
 * draft (the caller clears it only on { ok: true }).
 *
 * Dev Guest (local-test bypass) saves the passages on this device instead of Supabase.
 * Returns { ok: true, records, batchId, local } or { ok: false, code, error?, errors? } with
 * code 'invalid' | 'signin' | 'schema' | 'upload' | 'insert'.
 */
export async function submitSuggestEditBatch({
  supabaseClient,
  userId = '',
  isDevGuest = false,
  draft,
  proofFiles = {},
  language = 'en',
  now = () => Date.now(),
} = {}) {
  const current = normalizeDraft(draft)
  const errors = validateDraft(current)
  if (errors.length) return { ok: false, code: 'invalid', errors }

  const batchId = uuidV4()
  const nowIso = new Date(now()).toISOString()
  const toLocalRecord = (row, index, extra = {}) => ({
    ...normalizeBookContributionRow({
      ...row,
      id: extra.id || `local-sei-${now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      created_at: extra.created_at || nowIso,
      admin_feedback: extra.admin_feedback || '',
    }),
    syncedToSupabase: Boolean(extra.synced),
    language,
  })

  if (isDevGuest) {
    const rows = buildContributionRows(current, { userId: String(userId || 'dev-guest'), batchId })
    const records = rows.map((row, index) => toLocalRecord(row, index))
    writeLocalCache([...records, ...readLocalCache()])
    recordActivities(records.map(activityFromBookContribution))
    return { ok: true, records, batchId, local: true }
  }

  if (!supabaseClient) return { ok: false, code: 'signin' }
  const authUserId = await supabaseClient.auth.getSession()
    .then(({ data }) => data?.session?.user?.id || '')
    .catch(() => '')
  if (!authUserId) return { ok: false, code: 'signin' }

  const uploaded = []
  const proofPaths = {}
  const removeUploaded = async () => {
    if (!uploaded.length) return
    try {
      await supabaseClient.storage.from(CONTRIBUTION_BUCKET).remove(uploaded)
    } catch {
      // Best effort: the owner can still delete them; the draft is kept either way.
    }
  }

  try {
    let n = 0
    for (const item of current.items) {
      const file = proofFiles[item.id]
      if (!file) continue
      n += 1
      const objectPath = proofObjectPath({ userId: authUserId, chapterKey: item.chapterId, timestamp: now(), n, fileName: file.name, fileType: file.type })
      const { error: uploadErr } = await supabaseClient.storage
        .from(CONTRIBUTION_BUCKET)
        .upload(objectPath, file, { contentType: file.type, upsert: false })
      if (uploadErr) throw Object.assign(new Error(uploadErr.message || 'upload failed'), { stage: 'upload' })
      uploaded.push(objectPath)
      proofPaths[item.id] = `${CONTRIBUTION_BUCKET}/${objectPath}`
    }

    const rows = buildContributionRows(current, { userId: authUserId, batchId, proofPaths })
    const { data: inserted, error: insertErr } = await supabaseClient
      .from('book_contributions')
      .insert(rows)
      .select('*')
    if (insertErr) {
      await removeUploaded()
      return { ok: false, code: isSuggestEditSchemaError(insertErr) ? 'schema' : 'insert', error: insertErr.message || '' }
    }

    const insertedRows = Array.isArray(inserted) && inserted.length === rows.length ? inserted : rows
    const records = insertedRows.map((row, index) => toLocalRecord({ ...rows[index], ...row }, index, {
      id: row.id,
      created_at: row.created_at,
      admin_feedback: row.admin_feedback,
      synced: Boolean(row.id),
    }))
    writeLocalCache([...records, ...readLocalCache().filter((item) => !records.some((r) => r.id === item.id))])
    recordActivities(records.map(activityFromBookContribution))
    return { ok: true, records, batchId, local: false }
  } catch (err) {
    await removeUploaded()
    return { ok: false, code: err?.stage === 'upload' ? 'upload' : 'insert', error: err?.message || '' }
  }
}

/**
 * TEMPORARY LOCAL-TEST BYPASS (Dev Guest only; the caller shows the button only while
 * isLocalTestBypassActive()): marks a local item accepted (accepted_at = now) and adds +5 to the
 * Dev Guest test wallet exactly once per item. Returns { ok, changed, awarded, record }.
 */
export function devAcceptLocalContribution(id, { role = 'farmer', language = 'en', now = () => Date.now() } = {}) {
  const result = applyDevAccept(readLocalCache(), id, new Date(now()).toISOString())
  if (!result.record || !isLocalContribution(result.record)) return { ok: false, changed: false, awarded: false, record: result.record }
  if (result.changed) writeLocalCache(result.records)
  let awarded = false
  if (result.record.dev_accepted) {
    const award = awardDevTestAcceptancePoints({
      referenceId: `dev-accept:${result.record.id}`,
      role,
      title: language === 'bn' ? 'হ্যান্ডবুক সংশোধন গৃহীত (ডেভ টেস্ট)' : 'Handbook edit accepted (Dev test)',
      language,
    })
    awarded = Boolean(award.ok && !award.deduplicated && award.entry)
  }
  return { ok: true, changed: result.changed, awarded, record: result.record }
}

export function clearMemoryContributionsForTests() {
  memoryContributions = []
}
