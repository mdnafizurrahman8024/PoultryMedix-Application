/** Supabase calls for medicine-use research: totals only, never rows of other users. */
import { supabase } from './supabase.js'

/** Totals from rx_use_summary, or null when they cannot be read (offline, or not on this server yet). */
export async function fetchMedicineUse({ days = 90, district = '', source = 'all' } = {}) {
  try {
    const { data, error } = await supabase.rpc('rx_use_summary', { p_days: days, p_district: district || null, p_source: source })
    if (error) throw error
    return data && typeof data === 'object' ? data : {}
  } catch (error) {
    console.warn('[medicine-use] Totals unavailable.', error?.message || error)
    return null
  }
}

/** Public totals of the whole app for one month ('YYYY-MM') or all time; null when they cannot be read. */
export async function fetchAppNumbers(month = '') {
  try {
    const { data, error } = await supabase.rpc('public_results', { p_month: month || null, p_source: 'all' })
    if (error) throw error
    return data?.ok === true ? data : null
  } catch (error) {
    console.warn('[app-numbers] Totals unavailable.', error?.message || error)
    return null
  }
}

/** The signed-in user's own choice; false when it was not saved. */
export async function saveResearchConsent(on) {
  try {
    const { data, error } = await supabase.rpc('set_research_consent', { p_on: on === true })
    if (error) throw error
    return data === true
  } catch (error) {
    console.warn('[medicine-use] Research choice was not saved.', error?.message || error)
    return false
  }
}
