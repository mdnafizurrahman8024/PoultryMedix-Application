/**
 * Phase 7 Supabase calls. All three are security-definer functions: the browser never reads other
 * users' diagnosis rows, only k-anonymous aggregates (see 202612180002 migration).
 */
import { supabase } from './supabase.js'
import { ESCALATION_CHANNELS, RESEARCH_COLUMNS, researchCsvFilename, toCsv } from './outbreakReport.js'

/** Community outbreak rows for the last `days` (works signed out; empty list when offline). */
export async function fetchCommunityOutbreaks(days = 30) {
  try {
    const { data, error } = await supabase.rpc('dx_outbreak_summary', { p_days: days })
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
    const { data, error } = await supabase.rpc('mark_dx_escalated', { p_log_id: logId, p_channel: channel })
    if (error) throw error
    return data === true
  } catch (error) {
    console.warn('[outbreak] Escalation not recorded.', error?.message || error)
    return false
  }
}

/** Downloads the anonymized research CSV. Throws with the server's message (e.g. wrong role). */
export async function downloadResearchCsv(days = 90) {
  const { data, error } = await supabase.rpc('dx_research_export', { p_days: days })
  if (error) throw new Error(error.message || 'Export failed')
  const rows = Array.isArray(data) ? data : []
  // BOM so Excel opens Bangla district names correctly.
  const blob = new Blob(['﻿', toCsv(rows, RESEARCH_COLUMNS)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = researchCsvFilename(new Date(), days)
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return rows.length
}
