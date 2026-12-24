/**
 * "My Cases" of an Intern Doctor (supabase/migrations/202612290001_intern_case_assignments.sql).
 * Pure rules, UI-free and unit-tested (tests/internCases.test.js). Android twin:
 * lib/features/care/intern_cases.dart. Keep both in step.
 *
 * - Interns take no bookings. The booked Registered Vet gives a paid booking to their own intern and
 *   decides whether the intern may join the call.
 * - The intern writes the history and a draft prescription with the booking id. The doctor co-signs
 *   it or sends it back with a note; the farmer gets it only after the doctor's approval.
 */

import { consultToRxBooking, normalizeBookingRef, normalizeVetConsults } from './consultCall.js'

export const CASE_NOTES_MAX = 4000
export const RETURN_NOTE_MIN = 3
export const RETURN_NOTE_MAX = 1000

/** Codes of the intern case functions that have their own text (caseErr_*). */
export const CASE_ERROR_CODES = Object.freeze([
  'not_linked_vet',
  'not_found',
  'completed',
  'not_paid',
  'not_my_intern',
  'not_allowed',
  'not_calling',
  'too_long',
  'note_required',
  'not_signed_in',
  'case_not_assigned',
])

/** Order on the intern's screen: what needs the intern first. */
export const CASE_STATES = Object.freeze(['returned', 'new', 'notes', 'sent', 'approved'])

const text = (value) => (value === null || value === undefined ? '' : String(value).trim())

function iso(value) {
  const ms = Date.parse(text(value))
  return Number.isFinite(ms) ? new Date(ms).toISOString() : ''
}

export function caseErrorKey(code) {
  const c = text(code)
  if (c === 'server_not_ready') return 'caseErr_server_not_ready'
  return CASE_ERROR_CODES.includes(c) ? `caseErr_${c}` : 'caseErr_network'
}

/** vet_list_my_interns rows. */
export function normalizeInterns(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => text(row?.intern_id))
    .map((row) => ({ id: text(row.intern_id), name: text(row.full_name), university: text(row.university_name) }))
}

/** vet_list_case_assignments rows → Map(bookingRef → assignment). */
export function normalizeCaseAssignments(rows) {
  const map = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    const ref = normalizeBookingRef(row?.booking_ref)
    if (!ref) continue
    map.set(ref, {
      bookingRef: ref,
      internId: text(row.intern_id),
      internName: text(row.intern_name),
      canJoinCall: row.can_join_call === true,
      notes: text(row.intern_notes),
      notesAt: iso(row.notes_at),
      assignedAt: iso(row.assigned_at),
      rxCode: text(row.rx_code),
      rxStatus: text(row.rx_status),
    })
  }
  return map
}

/** intern_list_my_cases rows. The farmer's exact map point is never part of a case. */
export function normalizeInternCases(rows) {
  const list = Array.isArray(rows) ? rows : []
  const byRef = new Map(list.map((row) => [normalizeBookingRef(row?.booking_ref), row]))
  return normalizeVetConsults(list).map((consult) => {
    const row = byRef.get(consult.bookingRef)
    return {
      ...consult,
      latitude: null,
      longitude: null,
      canJoinCall: row.can_join_call === true,
      doctorName: text(row.doctor_name),
      doctorNameBn: text(row.doctor_name_bn),
      notes: text(row.intern_notes),
      notesAt: iso(row.notes_at),
      assignedAt: iso(row.assigned_at),
      rxCode: text(row.rx_code),
      rxStatus: text(row.rx_status),
      reviewNote: text(row.review_note),
      returnedAt: iso(row.returned_at),
    }
  })
}

/**
 * Fills the draft's status from the drafts kept in this browser when the list has none (the Dev
 * Guest, or a draft sent a moment ago). A draft that never reached the server is not "sent".
 */
export function withQueueDrafts(cases, queue) {
  const drafts = new Map()
  for (const item of Array.isArray(queue) ? queue : []) {
    const ref = normalizeBookingRef(item?.prescription?.bookingId)
    if (!ref || item.sync === 'device' || item.creatorRole !== 'intern_vet' || drafts.has(ref)) continue
    drafts.set(ref, item)
  }
  const fill = (row) => {
    const item = row.rxCode ? null : drafts.get(row.bookingRef)
    return item
      ? { ...row, rxCode: item.rxCode, rxStatus: item.status, reviewNote: text(item.reviewNote), returnedAt: text(item.returnedAt) }
      : row
  }
  if (cases instanceof Map) return new Map([...cases].map(([ref, row]) => [ref, fill(row)]))
  return (Array.isArray(cases) ? cases : []).map(fill)
}

/** 'returned' | 'new' | 'notes' | 'sent' | 'approved' */
export function internCaseState(item) {
  if (!item) return 'new'
  if (item.rxStatus === 'approved' || item.rxSentAt || item.status === 'completed') return 'approved'
  if (item.rxStatus === 'pending_approval') return 'sent'
  if (item.rxStatus === 'draft') return 'returned'
  return item.notes ? 'notes' : 'new'
}

/** What needs the intern first, then the earliest slot; finished cases last. */
export function sortInternCases(cases) {
  return [...(Array.isArray(cases) ? cases : [])].sort((a, b) => (
    CASE_STATES.indexOf(internCaseState(a)) - CASE_STATES.indexOf(internCaseState(b))
    || String(a.startsAt).localeCompare(String(b.startsAt))
  ))
}

/** Cases that wait for the intern (the number on the Home card). */
export function openCaseCount(cases) {
  return (Array.isArray(cases) ? cases : []).filter((c) => ['returned', 'new', 'notes'].includes(c.state || internCaseState(c))).length
}

/** What the Notifications list and the Home card keep of a case: no farmer details. */
export function caseSummaries(cases) {
  return sortInternCases(cases).map((c) => ({
    bookingRef: c.bookingRef,
    state: internCaseState(c),
    doctorName: c.doctorName,
    doctorNameBn: c.doctorNameBn,
    startsAt: c.startsAt,
    assignedAt: c.assignedAt,
  }))
}

/** Booking details for the prescription builder, with the intern's own history notes. */
export function internCaseToRxBooking(item) {
  const booking = consultToRxBooking(item)
  if (!booking) return null
  return { ...booking, historyNotes: [item.concern, item.notes].map(text).filter(Boolean).join('\n') }
}

/** Drafts sent back that belong to no booking (field cases). */
export function returnedFieldDrafts(queue) {
  return (Array.isArray(queue) ? queue : []).filter((item) => (
    item?.creatorRole === 'intern_vet' && item.status === 'draft' && text(item.reviewNote)
    && !normalizeBookingRef(item.prescription?.bookingId)
  ))
}

/** Checks a note before it is sent: '' when fine, else an error code. */
export function returnNoteError(note) {
  return text(note).length < RETURN_NOTE_MIN ? 'note_required' : ''
}
