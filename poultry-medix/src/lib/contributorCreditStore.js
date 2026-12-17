/**
 * PoultryMedix contributor credit + Leaderboard: Supabase calls and the on-device copy.
 *
 * - Public credit profile: table contributor_public_profiles (owner-only RLS). Signed-in users save
 *   to Supabase (a copy is kept on this device). Dev Guest saves on this device only.
 * - handbook_credits(p_chapter_key) and leaderboard(p_period, p_role, p_limit) RPCs.
 * Until supabase/migrations/202612230001_contributor_credit_and_leaderboard.sql is applied, the
 * table / functions are missing: every call then returns { notReady: true } instead of throwing.
 * Dev Guest never calls Supabase for these features.
 */
import {
  LEADERBOARD_LIMIT,
  buildPublicCredit,
  creditProfileToRow,
  isCreditProfileCleared,
  isCreditServerNotReady,
  leaderboardPeriod,
  leaderboardRole,
  localCreditItems,
  normalizeCreditItem,
  normalizeCreditProfile,
} from './contributorCredit.js'

export const PUBLIC_CREDIT_STORAGE_KEY = 'poultrymedix_public_credit_v1'
export const PUBLIC_CREDIT_UPDATED_EVENT = 'poultrymedix:public-credit-updated'
/** Any screen can ask the app shell to open the Public credit form. */
export const OPEN_PUBLIC_CREDIT_EVENT = 'poultrymedix:open-public-credit'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CREDIT_COLUMNS = 'user_id, display_name, district, upazila, education, institution, profession, organization, about, show_role, credit_enabled, show_on_leaderboard'

const memoryStore = new Map()
const memoryStorage = {
  getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
  setItem: (key, value) => memoryStore.set(key, String(value)),
}

function defaultStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch {
    // Private mode / blocked storage: fall through to memory.
  }
  return memoryStorage
}

export function isSignedInCreditUser({ userId = '', isDevGuest = false } = {}) {
  return !isDevGuest && UUID_RE.test(String(userId || '').trim())
}

/** Device key of a person's credit profile (Dev Guest shares one test slot). */
export function localCreditKey({ userId = '', isDevGuest = false } = {}) {
  if (isDevGuest) return 'dev-guest'
  return String(userId || '').trim() || 'guest'
}

function readMap(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(PUBLIC_CREDIT_STORAGE_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function readLocalCreditProfile(identity = {}, storage = defaultStorage()) {
  const stored = readMap(storage)[localCreditKey(identity)]
  return stored ? normalizeCreditProfile(stored) : null
}

export function writeLocalCreditProfile(identity = {}, profile = null, storage = defaultStorage()) {
  const map = readMap(storage)
  const key = localCreditKey(identity)
  if (!profile || isCreditProfileCleared(profile)) delete map[key]
  else map[key] = normalizeCreditProfile(profile)
  try {
    storage.setItem(PUBLIC_CREDIT_STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Quota / blocked storage: the server copy (signed in) is still saved.
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(PUBLIC_CREDIT_UPDATED_EVENT, { detail: { key } }))
  }
}

export function requestOpenPublicCredit() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(OPEN_PUBLIC_CREDIT_EVENT))
}

/**
 * The person's own credit profile. Returns { profile, source: 'remote' | 'local' | 'empty',
 * notReady, error }. Signed in: Supabase row (falls back to the device copy when the server isn't
 * ready or offline).
 */
export async function loadMyCreditProfile(supabaseClient, identity = {}, storage = defaultStorage()) {
  const local = readLocalCreditProfile(identity, storage)
  const fallback = (extra = {}) => ({ profile: local || normalizeCreditProfile({}), source: local ? 'local' : 'empty', notReady: false, error: '', ...extra })
  if (!supabaseClient || !isSignedInCreditUser(identity)) return fallback()
  try {
    const { data, error } = await supabaseClient
      .from('contributor_public_profiles')
      .select(CREDIT_COLUMNS)
      .eq('user_id', String(identity.userId).trim())
      .maybeSingle()
    if (error) return fallback(isCreditServerNotReady(error) ? { notReady: true } : { error: String(error.message || 'load_failed') })
    if (!data) return fallback()
    const profile = normalizeCreditProfile(data)
    writeLocalCreditProfile(identity, profile, storage)
    return { profile, source: 'remote', notReady: false, error: '' }
  } catch (error) {
    return fallback({ error: String(error?.message || 'load_failed') })
  }
}

/**
 * Save (upsert by user_id) or, when everything is cleared, delete the row.
 * Returns { ok, local, cleared, notReady, code } — code 'signin' | 'not_ready' | 'save' on failure.
 * Dev Guest: device only (local: true). A server that isn't ready keeps the device copy.
 */
export async function saveMyCreditProfile(supabaseClient, identity = {}, form = {}, storage = defaultStorage()) {
  const profile = normalizeCreditProfile(form)
  const cleared = isCreditProfileCleared(profile)
  if (identity.isDevGuest) {
    writeLocalCreditProfile(identity, cleared ? null : profile, storage)
    return { ok: true, local: true, cleared, notReady: false }
  }
  if (!supabaseClient || !isSignedInCreditUser(identity)) return { ok: false, code: 'signin', cleared, notReady: false }

  const userId = String(identity.userId).trim()
  try {
    const table = supabaseClient.from('contributor_public_profiles')
    const { error } = cleared
      ? await table.delete().eq('user_id', userId)
      : await table.upsert(creditProfileToRow(profile, userId), { onConflict: 'user_id' })
    if (error) {
      if (isCreditServerNotReady(error)) {
        writeLocalCreditProfile(identity, cleared ? null : profile, storage)
        return { ok: false, code: 'not_ready', cleared, notReady: true }
      }
      return { ok: false, code: 'save', cleared, notReady: false, error: String(error.message || '') }
    }
    writeLocalCreditProfile(identity, cleared ? null : profile, storage)
    return { ok: true, local: false, cleared, notReady: false }
  } catch (error) {
    return { ok: false, code: 'save', cleared, notReady: false, error: String(error?.message || '') }
  }
}

/**
 * Accepted Handbook edits of one chapter with their public credit.
 * Dev Guest: the accepted local items (Handbook → My Contributions → "Mark accepted (Dev test)")
 * credited with the locally saved credit profile. Returns { items, notReady, error }.
 */
export async function fetchHandbookCredits(supabaseClient, chapterKey = '', {
  isDevGuest = false,
  userId = '',
  role = '',
  localRecords = [],
  storage = defaultStorage(),
} = {}) {
  if (isDevGuest) {
    const credit = buildPublicCredit(readLocalCreditProfile({ userId, isDevGuest }, storage) || {}, role)
    return { items: localCreditItems(localRecords, chapterKey, credit), notReady: false, error: '' }
  }
  if (!supabaseClient || typeof supabaseClient.rpc !== 'function') return { items: [], notReady: false, error: '' }
  try {
    const { data, error } = await supabaseClient.rpc('handbook_credits', { p_chapter_key: String(chapterKey || '') })
    if (error) return { items: [], notReady: isCreditServerNotReady(error), error: String(error.message || '') }
    return { items: (Array.isArray(data) ? data : []).map(normalizeCreditItem), notReady: false, error: '' }
  } catch (error) {
    return { items: [], notReady: false, error: String(error?.message || '') }
  }
}

/** leaderboard RPC. Returns { rows, notReady, error }. Signed-in users only (the RPC needs auth). */
export async function fetchLeaderboard(supabaseClient, { period = 'all', role = '', limit = LEADERBOARD_LIMIT } = {}) {
  if (!supabaseClient || typeof supabaseClient.rpc !== 'function') return { rows: [], notReady: false, error: 'offline' }
  try {
    const cleanRole = leaderboardRole(role)
    const { data, error } = await supabaseClient.rpc('leaderboard', {
      p_period: leaderboardPeriod(period),
      p_role: cleanRole || null,
      p_limit: limit,
    })
    if (error) return { rows: [], notReady: isCreditServerNotReady(error), error: String(error.message || 'load_failed') }
    return { rows: Array.isArray(data) ? data : [], notReady: false, error: '' }
  } catch (error) {
    return { rows: [], notReady: false, error: String(error?.message || 'load_failed') }
  }
}
