/**
 * Call / call room / reminder RPCs of 202612260001_vet_calls_and_reminders.sql behind one small API
 * with normalized results, plus the realtime subscription on consult_call_signals. The Dev Guest gets
 * the local simulation (localVetSlots.js) and makes no Supabase call at all.
 *
 * The intern case functions of 202612290001_intern_case_assignments.sql are here too.
 *
 * Until the migration is live, every call answers { ok: false, code: 'server_not_ready' } (missing
 * function / table) and the screens fall back without crashing.
 */

import {
  CALL_ERROR_CODES,
  normalizeBookingRef,
  normalizeCallView,
  normalizeReminderRows,
  normalizeVetConsults,
} from './consultCall.js'
import { extractRpcErrorCode } from './consultBooking.js'
import { normalizeCarePatients } from './careFollowup.js'
import { normalizeMessages, normalizeUnread } from './consultMessages.js'
import { CASE_ERROR_CODES, normalizeCaseAssignments, normalizeInternCases, normalizeInterns } from './internCases.js'
import { LOCAL_VET_SLOTS_CHANNEL, LOCAL_VET_SLOTS_EVENT, LOCAL_VET_SLOTS_KEY } from './localVetSlots.js'
import { STUN_ONLY, fetchIceServers, localSignal, supabaseSignal } from './peerCall.js'
import { isServerNotReadyError } from './vetDirectory.js'

export const CONSULT_CALL_SIGNALS_TABLE = 'consult_call_signals'
export const CONSULT_MESSAGES_TABLE = 'consult_messages'

function errorCode(error) {
  if (!error) return ''
  if (isServerNotReadyError(error) || String(error.status || '') === '404') return 'server_not_ready'
  return extractRpcErrorCode(error, CALL_ERROR_CODES) || extractRpcErrorCode(error, CASE_ERROR_CODES) || 'network'
}

const text = (value) => (value === null || value === undefined ? '' : String(value))

/** A call answer ({ ok, code, ...view }) in one shape: { ok, code, view }. */
function callResult(data, fallbackCode = 'network') {
  if (!data || typeof data !== 'object') return { ok: false, code: fallbackCode, view: null }
  const view = normalizeCallView(data)
  const ok = data.ok === undefined ? data.code === 'ok' : data.ok === true
  return { ok: ok && Boolean(view), code: String(data.code || (ok ? 'ok' : fallbackCode)), view }
}

/**
 * @param {object} options
 * @param {object} [options.client] Supabase client (.rpc; .channel for realtime)
 * @param {boolean} [options.isDevGuest] local simulation, never the client
 * @param {object} [options.local] store from createLocalVetSlotsStore (Dev Guest)
 * @param {() => boolean} [options.isVetRole] the app is in the Registered Vet role (Dev Guest views)
 * @param {() => boolean} [options.isInternRole] the app is in the Intern Doctor role (Dev Guest views)
 * @param {string} [options.userId] signed-in user id (realtime filter)
 */
export function createConsultCallApi({ client = null, isDevGuest = false, local = null, isVetRole = () => false, isInternRole = () => false, userId = '' } = {}) {
  const useLocal = Boolean(isDevGuest)
  const canRpc = !useLocal && typeof client?.rpc === 'function'

  async function rpc(name, params) {
    if (!canRpc) return { ok: false, code: 'server_not_ready', data: null }
    try {
      const { data, error } = await client.rpc(name, params)
      if (error) return { ok: false, code: errorCode(error), data: null }
      return { ok: true, code: '', data }
    } catch (error) {
      return { ok: false, code: errorCode(error) || 'network', data: null }
    }
  }

  function runLocal(fn) {
    if (!local) return { ok: false, code: 'server_not_ready', data: null }
    try {
      return { ok: true, code: '', data: fn() }
    } catch (error) {
      return { ok: false, code: String(error?.code || 'network'), data: null }
    }
  }

  const asVet = () => Boolean(isVetRole())
  const asIntern = () => Boolean(isInternRole())

  /** A function that answers jsonb { ok, code } → { ok, code }. */
  async function caseRpc(name, params, localFn) {
    const res = useLocal ? runLocal(localFn) : await rpc(name, params)
    if (!res.ok) return { ok: false, code: res.code }
    return { ok: res.data?.ok === true, code: text(res.data?.code) || 'network' }
  }

  async function callRpc(name, ref, extra = {}, localFn) {
    const clean = normalizeBookingRef(ref)
    if (!clean) return { ok: false, code: 'not_found', view: null }
    const res = useLocal ? runLocal(() => localFn(clean)) : await rpc(name, { p_ref: clean, ...extra })
    if (!res.ok) return { ok: false, code: res.code, view: null }
    return callResult(res.data)
  }

  return {
    isLocal: useLocal,

    /** get_consult_call → { ok, code, view } */
    getCall(ref) {
      return callRpc('get_consult_call', ref, {}, (r) => local.getConsultCall(r, { asVet: asVet(), asIntern: asIntern() }))
    },

    /** vet_open_call_room */
    vetOpenRoom(ref) {
      return callRpc('vet_open_call_room', ref, {}, (r) => local.vetOpenCallRoom(r))
    },

    /** How the app's own call joins: its message channel and the addresses (lib/peerCall.js). */
    callLine(ref, room) {
      if (useLocal || !client) return { signal: () => localSignal(room), getIceServers: async () => STUN_ONLY }
      return {
        signal: () => supabaseSignal(client, room),
        getIceServers: () => fetchIceServers(client, normalizeBookingRef(ref), { publicKey: import.meta.env?.VITE_SUPABASE_ANON_KEY }),
      }
    },

    /** vet_call_user (audio | video) */
    vetCallUser(ref, callType = 'video') {
      const type = callType === 'audio' ? 'audio' : 'video'
      return callRpc('vet_call_user', ref, { p_call_type: type }, (r) => local.vetCallUser(r, type))
    },

    /** my_care_patients → { ok, code, rows }: everybody the vet looks after now */
    async myCarePatients() {
      const res = useLocal ? runLocal(() => local.myCarePatients()) : await rpc('my_care_patients', {})
      return { ok: res.ok && Array.isArray(res.data), code: res.code, rows: normalizeCarePatients(res.data) }
    },

    /** vet_followup_call: a free call in the days of care. Go on with the bookingRef of the answer. */
    vetFollowupCall(ref, callType = 'video') {
      const type = callType === 'audio' ? 'audio' : 'video'
      return callRpc('vet_followup_call', ref, { p_call_type: type }, (r) => local.vetFollowupCall(r, type))
    },

    /** user_answer_call */
    answer(ref) {
      return callRpc('user_answer_call', ref, {}, (r) => local.userAnswerCall(r))
    },

    /** user_decline_call */
    decline(ref) {
      return callRpc('user_decline_call', ref, {}, (r) => local.userDeclineCall(r))
    },

    /** end_consult_call */
    end(ref) {
      return callRpc('end_consult_call', ref, {}, (r) => local.endConsultCall(r, { asVet: asVet() }))
    },

    /** vet_list_my_consults → { ok, code, rows } */
    async vetListMyConsults({ from = null, days = 14 } = {}) {
      const res = useLocal
        ? runLocal(() => local.vetListMyConsults({ from, days }))
        : await rpc('vet_list_my_consults', { p_from: from, p_days: days })
      return { ok: res.ok && Array.isArray(res.data), code: res.code, rows: normalizeVetConsults(res.data) }
    },

    /** list_my_consult_reminders → { ok, code, rows } */
    async listReminders() {
      const res = useLocal
        ? runLocal(() => local.listMyConsultReminders({ asVet: asVet(), asIntern: asIntern() }))
        : await rpc('list_my_consult_reminders', {})
      return { ok: res.ok && Array.isArray(res.data), code: res.code, rows: normalizeReminderRows(res.data) }
    },

    /** mark_consult_reminder_fired → { ok, first } */
    async markReminderFired(ref, minutes) {
      const clean = normalizeBookingRef(ref)
      if (!clean) return { ok: false, first: false }
      const res = useLocal
        ? runLocal(() => local.markConsultReminderFired(clean, Number(minutes), { asVet: asVet() }))
        : await rpc('mark_consult_reminder_fired', { p_ref: clean, p_minutes: Number(minutes) })
      return { ok: res.ok, first: res.ok && res.data === true }
    },

    /** read_consult_messages → { ok, code, role, open, messages }; marks the other side's as read. */
    async readMessages(ref) {
      const clean = normalizeBookingRef(ref)
      if (!clean) return { ok: false, code: 'not_found', messages: [] }
      const res = useLocal ? runLocal(() => local.readMessages(clean, { asVet: asVet() })) : await rpc('read_consult_messages', { p_ref: clean })
      const ok = res.ok && res.data?.ok === true
      return { ok, code: ok ? 'ok' : res.code || text(res.data?.code) || 'network', role: res.data?.role === 'vet' ? 'vet' : 'user', open: res.data?.open === true, messages: normalizeMessages(res.data?.messages) }
    },

    /** send_consult_message → { ok, code } */
    sendMessage(ref, body) {
      const clean = normalizeBookingRef(ref)
      if (!clean) return Promise.resolve({ ok: false, code: 'not_found' })
      return caseRpc('send_consult_message', { p_ref: clean, p_body: body }, () => local.sendMessage(clean, body, { asVet: asVet() })).then((r) => (r.ok ? { ok: true, code: 'ok' } : r))
    },

    /** my_unread_consult_messages → { ok, rows } */
    async unreadMessages() {
      const res = useLocal ? runLocal(() => local.unreadMessages({ asVet: asVet() })) : await rpc('my_unread_consult_messages', {})
      return { ok: res.ok && Array.isArray(res.data), rows: normalizeUnread(res.data) }
    },

    /** vet_list_my_interns → { ok, code, rows } */
    async vetListMyInterns() {
      const res = useLocal ? runLocal(() => local.vetListMyInterns()) : await rpc('vet_list_my_interns', {})
      return { ok: res.ok && Array.isArray(res.data), code: res.code, rows: normalizeInterns(res.data) }
    },

    /** vet_assign_intern: gives the booking to an intern; internId '' takes it back. → { ok, code } */
    vetAssignIntern(ref, internId = '', canJoin = false) {
      const clean = normalizeBookingRef(ref)
      if (!clean) return Promise.resolve({ ok: false, code: 'not_found' })
      return caseRpc(
        'vet_assign_intern',
        { p_ref: clean, p_intern: internId || null, p_can_join: Boolean(internId && canJoin) },
        () => local.vetAssignIntern(clean, internId, canJoin),
      )
    },

    /** vet_list_case_assignments → { ok, code, byRef: Map } */
    async vetListCaseAssignments() {
      const res = useLocal ? runLocal(() => local.vetListCaseAssignments()) : await rpc('vet_list_case_assignments', {})
      return { ok: res.ok && Array.isArray(res.data), code: res.code, byRef: normalizeCaseAssignments(res.data) }
    },

    /** vet_return_intern_rx (the Dev Guest's drafts live in this browser: lib/supervisedRxStore.js) */
    vetReturnInternRx(rxCode, note) {
      return caseRpc('vet_return_intern_rx', { p_rx_code: rxCode, p_note: note }, () => ({ ok: true, code: 'returned' }))
    },

    /** intern_list_my_cases → { ok, code, rows } */
    async internListMyCases() {
      const res = useLocal ? runLocal(() => local.internListMyCases()) : await rpc('intern_list_my_cases', {})
      return { ok: res.ok && Array.isArray(res.data), code: res.code, rows: normalizeInternCases(res.data) }
    },

    /** intern_save_case_notes → { ok, code } */
    internSaveCaseNotes(ref, notes) {
      const clean = normalizeBookingRef(ref)
      if (!clean) return Promise.resolve({ ok: false, code: 'not_found' })
      return caseRpc('intern_save_case_notes', { p_ref: clean, p_notes: notes }, () => local.internSaveCaseNotes(clean, notes))
    },

    /** intern_join_call → { ok, code, view } */
    internJoinCall(ref) {
      return callRpc('intern_join_call', ref, {}, (r) => local.internJoinCall(r))
    },

    /**
     * The prescription for a booking was sent. Server: the prescriptions trigger does the work (the
     * caller only refetches). Dev Guest: the local store does what the trigger does.
     */
    rxSent(ref) {
      const clean = normalizeBookingRef(ref)
      if (!clean || !useLocal || !local) return { ok: false, counted: false }
      try {
        return local.markRxSent(clean)
      } catch {
        return { ok: false, counted: false }
      }
    },

    /**
     * Calls onChange(bookingRef | '') when a call signal of mine changes. Server: realtime
     * postgres_changes on consult_call_signals (RLS: only the booker and the booked doctor), filtered
     * by my user id as the booker and as the doctor. Dev Guest: the local change event, another
     * tab's BroadcastChannel message and storage event. Returns an unsubscribe function.
     */
    subscribe(onChange) {
      const fire = (ref = '') => {
        try {
          onChange(ref)
        } catch {
          // a listener error never breaks the subscription
        }
      }
      if (useLocal) {
        if (typeof window === 'undefined') return () => {}
        const onLocal = () => fire('')
        const onStorage = (event) => {
          if (!event || event.key === LOCAL_VET_SLOTS_KEY) fire('')
        }
        let channel = null
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            channel = new BroadcastChannel(LOCAL_VET_SLOTS_CHANNEL)
            channel.onmessage = () => fire('')
          }
        } catch {
          channel = null
        }
        window.addEventListener(LOCAL_VET_SLOTS_EVENT, onLocal)
        window.addEventListener('storage', onStorage)
        return () => {
          window.removeEventListener(LOCAL_VET_SLOTS_EVENT, onLocal)
          window.removeEventListener('storage', onStorage)
          try {
            channel?.close()
          } catch {
            // already closed
          }
        }
      }
      if (typeof client?.channel !== 'function' || !userId) return () => {}
      let channel = null
      try {
        const handler = (payload) => fire(String(payload?.new?.booking_ref || payload?.old?.booking_ref || ''))
        channel = client
          .channel(`consult-call-signals-${Math.random().toString(36).slice(2, 10)}`)
          .on('postgres_changes', { event: '*', schema: 'public', table: CONSULT_CALL_SIGNALS_TABLE, filter: `user_id=eq.${userId}` }, handler)
          .on('postgres_changes', { event: '*', schema: 'public', table: CONSULT_CALL_SIGNALS_TABLE, filter: `vet_profile_id=eq.${userId}` }, handler)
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

    /** New messages of mine; its own channel, so that calls never depend on it (RLS: the two parties). */
    subscribeMessages(onChange) {
      if (useLocal) return this.subscribe(onChange)
      if (typeof client?.channel !== 'function' || !userId) return () => {}
      try {
        const channel = client
          .channel(`consult-messages-${Math.random().toString(36).slice(2, 10)}`)
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: CONSULT_MESSAGES_TABLE }, (payload) => onChange(text(payload?.new?.booking_ref)))
          .subscribe()
        return () => { client.removeChannel?.(channel) }
      } catch {
        return () => {}
      }
    },
  }
}
