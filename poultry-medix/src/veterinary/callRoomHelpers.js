import { followupLineText } from '../lib/careFollowup.js'
import { dhakaDateStr, dhakaTimeHHMM } from '../lib/consultBooking.js'
import { formatSlotTimeDisplay, toLocaleDigits } from '../lib/doctorsStore.js'
import { DEV_GUEST_VET_ID, buildDevGuestVetRow } from '../lib/localVetSlots.js'
import { REAL_VETS, formatDoctorName, vetRowToDoctor } from '../lib/vetDirectory.js'

/** Directory doctor (photo / gender) of a call view, or a name-only stand-in. */
export function doctorForCall(view) {
  const id = view?.vetDirectoryId || ''
  const row = id === DEV_GUEST_VET_ID ? buildDevGuestVetRow() : REAL_VETS.find((v) => v.id === id)
  const doc = row ? vetRowToDoctor(row) : null
  if (doc) return doc
  const name = formatDoctorName(view?.doctorName) || view?.doctorName || ''
  return { id, name, nameBn: formatDoctorName(view?.doctorNameBn) || name, imageKey: '', gender: '', regNo: '' }
}

/** Slot line in Dhaka time ("2026-12-19 · 10:30 AM"). */
export function slotLabel(startsAt, language) {
  if (!startsAt) return ''
  return `${toLocaleDigits(dhakaDateStr(startsAt), language)} · ${formatSlotTimeDisplay(dhakaTimeHHMM(startsAt), language)}`
}

/** What a line says; all but "text" lines are written by the app itself. */
export function messageText(m, t, language) {
  if (m.kind === 'moved') return t('cmMoved', { slot: slotLabel(m.body, language) })
  if (m.kind === 'cancelled') return m.body ? t('cmCancelledWhy', { reason: m.body }) : t('cmCancelled')
  if (m.kind === 'followup') return followupLineText(m.body, t, (n) => toLocaleDigits(n, language))
  return m.body
}

export function notificationPermission() {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') return 'unsupported'
  return window.Notification.permission
}

/** A system notification, only when the permission was already granted. Never asks. */
export function showSystemNotification(title, body, { tag = '', onClick = null } = {}) {
  if (notificationPermission() !== 'granted') return false
  try {
    const n = new window.Notification(title, { body, tag: tag || undefined })
    if (onClick) {
      n.onclick = () => {
        try {
          window.focus()
        } catch {
          // ignore
        }
        onClick()
        n.close()
      }
    }
    return true
  } catch {
    return false
  }
}
