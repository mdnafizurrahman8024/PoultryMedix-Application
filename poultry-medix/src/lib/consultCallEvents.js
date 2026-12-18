/**
 * App-wide glue for the consultation call room: open it from anywhere (booking card, History,
 * Notifications, queue), hand a booking to the prescription builder, and keep the consultation
 * reminders for the Notifications list and the "shown on this device" keys.
 */

import { normalizeBookingRef, reminderKey } from './consultCall.js'

export const OPEN_CALL_ROOM_EVENT = 'poultrymedix:open-call-room'
export const RX_FOR_BOOKING_EVENT = 'poultrymedix:rx-for-booking'
export const CONSULT_RX_SENT_EVENT = 'poultrymedix:consult-rx-sent'
export const CONSULT_REMINDERS_EVENT = 'poultrymedix:consult-reminders'
export const RX_FOR_BOOKING_KEY = 'poultrymedix_rx_for_booking_v1'
export const CONSULT_REMINDERS_KEY = 'poultrymedix_consult_reminders_v1'
export const CONSULT_REMINDER_FIRED_KEY = 'poultrymedix_consult_reminder_fired_v1'

function storage(kind = 'local') {
  try {
    if (typeof window === 'undefined') return null
    return kind === 'session' ? window.sessionStorage : window.localStorage
  } catch {
    return null
  }
}

function dispatch(name, detail) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  window.dispatchEvent(new CustomEvent(name, { detail }))
}

/** Opens the call room of a booking (the app-wide call center listens). */
export function openCallRoom(ref, { join = false } = {}) {
  const clean = normalizeBookingRef(ref)
  if (!clean) return false
  dispatch(OPEN_CALL_ROOM_EVENT, { ref: clean, join: Boolean(join) })
  return true
}

/**
 * The doctor taps "Send prescription": the booking goes to the prescription builder (Consult Vet
 * screen), kept in sessionStorage so it survives the screen opening after the event.
 */
export function requestRxForBooking(booking) {
  if (!booking || !normalizeBookingRef(booking.trxId)) return false
  try {
    storage('session')?.setItem(RX_FOR_BOOKING_KEY, JSON.stringify(booking))
  } catch {
    // the event below still carries it
  }
  dispatch(RX_FOR_BOOKING_EVENT, booking)
  return true
}

/** The pending booking for the prescription builder, once. */
export function consumeRxForBooking() {
  const s = storage('session')
  if (!s) return null
  try {
    const raw = s.getItem(RX_FOR_BOOKING_KEY)
    s.removeItem(RX_FOR_BOOKING_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && normalizeBookingRef(parsed.trxId) ? parsed : null
  } catch {
    return null
  }
}

/** A prescription with this booking id was sent: call rooms and cards refetch. */
export function notifyConsultRxSent(ref) {
  const clean = normalizeBookingRef(ref)
  if (clean) dispatch(CONSULT_RX_SENT_EVENT, { ref: clean })
}

/* ---------------------------------------------------------------------------------------------
 * Reminders for the Notifications list (per account) and the keys shown on this device
 * ------------------------------------------------------------------------------------------- */

/** Saves the reminders that are due (fire_at <= now) for the Notifications list of this account. */
export function saveNotifiableReminders(rows, scope = '') {
  const s = storage()
  const list = (Array.isArray(rows) ? rows : []).slice(-40)
  try {
    s?.setItem(CONSULT_REMINDERS_KEY, JSON.stringify({ scope: String(scope || ''), rows: list }))
  } catch {
    // optional
  }
  dispatch(CONSULT_REMINDERS_EVENT, { count: list.length })
}

/** Saved reminders of this account (another account's are never shown). */
export function getStoredConsultReminders(scope = '') {
  const s = storage()
  if (!s) return []
  try {
    const parsed = JSON.parse(s.getItem(CONSULT_REMINDERS_KEY) || 'null')
    if (!parsed || parsed.scope !== String(scope || '') || !Array.isArray(parsed.rows)) return []
    return parsed.rows
  } catch {
    return []
  }
}

/** Reminder keys ("<ref>:<minutes>") already shown on this device. */
export function getFiredReminderKeys() {
  const s = storage()
  if (!s) return []
  try {
    const parsed = JSON.parse(s.getItem(CONSULT_REMINDER_FIRED_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

export function addFiredReminderKeys(rows) {
  const s = storage()
  const keys = new Set(getFiredReminderKeys())
  for (const r of Array.isArray(rows) ? rows : []) keys.add(r.key || reminderKey(r.bookingRef, r.minutesBefore))
  try {
    s?.setItem(CONSULT_REMINDER_FIRED_KEY, JSON.stringify([...keys].slice(-300)))
  } catch {
    // optional
  }
}
