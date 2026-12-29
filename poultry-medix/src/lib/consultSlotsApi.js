/**
 * Slot / booking RPCs of 202612250001_vet_slots_and_consult_bookings.sql behind one small API with
 * normalized results ({ ok, code, … }), plus the realtime subscription on vet_slot_activity.
 * The Dev Guest gets the local simulation (localVetSlots.js) and makes no Supabase call at all.
 */

import { myBookingsChanged } from './consultCallEvents.js'
import {
  extractRpcErrorCode,
  normalizeBookResult,
  normalizeMyBookings,
  BOOKING_ERROR_CODES,
  VET_SLOT_ERROR_CODES,
} from './consultBooking.js'
import { normalizeRefunds } from './consultMessages.js'
import { LOCAL_VET_SLOTS_EVENT, LOCAL_VET_SLOTS_KEY } from './localVetSlots.js'
import { isServerNotReadyError } from './vetDirectory.js'

export const VET_SLOT_ACTIVITY_TABLE = 'vet_slot_activity'

function errorCode(error, known) {
  if (!error) return ''
  if (isServerNotReadyError(error)) return 'server_not_ready'
  return extractRpcErrorCode(error, known) || 'network'
}

/**
 * @param {object} options
 * @param {object} [options.client] Supabase client (needs .rpc; .channel for realtime)
 * @param {boolean} [options.isDevGuest] use the local simulation, never the client
 * @param {object} [options.local] store from createLocalVetSlotsStore (Dev Guest)
 */
export function createConsultSlotsApi({ client = null, isDevGuest = false, local = null } = {}) {
  const useLocal = Boolean(isDevGuest)
  const canRpc = !useLocal && typeof client?.rpc === 'function'

  async function rpc(name, params, known) {
    if (!canRpc) return { ok: false, code: 'server_not_ready', data: null }
    try {
      const { data, error } = await client.rpc(name, params)
      if (error) return { ok: false, code: errorCode(error, known), data: null }
      return { ok: true, code: '', data }
    } catch (error) {
      return { ok: false, code: errorCode(error, known) || 'network', data: null }
    }
  }

  function runLocal(fn, known) {
    if (!local) return { ok: false, code: 'server_not_ready', data: null }
    try {
      return { ok: true, code: '', data: fn() }
    } catch (error) {
      const code = String(error?.code || error?.message || '')
      return { ok: false, code: known.includes(code) ? code : 'network', data: null }
    }
  }

  return {
    isLocal: useLocal,

    async listVetSlots(vetId, { from = null, days = 7 } = {}) {
      const res = useLocal
        ? runLocal(() => local.listVetSlots(vetId, { from, days }), BOOKING_ERROR_CODES)
        : await rpc('list_vet_slots', { p_vet: vetId, p_from: from, p_days: days }, BOOKING_ERROR_CODES)
      return { ok: res.ok && Array.isArray(res.data), code: res.code, rows: Array.isArray(res.data) ? res.data : [] }
    },

    async bookVetSlot(slotId, intakePayload) {
      const res = useLocal
        ? runLocal(() => local.bookVetSlot(slotId, intakePayload), BOOKING_ERROR_CODES)
        : await rpc('book_vet_slot', { p_slot: slotId, p_intake: intakePayload }, BOOKING_ERROR_CODES)
      if (!res.ok) return { ...normalizeBookResult(null), code: res.code }
      myBookingsChanged()
      return normalizeBookResult(res.data)
    },

    async cancelMyBooking(ref) {
      const res = useLocal
        ? runLocal(() => local.cancelMyBooking(ref), BOOKING_ERROR_CODES)
        : await rpc('cancel_my_booking', { p_ref: ref }, BOOKING_ERROR_CODES)
      if (!res.ok) return { ok: false, code: res.code }
      const ok = res.data?.status === 'cancelled'
      return { ok, code: ok ? 'cancelled' : String(res.data?.code || 'network') }
    },

    /** move_my_booking: another free time of the same vet, the payment stays. */
    async moveMyBooking(ref, slotId) {
      const res = useLocal
        ? runLocal(() => local.moveMyBooking(ref, slotId), BOOKING_ERROR_CODES)
        : await rpc('move_my_booking', { p_ref: ref, p_slot: slotId }, BOOKING_ERROR_CODES)
      const ok = res.ok && res.data?.ok === true
      if (ok) myBookingsChanged()
      return { ok, code: ok ? 'moved' : res.code || String(res.data?.code || 'network') }
    },

    /** cancel_booking_with_refund → { ok, code, refund: '' | 'checking' | 'due', dueOn } */
    async cancelWithRefund(ref, reason = '', refundTo = '') {
      const res = useLocal
        ? runLocal(() => local.cancelWithRefund(ref, reason, refundTo), BOOKING_ERROR_CODES)
        : await rpc('cancel_booking_with_refund', { p_ref: ref, p_reason: reason, p_refund_to: refundTo }, BOOKING_ERROR_CODES)
      if (res.code === 'server_not_ready') return { ...(await this.cancelMyBooking(ref)), refund: '', dueOn: '' }
      const ok = res.ok && res.data?.ok === true
      return { ok, code: ok ? 'cancelled' : res.code || String(res.data?.code || 'network'), refund: String(res.data?.refund || ''), dueOn: String(res.data?.due_on || '') }
    },

    /** my_refunds → { [bookingRef]: { state, amount, dueOn, to, trx } } */
    async listMyRefunds() {
      const res = useLocal ? runLocal(() => local.myRefunds(), BOOKING_ERROR_CODES) : await rpc('my_refunds', {}, BOOKING_ERROR_CODES)
      return res.ok ? normalizeRefunds(res.data) : {}
    },

    async listMyBookings() {
      const res = useLocal
        ? runLocal(() => local.listMyBookings(), BOOKING_ERROR_CODES)
        : await rpc('list_my_bookings', {}, BOOKING_ERROR_CODES)
      return { ok: res.ok, code: res.code, rows: normalizeMyBookings(res.data) }
    },

    /** Dev Guest only: slot fields for a directory row. Server rows already carry them. */
    directoryInfo(vetId) {
      return useLocal && local ? local.directoryInfo(vetId) : null
    },

    async vetListMySlots({ from = null, days = 14 } = {}) {
      const res = useLocal
        ? runLocal(() => local.vetListMySlots({ from, days }), VET_SLOT_ERROR_CODES)
        : await rpc('vet_list_my_slots', { p_from: from, p_days: days }, VET_SLOT_ERROR_CODES)
      return { ok: res.ok && Array.isArray(res.data), code: res.code, rows: Array.isArray(res.data) ? res.data : [] }
    },

    async vetAddSlots({ dates, start, end, duration }) {
      const res = useLocal
        ? runLocal(() => local.vetAddSlots({ dates, start, end, duration }), VET_SLOT_ERROR_CODES)
        : await rpc('vet_add_slots', { p_dates: dates, p_start: start, p_end: end, p_duration: Number(duration) }, VET_SLOT_ERROR_CODES)
      return { ok: res.ok, code: res.code, created: res.ok ? Math.max(0, Math.floor(Number(res.data) || 0)) : 0 }
    },

    async vetUpdateSlot({ slotId, startsAt, duration }) {
      const res = useLocal
        ? runLocal(() => local.vetUpdateSlot({ slotId, startsAt, duration }), VET_SLOT_ERROR_CODES)
        : await rpc('vet_update_slot', { p_slot: slotId, p_starts_at: startsAt, p_duration: Number(duration) }, VET_SLOT_ERROR_CODES)
      return { ok: res.ok, code: res.code }
    },

    async vetSetSlotAvailable(slotId, available) {
      const res = useLocal
        ? runLocal(() => local.vetSetSlotAvailable(slotId, available), VET_SLOT_ERROR_CODES)
        : await rpc('vet_set_slot_available', { p_slot: slotId, p_available: Boolean(available) }, VET_SLOT_ERROR_CODES)
      return { ok: res.ok, code: res.code }
    },

    async vetSetDayAvailable(date, available) {
      const res = useLocal
        ? runLocal(() => local.vetSetDayAvailable(date, available), VET_SLOT_ERROR_CODES)
        : await rpc('vet_set_day_available', { p_date: date, p_available: Boolean(available) }, VET_SLOT_ERROR_CODES)
      return { ok: res.ok, code: res.code, changed: res.ok ? Math.max(0, Math.floor(Number(res.data) || 0)) : 0 }
    },

    async vetDeleteSlot(slotId) {
      const res = useLocal
        ? runLocal(() => local.vetDeleteSlot(slotId), VET_SLOT_ERROR_CODES)
        : await rpc('vet_delete_slot', { p_slot: slotId }, VET_SLOT_ERROR_CODES)
      return { ok: res.ok, code: res.code }
    },

    /**
     * Calls onChange whenever any doctor's slots or bookings change. Server: realtime
     * postgres_changes on vet_slot_activity (polling elsewhere keeps working if this fails).
     * Dev Guest: the local store's change event. Returns an unsubscribe function.
     */
    subscribe(onChange) {
      const fire = () => {
        try {
          onChange()
        } catch {
          // a listener error never breaks the subscription
        }
      }
      if (useLocal) {
        if (typeof window === 'undefined') return () => {}
        const onStorage = (event) => {
          if (!event || event.key === LOCAL_VET_SLOTS_KEY) fire()
        }
        window.addEventListener(LOCAL_VET_SLOTS_EVENT, fire)
        window.addEventListener('storage', onStorage)
        return () => {
          window.removeEventListener(LOCAL_VET_SLOTS_EVENT, fire)
          window.removeEventListener('storage', onStorage)
        }
      }
      if (typeof client?.channel !== 'function') return () => {}
      let channel = null
      try {
        channel = client
          .channel(`vet-slot-activity-${Math.random().toString(36).slice(2, 10)}`)
          .on('postgres_changes', { event: '*', schema: 'public', table: VET_SLOT_ACTIVITY_TABLE }, fire)
          .subscribe()
      } catch {
        channel = null
      }
      return () => {
        if (!channel) return
        try {
          if (typeof client.removeChannel === 'function') client.removeChannel(channel)
          else channel.unsubscribe?.()
        } catch {
          // already gone
        }
        channel = null
      }
    },
  }
}
