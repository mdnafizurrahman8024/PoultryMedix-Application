import dotenv from 'dotenv'
import express from 'express'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import process from 'node:process'
import { registerPaymentRoutes } from './paymentGateway.js'
import { bannedInBangladesh, findOnlineWithdrawalReferences, ONLINE_REFERENCE_BADGE } from './withdrawalFallback.js'

const serverDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(serverDirectory, '..')
dotenv.config({ path: path.join(projectRoot, '.env') })
dotenv.config({ path: path.join(serverDirectory, '.env') })

/*
 * PoultryMedix AI Gateway
 * - The only process that holds GEMINI_API_KEY. The key is sent to Google in the x-goog-api-key
 *   header, never in a URL, and must never use a VITE_ prefix or a Flutter --dart-define.
 * - Every AI route requires a valid Supabase session (Authorization: Bearer <access token>).
 * - The AI access role comes from the caller's profiles row, not from the request body.
 * - Each user gets DAILY_AI_QUOTA requests per Bangladesh day (public.consume_ai_quota) plus a
 *   short burst limit, purely to stop bots and scripted abuse.
 */
const app = express()
const port = Number(process.env.PORT || 8787)
const isDevelopment = process.env.NODE_ENV === 'development'
const geminiKey = process.env.GEMINI_API_KEY
const geminiModel = process.env.GEMINI_MODEL || 'gemini-3.8-flash'
const geminiEmbeddingModel = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001'
const geminiBaseUrl = 'https://generativelanguage.googleapis.com/v1beta'
const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
// The only account allowed to impersonate another AI access role, and only on a development server.
const DEV_ADMIN_EMAIL = 'mdnafizurrahman8024@gmail.com'
const DAILY_AI_QUOTA = 60
const BURST_LIMIT_PER_MINUTE = 10
const maxFileBytes = 8 * 1024 * 1024
const maxRequestBytes = 15 * 1024 * 1024
const allowedMimeTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'audio/aac', 'audio/flac', 'audio/mp3', 'audio/m4a', 'audio/mp4', 'audio/mpeg',
  'audio/mpga', 'audio/ogg', 'audio/opus', 'audio/wav', 'audio/webm',
  'application/pdf',
])
const supportedUserRoles = new Set(['farmer', 'vet_student', 'registered_vet'])
const dbRoleToAiRole = { farmer: 'farmer', vet_student: 'vet_student', intern_vet: 'registered_vet', reg_vet: 'registered_vet' }
const burstByUser = new Map()
const fallbackDailyQuota = new Map()
let quotaFallbackWarned = false

const veterinarySystemPrompt = [
  'You are a highly advanced Veterinary Clinical AI. You must act as a natural conversational agent.',
  'You MUST understand and process full natural language sentences, not just strict keywords.',
  'You MUST fluently understand and reply in English, Bengali (বাংলা script), and Banglish (Bengali written in English letters, e.g., "amake farming niye bolo").',
  "Extract the user's true intent regardless of spelling or grammar.",
  'Always rely on the verified reference context supplied by the application. If it does not cover a claim, say so instead of guessing.',
  'Never invent drug names, doses, withdrawal periods, statistics, or citations.',
  'Be explicit about uncertainty, emergency warning signs, and when in-person veterinary assessment is needed. Never present an unverified image classification as a confirmed diagnosis.',
].join('\n')

app.disable('x-powered-by')
app.use(express.json({ limit: '22mb', strict: true }))
registerPaymentRoutes(app)

app.get('/api/health', (_request, response) => {
  response.json({
    configured: Boolean(geminiKey && supabaseUrl && supabaseAnonKey),
    model: geminiModel,
    authRequired: true,
  })
})

// ---------------------------------------------------------------------------------------------
// Authentication, role resolution and quota
// ---------------------------------------------------------------------------------------------

async function fetchSupabaseUser(token) {
  const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: supabaseAnonKey, authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (!userResponse.ok) return null
  const user = await userResponse.json()
  return user?.id ? user : null
}

async function resolveAiRole(user, token, requestedRole) {
  const isDevAdmin = isDevelopment && typeof user.email === 'string' && user.email.toLowerCase() === DEV_ADMIN_EMAIL
  if (isDevAdmin && supportedUserRoles.has(requestedRole)) return requestedRole
  try {
    const profileResponse = await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=role`, {
      headers: { apikey: supabaseAnonKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    })
    if (profileResponse.ok) {
      const rows = await profileResponse.json()
      const dbRole = Array.isArray(rows) ? rows[0]?.role : null
      if (dbRoleToAiRole[dbRole]) return dbRoleToAiRole[dbRole]
    }
  } catch (error) {
    console.warn('[ai-gateway] Profile role lookup failed; using the farmer access level.', error.message)
  }
  return 'farmer'
}

function consumeBurstAllowance(userId) {
  const now = Date.now()
  if (burstByUser.size > 5000) {
    for (const [id, times] of burstByUser) {
      if (!times.some((time) => now - time < 60_000)) burstByUser.delete(id)
    }
  }
  const recent = (burstByUser.get(userId) || []).filter((time) => now - time < 60_000)
  if (recent.length >= BURST_LIMIT_PER_MINUTE) return false
  recent.push(now)
  burstByUser.set(userId, recent)
  return true
}

function consumeFallbackDailyQuota(userId) {
  const day = new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10) // Asia/Dhaka (UTC+6)
  const key = `${userId}:${day}`
  const used = fallbackDailyQuota.get(key) || 0
  if (fallbackDailyQuota.size > 20_000) fallbackDailyQuota.clear()
  if (used >= DAILY_AI_QUOTA) return { allowed: false, used, limit: DAILY_AI_QUOTA }
  fallbackDailyQuota.set(key, used + 1)
  return { allowed: true, used: used + 1, limit: DAILY_AI_QUOTA }
}

async function consumeDailyQuota(userId, token, endpoint) {
  try {
    const rpcResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/consume_ai_quota`, {
      method: 'POST',
      headers: { apikey: supabaseAnonKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ p_endpoint: endpoint }),
      signal: AbortSignal.timeout(15_000),
    })
    if (rpcResponse.ok) {
      const result = await rpcResponse.json()
      if (typeof result?.allowed === 'boolean') return result
    } else if (!quotaFallbackWarned) {
      quotaFallbackWarned = true
      console.warn(`[ai-gateway] consume_ai_quota RPC unavailable (${rpcResponse.status}). Apply migration 202612130001_ai_requests_quota.sql; using the in-memory daily quota until then.`)
    }
  } catch (error) {
    if (!quotaFallbackWarned) {
      quotaFallbackWarned = true
      console.warn('[ai-gateway] consume_ai_quota RPC failed; using the in-memory daily quota.', error.message)
    }
  }
  return consumeFallbackDailyQuota(userId)
}

// Login-free local testing: only on a development server (`npm run dev` sets NODE_ENV=development),
// only for requests that arrive from this machine or a private LAN address (the TCP peer, never a
// forwarded header), and only when the client explicitly asks with x-pm-dev-guest: 1. A production
// `npm start` (NODE_ENV unset or production) never reaches this path.
function isLocalDevGuestRequest(request) {
  if (!isDevelopment || request.get('x-pm-dev-guest') !== '1') return false
  const ip = String(request.socket?.remoteAddress || '').replace(/^::ffff:/, '')
  return ip === '127.0.0.1' || ip === '::1'
    || /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
}

async function requireAiUser(request, response, next) {
  const token = request.get('authorization')?.trim().replace(/^Bearer\s+/i, '').trim()
  if (!supabaseUrl || !supabaseAnonKey) {
    return response.status(503).json({ error: 'The AI service is not configured on this server.' })
  }
  if (!token && isLocalDevGuestRequest(request)) {
    const guestId = `dev-guest:${String(request.socket?.remoteAddress || 'local')}`
    if (!consumeBurstAllowance(guestId)) {
      return response.status(429).json({ error: 'Please wait a minute before making another AI request.', code: 'burst_limited' })
    }
    const quota = consumeFallbackDailyQuota(guestId)
    if (!quota.allowed) {
      return response.status(429).json({ error: `Daily AI limit reached (${quota.limit} requests).`, code: 'daily_quota', limit: quota.limit })
    }
    request.userId = guestId
    request.authorizationHeader = undefined // Supabase calls use the anon key (public reference corpus only)
    request.aiRole = supportedUserRoles.has(request.body?.userRole) ? request.body.userRole : 'farmer'
    request.isDevGuest = true
    return next()
  }
  if (!token) return response.status(401).json({ error: 'Sign in to use the AI tools.', code: 'auth_required' })
  try {
    const user = await fetchSupabaseUser(token)
    if (!user) return response.status(401).json({ error: 'Your session is no longer valid. Sign in again.', code: 'auth_invalid' })
    if (!consumeBurstAllowance(user.id)) {
      return response.status(429).json({ error: 'Please wait a minute before making another AI request.', code: 'burst_limited' })
    }
    const quota = await consumeDailyQuota(user.id, token, request.path.replace(/^\/api\//, ''))
    if (!quota.allowed) {
      return response.status(429).json({ error: `Daily AI limit reached (${quota.limit} requests). It resets at midnight Bangladesh time.`, code: 'daily_quota', limit: quota.limit })
    }
    request.userId = user.id
    request.authorizationHeader = `Bearer ${token}`
    request.aiRole = await resolveAiRole(user, token, request.body?.userRole)
    response.setHeader('x-ai-quota-remaining', String(Math.max(0, quota.limit - quota.used)))
    return next()
  } catch {
    return response.status(503).json({ error: 'Authentication could not be checked. Please try again.' })
  }
}

// ---------------------------------------------------------------------------------------------
// Gemini helpers (key always in the x-goog-api-key header)
// ---------------------------------------------------------------------------------------------

class GeminiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function geminiGenerate(parts, generationConfig = {}, { timeoutMs = 90_000 } = {}) {
  let lastError
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const geminiResponse = await fetch(`${geminiBaseUrl}/models/${geminiModel}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0, ...generationConfig } }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      const result = await geminiResponse.json().catch(() => ({}))
      if (!geminiResponse.ok) {
        lastError = new GeminiError(result?.error?.message || `Gemini request failed (${geminiResponse.status}).`, geminiResponse.status)
        // High-demand 500/503 responses are usually transient; retry once after a short pause.
        if ((geminiResponse.status === 503 || geminiResponse.status === 500) && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500))
          continue
        }
        throw lastError
      }
      const text = result.candidates?.[0]?.content?.parts
        ?.filter((part) => typeof part.text === 'string' && !part.thought)
        .map((part) => part.text)
        .join('\n')
        .trim()
      if (!text) throw new GeminiError('Gemini returned an empty response.', 502)
      return text
    } catch (error) {
      lastError = error
      if (error instanceof GeminiError) throw error
      if (error.name === 'TimeoutError' || error.name === 'AbortError') throw new GeminiError('The AI request took too long.', 504)
      if (attempt === 1) throw new GeminiError('The AI service could not be reached.', 502)
    }
  }
  throw lastError
}

function parseJsonResponse(text) {
  return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim())
}

function sendGeminiError(response, error, fallbackMessage) {
  const status = error?.status
  console.error('[ai-gateway] Gemini request failed', { status: status || null, message: error?.message })
  if (status === 429 || status === 503) return response.status(503).json({ error: 'The AI service is busy. Please try again shortly.', code: 'ai_busy' })
  if (status === 400) return response.status(422).json({ error: 'The AI service could not process this input. Check the file format and try again.' })
  if (status === 504) return response.status(504).json({ error: 'The AI request took too long. Please try again.' })
  return response.status(502).json({ error: fallbackMessage })
}

async function createGeminiEmbedding(input) {
  const embeddingResponse = await fetch(`${geminiBaseUrl}/models/${geminiEmbeddingModel}:embedContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
    body: JSON.stringify({ content: { parts: [{ text: input }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768 }),
    signal: AbortSignal.timeout(30_000),
  })
  if (!embeddingResponse.ok) throw new Error(`Gemini embedding request failed (${embeddingResponse.status}).`)
  const result = await embeddingResponse.json()
  const embedding = result.embedding?.values
  if (!Array.isArray(embedding) || embedding.length !== 768 || embedding.some((value) => !Number.isFinite(value))) {
    throw new Error('Gemini returned an embedding that does not match the 768-dimension documents corpus.')
  }
  return embedding
}

// ---------------------------------------------------------------------------------------------
// Retrieval: Supabase documents (768-d Gemini vectors) first, then PubMed via Europe PMC
// ---------------------------------------------------------------------------------------------

async function matchVeterinaryDocs(embedding, authorization, threshold = 0.65, count = 5) {
  const rpcResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/match_veterinary_docs`, {
    method: 'POST',
    headers: { apikey: supabaseAnonKey, authorization: authorization || `Bearer ${supabaseAnonKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query_embedding: embedding, match_threshold: threshold, match_count: count }),
    signal: AbortSignal.timeout(30_000),
  })
  if (!rpcResponse.ok) throw new Error(`Supabase vector search failed (${rpcResponse.status}).`)
  const matches = await rpcResponse.json()
  return Array.isArray(matches) ? matches : []
}

async function lexicalDocumentSearch(query, authorization) {
  const stopWords = new Set(['about', 'after', 'again', 'are', 'can', 'does', 'from', 'have', 'help', 'how', 'what', 'when', 'where', 'with'])
  const terms = [...new Set(query.toLocaleLowerCase().match(/[\p{L}\p{N}-]{3,}/gu) || [])]
    .filter((term) => !stopWords.has(term))
    .map((term) => term.replace(/[,()*]/g, ''))
    .filter(Boolean)
    .slice(0, 8)
  if (!terms.length) return []
  const params = new URLSearchParams({
    select: 'id,content,metadata',
    or: `(${terms.map((term) => `content.ilike.*${term}*`).join(',')})`,
    limit: '5',
  })
  const searchResponse = await fetch(`${supabaseUrl}/rest/v1/documents?${params}`, {
    headers: { apikey: supabaseAnonKey, authorization: authorization || `Bearer ${supabaseAnonKey}` },
    signal: AbortSignal.timeout(20_000),
  })
  if (!searchResponse.ok) throw new Error(`Supabase document search failed (${searchResponse.status}).`)
  const records = await searchResponse.json()
  return Array.isArray(records) ? records : []
}

async function searchLocalVeterinaryDocs(query, authorization) {
  try {
    return await matchVeterinaryDocs(await createGeminiEmbedding(query), authorization)
  } catch (error) {
    console.warn('[ai-gateway] Vector search unavailable; falling back to lexical search.', error.message)
    return lexicalDocumentSearch(query, authorization)
  }
}

function toLocalReferences(matches) {
  return matches.map((match) => {
    const metadata = match?.metadata || {}
    const content = typeof match?.content === 'string' ? match.content.trim() : ''
    if (!content) return null
    const documentId = match?.id ?? match?.document_id
    const suppliedSource = metadata.book_name ?? metadata.bookName ?? metadata.source ?? metadata.title
    const bookName = typeof suppliedSource === 'string' && suppliedSource.trim()
      ? suppliedSource.trim()
      : `Supabase documents table${documentId ? ` record ${documentId}` : ''}`
    const pageNumber = metadata.page ?? metadata.page_number ?? metadata.pageNumber ?? 'n/a'
    return { content, bookName: String(bookName), pageNumber }
  }).filter(Boolean)
}

async function searchExternalVeterinarySource(keyword) {
  const params = new URLSearchParams({
    query: `SRC:MED AND (${keyword}) AND (poultry OR chicken OR avian)`,
    format: 'json',
    pageSize: '3',
    resultType: 'core',
  })
  const searchResponse = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${params}`, {
    signal: AbortSignal.timeout(20_000),
  })
  if (!searchResponse.ok) throw new Error('The PubMed veterinary literature search could not be completed.')
  const result = await searchResponse.json()
  const article = result.resultList?.result?.find((candidate) => (
    typeof candidate?.abstractText === 'string' && candidate.abstractText.trim()
  ))
  if (!article) return null
  const pmid = typeof article.pmid === 'string' ? article.pmid : ''
  const pmcid = typeof article.pmcid === 'string' ? article.pmcid : ''
  const url = pmid
    ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`
    : `https://europepmc.org/article/PMC/${pmcid.replace(/^PMC/i, '')}`
  const source = [article.title, article.journalTitle, article.pubYear].filter(Boolean).join('. ')
  return { content: article.abstractText.trim(), source: source || 'PubMed indexed veterinary research article', url }
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

function validateAttachments(attachments) {
  let totalBytes = 0
  for (const attachment of attachments) {
    if (!attachment || typeof attachment !== 'object') return 'One of the attached files is invalid.'
    if (typeof attachment.mimeType !== 'string' || !allowedMimeTypes.has(attachment.mimeType)) {
      return 'Use JPG, PNG, WEBP, PDF, or a supported audio file.'
    }
    if (typeof attachment.data !== 'string' || !attachment.data || !/^[A-Za-z0-9+/]*={0,2}$/.test(attachment.data)) {
      return 'One of the attached files could not be read.'
    }
    const bytes = Math.floor(attachment.data.length * 3 / 4)
    if (bytes > maxFileBytes) return 'Each attachment must be 8 MB or smaller.'
    totalBytes += bytes
  }
  if (totalBytes > maxRequestBytes) return 'Attachments must total 15 MB or less.'
  return null
}

function validateDiagnoseRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'A valid diagnosis request is required.'
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  const attachments = Array.isArray(body.attachments) ? body.attachments : []
  if (!text && attachments.length === 0 && !body.visualResult) return 'Add symptoms or at least one file before submitting.'
  if (text.length > 12_000) return 'Text is too long. Please keep it under 12,000 characters.'
  if (attachments.length > 4) return 'Attach no more than four files at a time.'
  if (body.userRole !== undefined && !supportedUserRoles.has(body.userRole)) return 'The selected AI access role is invalid.'
  if (body.appLanguage !== undefined && (typeof body.appLanguage !== 'string' || body.appLanguage.length > 12)) return 'The selected app language is invalid.'
  if (body.structuredMode !== undefined && typeof body.structuredMode !== 'boolean') return 'The selected diagnosis response mode is invalid.'
  const attachmentError = validateAttachments(attachments)
  if (attachmentError) return attachmentError
  if (body.visualResult && (
    typeof body.visualResult.label !== 'string'
    || typeof body.visualResult.confidence !== 'number'
    || body.visualResult.label.length > 160
    || body.visualResult.confidence < 0
    || body.visualResult.confidence > 1
  )) return 'Visual model result is invalid.'
  return null
}

function validateChatRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'A valid chat request is required.'
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text) return 'Enter a veterinary question before submitting.'
  if (text.length > 12_000) return 'Text is too long. Please keep it under 12,000 characters.'
  if (body.history !== undefined && (typeof body.history !== 'string' || body.history.length > 6000)) return 'The conversation history is too long.'
  if (body.appLanguage !== undefined && (typeof body.appLanguage !== 'string' || body.appLanguage.length > 12)) return 'The selected app language is invalid.'
  return null
}

const languageInstruction = (appLanguage) => `App language preference: ${appLanguage}. Reply in the exact language of the user's latest message when it is clear (English, Bengali script, or Banglish written as Bengali script). Otherwise use the app language preference (bn = Bengali, en = English).`

const roleInstructionFor = (role) => (role === 'farmer'
  ? 'Access level: farmer. Explain outbreaks, general treatment principles, prevention, and control. Do not provide clinical prescriptions, antibiotic names with doses, or medication schedules. Do not claim a definitive diagnosis or advise starting/stopping medicines.'
  : `Access level: ${role}. The user is a ${role === 'registered_vet' ? 'registered veterinarian' : 'veterinary student'}. Clinical detail may be provided only when the supplied references support it; identify contraindications, withdrawal periods stated in the references, resistance risks, and the need for local professional judgment. Do not claim certainty when evidence is incomplete.`)

// ---------------------------------------------------------------------------------------------
// POST /api/prescription-scan  (Gemini OCR -> generic names -> Supabase documents evidence)
// ---------------------------------------------------------------------------------------------

app.post('/api/prescription-scan', requireAiUser, async (request, response) => {
  const { name, mimeType } = request.body || {}
  const submittedData = request.body?.data
  const data = typeof submittedData === 'string' ? submittedData.replace(/^data:[^;,]+;base64,/i, '') : submittedData
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mimeType) || typeof data !== 'string' || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    return response.status(400).json({ error: 'Upload a readable PDF, JPG, PNG, or WEBP prescription.' })
  }
  if (Math.floor(data.length * 3 / 4) > maxFileBytes) return response.status(413).json({ error: 'The prescription must be 8 MB or smaller.' })
  if (!geminiKey) return response.status(503).json({ error: 'Prescription scanning is not configured on this server.' })
  const fileName = typeof name === 'string' ? name.slice(0, 255) : 'prescription'

  let extracted
  try {
    const visionText = await geminiGenerate([
      { text: 'Read this poultry veterinary prescription, medicine packet, or handwritten drug note. Transcribe the medicine lines and identify only trade/brand or generic names that are clearly visible. Return JSON only: {"transcription":"...","medicines":[{"tradeName":"...","strength":"...","legibility":0.0}]}. legibility is 0-1 for how clearly the name is written. Do not guess unreadable text; omit it instead.' },
      { inlineData: { mimeType, data } },
    ], { responseMimeType: 'application/json' })
    extracted = parseJsonResponse(visionText)
  } catch (error) {
    if (error instanceof SyntaxError) return response.status(502).json({ error: 'The prescription could not be read reliably. Please try a clearer image or PDF.' })
    return sendGeminiError(response, error, 'Prescription analysis could not be completed.')
  }

  const extractedMedicines = (Array.isArray(extracted.medicines) ? extracted.medicines : [])
    .map((item) => ({
      tradeName: typeof item?.tradeName === 'string' ? item.tradeName.trim().slice(0, 120) : '',
      strength: typeof item?.strength === 'string' ? item.strength.trim().slice(0, 80) : '',
      legibility: Number.isFinite(Number(item?.legibility)) ? Math.max(0, Math.min(1, Number(item.legibility))) : null,
    }))
    .filter((item) => item.tradeName)
    .slice(0, 12)
  const transcription = typeof extracted.transcription === 'string' ? extracted.transcription.slice(0, 12_000) : ''
  console.info('[prescription-scan] OCR completed', { medicineCount: extractedMedicines.length })
  if (!extractedMedicines.length) {
    return response.json({ fileName, transcription, medicines: [], message: 'No medicine names could be reliably identified.', sources: [] })
  }

  let resolvedByTradeName = new Map()
  try {
    const resolutionText = await geminiGenerate([{ text: [
      'Resolve these poultry medicine trade names to their active generic/INN names.',
      'Do not guess ambiguous brands. Return JSON only: {"medicines":[{"tradeName":"...","genericNames":["..."],"confidence":"high|medium|low"}]}.',
      'If uncertain, return an empty genericNames array for that trade name.',
      JSON.stringify(extractedMedicines.map(({ tradeName, strength }) => ({ tradeName, strength }))),
    ].join('\n') }], { responseMimeType: 'application/json' })
    const resolved = parseJsonResponse(resolutionText).medicines
    resolvedByTradeName = new Map((Array.isArray(resolved) ? resolved : []).map((item) => [
      typeof item?.tradeName === 'string' ? item.tradeName.trim().toLocaleLowerCase() : '',
      item,
    ]))
  } catch (error) {
    console.warn('[prescription-scan] Generic-name resolution unavailable; returning names without generics.', error.message)
  }

  const medicines = []
  for (const item of extractedMedicines) {
    const match = resolvedByTradeName.get(item.tradeName.toLocaleLowerCase())
    const generics = [...new Set((Array.isArray(match?.genericNames) ? match.genericNames : [])
      .filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim().slice(0, 120)))].slice(0, 3)
    const confidence = ['high', 'medium', 'low'].includes(match?.confidence) ? match.confidence : 'low'
    const sources = []
    for (const genericName of generics) {
      let found = []
      try {
        found = await matchVeterinaryDocs(await createGeminiEmbedding(`${genericName} poultry chicken drug withdrawal period meat eggs`), request.authorizationHeader, 0.5, 8)
      } catch (searchError) {
        console.warn('[prescription-scan] Document search failed for one medicine.', searchError.message)
      }
      for (const row of found) {
        const metadata = row.metadata && typeof row.metadata === 'object' ? row.metadata : {}
        if (typeof row.content !== 'string' || !row.content.trim()) continue
        const evidence = row.content.split(/\r?\n|(?<=[.!?])\s+/u)
          .map((part) => part.trim())
          .filter((part) => /(withdrawal|withholding|withdraw|withhold|meat|egg)/i.test(part)
            && new RegExp(genericName.split(/\s+/)[0].replace(/[^\p{L}\p{N}]/gu, ''), 'iu').test(row.content)
            && /(\d+(?:\.\d+)?\s*(?:hours?|days?|weeks?)|zero\s+days?|not\s+permitted|prohibited|not\s+for\s+layers)/i.test(part))
          .slice(0, 5)
        if (!evidence.length) continue
        const label = metadata.source || metadata.title || metadata.source_file || metadata.file_name || metadata.filename || metadata.book_name || metadata.document || `Supabase documents${row.id ? ` (${row.id})` : ''}`
        if (!sources.some((source) => source.label === label)) {
          sources.push({ label, page: metadata.page ?? metadata.page_number ?? null, withdrawalPeriod: evidence.join('\n'), provider: 'Supabase documents' })
        }
      }
    }
    // Tier 0: DGDA bans override every source (the BD standard sheet still lists legacy colistin days).
    const banned = generics.map(bannedInBangladesh).find(Boolean)
    if (banned) {
      medicines.push({
        tradeName: item.tradeName,
        strength: item.strength,
        legibility: item.legibility,
        genericNames: generics,
        confidence,
        withdrawalPeriod: null,
        withdrawalStatus: 'banned_bd',
        bannedBy: 'DGDA',
        bannedNote: `${banned} is BANNED (DGDA) for use in poultry in Bangladesh. Do not use it, and report the prescription to a registered veterinarian or the Upazila Livestock Office.`,
        jurisdiction: 'BD-DGDA/DLS',
        sources: [],
      })
      continue
    }
    for (const source of sources) source.jurisdiction = source.jurisdiction || 'Local knowledge base'
    let status = sources.length ? 'document_evidence' : 'not_found'
    // Tier 2: free official online references (DailyMed / US-FDA labels, PubMed), shown at once
    // with the "Online Reference — Pending Vet Verification" badge.
    if (!sources.length) {
      for (const genericName of generics) {
        const online = await findOnlineWithdrawalReferences(genericName)
        if (online.length) {
          sources.push(...online)
          status = 'online_reference'
          break
        }
      }
    }
    const withdrawalEvidence = sources[0]?.withdrawalPeriod
    medicines.push({
      tradeName: item.tradeName,
      strength: item.strength,
      legibility: item.legibility,
      genericNames: generics,
      confidence,
      withdrawalPeriod: withdrawalEvidence || null,
      withdrawalStatus: status,
      badge: status === 'online_reference' ? ONLINE_REFERENCE_BADGE : null,
      jurisdiction: sources[0]?.jurisdiction || null,
      sources,
    })
  }

  return response.json({
    fileName,
    transcription,
    medicines,
    sources: [...new Map(medicines.flatMap((medicine) => medicine.sources).map((source) => [source.label, source])).values()],
  })
})

// ---------------------------------------------------------------------------------------------
// POST /api/chat  (keyword -> Supabase documents -> PubMed fallback -> grounded Gemini answer)
// ---------------------------------------------------------------------------------------------

app.post('/api/chat', requireAiUser, async (request, response) => {
  const validationError = validateChatRequest(request.body)
  if (validationError) return response.status(400).json({ error: validationError })
  if (!geminiKey) return response.status(503).json({ error: 'The AI service is not configured on this server.' })
  const { text, appLanguage = 'en' } = request.body
  const history = typeof request.body.history === 'string' ? request.body.history.trim() : ''
  const noSourceAnswer = appLanguage === 'bn'
    ? 'যাচাইকৃত কোনো ভেটেরিনারি রেফারেন্স পাওয়া যায়নি, তাই উৎসসহ উত্তর দেওয়া সম্ভব হচ্ছে না। অনুগ্রহ করে একজন রেজিস্টার্ড ভেটেরিনারি চিকিৎসকের পরামর্শ নিন।'
    : 'I could not find a matching verified veterinary reference, so I cannot provide a sourced answer. Please consult a registered veterinarian.'

  try {
    let keyword = ''
    try {
      const keywordJson = await geminiGenerate([{ text: [
        'Extract exactly one core veterinary medical keyword or topic (in English) from the user message.',
        'The message may be English, Bengali, Banglish, or mixed language.',
        'Return JSON only in this exact shape: {"keyword":"coccidiosis"}. Do not answer the question.',
        `User message:\n${text}`,
      ].join('\n') }], { responseMimeType: 'application/json' }, { timeoutMs: 45_000 })
      keyword = String(parseJsonResponse(keywordJson).keyword || '').trim().slice(0, 120)
    } catch (error) {
      if (error instanceof GeminiError) throw error
    }
    const retrievalQuery = keyword || text.slice(0, 500)
    const references = toLocalReferences(await searchLocalVeterinaryDocs(retrievalQuery, request.authorizationHeader))
    let context
    let sources
    if (references.length) {
      context = references.map((reference, index) => `[Reference ${index + 1}]\nBook: ${reference.bookName}\nPage: ${reference.pageNumber}\nText:\n${reference.content}`).join('\n\n')
      sources = references.map(({ bookName, pageNumber }) => `Source: ${bookName}, Page: ${pageNumber}`)
    } else {
      const external = await searchExternalVeterinarySource(retrievalQuery).catch(() => null)
      if (!external) return response.json({ answer: noSourceAnswer, sources: [], keyword })
      context = `[Reference 1]\nPubMed article: ${external.source}\nURL: ${external.url}\nText:\n${external.content}`
      sources = [`Source: ${external.source}, URL: ${external.url}`]
    }

    const answer = await geminiGenerate([{ text: [
      'You are PoultryMedix, a cautious poultry veterinary information assistant.',
      veterinarySystemPrompt,
      roleInstructionFor(request.aiRole),
      languageInstruction(appLanguage),
      'Use only the supplied reference context for factual claims. If the context does not answer the question, say so plainly.',
      'Recommend a registered veterinarian for diagnosis and treatment decisions.',
      'Do not add a References section; the application appends the exact citations.',
      history ? `Recent conversation (for context only):\n${history}` : '',
      `User question:\n${text}`,
      `Reference context:\n${context}`,
    ].filter(Boolean).join('\n\n') }], { maxOutputTokens: 1400 })

    return response.json({ answer, keyword, sources })
  } catch (error) {
    if (error instanceof GeminiError) return sendGeminiError(response, error, 'The veterinary assistant could not complete this request.')
    console.error('[ai-gateway] Chat request failed.', error.message)
    return response.status(502).json({ error: 'The veterinary assistant could not complete this request.' })
  }
})

// ---------------------------------------------------------------------------------------------
// POST /api/diagnose  (symptoms + optional files + on-device model signal -> grounded Gemini)
// ---------------------------------------------------------------------------------------------

app.post('/api/diagnose', requireAiUser, async (request, response) => {
  if (!geminiKey) return response.status(503).json({ error: 'The AI service is not configured on this server.' })
  const validationError = validateDiagnoseRequest(request.body)
  if (validationError) return response.status(400).json({ error: validationError })

  const { text = '', attachments = [], visualResult = null, appLanguage = 'en', structuredMode = false } = request.body
  const role = request.aiRole
  const parts = [{
    text: [
      'You are PoultryMedix, an informational poultry health triage assistant.',
      veterinarySystemPrompt,
      roleInstructionFor(role),
      languageInstruction(appLanguage),
      'Use only the verified local database or PubMed context supplied below for factual claims. Do not invent diagnoses, citations, or references. The application will append the exact verified citations.',
      'Help the farmer organize observations, highlight possible urgency, and suggest safe next steps.',
      'If signs suggest severe distress, sudden deaths, neurological signs, or a fast-spreading outbreak, advise immediate contact with a licensed poultry veterinarian or the DLS helpline 16358.',
      'Clearly note that AI/image classifications can be wrong and veterinary assessment is required.',
      structuredMode
        ? 'This is text-only symptom analysis. Return JSON only in this exact shape: {"predictions":[{"disease":"name","clinical_sign_match":0}],"differential_diagnosis":"brief cautious summary"}. Include up to three differential possibilities supported by the supplied reference context and symptoms. clinical_sign_match is an approximate symptom-to-reference match score from 0 to 100, not a calibrated probability. If evidence is insufficient, return an empty predictions array and say so.'
        : 'Use short sections: What I notice, Possible concerns, Recommended next steps, Urgency.',
      'When a prescription is attached, transcribe and summarize only what is legible; do not validate, alter, or recommend the prescription.',
      `Farmer observations and question:\n${text || '(No additional typed symptoms.)'}`,
      visualResult
        ? `On-device image classifier (unverified model output): ${visualResult.label} (${Math.round(visualResult.confidence * 100)}% model confidence). Treat only as a supporting signal, never as a confirmed diagnosis.`
        : '',
    ].filter(Boolean).join('\n\n'),
  }]
  for (const attachment of attachments) parts.push({ inlineData: { mimeType: attachment.mimeType, data: attachment.data } })

  try {
    const retrievalQuery = text.trim() || visualResult?.label || 'poultry disease clinical signs and diagnosis'
    const localReferences = toLocalReferences(await searchLocalVeterinaryDocs(retrievalQuery, request.authorizationHeader))
    const externalReference = localReferences.length ? null : await searchExternalVeterinarySource(retrievalQuery).catch(() => null)
    if (!localReferences.length && !externalReference) {
      const noSource = 'No matching verified veterinary reference was found, so a sourced analysis is unavailable. Please consult a registered veterinarian.'
      if (structuredMode) return response.json({ predictions: [], differential_diagnosis: noSource, sources: [] })
      return response.json({ answer: noSource, sources: [] })
    }
    parts[0].text += `\n\nVerified veterinary reference context (local Supabase search runs first):\n${localReferences.length
      ? localReferences.map((reference, index) => `[Local reference ${index + 1}] ${reference.bookName}, page ${reference.pageNumber}\n${reference.content}`).join('\n\n')
      : `[PubMed reference] ${externalReference.source}\nURL: ${externalReference.url}\n${externalReference.content}`}`
    const sources = localReferences.length
      ? localReferences.map(({ bookName, pageNumber }) => `Source: ${bookName}, Page: ${pageNumber}`)
      : [`Source: ${externalReference.source}, URL: ${externalReference.url}`]

    const answer = await geminiGenerate(parts, structuredMode ? { responseMimeType: 'application/json' } : { maxOutputTokens: 1400 })

    if (structuredMode) {
      let structured
      try {
        structured = parseJsonResponse(answer)
      } catch {
        return response.status(502).json({ error: 'The AI service returned an unreadable structured diagnosis. Please try again.' })
      }
      const predictions = Array.isArray(structured.predictions) ? structured.predictions.slice(0, 3).flatMap((item) => {
        if (typeof item?.disease !== 'string' || !item.disease.trim()) return []
        const score = Number(item.clinical_sign_match)
        if (!Number.isFinite(score) || score < 0 || score > 100) return []
        return [{ disease: item.disease.trim().slice(0, 120), clinical_sign_match: score }]
      }) : []
      return response.json({ predictions, differential_diagnosis: typeof structured.differential_diagnosis === 'string' ? structured.differential_diagnosis.slice(0, 3000) : '', sources })
    }

    if (visualResult) sources.push(`On-device image classifier: ${visualResult.label} (${Math.round(visualResult.confidence * 100)}%)`)
    return response.json({ answer, sources })
  } catch (error) {
    if (error instanceof GeminiError) return sendGeminiError(response, error, 'The AI service could not complete this request.')
    console.error('[ai-gateway] Diagnosis request failed.', error.message)
    return response.status(502).json({ error: 'The AI service could not complete this request.' })
  }
})

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'API route not found.' })
})

app.use(express.static(path.join(projectRoot, 'dist')))
app.use((request, response, next) => {
  if (request.method !== 'GET') return next()
  response.sendFile(path.join(projectRoot, 'dist', 'index.html'), (error) => {
    if (error) next()
  })
})

app.use((error, request, response, next) => {
  console.error('[api] Unhandled request error:', error?.message || error)
  if (response.headersSent) return next(error)
  if (error.type === 'entity.too.large') {
    return response.status(413).type('application/json').json({ error: 'The request is too large. Keep each file under 8 MB and total attachments under 15 MB.' })
  }
  if (error instanceof SyntaxError && 'body' in error) {
    return response.status(400).type('application/json').json({ error: 'The request is not valid JSON.' })
  }
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500
  return response.status(status).type('application/json').json({ error: 'The request could not be completed.' })
})

app.listen(port, () => {
  console.log(`PoultryMedix AI gateway listening on port ${port} (model ${geminiModel}, auth required on all AI routes)`)
  if (!geminiKey) console.warn('GEMINI_API_KEY is not set; AI routes will return 503.')
  if (isDevelopment) console.log('Development mode: login-free dev-guest AI access is enabled for localhost / private LAN clients only.')
})
