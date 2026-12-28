import i18next from 'i18next'
import { aiErrorKey, fetchWhenAwake } from './aiServer.js'
import { supabase } from './supabase.js'
import { isLocalDevGuestAllowed, requestSignIn } from './devAccess.js'

/**
 * PoultryMedix AI client.
 *
 * Every AI call goes to the PoultryMedix Express AI gateway (/api/*) with the user's Supabase access
 * token. The gateway alone holds the Gemini key, resolves the user's access role from their profile,
 * applies the daily quota, and grounds answers in the Supabase reference corpus / PubMed.
 * There is deliberately no client-side model, proxy, or canned "AI" reply: if the gateway cannot
 * answer, the UI says so instead of showing unverified text.
 */

export const POLITE_EXHAUSTION_MESSAGE =
  'At this time, the AI consultation service is temporarily unavailable. Please try again shortly.'

export function getPoliteExhaustionMessage(language = 'en') {
  return language === 'bn'
    ? 'এই মুহূর্তে এআই পরামর্শ সেবা সাময়িকভাবে পাওয়া যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
    : POLITE_EXHAUSTION_MESSAGE
}

export const REPORT_AI_FALLBACK_NOTE =
  'The detailed AI explanation is unavailable right now. Review the screening scores above and consult a registered veterinarian.'

export function getReportAiFallbackNote(language = 'en') {
  return language === 'bn'
    ? 'বিস্তারিত এআই ব্যাখ্যা এই মুহূর্তে পাওয়া যাচ্ছে না। উপরের স্ক্রীনিং ফলাফল দেখুন এবং নিবন্ধিত ভেটেরিনারি চিকিৎসকের পরামর্শ নিন।'
    : REPORT_AI_FALLBACK_NOTE
}

export class AiGatewayError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * Maps the app role (FARMER / VET_STUDENT / INTERN_VET / REGISTERED_VET) to the gateway's AI access
 * level. The gateway only honours it for the dev admin account or a local Dev Guest; everyone else
 * gets the level stored in their own profile.
 */
export function toAiAccessRole(appRole = 'FARMER') {
  const role = String(appRole || '').toUpperCase()
  if (role === 'REGISTERED_VET' || role === 'INTERN_VET') return 'registered_vet'
  if (role === 'VET_STUDENT') return 'vet_student'
  return 'farmer'
}

/** Returns a fresh Supabase access token, refreshing the session once if needed. */
export async function getAiAccessToken() {
  try {
    const current = await supabase.auth.getSession()
    let session = current.data.session
    if (!session?.access_token) {
      const refreshed = await supabase.auth.refreshSession()
      session = refreshed.data.session
    }
    return session?.access_token || ''
  } catch {
    return ''
  }
}

// A gateway on this PC does not sleep: when it is not running, waiting for it does not help.
const WAKE_OPTIONS = import.meta.env?.DEV ? { limitMs: 4000, pauseMs: 1000 } : {}

/** The error the user sees, in the app language. */
function gatewayError({ status = 0, code = '', message = '' }) {
  const key = aiErrorKey({ status, code, message })
  return new AiGatewayError((key && i18next.t(key)) || message || code, { status, code })
}

/**
 * POSTs JSON to the AI gateway with the bearer token and normalises errors. A sleeping server is woken
 * and asked once more.
 */
export async function postToAiGateway(path, body, { accessToken } = {}) {
  const token = accessToken || await getAiAccessToken()
  const headers = { 'content-type': 'application/json' }
  if (token) {
    headers.authorization = `Bearer ${token}`
  } else if (isLocalDevGuestAllowed()) {
    headers['x-pm-dev-guest'] = '1' // local dev server only; stripped from production builds
  } else {
    requestSignIn('ai')
    throw gatewayError({ status: 401, code: 'auth_required' })
  }
  let response
  try {
    response = await fetchWhenAwake(path, { method: 'POST', headers, body: JSON.stringify(body) }, WAKE_OPTIONS)
  } catch (error) {
    console.warn('[ai-client] The AI server could not be reached.', error)
    throw gatewayError({ code: 'network' })
  }
  let result = {}
  try {
    result = JSON.parse(response.body) || {}
  } catch {
    // not an answer of our server
  }
  if (!response.ok) {
    if (response.status === 401) requestSignIn('ai')
    throw gatewayError({ status: response.status, code: result.code || '', message: result.error || '' })
  }
  return result
}

/**
 * Sends the latest chat question (plus recent history) to /api/chat.
 */
export async function sendChatMessage({
  messages = [],
  language = 'en',
  contextPrompt = '',
  accessToken = '',
}) {
  const latestMessage = String(messages[messages.length - 1]?.content || '').trim()
  const result = await postToAiGateway('/api/chat', {
    text: latestMessage.slice(0, 12_000) || 'Poultry health question',
    history: String(contextPrompt || '').slice(-6000),
    appLanguage: language,
  }, { accessToken })
  return {
    answer: result.answer,
    sources: Array.isArray(result.sources) ? result.sources : [],
  }
}

/**
 * Asks the gateway for a grounded, farmer-safe explanation of an on-device screening result.
 * Returns the fallback note (never invented text) when the gateway is unavailable.
 */
export async function generateDiagnosticExplanation({
  topDisease,
  confidence,
  predictions = [],
  symptoms = '',
  language = 'en',
  accessToken = '',
  userRole = 'farmer',
}) {
  const predictionsList = predictions.length > 0
    ? predictions.map((p) => `${p.disease}: ${p.percentage || `${Math.round((p.confidence || 0) * 100)}%`}`).join(', ')
    : `${topDisease} (${confidence})`
  const text = [
    `Screening summary: primary signal ${topDisease} (${confidence}). All signals: ${predictionsList}.`,
    `Farmer observations: ${symptoms || 'No typed symptoms; screening from flock photo or audio only.'}`,
    'Explain the possible conditions, immediate non-drug supportive care, farm biosecurity steps, and when to contact a registered veterinarian.',
  ].join('\n')
  try {
    const result = await postToAiGateway('/api/diagnose', { text, appLanguage: language, userRole }, { accessToken })
    return {
      explanation: result.answer || getReportAiFallbackNote(language),
      sources: Array.isArray(result.sources) ? result.sources : [],
      isFallback: !result.answer,
    }
  } catch (error) {
    console.warn('[ai-client] Diagnostic explanation unavailable:', error?.message)
    return { explanation: getReportAiFallbackNote(language), sources: [], isFallback: true }
  }
}
