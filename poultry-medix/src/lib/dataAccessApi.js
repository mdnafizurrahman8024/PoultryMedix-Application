/**
 * Data access requests through the signed-in user's Supabase session (RLS: own rows only).
 * Role, status and team fields are set by the database; the client sends only the form values.
 */
import { supabase } from './supabase.js'
import { validateDataRequest } from './dataAccess.js'

const COLUMNS = 'id, requester_role, organization, purpose, purpose_details, period_days, districts, status, team_note, created_at, reviewed_at, fulfilled_at'

export async function hasSignedInSession() {
  try {
    const { data } = await supabase.auth.getSession()
    return Boolean(data?.session?.access_token)
  } catch {
    return false
  }
}

export async function listMyDataRequests() {
  const { data, error } = await supabase.from('data_access_requests').select(COLUMNS).order('created_at', { ascending: false }).limit(20)
  if (error) throw new Error(error.message)
  return data || []
}

/** Validates again before sending; throws { fieldErrors } or the database message. */
export async function submitDataRequest(form) {
  const { errors, value } = validateDataRequest(form)
  if (Object.keys(errors).length) {
    const error = new Error('invalid')
    error.fieldErrors = errors
    throw error
  }
  const { data, error } = await supabase.from('data_access_requests').insert(value).select(COLUMNS).single()
  if (error) throw new Error(error.message)
  return data
}

export async function withdrawDataRequest(id) {
  const { data, error } = await supabase.rpc('withdraw_data_access_request', { p_request_id: id })
  if (error) throw new Error(error.message)
  return data === true
}
