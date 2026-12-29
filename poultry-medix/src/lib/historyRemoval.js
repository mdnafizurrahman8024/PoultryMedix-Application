/**
 * Taking records out of the own history (docs/RATINGS_AND_FOLLOWUPS.md). What was made on this device is
 * deleted; a paper that also belongs to somebody else is only hidden for this person (history_hidden).
 * For one minute it can be brought back; then it is really removed, also when the page was left.
 * Android twin: lib/features/history/history_removal.dart.
 */
import { CALL_WINDOW_AFTER_END_MS, normalizeBookingRef } from './consultCall.js'
import { isServerNotReadyError } from './vetDirectory.js'

export const HISTORY_HIDDEN_KEY = 'poultrymedix_history_hidden_v1'
export const HISTORY_UNDO_KEY = 'poultrymedix_history_undo_v1'
export const HISTORY_UNDO_EVENT = 'poultrymedix:history-undo'
export const UNDO_MS = 60_000
const CACHE_KEY = 'poultrymedix_history_hidden_cache_v1'
const SERVER_KEY = /^(sub|book|pts|rx|bk|pay):[A-Za-z0-9_.-]{1,80}$/
// A payment is decided within days; an older "waiting" line on this device is only out of date.
const PENDING_BLOCK_MS = 14 * 86_400_000

const ms = (v) => Date.parse(v)

/** The keys of a paper that also belongs to somebody else; [] for a record of this person alone. */
export function historyKeys(row) {
  const id = String(row?.id || '')
  const d = row?.data || {}
  const ref = normalizeBookingRef(d.trxId)
  if (id.startsWith('srv-sub-')) return [`sub:${id.slice(8)}`]
  if (row?.kind === 'bookFix') return [`book:${d.contributionId || id.replace(/^book-/, '')}`]
  if (id.startsWith('pts-')) return [`pts:${id.slice(4)}`]
  if (row?.kind === 'voucher') return [id.replace('-', ':')]
  if (row?.kind === 'prescription') return [`rx:${d.rxCode}`]
  if (row?.kind === 'consult' && d.rx && d.logId) return [`rx:${d.logId}`]
  if (row?.kind === 'payment') return [d.paymentId ? `pay:${d.paymentId}` : '', ref ? `bk:${ref}` : '', !d.paymentId && !ref ? `log:${d.logId || id}` : ''].filter(Boolean)
  if (row?.kind === 'consult' && ref) return [`bk:${ref}`]
  return []
}

export function isHidden(row, hidden) {
  return historyKeys(row).some((k) => hidden.has(k))
}

function consultGoesOn(b, now) {
  if (!b || !['held', 'confirmed'].includes(b.status) || b.rxSentAt || b.callState === 'ended') return false
  if (b.status === 'held' && b.heldUntil && ms(b.heldUntil) <= now) return false
  return now <= ms(b.startsAt) + (Number(b.durationMins) || 0) * 60_000 + CALL_WINDOW_AFTER_END_MS
}

/** { how: 'delete' | 'hide' | 'blocked', reason, keys, flockId } */
export function removalOf(row, { bookings = [], now = Date.now() } = {}) {
  const keys = historyKeys(row)
  const ref = keys.find((k) => k.startsWith('bk:'))?.slice(3)
  if (ref && consultGoesOn(bookings.find((b) => b.bookingRef === ref), now)) return { how: 'blocked', reason: 'consult', keys }
  if (row.kind === 'payment' && row.status === 'pending' && now - ms(row.at) < PENDING_BLOCK_MS) return { how: 'blocked', reason: 'payment', keys }
  if (keys.length) return { how: 'hide', keys }
  return { how: 'delete', keys, flockId: String(row.id).startsWith('srv-flock-') ? String(row.id).slice(10) : '' }
}

/** What "Empty this list" would do. */
export function clearPlan(rows, context) {
  const plan = { gone: [], hidden: [], kept: [] }
  for (const row of rows) {
    const r = removalOf(row, context)
    plan[{ delete: 'gone', hide: 'hidden', blocked: 'kept' }[r.how]].push({ row, ...r })
  }
  return plan
}

// ---------------------------------------------------------------- hidden keys: on this device, then on the account

const storage = () => (typeof window === 'undefined' ? null : window.localStorage)
function readList(s, key) {
  try {
    const parsed = JSON.parse(s?.getItem(key) || 'null')
    return parsed
  } catch {
    return null
  }
}
function write(s, key, value) {
  try {
    s?.setItem(key, JSON.stringify(value))
  } catch {
    // storage full: shown again next time
  }
}
const listOf = (v) => (Array.isArray(v) ? v.filter((k) => typeof k === 'string') : [])

/** Hidden here, or known from the last visit of this account. */
export function hiddenOnDevice(userId = '', s = storage()) {
  const cache = readList(s, CACHE_KEY)
  return new Set([...listOf(readList(s, HISTORY_HIDDEN_KEY)), ...(userId && cache?.userId === userId ? listOf(cache.keys) : [])])
}

/** Sends what was hidden on this device and reads the account's list. Without the table: the device's own. */
export async function syncHidden(client, userId, s = storage()) {
  if (!client || !userId) return hiddenOnDevice('', s)
  const own = listOf(readList(s, HISTORY_HIDDEN_KEY))
  const send = own.filter((k) => SERVER_KEY.test(k))
  try {
    if (send.length) {
      const { error } = await client.from('history_hidden').upsert(send.map((item_key) => ({ user_id: userId, item_key })), { onConflict: 'user_id,item_key', ignoreDuplicates: true })
      if (error) throw error
      write(s, HISTORY_HIDDEN_KEY, own.filter((k) => !SERVER_KEY.test(k)))
    }
    const { data, error } = await client.from('history_hidden').select('item_key').eq('user_id', userId).order('hidden_at', { ascending: false }).limit(1000)
    if (error) throw error
    write(s, CACHE_KEY, { userId, keys: (data || []).map((r) => r.item_key) })
  } catch {
    // not live yet or no internet: this device remembers
  }
  return hiddenOnDevice(userId, s)
}

export function hideOnDevice(keys, s = storage()) {
  write(s, HISTORY_HIDDEN_KEY, [...new Set([...listOf(readList(s, HISTORY_HIDDEN_KEY)), ...keys])].slice(-2000))
}

// ---------------------------------------------------------------- one minute to undo

const undoChanged = () => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(HISTORY_UNDO_EVENT)) }
const isMine = (group, userId) => !group.userId || group.userId === userId

/** [{ until, userId, items: [{ id, kind, at, keys, flockId, logId, checkId }] }] */
export function readUndo(s = storage()) {
  const list = readList(s, HISTORY_UNDO_KEY)
  return Array.isArray(list) ? list.filter((g) => Number.isFinite(g?.until) && Array.isArray(g.items)) : []
}

/** Takes the records of a plan out of the list; they are removed for good a minute later. */
export function startUndo(plan, { userId = '', now = Date.now(), s = storage() } = {}) {
  const items = [...plan.gone, ...plan.hidden].map(({ row, keys, flockId }) => ({ id: String(row.id), kind: row.kind, at: row.at, keys, flockId: flockId || '', logId: String(row.data?.logId || ''), checkId: String(row.data?.checkId || '') }))
  if (items.length) write(s, HISTORY_UNDO_KEY, [...readUndo(s), { until: now + UNDO_MS, userId, items }])
  undoChanged()
}

/** What can still be brought back: { count, until } or null. */
export function openUndo({ userId = '', now = Date.now(), s = storage() } = {}) {
  const open = readUndo(s).filter((g) => isMine(g, userId) && g.until > now)
  return open.length ? { count: open.reduce((n, g) => n + g.items.length, 0), until: Math.max(...open.map((g) => g.until)) } : null
}

export function takeBack({ userId = '', now = Date.now(), s = storage() } = {}) {
  write(s, HISTORY_UNDO_KEY, readUndo(s).filter((g) => !(isMine(g, userId) && g.until > now)))
  undoChanged()
}

/** Ids and keys that wait to be removed; they are not shown. */
export function waitingRemovals({ userId = '', s = storage() } = {}) {
  return new Set(readUndo(s).filter((g) => isMine(g, userId)).flatMap((g) => g.items).flatMap((i) => [i.id, ...(i.keys || [])]))
}

export const isWaiting = (row, waiting) => waiting.has(String(row?.id)) || historyKeys(row).some((k) => waiting.has(k))

/** When the next removal is due for this account, or null. */
export function nextRemovalAt({ userId = '', s = storage() } = {}) {
  const mine = readUndo(s).filter((g) => isMine(g, userId))
  return mine.length ? Math.min(...mine.map((g) => g.until)) : null
}

/**
 * Really removes what is due. `device` takes a record off this device and answers with its photo paths.
 * What the server did not accept (no internet) waits for the next try. Answers how many are still waiting.
 */
export async function finishRemovals({ client = null, userId = '', device = () => [], now = Date.now(), s = storage() } = {}) {
  const due = readUndo(s).filter((g) => isMine(g, userId) && g.until <= now)
  if (!due.length) return 0
  const items = due.flatMap((g) => g.items)
  const done = new Set()
  const photos = []
  const flocks = items.filter((i) => i.flockId)
  if (flocks.length && userId) {
    const { error } = await Promise.resolve(client.from('clinical_flock_logs').delete().in('id', flocks.map((i) => i.flockId))).catch((e) => ({ error: e }))
    if (!error) flocks.forEach((i) => done.add(i.id))
  }
  for (const i of items) {
    if (i.flockId || i.keys?.length) continue
    if (i.checkId && userId) {
      // Off the internet the check would stay in the research table: tried again later.
      const { error } = await Promise.resolve(client.rpc('forget_my_check', { p_id: i.checkId })).catch((e) => ({ error: e }))
      if (error && !isServerNotReadyError(error)) continue
    }
    photos.push(...device(i))
    done.add(i.id)
  }
  const shared = items.filter((i) => i.keys?.length)
  if (shared.length) {
    hideOnDevice(shared.flatMap((i) => i.keys), s)
    shared.forEach((i) => done.add(i.id))
    if (userId) await syncHidden(client, userId, s)
  }
  if (photos.length && userId) await Promise.resolve(client.storage.from('clinical-submissions').remove(photos)).catch(() => {})
  let left = 0
  write(s, HISTORY_UNDO_KEY, readUndo(s).map((g) => {
    if (!isMine(g, userId) || g.until > now) return g
    const rest = g.items.filter((i) => !done.has(i.id))
    left += rest.length
    return { ...g, items: rest }
  }).filter((g) => g.items.length))
  undoChanged()
  return left
}
