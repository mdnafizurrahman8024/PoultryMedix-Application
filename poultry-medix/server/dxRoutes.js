/**
 * Phase 5 — Smart Disease Diagnosis gateway route.
 *
 * POST /api/dx/analyze  { text, image?: { mimeType, data }, context, onDevice, appLanguage, platform }
 *
 *   1. On-device rejections (pixel gate) are final: no AI call, no scores.
 *   2. With a photo, one Gemini vision call checks relevance first (live bird / flock, droppings,
 *      necropsy lesion; clear enough) and, only if relevant, lists differentials from the
 *      `diseases` table. A rejected photo returns { status: 'rejected', reason } and nothing else.
 *      Without Gemini, a photo counts only if the on-device guardrail accepted it.
 *   3. Without a photo, the built-in clinical-sign index answers first; Gemini is asked only when it
 *      finds nothing (saves the free-tier quota).
 *   4. Signals are combined deterministically (src/lib/dxPipeline.js), biosecurity alerts added,
 *      and a de-identified research row is written to smart_diagnosis_logs (signed-in users).
 */
import fs from 'node:fs'
import {
  REJECT_CODES,
  biosecurityAlerts,
  buildDiseaseIndex,
  combineDifferentials,
  decideImageRelevance,
  evaluateImagePredictions,
  findClinicalMatches,
  shouldEscalate,
} from '../src/lib/dxPipeline.js'

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const SPECIES = new Set(['broiler', 'layer', 'layer_laying', 'layer_non_laying', 'breeder', 'sonali', 'duck', 'quail', 'turkey', 'pigeon', 'other'])
const ON_DEVICE_STATUS = new Set(['rejectedInput', 'inconclusive', 'healthy', 'disease'])
const MODEL_VERSION = 'teachable-machine-i4VE4hlCa/18-class'
const DISEASE_TTL_MS = 10 * 60 * 1000

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const intOrNull = (value, min, max) => {
  const n = Number(value)
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : null
}

/** Supabase `diseases` (public read), cached; falls back to the bundled snapshot. */
export function createDiseaseLoader({ supabaseUrl, supabaseAnonKey, snapshotPath }) {
  let cache = null
  const snapshot = () => {
    const kb = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'))
    return { index: buildDiseaseIndex(kb.diseases || []), source: 'snapshot', loadedAt: Date.now() }
  }
  return async function getDiseases() {
    if (cache && Date.now() - cache.loadedAt < DISEASE_TTL_MS) return cache
    if (supabaseUrl && supabaseAnonKey) {
      try {
        const response = await fetch(`${supabaseUrl}/rest/v1/diseases?select=slug,name_en,name_bn,aliases,pathogen_type,woah_listed,ml_label`, {
          headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}` },
          signal: AbortSignal.timeout(8000),
        })
        if (!response.ok) throw new Error(`diseases returned ${response.status}`)
        const rows = await response.json()
        if (!Array.isArray(rows) || !rows.length) throw new Error('diseases table is empty')
        cache = { index: buildDiseaseIndex(rows), source: 'supabase', loadedAt: Date.now() }
        return cache
      } catch (error) {
        console.warn('[dx] Using the bundled disease list.', error.message)
      }
    }
    cache = snapshot()
    return cache
  }
}

/** Request → validated input, or { error }. Exported for tests. */
export function parseDxRequest(body, { maxImageBytes }) {
  const symptoms = typeof body?.text === 'string' ? body.text.trim().slice(0, 4000) : ''
  let image = null
  if (body?.image) {
    const { mimeType, data } = body.image
    if (!IMAGE_TYPES.has(mimeType) || typeof data !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(data.slice(0, 2000))) return { error: 'Upload a JPEG, PNG or WebP photo.' }
    if (Math.floor(data.length * 0.75) > maxImageBytes) return { error: 'The photo is too large. Use a photo under 8 MB.' }
    image = { mimeType, data }
  }
  if (!symptoms && !image) return { error: 'Add a photo or describe the signs you see.' }
  const raw = body?.context || {}
  const species = text(raw.species, 40).toLowerCase()
  const context = {
    species: SPECIES.has(species) ? species : null,
    ageDays: intOrNull(raw.ageDays, 0, 3000),
    flockSize: intOrNull(raw.flockSize, 1, 1_000_000),
    district: text(raw.district, 80) || null,
  }
  const device = body?.onDevice || {}
  const onDevice = {
    status: ON_DEVICE_STATUS.has(device.status) ? device.status : null,
    rejectReason: REJECT_CODES.includes(device.rejectReason) ? device.rejectReason : null,
    predictions: Array.isArray(device.predictions)
      ? device.predictions.slice(0, 20).flatMap((item) => {
          const confidence = Number(item?.confidence)
          return typeof item?.disease === 'string' && Number.isFinite(confidence) && confidence >= 0 && confidence <= 1 ? [{ disease: item.disease.slice(0, 120), confidence }] : []
        })
      : [],
  }
  return {
    symptoms,
    image,
    context,
    onDevice,
    language: body?.appLanguage === 'bn' ? 'bn' : 'en',
    platform: body?.platform === 'android' ? 'android' : 'web',
  }
}

function buildPrompt({ symptoms, context, language, diseaseNames, withImage }) {
  return [
    'You are PoultryMedix, a cautious poultry-health triage assistant for Bangladesh. You never give a final diagnosis.',
    withImage
      ? [
          'STEP 1 — IMAGE CHECK (mandatory, before anything else). Decide what the photo shows:',
          '  subject: "live_bird" (one or more live poultry / ducks / quail, a flock or shed), "droppings" (poultry faeces / litter with droppings), "necropsy_lesion" (opened carcass, organs or lesions of a bird), "egg", "feed_or_litter", "not_poultry" (people, selfies, other animals, objects, landscapes, documents, screenshots), or "unclear".',
          '  quality: "clear", "blurry", "too_dark" or "too_far".',
          '  relevant: true only for live_bird, droppings or necropsy_lesion that are clear enough to judge.',
          'If relevant is false, return an empty differentials list and do not describe any disease.',
          'STEP 2 — only if relevant: describe the visible clinical signs and list up to 3 differentials.',
        ].join('\n')
      : 'Text-only symptom analysis: list up to 3 differentials supported by the written signs.',
    `Allowed disease names (use exactly one of these for every differential, or leave it out): ${diseaseNames.join('; ')}.`,
    'support: "strong" | "moderate" | "weak". Do not invent percentages.',
    `Write observations and summary in ${language === 'bn' ? 'Bangla' : 'English'}; keep disease names exactly as listed.`,
    `Flock: species ${context.species || 'unknown'}, age ${context.ageDays ?? 'unknown'} days, flock size ${context.flockSize ?? 'unknown'}.`,
    `Farmer's written signs: ${symptoms || '(none)'}`,
    'Return JSON only, exactly this shape:',
    withImage
      ? '{"image_check":{"relevant":true,"subject":"live_bird","quality":"clear","reason":"short"},"observations":["..."],"differentials":[{"disease":"...","support":"moderate","reasoning":"short"}],"summary":"2-3 cautious sentences"}'
      : '{"observations":["..."],"differentials":[{"disease":"...","support":"moderate","reasoning":"short"}],"summary":"2-3 cautious sentences"}',
  ].join('\n\n')
}

export function registerDxRoutes(app, deps) {
  const { requireAiUser, geminiGenerate, parseJsonResponse, sendGeminiError, isGeminiError, getDiseases, signIndex, supabaseUrl, supabaseAnonKey, geminiConfigured, maxImageBytes, localTestBypass } = deps

  // Saves the de-identified row with the user's own token (RLS: owner insert / select) and returns
  // its id, so the owner can later mark it as escalated to the ULO / DLS 16358 (Phase 7).
  async function logResearch(request, row) {
    // TEMPORARY LOCAL-TEST BYPASS: a local Dev Guest's result is saved as a flagged test row instead.
    if (!request.authorizationHeader && localTestBypass?.appliesTo(request)) return localTestBypass.logDiagnosis(request, row)
    if (!request.authorizationHeader || !supabaseUrl) return null
    try {
      const response = await fetch(`${supabaseUrl}/rest/v1/smart_diagnosis_logs?select=id`, {
        method: 'POST',
        headers: { apikey: supabaseAnonKey, authorization: request.authorizationHeader, 'content-type': 'application/json', prefer: 'return=representation' },
        body: JSON.stringify(row),
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) throw new Error(`smart_diagnosis_logs insert returned ${response.status}: ${(await response.text()).slice(0, 200)}`)
      const rows = await response.json().catch(() => [])
      return { id: typeof rows?.[0]?.id === 'string' ? rows[0].id : null }
    } catch (error) {
      console.warn('[dx] Research log not saved.', error.message)
      return null
    }
  }

  function researchRow(input, { guardrail, rejectReason = null, imageCheck = null, differentials = [], alerts = [], aiUsed = false }) {
    return {
      platform: input.platform,
      language: input.language,
      species: input.context.species,
      age_days: input.context.ageDays,
      flock_size: input.context.flockSize,
      district: input.context.district,
      signs_text: input.symptoms || null,
      has_image: Boolean(input.image),
      guardrail_status: guardrail,
      reject_reason: rejectReason,
      image_subject: imageCheck?.subject || null,
      image_quality: imageCheck?.quality || null,
      on_device: input.onDevice.status ? { status: input.onDevice.status, top: input.onDevice.predictions.slice(0, 3), model: MODEL_VERSION } : null,
      differentials: differentials.map(({ slug, level, score, signals }) => ({ slug, level, score, signals })),
      alerts: alerts.map((item) => item.code),
      ai_used: aiUsed,
    }
  }

  app.post('/api/dx/analyze', requireAiUser, async (request, response) => {
    const input = parseDxRequest(request.body, { maxImageBytes })
    if (input.error) return response.status(400).json({ error: input.error })
    const { symptoms, image, context, onDevice, language } = input

    // 1. The device already rejected the photo: final, no AI call.
    if (image && onDevice.status === 'rejectedInput') {
      const reason = onDevice.rejectReason || 'not_poultry'
      logResearch(request, researchRow(input, { guardrail: 'rejected_device', rejectReason: reason }))
      return response.json({ status: 'rejected', reason, stage: 'device' })
    }

    const { index: diseaseIndex, source: diseaseSource } = await getDiseases()
    const imageResult = onDevice.predictions.length ? evaluateImagePredictions(onDevice.predictions) : null
    const clinicalMatches = symptoms ? findClinicalMatches(signIndex, symptoms) : []

    let imageCheck = null
    let aiDifferentials = []
    let observations = []
    let summary = ''
    let aiUsed = false
    const needAi = Boolean(image) || (symptoms && !clinicalMatches.length)

    if (needAi && geminiConfigured()) {
      const diseaseNames = diseaseIndex.rows.filter((row) => row.slug !== 'healthy').map((row) => row.name_en)
      const parts = [{ text: buildPrompt({ symptoms, context, language, diseaseNames, withImage: Boolean(image) }) }]
      if (image) parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } })
      try {
        const raw = await geminiGenerate(parts, { responseMimeType: 'application/json' })
        aiUsed = true
        const parsed = parseJsonResponse(raw)
        if (image) imageCheck = parsed?.image_check || null
        aiDifferentials = Array.isArray(parsed?.differentials) ? parsed.differentials.slice(0, 3) : []
        observations = Array.isArray(parsed?.observations) ? parsed.observations.filter((item) => typeof item === 'string').map((item) => item.slice(0, 300)).slice(0, 6) : []
        summary = typeof parsed?.summary === 'string' ? parsed.summary.slice(0, 1200) : ''
      } catch (error) {
        if (isGeminiError?.(error)) return sendGeminiError(response, error, 'The AI service could not check this photo. Please try again.')
        console.error('[dx] AI analysis failed.', error.message)
        return response.status(502).json({ error: 'The AI service returned an unreadable answer. Please try again.' })
      }
    }

    // 2. Relevance guardrail for the photo.
    let imageAccepted = false
    if (image) {
      if (imageCheck) {
        const decision = decideImageRelevance(imageCheck)
        if (!decision.accepted) {
          logResearch(request, researchRow(input, { guardrail: 'rejected_ai', rejectReason: decision.reason, imageCheck: decision, aiUsed }))
          return response.json({ status: 'rejected', reason: decision.reason, stage: 'ai', imageCheck: { subject: decision.subject, quality: decision.quality } })
        }
        imageCheck = { subject: decision.subject, quality: decision.quality, source: 'ai' }
        imageAccepted = true
      } else if (imageResult && (imageResult.status === 'disease' || imageResult.status === 'healthy')) {
        imageCheck = { subject: 'live_bird', quality: 'clear', source: 'on_device' } // AI unavailable: strict on-device guardrail passed
        imageAccepted = true
      } else {
        logResearch(request, researchRow(input, { guardrail: 'rejected_unverified', rejectReason: 'unverified' }))
        return response.json({ status: 'rejected', reason: 'unverified', stage: 'device' })
      }
    }

    // 3. Combine.
    const acceptedImage = imageAccepted && imageResult && (imageResult.status === 'disease' || imageResult.status === 'healthy') ? imageResult : null
    const differentials = combineDifferentials({ diseaseIndex, clinicalMatches, imageResult: acceptedImage, aiDifferentials })
    const alerts = biosecurityAlerts({ differentials, text: symptoms })
    const logged = await logResearch(request, researchRow(input, {
      guardrail: image ? 'accepted' : 'no_image',
      imageCheck,
      differentials,
      alerts,
      aiUsed,
    }))
    const sources = [
      `PoultryMedix disease reference (${diseaseSource === 'supabase' ? 'Supabase diseases table' : 'offline copy'})`,
      ...(clinicalMatches.length ? ['Built-in poultry clinical-sign index'] : []),
      ...(acceptedImage ? [`On-device image model (${MODEL_VERSION}), guardrail passed`] : []),
      ...(aiUsed ? ['Gemini vision / text triage (unverified AI)'] : []),
    ]
    return response.json({
      status: 'ok',
      saved: Boolean(logged),
      logId: logged?.id || null,
      imageCheck,
      imageModel: acceptedImage ? { status: acceptedImage.status, top: acceptedImage.top } : imageResult ? { status: imageResult.status } : null,
      differentials,
      alerts,
      observations,
      summary,
      escalate: shouldEscalate({ differentials, alerts }),
      sources,
      aiUsed,
      needsAiButUnavailable: needAi && !geminiConfigured(),
    })
  })
}
