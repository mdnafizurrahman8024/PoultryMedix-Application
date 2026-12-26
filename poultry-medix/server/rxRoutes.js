/**
 * Phase 2 — Module A server: prescription OCR, manual drug search and withdrawal audit.
 *
 *   POST /api/rx/extract     image/PDF prescription or packet → OCR → deterministic KB match → audit
 *   POST /api/rx/withdrawal  typed medicine name (manual search) → deterministic KB match → audit
 *   POST /api/prescription-scan  legacy alias of /api/rx/extract (flock context optional)
 *
 * Audit tiers per antimicrobial:
 *   0. BANNED (DGDA) from regulatory_status (colistin, nitrofurans, chloramphenicol)
 *   1. Bangladesh baseline withdrawal rows (withdrawal_periods, jurisdiction BD-DGDA/DLS)
 *   2. Supabase document evidence (uploaded books / guidelines)
 *   3. Free official online references (DailyMed / US-FDA labels, PubMed) — badge "Pending Vet Verification"
 *   4. "No confirmed withdrawal period found"
 * Tiers 2–4 also queue the drug in withdrawal_lookup_queue for veterinary review (background).
 *   POST /api/rx/use         after a check for treatment: given or not, days, birds
 *
 * Only a check the user made to treat birds (context.purpose = 'treatment') counts in research. With
 * infoOnly ('just to learn') no flock context is needed and nothing is logged. Clients from before the
 * question send no purpose: their rows are kept for the user but not counted.
 */
import {
  LOCATION_SOURCES,
  PRESCRIBER_TYPES,
  PRODUCTION_TYPES,
  alert,
  auditAntimicrobial,
  matchMedicine,
  previewMatch,
  normalizeName,
  summarizeAudit,
} from '../src/lib/rxAudit.js'
import { bannedInBangladesh, findOnlineWithdrawalReferences, ONLINE_REFERENCE_BADGE } from './withdrawalFallback.js'
import { findOnlineNameSuggestions } from './onlineNameLookup.js'
import { randomUUID } from 'node:crypto'
import { parseRxUse } from '../src/lib/rxUse.js'

const STATUS_RANK = ['banned_bd', 'unknown_drug', 'not_found', 'online_reference', 'document_evidence', 'kb_bd', 'not_antimicrobial']

function speciesFor(productionType) {
  if (productionType === 'duck') return 'duck'
  if (productionType === 'quail') return 'quail'
  return 'chicken'
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** Validates the flock context. required=false only for the legacy /api/prescription-scan route. */
export function parseRxContext(raw, { required = true } = {}) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const prescribedBy = PRESCRIBER_TYPES.includes(input.prescribedBy) ? input.prescribedBy : null
  const productionType = PRODUCTION_TYPES.includes(input.productionType) ? input.productionType : null
  const targetDisease = text(input.targetDisease, 300)
  // Required: who gave the medicine and the bird type. Signs / suspected disease are optional.
  if (required && (!prescribedBy || !productionType)) {
    return { ok: false, error: 'Tell us who gave the medicine and the bird type before checking.' }
  }
  const location = input.location && typeof input.location === 'object' ? input.location : {}
  const lat = Number(location.latitude)
  const lng = Number(location.longitude)
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && lat >= 20.3 && lat <= 26.85 && lng >= 87.9 && lng <= 92.9
  return {
    ok: true,
    context: {
      prescribedBy,
      productionType,
      species: productionType ? speciesFor(productionType) : null,
      purpose: input.purpose === 'treatment' ? 'treatment' : null,
      targetDisease: targetDisease || null,
      platform: ['web', 'android'].includes(input.platform) ? input.platform : null,
      appLanguage: input.appLanguage === 'bn' ? 'bn' : 'en',
      location: {
        latitude: hasPoint ? Math.round(lat * 1000) / 1000 : null, // ~110 m: enough for regional AMR maps
        longitude: hasPoint ? Math.round(lng * 1000) / 1000 : null,
        source: LOCATION_SOURCES.includes(location.source) ? location.source : (hasPoint ? 'map_pin' : 'none'),
        division: text(location.division, 80) || null,
        district: text(location.district, 80) || null,
        upazila: text(location.upazila, 80) || null,
        unionName: text(location.unionName, 120) || null,
        uloName: text(location.uloName, 200) || null,
      },
    },
  }
}

export function registerRxRoutes(app, deps) {
  const {
    requireAiUser, requireSignedInUser, getKnowledgeBase, geminiGenerate, parseJsonResponse, sendGeminiError,
    createGeminiEmbedding, matchVeterinaryDocs, supabaseUrl, supabaseAnonKey, maxFileBytes, geminiConfigured,
  } = deps
  const queuedToday = new Map()

  async function supabaseInsert(table, row, authorizationHeader) {
    if (!authorizationHeader || !supabaseUrl) return
    const response = await fetch(`${supabaseUrl}/rest/v1/${table}`, {
      method: 'POST',
      headers: { apikey: supabaseAnonKey, authorization: authorizationHeader, 'content-type': 'application/json', prefer: 'return=minimal' },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw new Error(`${table} insert returned ${response.status}: ${(await response.text()).slice(0, 200)}`)
  }

  /** Background vet-review queue (never blocks or fails the user's request). */
  function queueForReview(request, { genericName, antimicrobialId = null, requestSource, onlineResult = [] }) {
    if (!request.authorizationHeader || !genericName) return
    const key = `${request.userId}:${normalizeName(genericName)}:${new Date().toISOString().slice(0, 10)}`
    if (queuedToday.has(key)) return
    queuedToday.set(key, true)
    if (queuedToday.size > 5000) queuedToday.clear()
    supabaseInsert('withdrawal_lookup_queue', {
      generic_name: genericName.slice(0, 160),
      antimicrobial_id: antimicrobialId,
      request_source: requestSource,
      online_result: onlineResult.slice(0, 4).map(({ label, url, provider, jurisdiction, withdrawalPeriod }) => ({ label, url, provider, jurisdiction, withdrawalPeriod })),
    }, request.authorizationHeader).catch((error) => console.warn('[rx] Review queue insert failed.', error.message))
  }

  async function findDocumentEvidence(genericName, authorizationHeader) {
    let found
    try {
      found = await matchVeterinaryDocs(await createGeminiEmbedding(`${genericName} poultry chicken drug withdrawal period meat eggs`), authorizationHeader, 0.5, 8)
    } catch (error) {
      console.warn('[rx] Document search failed for one medicine.', error.message)
      return []
    }
    const stem = genericName.split(/\s+/)[0].replace(/[^\p{L}\p{N}]/gu, '')
    const sources = []
    for (const row of found) {
      const metadata = row.metadata && typeof row.metadata === 'object' ? row.metadata : {}
      if (typeof row.content !== 'string' || !row.content.trim() || !stem || !new RegExp(stem, 'iu').test(row.content)) continue
      const evidence = row.content.split(/\r?\n|(?<=[.!?])\s+/u).map((part) => part.trim())
        .filter((part) => /(withdrawal|withholding|withdraw|withhold)/i.test(part)
          && /(\d+(?:\.\d+)?\s*(?:hours?|days?|weeks?)|zero\s+days?|not\s+permitted|prohibited|not\s+for\s+layers)/i.test(part))
        .slice(0, 4)
      if (!evidence.length) continue
      const label = metadata.source || metadata.title || metadata.source_file || metadata.file_name || metadata.book_name || 'Supabase documents'
      if (!sources.some((source) => source.label === label)) {
        sources.push({ label, page: metadata.page ?? metadata.page_number ?? null, withdrawalPeriod: evidence.join('\n'), provider: 'Supabase documents', jurisdiction: 'Local knowledge base' })
      }
    }
    return sources
  }

  /** Audits one antimicrobial through tiers 0–4. */
  async function auditOne(request, antimicrobial, context, requestSource) {
    const audit = auditAntimicrobial(antimicrobial, { productionType: context.productionType || '' })
    const base = {
      slug: antimicrobial.slug,
      genericName: antimicrobial.generic_name,
      drugClass: antimicrobial.drug_class || null,
      relevantTissues: audit.relevantTissues,
      withdrawal: audit.withdrawal,
      alerts: audit.alerts,
      sources: [],
      badge: null,
    }
    if (audit.status === 'banned_bd') {
      return { ...base, status: 'banned_bd', jurisdiction: 'BD-DGDA/DLS', summary: { en: summarizeAudit(audit, 'en'), bn: summarizeAudit(audit, 'bn') } }
    }
    if (audit.status === 'kb_bd') {
      return {
        ...base, status: 'kb_bd', jurisdiction: 'BD-DGDA/DLS',
        summary: { en: summarizeAudit(audit, 'en'), bn: summarizeAudit(audit, 'bn') },
        sources: [{ label: 'Bangladesh Standard: DIMS Vet / MedEx (BD baseline)', provider: 'PoultryMedix knowledge base', jurisdiction: 'BD-DGDA/DLS', page: null }],
      }
    }
    const documents = await findDocumentEvidence(antimicrobial.generic_name, request.authorizationHeader)
    if (documents.length) {
      queueForReview(request, { genericName: antimicrobial.generic_name, antimicrobialId: antimicrobial.id || null, requestSource, onlineResult: documents })
      return { ...base, status: 'document_evidence', jurisdiction: 'Local knowledge base', sources: documents, summary: { en: documents[0].withdrawalPeriod, bn: documents[0].withdrawalPeriod } }
    }
    const online = await findOnlineWithdrawalReferences(antimicrobial.generic_name)
    queueForReview(request, { genericName: antimicrobial.generic_name, antimicrobialId: antimicrobial.id || null, requestSource, onlineResult: online })
    if (online.length) {
      return { ...base, status: 'online_reference', jurisdiction: online[0].jurisdiction, sources: online, badge: ONLINE_REFERENCE_BADGE, summary: { en: online[0].withdrawalPeriod, bn: online[0].withdrawalPeriod } }
    }
    return { ...base, status: 'not_found', jurisdiction: null, alerts: [...base.alerts, alert('no_withdrawal_data')], summary: { en: alert('no_withdrawal_data').message_en, bn: alert('no_withdrawal_data').message_bn } }
  }

  /** Full result for one written medicine name. aiGenerics: AI-suggested generics, used only if the KB has no match. */
  async function auditMedicineName(request, { name, strength = '', legibility = null, onlineGenerics = [] }, context, requestSource, index, aiGenerics = []) {
    let match = matchMedicine(index, name)
    const extraAlerts = []
    if (match.method === 'none' && aiGenerics.length) {
      for (const generic of aiGenerics) {
        const candidate = matchMedicine(index, generic)
        if (candidate.method !== 'none') {
          match = { ...candidate, method: 'ai_resolved', confidence: 'low' }
          extraAlerts.push(alert('ai_resolved_name'))
          break
        }
      }
    }
    // A brand the user accepted from an online suggestion (confirmation screen): audit its generic.
    if (match.method === 'none' && onlineGenerics.length) {
      for (const generic of onlineGenerics) {
        const candidate = matchMedicine(index, generic)
        if (candidate.method !== 'none') {
          match = { ...candidate, method: 'online_resolved', confidence: 'low' }
          extraAlerts.push(alert('online_resolved_name'))
          break
        }
      }
    }

    const product = match.product
    const result = {
      inputName: name,
      tradeName: name,
      strength,
      legibility,
      match: {
        method: match.method,
        confidence: match.confidence,
        productSlug: product?.slug || null,
        tradeNames: product?.trade_names || [],
        companies: product?.companies || [],
        category: product?.category || null,
        genericLabel: product?.generic_label || null,
      },
      isAntimicrobial: match.antimicrobials.length ? true : (product ? Boolean(product.is_antimicrobial) : null),
      antimicrobials: [],
      alerts: [...extraAlerts],
    }

    if (match.method === 'none') {
      // Safety net: a banned generic written under an unknown brand (or suggested by AI) is still BANNED.
      const bannedName = [name, ...aiGenerics].map(bannedInBangladesh).find(Boolean)
      if (bannedName) {
        const bannedEntry = [...index.antimicrobialsBySlug.values()].find((item) => item.bd_status === 'banned' && bannedInBangladesh(item.generic_name) === bannedName)
        if (bannedEntry) {
          result.isAntimicrobial = true
          result.antimicrobials.push(await auditOne(request, bannedEntry, context, requestSource))
          return finalize(result, { status: 'banned_bd', genericNames: [bannedEntry.generic_name], sources: [], jurisdiction: 'BD-DGDA/DLS', summary: result.antimicrobials[0].summary })
        }
        result.alerts.push(alert('banned_dgda'))
        return finalize(result, { status: 'banned_bd', genericNames: [bannedName], sources: [], jurisdiction: 'BD-DGDA/DLS', summary: { en: 'BANNED (DGDA) — do not use', bn: 'নিষিদ্ধ (DGDA) — ব্যবহার করবেন না' } })
      }
      // Not in the knowledge base: try online references for any AI-suggested generic, queue for review.
      let online = []
      for (const generic of aiGenerics.slice(0, 2)) {
        online = await findOnlineWithdrawalReferences(generic)
        if (online.length) break
      }
      queueForReview(request, { genericName: aiGenerics[0] || name, requestSource, onlineResult: online })
      result.alerts.push(alert('unknown_drug'))
      if (aiGenerics.length) result.alerts.push(alert('ai_resolved_name'))
      return finalize(result, {
        status: online.length ? 'online_reference' : 'unknown_drug',
        genericNames: aiGenerics,
        sources: online,
        badge: online.length ? ONLINE_REFERENCE_BADGE : null,
        jurisdiction: online[0]?.jurisdiction || null,
        summary: online.length ? { en: online[0].withdrawalPeriod, bn: online[0].withdrawalPeriod } : { en: alert('unknown_drug').message_en, bn: alert('unknown_drug').message_bn },
      })
    }

    if (!match.antimicrobials.length) {
      return finalize(result, { status: 'not_antimicrobial', genericNames: product?.generic_label ? [product.generic_label] : [], sources: [], summary: { en: 'Not an antimicrobial: no antibiotic withdrawal period applies. Follow the product label.', bn: 'অ্যান্টিমাইক্রোবিয়াল নয়: অ্যান্টিবায়োটিক উইথড্রয়াল প্রযোজ্য নয়। পণ্যের লেবেল মানুন।' } })
    }

    for (const antimicrobial of match.antimicrobials) {
      result.antimicrobials.push(await auditOne(request, antimicrobial, context, requestSource))
    }
    const worst = [...result.antimicrobials].sort((a, b) => STATUS_RANK.indexOf(a.status) - STATUS_RANK.indexOf(b.status))[0]
    return finalize(result, {
      status: worst.status,
      genericNames: result.antimicrobials.map((item) => item.genericName),
      sources: result.antimicrobials.flatMap((item) => item.sources),
      badge: worst.badge,
      jurisdiction: worst.jurisdiction,
      summary: {
        en: result.antimicrobials.map((item) => (result.antimicrobials.length > 1 ? `${item.genericName}: ${item.summary.en}` : item.summary.en)).join('\n'),
        bn: result.antimicrobials.map((item) => (result.antimicrobials.length > 1 ? `${item.genericName}: ${item.summary.bn}` : item.summary.bn)).join('\n'),
      },
    })
  }

  /** Adds the flattened fields older clients read (withdrawalStatus, withdrawalPeriod, …). */
  function finalize(result, { status, genericNames, sources, badge = null, jurisdiction = null, summary }) {
    const alerts = [...new Map([...result.alerts, ...result.antimicrobials.flatMap((item) => item.alerts)].map((item) => [item.code, item])).values()]
    const banned = alerts.find((item) => item.code === 'banned_dgda')
    return {
      ...result,
      alerts,
      genericNames,
      confidence: result.match.confidence === 'none' ? 'low' : result.match.confidence,
      withdrawalStatus: status,
      withdrawalSummary: summary,
      withdrawalPeriod: status === 'banned_bd' || status === 'unknown_drug' || status === 'not_found' ? null : summary.en,
      bannedNote: banned ? banned.message_en : null,
      badge,
      jurisdiction,
      sources,
    }
  }

  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  /** The single writer of prescription_analysis_logs. Returns the id of the saved row, or null. */
  async function logAnalysis(request, context, { requestSource, fileName = null, transcription = '', searchQuery = null, medicines }) {
    if (!request.authorizationHeader || !request.userId || request.isDevGuest) return null
    const generics = [...new Set(medicines.flatMap((item) => item.antimicrobials.map((am) => am.genericName)))]
    // The client may pass its own record id (so device history and the database row match) and the
    // storage path of the image it already uploaded; the path must sit in the caller's own folder.
    const recordId = typeof request.body?.recordId === 'string' && UUID_PATTERN.test(request.body.recordId) ? request.body.recordId : randomUUID()
    const imagePath = typeof request.body?.imagePath === 'string'
      && request.body.imagePath.startsWith(`${request.userId}/prescription-scans/`)
      && !request.body.imagePath.includes('..')
      && request.body.imagePath.length <= 400 ? request.body.imagePath : null
    const row = {
      id: recordId,
      image_path: imagePath,
      user_id: request.userId,
      request_source: requestSource,
      file_name: fileName,
      transcription: transcription.slice(0, 12_000),
      medicines: medicines.map((item) => ({
        name: item.inputName,
        ...(item.ocrName && item.ocrName !== item.inputName ? { ocr_name: item.ocrName } : {}),
        match: item.match.method,
        generics: item.genericNames,
        status: item.withdrawalStatus,
        category: item.match.category || (item.antimicrobials.length ? (/anticoccidial/i.test(item.antimicrobials[0].drugClass || '') ? 'anticoccidial' : 'antibiotic') : null),
        antimicrobial: Boolean(item.isAntimicrobial),
        alerts: item.alerts.map((a) => a.code),
      })),
      sources: [...new Map(medicines.flatMap((item) => item.sources).map((source) => [source.label, { label: source.label, url: source.url || null, provider: source.provider }])).values()],
      platform: context.platform,
      app_language: context.appLanguage,
      prescribed_by: context.prescribedBy,
      target_disease: context.targetDisease,
      species: context.species,
      production_type: context.productionType,
      search_query: searchQuery,
      latitude: context.location.latitude,
      longitude: context.location.longitude,
      location_source: context.location.source,
      division: context.location.division,
      district: context.location.district,
      upazila: context.location.upazila,
      union_name: context.location.unionName,
      ulo_name: context.location.uloName,
      antimicrobial_generics: generics,
      banned_drug_detected: medicines.some((item) => item.withdrawalStatus === 'banned_bd'),
      withdrawal_statuses: [...new Set(medicines.map((item) => item.withdrawalStatus))],
      alerts: [...new Set(medicines.flatMap((item) => item.alerts.map((a) => a.code)))],
    }
    try {
      try {
        await supabaseInsert('prescription_analysis_logs', context.purpose ? { ...row, purpose: context.purpose } : row, request.authorizationHeader)
      } catch (error) {
        // The database does not have the purpose column yet: keep the user's record without it.
        if (!context.purpose || !/purpose/.test(error.message)) throw error
        await supabaseInsert('prescription_analysis_logs', row, request.authorizationHeader)
      }
      return recordId
    } catch (error) {
      console.warn('[rx] Analysis log insert failed.', error.message)
      return null
    }
  }

  // -------------------------------------------------------------------------------------------
  // Prescription OCR
  // -------------------------------------------------------------------------------------------
  async function extractHandler(request, response, { contextRequired }) {
    const parsed = parseRxContext(request.body?.context, { required: contextRequired && request.body?.infoOnly !== true })
    if (!parsed.ok) return response.status(400).json({ error: parsed.error, code: 'context_required' })
    const { context } = parsed
    const { name, mimeType } = request.body || {}
    const submitted = request.body?.data
    const data = typeof submitted === 'string' ? submitted.replace(/^data:[^;,]+;base64,/i, '') : submitted
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mimeType) || typeof data !== 'string' || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      return response.status(400).json({ error: 'Upload a readable PDF, JPG, PNG, or WEBP prescription.' })
    }
    if (Math.floor(data.length * 3 / 4) > maxFileBytes) return response.status(413).json({ error: 'The prescription must be 8 MB or smaller.' })
    if (!geminiConfigured()) return response.status(503).json({ error: 'Prescription scanning is not configured on this server.' })
    const fileName = typeof name === 'string' ? name.slice(0, 255) : 'prescription'

    let extracted
    try {
      const visionText = await geminiGenerate([
        { text: 'Read this poultry veterinary prescription, medicine packet, or handwritten drug note. Transcribe the medicine lines and list each medicine exactly as written (trade/brand or generic name). Return JSON only: {"transcription":"...","medicines":[{"name":"...","strength":"...","legibility":0.0}]}. strength is only the concentration of the product itself, written with its name (for example "20%" or "100 mg/ml"). Leave strength empty for anything that tells how to give the medicine: amounts after Sig, grams or ml per litre of water, times a day, number of days. Ignore letters and digits that were crossed out or scribbled over. legibility is 0-1 for how clearly the name is written; use 0.6 or less when a letter was corrected or could be read in two ways. Do not guess unreadable text; omit it instead. Do not add medicines that are not written.' },
        { inlineData: { mimeType, data } },
      ], { responseMimeType: 'application/json' })
      extracted = parseJsonResponse(visionText)
    } catch (error) {
      if (error instanceof SyntaxError) return response.status(502).json({ error: 'The prescription could not be read reliably. Please try a clearer image or PDF.' })
      return sendGeminiError(response, error, 'Prescription analysis could not be completed.')
    }

    const lines = (Array.isArray(extracted.medicines) ? extracted.medicines : [])
      .map((item) => ({
        name: text(item?.name || item?.tradeName, 120),
        strength: text(item?.strength, 80),
        legibility: Number.isFinite(Number(item?.legibility)) ? Math.max(0, Math.min(1, Number(item.legibility))) : null,
      }))
      .filter((item) => item.name)
      .slice(0, 12)
    const transcription = typeof extracted.transcription === 'string' ? extracted.transcription.slice(0, 12_000) : ''
    if (!lines.length) {
      return response.json({ fileName, transcription, medicines: [], message: 'No medicine names could be reliably identified.', sources: [] })
    }

    const { index, source: kbSource } = await getKnowledgeBase()
    // AI generic suggestions only for names the knowledge base cannot match (flagged in the result).
    const unmatched = lines.filter((line) => matchMedicine(index, line.name).method === 'none')
    const aiGenericsByName = new Map()
    if (unmatched.length) {
      try {
        const resolutionText = await geminiGenerate([{ text: [
          'Resolve these poultry medicine trade names to their active generic/INN names.',
          'Do not guess ambiguous brands. Return JSON only: {"medicines":[{"name":"...","genericNames":["..."]}]}.',
          'If uncertain, return an empty genericNames array for that name.',
          JSON.stringify(unmatched.map(({ name: medicineName, strength }) => ({ name: medicineName, strength }))),
        ].join('\n') }], { responseMimeType: 'application/json' })
        for (const item of parseJsonResponse(resolutionText).medicines || []) {
          const generics = (Array.isArray(item?.genericNames) ? item.genericNames : []).filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim().slice(0, 120)).slice(0, 3)
          if (typeof item?.name === 'string') aiGenericsByName.set(item.name.trim().toLowerCase(), generics)
        }
      } catch (error) {
        console.warn('[rx] AI generic suggestion unavailable.', error.message)
      }
    }

    // Confirmation step (web): return what was read, with a preview of each database match, and
    // audit nothing yet. The user corrects the names, then POST /api/rx/confirm audits and logs.
    if (request.body?.confirmFirst === true) {
      return response.json({
        stage: 'confirm',
        fileName,
        transcription,
        knowledgeBase: kbSource,
        lines: await Promise.all(lines.map(async (line) => {
          const preview = previewMatch(index, line.name)
          // Not in the BD database: add online spelling / brand → generic suggestions (US references).
          if (preview.method === 'none') preview.onlineSuggestions = await findOnlineNameSuggestions(line.name)
          return { ...line, aiGenerics: aiGenericsByName.get(line.name.toLowerCase()) || [], preview }
        })),
      })
    }
    return auditAndRespond(request, response, context, { lines, aiGenericsByName, fileName, transcription, index, kbSource })
  }

  async function auditAndRespond(request, response, context, { lines, aiGenericsByName, fileName, transcription, index, kbSource }) {
    const medicines = []
    for (const line of lines) {
      const result = await auditMedicineName(request, line, context, 'prescription_scan', index, aiGenericsByName.get(line.name.toLowerCase()) || [])
      medicines.push(line.ocrName ? { ...result, ocrName: line.ocrName } : result)
    }
    const infoOnly = request.body?.infoOnly === true
    const recordId = infoOnly ? null : await logAnalysis(request, context, { requestSource: 'image_scan', fileName, transcription, medicines })
    return response.json({
      saved: Boolean(recordId),
      recordId,
      infoOnly,
      fileName,
      transcription,
      context: { prescribedBy: context.prescribedBy, productionType: context.productionType, targetDisease: context.targetDisease },
      knowledgeBase: kbSource,
      medicines,
      sources: [...new Map(medicines.flatMap((item) => item.sources).map((source) => [source.label, source])).values()],
    })
  }

  app.post('/api/rx/extract', requireAiUser, (request, response, next) => extractHandler(request, response, { contextRequired: true }).catch(next))
  app.post('/api/prescription-scan', requireAiUser, (request, response, next) => extractHandler(request, response, { contextRequired: false }).catch(next))

  // Suggestions while the user edits a name on the confirmation screen: local database first,
  // then online references when the name is not in it. No AI call, so no AI quota.
  app.post('/api/rx/suggest', requireSignedInUser, async (request, response, next) => {
    try {
      const name = text(request.body?.name, 80)
      if (name.length < 3) return response.json({ name, preview: { method: 'none', suggestions: [], onlineSuggestions: [] } })
      const { index } = await getKnowledgeBase()
      const preview = previewMatch(index, name)
      preview.onlineSuggestions = preview.method === 'none' ? await findOnlineNameSuggestions(name) : []
      return response.json({ name, preview })
    } catch (error) {
      return next(error)
    }
  })

  // Confirmed names from the confirmation screen → audit + log. No AI call, so no AI quota.
  app.post('/api/rx/confirm', requireSignedInUser, async (request, response, next) => {
    try {
      const parsed = parseRxContext(request.body?.context, { required: request.body?.infoOnly !== true })
      if (!parsed.ok) return response.status(400).json({ error: parsed.error, code: 'context_required' })
      const submitted = Array.isArray(request.body?.medicines) ? request.body.medicines : []
      const lines = submitted
        .map((item) => {
          const name = text(item?.name, 120)
          const ocrName = text(item?.ocrName, 120)
          const legibility = Number(item?.legibility)
          const acceptedOnline = text(item?.suggestedName, 120) === name && name.length > 0
          return {
            name,
            ocrName: ocrName || null,
            strength: text(item?.strength, 80),
            onlineGenerics: acceptedOnline && Array.isArray(item?.suggestedGenerics)
              ? item.suggestedGenerics.filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim().slice(0, 120)).slice(0, 3)
              : [],
            legibility: ocrName && ocrName === name && Number.isFinite(legibility) ? Math.max(0, Math.min(1, legibility)) : null,
            // AI suggestions apply only to a name the user left unchanged.
            aiGenerics: ocrName && ocrName === name && Array.isArray(item?.aiGenerics)
              ? item.aiGenerics.filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim().slice(0, 120)).slice(0, 3)
              : [],
          }
        })
        .filter((item) => item.name.length >= 2)
        .slice(0, 12)
      if (!lines.length) return response.status(400).json({ error: 'Add at least one medicine name to check.' })
      const { index, source: kbSource } = await getKnowledgeBase()
      const aiGenericsByName = new Map(lines.map((line) => [line.name.toLowerCase(), line.aiGenerics]))
      return await auditAndRespond(request, response, parsed.context, {
        lines,
        aiGenericsByName,
        fileName: text(request.body?.fileName, 255) || 'prescription',
        transcription: text(request.body?.transcription, 12_000),
        index,
        kbSource,
      })
    } catch (error) {
      return next(error)
    }
  })

  // Was the medicine given? Saved on the user's own treatment record. No AI call, so no AI quota.
  app.post('/api/rx/use', requireSignedInUser, async (request, response, next) => {
    try {
      const recordId = request.body?.recordId
      const use = parseRxUse(request.body)
      if (!use) return response.status(400).json({ error: 'Check the number of days and birds.' })
      if (request.isDevGuest || !request.authorizationHeader || !supabaseUrl || !UUID_PATTERN.test(String(recordId || ''))) return response.json({ saved: false })
      const reply = await fetch(`${supabaseUrl}/rest/v1/rpc/rx_record_use`, {
        method: 'POST',
        headers: { apikey: supabaseAnonKey, authorization: request.authorizationHeader, 'content-type': 'application/json' },
        body: JSON.stringify({ p_record: recordId, p_status: use.status, p_birds: use.birds, p_medicines: use.medicines }),
        signal: AbortSignal.timeout(8000),
      })
      if (!reply.ok) {
        console.warn('[rx] Medicine use was not saved.', reply.status, (await reply.text()).slice(0, 200))
        return response.json({ saved: false })
      }
      return response.json({ saved: (await reply.json()) === true })
    } catch (error) {
      return next(error)
    }
  })

  // -------------------------------------------------------------------------------------------
  // Manual drug search
  // -------------------------------------------------------------------------------------------
  app.post('/api/rx/withdrawal', requireSignedInUser, async (request, response, next) => {
    try {
      const query = text(request.body?.query, 120)
      if (query.length < 2) return response.status(400).json({ error: 'Type a medicine (brand or generic) name.' })
      // infoOnly: a 'just viewing info' lookup — no flock context needed and never written to
      // prescription_analysis_logs (it is not antibiotic use on a flock).
      const infoOnly = request.body?.infoOnly === true
      const parsed = parseRxContext(request.body?.context, { required: !infoOnly })
      if (!parsed.ok) return response.status(400).json({ error: parsed.error, code: 'context_required' })
      const { index, source: kbSource } = await getKnowledgeBase()
      const result = await auditMedicineName(request, { name: query }, parsed.context, 'manual_search', index, [])
      const recordId = infoOnly ? null : await logAnalysis(request, parsed.context, { requestSource: 'manual_search', searchQuery: query, medicines: [result] })
      return response.json({ saved: Boolean(recordId), recordId, infoOnly, query, knowledgeBase: kbSource, result })
    } catch (error) {
      return next(error)
    }
  })
}
