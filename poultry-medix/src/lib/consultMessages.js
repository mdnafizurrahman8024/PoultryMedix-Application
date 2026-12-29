/**
 * Messages between the person who booked and the booked vet, moving a booking to another free time, and
 * the money back after a cancelled booking (202701070001_consult_messages_and_refunds.sql).
 * Android twin: lib/features/care/consult_messages.dart.
 */
import { CALL_WINDOW_AFTER_END_MS } from './consultCall.js'

export const MESSAGE_MAX = 1000
export const MAX_MOVES = 3
export const REFUND_WORKING_DAYS = 7
export const CHAT_POLL_MS = 15_000

const KINDS = ['text', 'moved', 'cancelled', 'followup']
const ms = (v) => (typeof v === 'number' ? v : Date.parse(v))

export function normalizeMessages(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((m) => m && m.id !== undefined && KINDS.includes(m.kind))
    .map((m) => ({ id: Number(m.id), fromVet: m.from_vet === true, kind: m.kind, body: String(m.body ?? ''), at: String(m.created_at || ''), read: Boolean(m.read_at) }))
    .sort((a, b) => a.id - b.id)
}

export function normalizeUnread(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r?.ref && Number(r.count) > 0)
    .map((r) => ({ bookingRef: String(r.ref), role: r.role === 'vet' ? 'vet' : 'user', count: Number(r.count), kind: KINDS.includes(r.kind) ? r.kind : 'text', body: String(r.body ?? ''), at: String(r.at || ''), name: String(r.name || ''), nameBn: String(r.name_bn || r.name || '') }))
}

/** Money back per booking: 'checking' (the owner first looks whether it arrived), 'due' or 'sent'. */
export function normalizeRefunds(rows) {
  const byRef = {}
  for (const r of Array.isArray(rows) ? rows : []) {
    if (r?.ref && ['checking', 'due', 'sent'].includes(r.refund)) byRef[r.ref] = { state: r.refund, amount: Number(r.amount) || 0, dueOn: String(r.due_on || ''), to: String(r.to || ''), trx: String(r.trx || '') }
  }
  return byRef
}

const windowEnd = (b) => ms(b.startsAt) + (Number(b.durationMins) || 0) * 60_000 + CALL_WINDOW_AFTER_END_MS

/** Another time can be chosen until 45 minutes after the end, as long as the vet has not talked to them. */
export function canMoveBooking(b, now = Date.now()) {
  return Boolean(b && !b.followupOf && b.status === 'confirmed' && !b.rxSentAt && !b.callAnsweredAt && b.callState !== 'in_call' && ms(now) <= windowEnd(b))
}

/** Before the start; or, up to a week later, when the vet never called. */
export function canCancelWithRefund(b, now = Date.now()) {
  if (!b || b.followupOf || !['held', 'confirmed'].includes(b.status) || b.rxSentAt) return false
  if (ms(b.startsAt) > ms(now)) return !(b.status === 'held' && b.heldUntil && ms(b.heldUntil) <= ms(now))
  return b.status === 'confirmed' && !b.callAnsweredAt && !['in_call', 'ended'].includes(b.callState) && ms(now) > windowEnd(b) && ms(now) < ms(b.startsAt) + 7 * 86_400_000
}

/** The date n working days after today; Friday and Saturday are the weekend in Bangladesh. */
export function workingDaysFrom(day, n = REFUND_WORKING_DAYS) {
  const d = new Date(`${day}T00:00:00Z`)
  for (let left = n; left > 0;) {
    d.setUTCDate(d.getUTCDate() + 1)
    if (![5, 6].includes(d.getUTCDay())) left -= 1
  }
  return d.toISOString().slice(0, 10)
}

const ERRORS = ['closed', 'length', 'too_many', 'not_movable', 'moved_often', 'slot_taken', 'slot_unavailable', 'slot_not_found', 'slot_past', 'slot_started', 'not_cancellable', 'not_found', 'not_signed_in', 'server_not_ready', 'network']
export const messageErrorKey = (code) => `cmErr_${ERRORS.includes(code) ? code : 'network'}`
