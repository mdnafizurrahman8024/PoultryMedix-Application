/**
 * Phase 7 Supabase calls (security-definer functions): the browser never reads other users'
 * diagnosis rows, only k-anonymous aggregates. Research exports go through data access requests
 * (dataAccessApi.js) and are delivered by the team, never downloaded directly.
 */
import { supabase } from './supabase.js'
import { ESCALATION_CHANNELS } from './outbreakReport.js'
import { isLocalTestBypassActive } from './devAccess.js'
import { postLocalTest } from './localTestApi.js'

/** Community outbreak rows for the last `days` (works signed out; empty list when offline). */
export async function fetchCommunityOutbreaks(days = 30, source = 'all') {
  try {
    const { data, error } = await supabase.rpc('dx_outbreak_summary', { p_days: days, p_source: source })
    if (error) throw error
    return Array.isArray(data) ? data : []
  } catch (error) {
    console.warn('[outbreak] Community layer unavailable.', error?.message || error)
    return []
  }
}

/** Records that the owner reported their analysis (first channel wins). Never throws. */
export async function markDiagnosisEscalated(logId, channel) {
  if (!logId || !ESCALATION_CHANNELS.includes(channel)) return false
  try {
    // TEMPORARY LOCAL-TEST BYPASS: a local Dev Guest's test log is marked through the gateway.
    if (isLocalTestBypassActive() && !(await supabase.auth.getSession()).data?.session) {
      return (await postLocalTest('dx-escalate', { logId, channel })).recorded === true
    }
    const { data, error } = await supabase.rpc('mark_dx_escalated', { p_log_id: logId, p_channel: channel })
    if (error) throw error
    return data === true
  } catch (error) {
    console.warn('[outbreak] Escalation not recorded.', error?.message || error)
    return false
  }
}
