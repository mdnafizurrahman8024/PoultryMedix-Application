/**
 * PoultryMedix contributor credit + Leaderboard: pure logic shared by the Handbook reader, the
 * Public credit form and the Points Wallet → Leaderboard tab. No React, no network, no storage
 * (see lib/contributorCreditStore.js for those). The Android app uses the same rules and order.
 *
 * Server side: supabase/migrations/202612230001_contributor_credit_and_leaderboard.sql
 * (table contributor_public_profiles, RPCs handbook_credits and leaderboard).
 */
import { localDigits, pluralKey } from './plural.js'

// ---------------------------------------------------------------------------------------------------
// Public credit profile (what the person CHOOSES to show; empty = not shown).

export const CREDIT_FIELDS = Object.freeze([
  { key: 'display_name', max: 80, labelKey: 'creditFieldDisplayName' },
  { key: 'district', max: 80, labelKey: 'creditFieldDistrict' },
  { key: 'upazila', max: 80, labelKey: 'creditFieldUpazila' },
  { key: 'education', max: 160, labelKey: 'creditFieldEducation' },
  { key: 'institution', max: 160, labelKey: 'creditFieldInstitution' },
  { key: 'profession', max: 120, labelKey: 'creditFieldProfession' },
  { key: 'organization', max: 160, labelKey: 'creditFieldOrganization' },
  { key: 'about', max: 280, labelKey: 'creditFieldAbout', multiline: true },
])

export const CREDIT_SWITCHES = Object.freeze([
  { key: 'show_role', defaultValue: false, labelKey: 'creditShowRole', dataKey: 'show-role' },
  { key: 'credit_enabled', defaultValue: true, labelKey: 'creditEnabled', dataKey: 'credit-enabled' },
  { key: 'show_on_leaderboard', defaultValue: true, labelKey: 'creditShowOnLeaderboard', dataKey: 'show-on-leaderboard' },
])

export const CREDIT_ROLE_LABEL_KEYS = Object.freeze({
  farmer: 'creditRoleFarmer',
  vet_student: 'creditRoleVetStudent',
  intern_vet: 'creditRoleInternVet',
  reg_vet: 'creditRoleRegVet',
})

const APP_TO_DB_ROLE = { FARMER: 'farmer', VET_STUDENT: 'vet_student', INTERN_VET: 'intern_vet', REGISTERED_VET: 'reg_vet' }

const str = (value) => (value == null ? '' : String(value))

/** 'REGISTERED_VET' / 'reg_vet' → 'reg_vet'; unknown → ''. */
export function creditRoleValue(role) {
  const raw = str(role).trim()
  if (APP_TO_DB_ROLE[raw.toUpperCase()]) return APP_TO_DB_ROLE[raw.toUpperCase()]
  const lower = raw.toLowerCase()
  return CREDIT_ROLE_LABEL_KEYS[lower] ? lower : ''
}

export function emptyCreditProfile() {
  const profile = {}
  for (const field of CREDIT_FIELDS) profile[field.key] = ''
  for (const sw of CREDIT_SWITCHES) profile[sw.key] = sw.defaultValue
  return profile
}

/** Any stored / typed shape → the form shape (text cut to the column limit, booleans with defaults). */
export function normalizeCreditProfile(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const profile = emptyCreditProfile()
  for (const field of CREDIT_FIELDS) profile[field.key] = str(source[field.key]).slice(0, field.max)
  for (const sw of CREDIT_SWITCHES) {
    profile[sw.key] = typeof source[sw.key] === 'boolean' ? source[sw.key] : sw.defaultValue
  }
  return profile
}

/** True when nothing is filled in and every switch is at its default ("Clear all" → delete the row). */
export function isCreditProfileCleared(raw) {
  const profile = normalizeCreditProfile(raw)
  return CREDIT_FIELDS.every((field) => !profile[field.key].trim())
    && CREDIT_SWITCHES.every((sw) => profile[sw.key] === sw.defaultValue)
}

/** Row for contributor_public_profiles (trimmed text). */
export function creditProfileToRow(raw, userId) {
  const profile = normalizeCreditProfile(raw)
  const row = { user_id: str(userId) }
  for (const field of CREDIT_FIELDS) row[field.key] = profile[field.key].trim().slice(0, field.max)
  for (const sw of CREDIT_SWITCHES) row[sw.key] = profile[sw.key]
  return row
}

function profileText(value) {
  if (Array.isArray(value)) return value.map(str).map((v) => v.trim()).filter(Boolean).join(', ')
  return str(value).trim()
}

/**
 * "Fill from my profile": copies the signed-in profile into EMPTY form fields only.
 * Returns { form, filled } (filled = the column keys that changed). Nothing is published here.
 */
export function fillCreditFromProfile(form, profile = {}) {
  const next = normalizeCreditProfile(form)
  const p = profile && typeof profile === 'object' ? profile : {}
  const sources = {
    display_name: profileText(p.full_name),
    district: profileText(p.district),
    upazila: profileText(p.upazila),
    education: profileText(p.academic_degrees),
    institution: profileText(p.university_name),
    profession: profileText(p.designation),
    organization: profileText(p.farm_name) || profileText(p.clinic_details),
  }
  const filled = []
  for (const field of CREDIT_FIELDS) {
    const value = sources[field.key]
    if (!value || next[field.key].trim()) continue
    next[field.key] = value.slice(0, field.max)
    filled.push(field.key)
  }
  return { form: next, filled }
}

/**
 * The public credit object, exactly as the server's contributor_credit_json() builds it: {} when
 * crediting is off; otherwise only non-empty fields, and the role only when show_role is on.
 * Used for the live preview and the Dev Guest local credit.
 */
export function buildPublicCredit(raw, role = '') {
  const profile = normalizeCreditProfile(raw)
  if (!profile.credit_enabled) return {}
  const credit = {}
  const put = (key, value) => {
    const clean = str(value).trim()
    if (clean) credit[key] = clean
  }
  put('name', profile.display_name)
  if (profile.show_role) put('role', creditRoleValue(role))
  put('district', profile.district)
  put('upazila', profile.upazila)
  put('education', profile.education)
  put('institution', profile.institution)
  put('profession', profile.profession)
  put('organization', profile.organization)
  put('about', profile.about)
  return credit
}

/**
 * Credit sheet lines, in display order: role → profession → education → institution →
 * organization → "Upazila, District" → about. Only present fields appear.
 * Returns { name, isAnonymous, rows: [{ field, text } | { field: 'role', labelKey }] }.
 */
export function formatCredit(credit) {
  const c = credit && typeof credit === 'object' ? credit : {}
  const clean = (key) => str(c[key]).trim()
  const name = clean('name')
  const rows = []
  const roleKey = CREDIT_ROLE_LABEL_KEYS[creditRoleValue(c.role)]
  if (roleKey) rows.push({ field: 'role', labelKey: roleKey })
  for (const key of ['profession', 'education', 'institution', 'organization']) {
    if (clean(key)) rows.push({ field: key, text: clean(key) })
  }
  const place = [clean('upazila'), clean('district')].filter(Boolean).join(', ')
  if (place) rows.push({ field: 'place', text: place })
  if (clean('about')) rows.push({ field: 'about', text: clean('about') })
  return { name, isAnonymous: !name, rows }
}

// ---------------------------------------------------------------------------------------------------
// Accepted Handbook edits (handbook_credits rows) and where the credit icon goes.

/** handbook_credits row (or a local Dev Guest item) → one shape. */
export function normalizeCreditItem(row = {}) {
  const r = row && typeof row === 'object' ? row : {}
  const toInt = (value) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Math.floor(Number(value)) : null)
  return {
    contribution_id: str(r.contribution_id || r.id),
    chapter_key: str(r.chapter_key),
    chapter_title: str(r.chapter_title),
    section_key: str(r.section_key),
    section_label: str(r.section_label),
    passage_text: str(r.passage_text),
    suggested_text: str(r.suggested_text),
    start_offset: toInt(r.start_offset),
    end_offset: toInt(r.end_offset),
    lang: str(r.lang || 'en').toLowerCase() === 'bn' ? 'bn' : 'en',
    ref_title: str(r.ref_title),
    ref_author_edition: str(r.ref_author_edition),
    ref_page: str(r.ref_page),
    accepted_at: str(r.accepted_at || r.reviewed_at || r.created_at),
    credit: r.credit && typeof r.credit === 'object' ? r.credit : {},
  }
}

/** 'clinical_signs:en' → 'clinical_signs'. */
export function creditSectionKey(sectionKey) {
  return str(sectionKey).split(':')[0].trim()
}

function anchorInText(text, item) {
  const suggested = item.suggested_text.trim()
  if (suggested.length >= 3) {
    const at = text.indexOf(suggested)
    if (at >= 0) return at + suggested.length
  }
  return -1
}

function anchorAtPassage(text, item, allowFirstOccurrence) {
  const passage = item.passage_text.trim()
  if (passage.length < 3) return -1
  if (Number.isInteger(item.start_offset) && item.start_offset >= 0) {
    let start = item.start_offset
    while (start < text.length && /\s/.test(text[start])) start += 1
    if (text.startsWith(passage, start)) return start + passage.length
  }
  if (!allowFirstOccurrence) return -1
  const at = text.indexOf(passage)
  return at >= 0 ? at + passage.length : -1
}

/**
 * Placement of the credit icons for the reader's current language.
 *
 * sections: [{ key, text }] in reader order (only the sections on screen).
 * For each item with item.lang === language, inside the section whose key equals section_key (all
 * sections in order when section_key is empty):
 *   1. trimmed suggested_text (≥ 3 chars) found → anchor at the end of its first occurrence;
 *   2. else trimmed passage_text (≥ 3 chars): text at start_offset equals it → anchor at its end;
 *      else its first occurrence → anchor at its end;
 *   3. else unanchored (chapter footer only).
 * Offsets are character offsets in the section's plain text (the same space as highlights).
 *
 * Returns { bySection: { [key]: [{ offset, items }] (sorted, one entry per offset) }, unanchored }.
 */
export function placeCredits(items = [], sections = [], language = 'en') {
  const lang = language === 'bn' ? 'bn' : 'en'
  const list = (Array.isArray(sections) ? sections : [])
    .map((section) => ({ key: creditSectionKey(section?.key), text: str(section?.text) }))
    .filter((section) => section.key)
  const anchors = new Map()
  const unanchored = []

  for (const raw of Array.isArray(items) ? items : []) {
    const item = normalizeCreditItem(raw)
    if (item.lang !== lang) continue
    const wanted = creditSectionKey(item.section_key)
    const candidates = wanted ? list.filter((section) => section.key === wanted) : list

    const tryEach = (fn) => {
      for (const section of candidates) {
        const offset = fn(section.text)
        if (offset > 0) return { key: section.key, offset }
      }
      return null
    }
    const found = tryEach((text) => anchorInText(text, item))
      || tryEach((text) => anchorAtPassage(text, item, false))
      || tryEach((text) => anchorAtPassage(text, item, true))

    if (!found) {
      unanchored.push(raw)
      continue
    }
    const id = `${found.key}@${found.offset}`
    if (!anchors.has(id)) anchors.set(id, { key: found.key, offset: found.offset, items: [] })
    anchors.get(id).items.push(raw)
  }

  const bySection = {}
  for (const anchor of anchors.values()) {
    if (!bySection[anchor.key]) bySection[anchor.key] = []
    bySection[anchor.key].push({ offset: anchor.offset, items: anchor.items })
  }
  for (const key of Object.keys(bySection)) bySection[key].sort((a, b) => a.offset - b.offset)
  return { bySection, unanchored }
}

/**
 * Splits highlight segments ({ text, annotation }) at the credit anchors so the icon can be drawn
 * right after the anchored character. Each segment gets parts: [{ type: 'text', text } |
 * { type: 'credit', anchor }]. The text of the parts joined is exactly the segment text, so
 * highlight / selection offsets are unchanged.
 */
export function splitSegmentsAtAnchors(segments = [], anchors = []) {
  const sorted = (Array.isArray(anchors) ? anchors : [])
    .filter((a) => Number.isFinite(a?.offset))
    .sort((a, b) => a.offset - b.offset)
  let cursor = 0
  let next = 0
  return (Array.isArray(segments) ? segments : []).map((segment, index, all) => {
    const text = str(segment.text)
    const start = cursor
    const end = start + text.length
    const isLast = index === all.length - 1
    const parts = []
    let local = 0
    while (next < sorted.length && (sorted[next].offset <= end || isLast)) {
      const at = Math.max(0, Math.min(text.length, sorted[next].offset - start))
      if (at > local) parts.push({ type: 'text', text: text.slice(local, at) })
      parts.push({ type: 'credit', anchor: sorted[next] })
      local = Math.max(local, at)
      next += 1
    }
    if (local < text.length || parts.length === 0) parts.push({ type: 'text', text: text.slice(local) })
    cursor = end
    return { ...segment, parts }
  })
}

// ---------------------------------------------------------------------------------------------------
// Selection offsets that ignore the credit icon (web reader).

/** The credit icon element (and anything inside it) never counts as book text. */
export function isCreditIconNode(node) {
  if (!node || node.nodeType !== 1) return false
  if (typeof node.hasAttribute === 'function') return node.hasAttribute('data-hb-credit')
  return Boolean(node.attributes && Object.prototype.hasOwnProperty.call(node.attributes, 'data-hb-credit'))
}

function childList(node) {
  return Array.from(node?.childNodes || [])
}

/**
 * Character offset of a DOM boundary point (container, offset) inside root, counting only text
 * nodes that are not inside an excluded element (the credit icon). A boundary inside the icon
 * counts as the position just before it.
 */
export function textOffsetWithin(root, container, offset, isExcluded = isCreditIconNode) {
  let count = 0
  let done = false
  const ancestors = new Set()
  for (let n = container; n; n = n.parentNode) ancestors.add(n)

  function walk(node) {
    if (done) return
    if (node !== root && node.nodeType === 1 && isExcluded(node)) {
      if (ancestors.has(node)) done = true
      return
    }
    if (node === container) {
      if (node.nodeType === 3) {
        count += Math.min(Number(offset) || 0, str(node.nodeValue).length)
      } else {
        const kids = childList(node)
        for (let i = 0; i < Math.min(Number(offset) || 0, kids.length) && !done; i += 1) walk(kids[i])
      }
      done = true
      return
    }
    if (node.nodeType === 3) {
      count += str(node.nodeValue).length
      return
    }
    for (const child of childList(node)) {
      walk(child)
      if (done) return
    }
  }

  walk(root)
  return count
}

/** Plain text of root without the excluded elements (the book text of an annotatable paragraph). */
export function plainTextWithin(root, isExcluded = isCreditIconNode) {
  let text = ''
  function walk(node) {
    if (node !== root && node.nodeType === 1 && isExcluded(node)) return
    if (node.nodeType === 3) {
      text += str(node.nodeValue)
      return
    }
    for (const child of childList(node)) walk(child)
  }
  if (root) walk(root)
  return text
}

// ---------------------------------------------------------------------------------------------------
// "Server not ready" (migration not applied yet).

const NOT_READY_CODES = new Set(['PGRST202', 'PGRST205', '42P01', '42883', 'PGRST204', '42703'])

/** Missing table / function / column → the feature's server part is not live yet. */
export function isCreditServerNotReady(error) {
  if (!error) return false
  if (NOT_READY_CODES.has(str(error.code).toUpperCase())) return true
  const message = str(error.message).toLowerCase()
  return /could not find the (function|table)|relation .* does not exist|function .* does not exist|schema cache|could not find the '.*' column|column .* does not exist/.test(message)
}

// ---------------------------------------------------------------------------------------------------
// Leaderboard.

export const LEADERBOARD_LIMIT = 50
export const LEADERBOARD_PERIODS = Object.freeze([
  { value: 'all', labelKey: 'lbPeriodAll' },
  { value: 'month', labelKey: 'lbPeriodMonth' },
  { value: 'week', labelKey: 'lbPeriodWeek' },
])
export const LEADERBOARD_ROLES = Object.freeze([
  { value: '', dataKey: 'all', labelKey: 'lbRoleAll' },
  { value: 'farmer', dataKey: 'farmer', labelKey: 'lbRoleFarmer' },
  { value: 'vet_student', dataKey: 'vet_student', labelKey: 'lbRoleVetStudent' },
  { value: 'intern_vet', dataKey: 'intern_vet', labelKey: 'lbRoleIntern' },
  { value: 'reg_vet', dataKey: 'reg_vet', labelKey: 'lbRoleVet' },
])

export function leaderboardPeriod(value) {
  return LEADERBOARD_PERIODS.some((p) => p.value === value) ? value : 'all'
}

export function leaderboardRole(value) {
  const clean = str(value).trim()
  return LEADERBOARD_ROLES.some((r) => r.value === clean) ? clean : ''
}

/** One leaderboard RPC row → display row (Bengali digits in Bangla, plural-aware accepted edits). */
export function mapLeaderboardRow(row = {}, language = 'en') {
  const rank = Math.max(0, Math.floor(Number(row?.rank) || 0))
  const points = Math.max(0, Math.floor(Number(row?.points) || 0))
  const acceptedEdits = Math.max(0, Math.floor(Number(row?.accepted_edits) || 0))
  const role = creditRoleValue(row?.role)
  return {
    rank,
    rankText: localDigits(rank, language),
    medal: rank >= 1 && rank <= 3 ? rank : 0,
    points,
    pointsText: `+${localDigits(points, language)}`,
    label: str(row?.label).trim(),
    isAnonymous: Boolean(row?.is_anonymous),
    role,
    roleKey: CREDIT_ROLE_LABEL_KEYS[role] || '',
    district: str(row?.district).trim(),
    acceptedEdits,
    acceptedKey: acceptedEdits > 0 ? pluralKey('lbAcceptedEdits', acceptedEdits, language) : '',
    acceptedText: localDigits(acceptedEdits, language),
    isMe: Boolean(row?.is_me),
  }
}

/**
 * RPC rows → { rows (top list, own row highlighted in place), me, mePinned, isEmpty }.
 * mePinned: the caller's row is outside the top list, so it is shown below a divider.
 */
export function mapLeaderboard(rows = [], { language = 'en', limit = LEADERBOARD_LIMIT } = {}) {
  const mapped = (Array.isArray(rows) ? rows : [])
    .map((row) => mapLeaderboardRow(row, language))
    .filter((row) => row.rank > 0)
    .sort((a, b) => a.rank - b.rank)
  const me = mapped.find((row) => row.isMe) || null
  const mePinned = Boolean(me && me.rank > limit)
  const top = mePinned ? mapped.filter((row) => row !== me) : mapped
  return { rows: top, me, mePinned, isEmpty: mapped.length === 0 }
}

/** Dev Guest / signed-out: the only row shown ("You (Dev Mode)" with the test wallet balance). */
export function devLeaderboardRow(total = 0, language = 'en') {
  const points = Math.max(0, Math.floor(Number(total) || 0))
  return { isDev: true, isMe: true, points, pointsText: `+${localDigits(points, language)}` }
}

// ---------------------------------------------------------------------------------------------------
// Dev Guest acceptance simulation (local test only).

/** Local (never sent) Handbook item: only these can be "accepted" in the Dev test. */
export function isLocalContribution(record) {
  return Boolean(record) && !record.syncedToSupabase && /^local-/.test(str(record.id))
}

const isAcceptedStatus = (status) => ['approved', 'accepted', 'verified'].includes(str(status).toLowerCase())

/**
 * Marks one local item accepted (status 'approved', accepted_at = now). Idempotent: an item that is
 * already accepted (or not local / not found) is left as is and changed = false, so the +5 test
 * points are added at most once per item.
 */
export function applyDevAccept(records = [], id = '', nowIso = new Date().toISOString()) {
  const list = Array.isArray(records) ? records : []
  const index = list.findIndex((record) => str(record?.id) === str(id))
  if (index < 0) return { records: list, changed: false, record: null }
  const current = list[index]
  if (!isLocalContribution(current) || isAcceptedStatus(current.status)) {
    return { records: list, changed: false, record: current }
  }
  const record = { ...current, status: 'approved', accepted_at: nowIso, reviewed_at: nowIso, dev_accepted: true }
  const next = list.slice()
  next[index] = record
  return { records: next, changed: true, record }
}

/** Accepted local Handbook passages of one chapter → handbook_credits rows with the local credit. */
export function localCreditItems(records = [], chapterKey = '', credit = {}) {
  const key = str(chapterKey)
  return (Array.isArray(records) ? records : [])
    .filter((record) => record && isAcceptedStatus(record.status) && record.contribution_type !== 'image')
    .filter((record) => str(record.chapter_key || record.disease_id) && (!key || str(record.chapter_key || record.disease_id) === key))
    .filter((record) => str(record.passage_text).trim() || str(record.suggested_text).trim())
    .map((record) => normalizeCreditItem({
      ...record,
      contribution_id: record.id,
      chapter_key: record.chapter_key || record.disease_id,
      accepted_at: record.accepted_at || record.reviewed_at || record.created_at,
      credit,
    }))
}
