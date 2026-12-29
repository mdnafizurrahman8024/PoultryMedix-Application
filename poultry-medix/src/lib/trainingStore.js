/**
 * Trainings: the calls to the server, the Dev Guest's copy of them, and the list the whole app shares
 * (board, notifications). The last list is kept on this device, so it also shows without internet.
 * Android twin: lib/features/training/training_store.dart.
 */
import { registrationState } from './trainingEvents.js'

async function rpc(client, name, args) {
  try {
    const { data, error } = await client.rpc(name, args)
    if (!error) return { ok: true, data }
    // The migration is not on this server yet.
    if (['PGRST202', '42883', '404'].includes(String(error.code))) return { ok: false, code: 'not_ready' }
    console.warn(`[trainings] ${name} failed.`, error.message)
    return { ok: false, code: 'failed' }
  } catch {
    return { ok: false, code: 'network' }
  }
}

const answer = (result) => (result.ok ? (result.data || { ok: false, code: 'failed' }) : result)

export function serverTrainings(client, { signedIn = true } = {}) {
  return {
    async list() {
      const res = await rpc(client, 'list_training_events')
      return res.ok ? { ok: true, rows: res.data || [] } : res
    },
    async canPost() {
      if (!signedIn) return false
      const res = await rpc(client, 'can_post_training')
      return res.ok && res.data === true
    },
    save: async (id, event) => answer(await rpc(client, 'save_training_event', { p_id: id || null, p_event: event })),
    setStatus: async (id, status) => answer(await rpc(client, 'set_training_status', { p_id: id, p_status: status })),
    register: async (id, v) => answer(await rpc(client, 'register_training', { p_event: id, p_name: v.name, p_phone: v.phone, p_district: v.district, p_upazila: v.upazila })),
    cancel: async (id) => answer(await rpc(client, 'cancel_training_registration', { p_event: id })),
    async attendees(id) {
      const res = await rpc(client, 'training_attendees', { p_event: id })
      return res.ok ? { ok: true, rows: res.data || [] } : res
    },
  }
}

// ---- TEMPORARY LOCAL-TEST BYPASS (docs/LOCAL_TEST_BYPASS.md): the same calls for Dev Guest, kept in
// this browser. Nothing is sent to the server. The registered-vet role posts, all four roles register.
const DEV_KEY = 'poultry-medix-dev-trainings'

function readStored(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage full or blocked: it just does not survive a reload
  }
}

/** `server`: the real, published events are listed too (read only), so the Dev Guest sees what everyone sees. */
export function devTrainings(role, server = null) {
  const read = () => readStored(DEV_KEY) || { events: [], registrations: [] }
  const canPost = role === 'reg_vet'
  const code = () => `TRN-${Math.random().toString(16).slice(2, 10).toUpperCase().padEnd(8, '0')}`
  const seats = (state, id) => state.registrations.filter((r) => r.event_id === id && r.status === 'confirmed')
  const toRow = (state, event) => {
    const mine = state.registrations.find((r) => r.event_id === event.id && r.role === role)
    return {
      ...event,
      can_manage: canPost,
      join_url: canPost || mine?.status === 'confirmed' ? event.join_url : '',
      registered: seats(state, event.id).length,
      my_status: mine?.status || '',
      my_code: mine && mine.status !== 'cancelled' ? mine.code : '',
    }
  }
  return {
    testMode: true,
    async list() {
      const state = read()
      const real = server ? (await server.list()).rows || [] : []
      return { ok: true, rows: [...real, ...state.events.map((e) => toRow(state, e)).filter((e) => e.status === 'published' || e.can_manage || e.my_code)] }
    },
    canPost: async () => canPost,
    async save(id, event) {
      if (!canPost) return { ok: false, code: 'not_allowed' }
      const state = read()
      const old = state.events.find((e) => e.id === id)
      const saved = old ? Object.assign(old, event) : { ...event, id: `dev-${Date.now()}`, status: 'published', created_at: new Date().toISOString() }
      if (!old) state.events.push(saved)
      writeStored(DEV_KEY, state)
      return { ok: true, id: saved.id }
    },
    async setStatus(id, status) {
      const state = read()
      const event = state.events.find((e) => e.id === id)
      if (!canPost || !event) return { ok: false, code: 'not_allowed' }
      event.status = status
      writeStored(DEV_KEY, state)
      return { ok: true }
    },
    async register(id, values) {
      const state = read()
      const event = state.events.find((e) => e.id === id)
      if (!event) return { ok: false, code: 'not_found' }
      const now = registrationState(toRow(state, event), role)
      if (now === 'closed' || now === 'not_for_you') return { ok: false, code: now === 'closed' ? 'closed' : 'audience' }
      const mine = state.registrations.find((r) => r.event_id === id && r.role === role)
      if (now === 'confirmed') return { ok: true, status: now, code: mine.code }
      const row = { ...values, event_id: id, role, status: 'confirmed', code: mine?.code || code(), registered_at: new Date().toISOString() }
      state.registrations = [...state.registrations.filter((r) => r !== mine), row]
      writeStored(DEV_KEY, state)
      return { ok: true, status: row.status, code: row.code }
    },
    async cancel(id) {
      const state = read()
      const mine = state.registrations.find((r) => r.event_id === id && r.role === role && r.status !== 'cancelled')
      if (!mine) return { ok: false, code: 'not_found' }
      mine.status = 'cancelled'
      writeStored(DEV_KEY, state)
      return { ok: true, status: 'cancelled' }
    },
    async attendees(id) {
      return { ok: true, rows: canPost ? read().registrations.filter((r) => r.event_id === id && r.status !== 'cancelled') : [] }
    },
  }
}

// ---- the shared list
const CACHE_KEY = 'poultry-medix-trainings'
const listeners = new Set()
let state = { scope: '', rows: [], status: 'idle', code: '', canPost: false }

function publish(next) {
  state = next
  for (const listener of listeners) listener()
}

export const getTrainingState = () => state

export function subscribeTrainings(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Reads the list again. `scope`: whose list it is (user and role), so one person's never shows to another. */
export async function refreshTrainings(api, scope) {
  if (state.scope !== scope) {
    const kept = readStored(CACHE_KEY)
    publish({ scope, rows: kept?.scope === scope && Array.isArray(kept.rows) ? kept.rows : [], status: 'loading', code: '', canPost: false })
  }
  const [list, canPost] = await Promise.all([api.list(), api.canPost()])
  if (state.scope !== scope) return
  if (list.ok) {
    if (!api.testMode) writeStored(CACHE_KEY, { scope, rows: list.rows })
    publish({ scope, rows: list.rows, status: 'ready', code: '', canPost })
  } else {
    publish({ ...state, status: 'error', code: list.code, canPost })
  }
}
