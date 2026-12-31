/**
 * Smart Disease Diagnosis gateway route.
 *
 * POST /api/dx/analyze  { text, image?: { mimeType, data }, context, onDevice, appLanguage, platform }
 *
 *   0. Photos the device already refused (blank, document …) are final: no AI call, no scores.
 *   1. AI guardrail: is the photo a clear bird / droppings / lesion, is the text about bird health,
 *      and which signs does it describe, in any language. The offline sign reader always runs too.
 *   2. Machine learning: the photo model names the disease it recognises, only if the guardrail accepted
 *      the photo and only for diseases it was trained on.
 *   3. AI + PoultryMedix database: the AI explains the photo model's disease and compares the signs with
 *      the reference (book + supporting sources + ingested passages), over those numbered entries only.
 *   4. Nothing local fits: a disease outside the database is explained only from PubMed abstracts
 *      confirmed by NCBI, clearly labelled. Nothing there either: "not determined", with questions.
 * decideDifferentials() sets the levels by fixed rules. If an AI step is down, the answer falls back
 * to the sign match (never above "possible") and an unchecked photo is never used.
 * Every answer carries English and Bangla. A de-identified row goes to smart_diagnosis_logs.
 */
import fs from 'node:fs'
import {
  REJECT_CODES,
  biosecurityAlerts,
  buildDiseaseIndex,
  decideDifferentials,
  decideImageRelevance,
  evaluateImagePredictions,
  imageModelSignal,
  photoModelScores,
  shouldEscalate,
} from '../src/lib/dxPipeline.js'
import { followUpQuestions, offTopicReason, readSigns, scoreSigns, signLabel } from '../src/lib/dxSigns.js'
import { buildEvidence } from '../src/lib/dxEvidence.js'
import { buildDatabaseEvidence, compactEvidence, externalPrompt, guardPrompt, readExternal, readGuard, readReasoning, reasonPrompt } from './dxReason.js'

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const SPECIES = new Set(['broiler', 'layer', 'layer_laying', 'layer_non_laying', 'breeder', 'sonali', 'duck', 'quail', 'turkey', 'pigeon', 'other'])
const SPECIES_ALIASES = { native: 'other', deshi: 'other', desi: 'other' }
const ON_DEVICE_STATUS = new Set(['rejectedInput', 'inconclusive', 'healthy', 'disease'])
const MODEL_VERSION = 'poultrymedix-vision-v3/10-class'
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
  const species = SPECIES_ALIASES[text(raw.species, 40).toLowerCase()] || text(raw.species, 40).toLowerCase()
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

export function registerDxRoutes(app, deps) {
  const { requireAiUser, askGuard, askReason, parseJsonResponse, getDiseases, getReference, documentsFor, abstractsFor, lexicon, supabaseUrl, supabaseAnonKey, geminiConfigured, maxImageBytes, localTestBypass } = deps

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

  const rejected = (reason, stage, extra = {}) => ({ status: 'rejected', reason, stage, ...extra })

  /** Passages from the ingested books for the best candidates, one entry per book page. */
  async function passagesFor(reference, slugs) {
    const rows = await Promise.all(slugs.map(async (slug) => {
      const disease = reference.diseases[slug]
      if (!disease) return []
      const documents = await documentsFor(disease, { limit: 2 }).catch(() => [])
      return buildEvidence({ reference: { ...disease, sources: [] }, library: reference.library, documents, maxDocuments: 2 })
    }))
    const seen = new Set()
    return rows.flat().filter((item) => {
      const key = `${item.code}|${item.locator}|${item.snippet?.slice(0, 60)}`
      return seen.has(key) ? false : seen.add(key)
    })
  }

  /** Stage 4: a disease outside the database, only if PubMed abstracts really support it. */
  async function lookOutside(disease, signs, role) {
    const abstracts = await abstractsFor(disease)
    if (!abstracts.length) return null
    const { value } = await askReason([{ text: externalPrompt({ disease, abstracts, signs, role }) }], { responseMimeType: 'application/json' }, (raw) => ({ answer: parseJsonResponse(raw) }))
    const found = readExternal(value.answer, abstracts)
    if (!found) return null
    return {
      ...disease,
      ...found,
      evidence: abstracts.map((item, index) => ({
        id: index + 1,
        kind: 'pubmed',
        code: `PMID:${item.pmid}`,
        sourceType: 'verified_online',
        kbTier: 2,
        title: item.title,
        publisher: [item.journal, item.year].filter(Boolean).join(', '),
        locator: `PMID ${item.pmid}`,
        url: `https://pubmed.ncbi.nlm.nih.gov/${item.pmid}/`,
      })),
    }
  }

  app.post('/api/dx/analyze', requireAiUser, async (request, response) => {
    const input = parseDxRequest(request.body, { maxImageBytes })
    if (input.error) return response.status(400).json({ error: input.error })
    const { symptoms, image, onDevice, language } = input
    const role = request.aiRole || 'farmer'
    const json = { responseMimeType: 'application/json' }

    // The offline reader always runs: it is the safety net when the AI is slow, busy or wrong.
    const offline = readSigns(lexicon, symptoms)

    // 0. The device refused the photo: never sent on. The written signs can still be used.
    let photoIgnored = image && onDevice.status === 'rejectedInput' ? onDevice.rejectReason || 'not_poultry' : null
    if (photoIgnored && !symptoms) {
      logResearch(request, researchRow(input, { guardrail: 'rejected_device', rejectReason: photoIgnored }))
      return response.json(rejected(photoIgnored, 'device'))
    }
    const photo = photoIgnored ? null : image

    // 1. AI guardrail.
    let guard = null
    if (geminiConfigured()) {
      try {
        const parts = [{ text: guardPrompt({ symptoms, lexicon, withImage: Boolean(photo) }) }]
        if (photo) parts.push({ inlineData: { mimeType: photo.mimeType, data: photo.data } })
        guard = (await askGuard(parts, json, (raw) => readGuard(parseJsonResponse(raw), lexicon))).value
      } catch (error) {
        console.warn('[dx] AI guardrail unavailable; using the offline sign reader.', error.message)
      }
    }

    let imageCheck = null
    if (photo) {
      if (guard) {
        const decision = decideImageRelevance(guard.imageCheck)
        imageCheck = { subject: decision.subject, quality: decision.quality, source: 'ai' }
        if (!decision.accepted) photoIgnored = decision.reason
      } else {
        photoIgnored = 'unverified' // no AI check: the classifier alone must not judge a photo
      }
    }
    const photoOk = Boolean(photo) && !photoIgnored

    // Signs: what the AI understood (any language) + what the offline reader is sure about. A sign
    // the farmer denied in words is never counted from the text.
    const denied = new Set(guard?.absentSigns || []) // the AI read the whole sentence, so its "no" wins
    const absent = [...new Set([...offline.absent, ...denied])]
    const textSigns = [...new Set([...offline.present.filter((code) => !denied.has(code)), ...(guard?.textSigns || []).filter((code) => !absent.includes(code))])]
    const imageSigns = photoOk ? guard.imageSigns : []
    const signs = [...new Set([...textSigns, ...imageSigns])]
    const read = { present: signs, absent: absent.filter((code) => !signs.includes(code)), mentioned: offline.mentioned }
    const duck = offline.duck || Boolean(guard?.duck)
    const context = { ...input.context, ageDays: input.context.ageDays ?? guard?.ageDays ?? null }

    const usableText = signs.length > 0 || read.mentioned.length > 0 || Boolean(guard?.otherSigns.length)
    if (photoIgnored && !usableText) {
      const reason = photoIgnored
      logResearch(request, researchRow(input, { guardrail: guard ? 'rejected_ai' : 'rejected_unverified', rejectReason: reason, imageCheck, aiUsed: Boolean(guard) }))
      return response.json(rejected(reason, guard ? 'ai' : 'device', imageCheck ? { imageCheck: { subject: imageCheck.subject, quality: imageCheck.quality } } : {}))
    }
    // "My son has fever": a sign is written, but not of a bird. Without the AI the word list decides.
    const offTopic = !photoOk && offTopicReason(lexicon, symptoms, offline)
    if (guard ? !photo && !guard.aboutPoultry && (!usableText || offTopic === 'other_subject') : offTopic) {
      logResearch(request, researchRow(input, { guardrail: guard ? 'rejected_ai' : 'rejected_unverified', rejectReason: 'not_poultry', aiUsed: Boolean(guard) }))
      return response.json(rejected('off_topic', guard ? 'ai' : 'device'))
    }

    // 2. Machine learning, only on an accepted photo.
    const [{ index: diseaseIndex, source: diseaseSource }, reference] = await Promise.all([getDiseases(), getReference()])
    const imageResult = photoOk && onDevice.predictions.length ? evaluateImagePredictions(onDevice.predictions) : null
    // It learned no duck disease.
    const imageSignal = imageResult && !duck ? imageModelSignal({ diseaseIndex, imageResult, subject: imageCheck.subject }) : null

    // 3. AI + PoultryMedix database.
    const clinical = scoreSigns(lexicon, read, { ...context, duck })
    const modelNamed = imageSignal?.sure && imageSignal.slug !== 'healthy' ? imageSignal.slug : null
    const candidates = [...new Set([...(imageSignal && imageSignal.slug !== 'healthy' ? [imageSignal.slug] : []), ...clinical.slice(0, 4).map((item) => item.slug)])]
    let reasoning = null
    let evidence = []
    let external = null
    if (guard && (signs.length || guard.otherSigns.length || modelNamed)) {
      try {
        evidence = buildDatabaseEvidence({ reference, passages: await passagesFor(reference, candidates.slice(0, 3)) })
        const prompt = reasonPrompt({ reference, lexicon, evidence, signs, absent: read.absent, otherSigns: guard.otherSigns, observations: photoOk ? guard.observationsEn : [], context: { ...context, species: duck ? 'duck' : context.species }, imageSignal, candidates, role })
        reasoning = (await askReason([{ text: prompt }], json, (raw) => readReasoning(parseJsonResponse(raw), { reference, lexicon, evidence, signs, context, duck, modelSlug: modelNamed, modelPercent: imageSignal ? Math.round(imageSignal.confidence * 100) : null }))).value
      } catch (error) {
        console.warn('[dx] AI reasoning unavailable; using the sign match only.', error.message)
      }
    }
    const decided = decideDifferentials({ diseaseIndex, clinical, imageSignal, ai: reasoning?.differentials || null })

    // 4. Outside the database, from verified references only.
    const wantsOutside = Boolean(reasoning?.outside) && !decided.some((item) => item.level === 'likely')
    if (wantsOutside) {
      try {
        external = await lookOutside(reasoning.outside, [...signs.map((code) => signLabel(lexicon, code)), ...guard.otherSigns], role)
      } catch (error) {
        console.warn('[dx] Verified-reference lookup unavailable.', error.message)
      }
    }

    // Without a differential there is nothing to cite: the summary is only advice to describe more.
    const compact = compactEvidence(evidence, decided.length ? reasoning?.cited || [] : [])
    const bn = language === 'bn'
    const labels = (codes) => codes.map((code) => ({ code, en: signLabel(lexicon, code, 'en'), bn: signLabel(lexicon, code, 'bn') }))
    const differentials = decided.map((item) => {
      const matched = labels(item.signs)
      const reasoning_en = compact.renumber(item.reasoning_en)
      const reasoning_bn = compact.renumber(item.reasoning_bn)
      return { ...item, matched, matchedSigns: matched.map((sign) => (bn ? sign.bn : sign.en)), reasoning_en, reasoning_bn, reasoning: bn ? reasoning_bn : reasoning_en, evidence: item.evidence.map((id) => compact.map.get(id)).filter(Boolean) }
    })
    const alerts = biosecurityAlerts({ differentials, signCodes: signs, clinical })
    const summary_en = compact.renumber(reasoning?.summaryEn)
    const summary_bn = compact.renumber(reasoning?.summaryBn)
    const observations_en = photoOk ? guard.observationsEn : []
    const observations_bn = photoOk ? guard.observationsBn : []
    const determined = differentials.some((item) => item.level !== 'less_likely')
    const askMore = !determined || reasoning?.enough === false || !differentials.some((item) => item.level === 'likely')
    const aiQuestions = (reasoning?.questionsEn || []).map((en, index) => ({ en, bn: reasoning.questionsBn[index] })).filter((q) => q.en && q.bn)
    const questions = askMore ? (aiQuestions.length ? aiQuestions : followUpQuestions(lexicon, read)) : []

    const modelUsed = imageSignal?.slug === 'healthy' || decided.some((item) => item.signals.image != null)
    const aiUsed = Boolean(guard)
    const logged = await logResearch(request, researchRow(input, {
      guardrail: !image ? 'no_image' : photoOk ? 'accepted' : guard ? 'rejected_ai' : 'rejected_unverified',
      rejectReason: photoIgnored,
      imageCheck,
      differentials,
      alerts,
      aiUsed,
    }))
    const step = (code, ok, skipped = false) => ({ code, status: skipped ? 'skipped' : ok ? 'done' : 'unavailable' })
    return response.json({
      status: 'ok',
      saved: Boolean(logged),
      logId: logged?.id || null,
      imageCheck: photoOk ? imageCheck : null,
      photoIgnored,
      photoScores: photoOk ? photoModelScores({ diseaseIndex, imageResult, subject: imageCheck.subject, duck }) : null,
      imageModel: imageSignal?.sure ? { status: imageSignal.slug === 'healthy' ? 'healthy' : 'disease', slug: imageSignal.slug, top: { disease: imageResult.top.disease, confidence: imageSignal.confidence } } : imageResult ? { status: 'inconclusive' } : null,
      understood: { language: guard?.language || '', signs: labels(signs), absent: labels(read.absent), other: guard?.otherSigns || [] },
      differentials,
      determined,
      external,
      evidence: compact.evidence,
      alerts,
      observations: bn ? observations_bn : observations_en,
      observations_en,
      observations_bn,
      summary: bn ? summary_bn : summary_en,
      summary_en,
      summary_bn,
      questions,
      escalate: shouldEscalate({ differentials, alerts }),
      stages: [
        step('guard', Boolean(guard)),
        photoOk && imageResult && !modelUsed ? { code: 'ml', status: 'inconclusive' } : step('ml', modelUsed, !photoOk),
        step('database', true),
        step('ai', Boolean(reasoning), Boolean(guard) && !signs.length && !guard.otherSigns.length && !modelNamed),
        ...(wantsOutside ? [step('external', Boolean(external))] : []),
      ],
      sources: [
        `PoultryMedix disease reference (${diseaseSource === 'supabase' ? 'Supabase diseases table' : 'offline copy'})`,
        ...(modelUsed ? [`On-device image model (${MODEL_VERSION}), used only after the AI photo check`] : []),
        ...(reasoning ? ['AI reasoning over the PoultryMedix database (citations checked)'] : []),
      ],
      aiUsed,
      needsAiButUnavailable: !guard || ((signs.length > 0 || Boolean(modelNamed)) && !reasoning),
    })
  })
}
