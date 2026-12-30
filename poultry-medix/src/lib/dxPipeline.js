/**
 * Smart Disease Diagnosis pipeline rules (pure functions, shared by the gateway, the web app and the
 * golden tests; Dart port: lib/ml/dx_pipeline.dart + lib/ml/dx_signs.dart).
 *
 *   1. Guardrail: device pixel gate, then the AI guardrail on the gateway (is it a bird, droppings or
 *      a lesion, is it clear, which signs did the farmer describe in any language).
 *   2. Machine learning: the on-device classifier counts only when the AI guardrail accepted the
 *      photo, the classifier was trained on that kind of photo, and it is confident. It can support a
 *      disease but never name one alone as "possible" or "likely".
 *   3. PoultryMedix database: signs are matched to the disease reference (src/lib/dxSigns.js) and the
 *      AI reasons over those entries only.
 *   4. decideDifferentials() sets the final level by fixed rules, not by the AI.
 */

/** minHealthy: calling a sick bird healthy is the worst mistake, so "healthy" has a higher bar. */
export const IMAGE_GUARDRAIL = { minTopConfidence: 0.8, minMargin: 0.15, maxEntropy: 0.6, minHealthy: 0.93 }
export const RELEVANT_SUBJECTS = ['live_bird', 'droppings', 'necropsy_lesion']
export const IMAGE_SUBJECTS = [...RELEVANT_SUBJECTS, 'egg', 'feed_or_litter', 'not_poultry', 'unclear']
export const IMAGE_QUALITIES = ['clear', 'blurry', 'too_dark', 'too_far']

/** Rejection reasons (UI strings: dxReject_<code> in the locale files). */
export const REJECT_CODES = ['blank', 'tooSmall', 'document', 'grayscale', 'undecodable', 'not_poultry', 'unclear_subject', 'blurry', 'too_dark', 'too_far', 'unverified', 'off_topic']

// ------------------------------------------------------------------------------------------------
// 1. Pixel gate (same thresholds as the Android inspectImage)
// ------------------------------------------------------------------------------------------------
/**
 * data: RGBA bytes (canvas ImageData.data) of the centre-cropped square, width × height.
 * Returns { reason: null | 'blank' | 'document' | 'grayscale', paperFraction, meanSaturation, lumaStd }.
 */
export function inspectImagePixels(data, width, height) {
  const n = width * height
  if (!n) return { reason: 'tooSmall', paperFraction: 0, meanSaturation: 0, lumaStd: 0 }
  let paper = 0
  let dark = 0
  let satSum = 0
  let lumaSum = 0
  let lumaSq = 0
  for (let i = 0; i < n; i += 1) {
    const r = data[i * 4] / 255
    const g = data[i * 4 + 1] / 255
    const b = data[i * 4 + 2] / 255
    const maxC = Math.max(r, g, b)
    const minC = Math.min(r, g, b)
    const sat = maxC === 0 ? 0 : (maxC - minC) / maxC
    const luma = 0.299 * r + 0.587 * g + 0.114 * b
    satSum += sat
    lumaSum += luma
    lumaSq += luma * luma
    if (luma > 0.78 && sat < 0.12) paper += 1
    if (luma < 0.45) dark += 1
  }
  const paperFraction = paper / n
  const darkFraction = dark / n
  const meanSaturation = satSum / n
  const mean = lumaSum / n
  const lumaStd = Math.sqrt(Math.max(0, lumaSq / n - mean * mean)) * 255
  let reason = null
  if (lumaStd < 8) reason = 'blank'
  else if (paperFraction > 0.55 && meanSaturation < 0.1 && darkFraction > 0.004) reason = 'document'
  else if (meanSaturation < 0.035) reason = 'grayscale'
  return { reason, paperFraction, meanSaturation, lumaStd }
}

// ------------------------------------------------------------------------------------------------
// 2. Model guardrail (same rule as the Android TriageService.evaluate)
// ------------------------------------------------------------------------------------------------
/**
 * predictions: [{ disease, confidence }] — the classifier's full distribution (canonical names).
 * Returns { status: 'inconclusive' | 'healthy' | 'disease', ranked, top, margin, entropy }.
 * Only 'healthy' / 'disease' results may be shown or used as an image signal.
 */
export function evaluateImagePredictions(predictions) {
  const merged = new Map()
  for (const { disease, confidence } of predictions || []) {
    const value = Number(confidence)
    if (!disease || !Number.isFinite(value)) continue
    merged.set(disease, Math.max(merged.get(disease) || 0, value))
  }
  const ranked = [...merged.entries()].map(([disease, confidence]) => ({ disease, confidence })).sort((a, b) => b.confidence - a.confidence)
  if (!ranked.length) return { status: 'inconclusive', ranked: [], top: null, margin: 0, entropy: 1 }
  const top = ranked[0]
  const margin = top.confidence - (ranked[1]?.confidence || 0)
  const probs = (predictions || []).map((item) => Number(item.confidence)).filter((p) => Number.isFinite(p) && p > 0)
  const entropy = probs.length > 1 ? -probs.reduce((sum, p) => sum + p * Math.log(p), 0) / Math.log(probs.length) : 0
  let status
  if (top.confidence < IMAGE_GUARDRAIL.minTopConfidence || margin < IMAGE_GUARDRAIL.minMargin || entropy > IMAGE_GUARDRAIL.maxEntropy) status = 'inconclusive'
  else if (/^(not poultry|other or unclear)/i.test(top.disease)) status = 'inconclusive' // no bird or droppings, or a problem it was not taught: no claim
  else if (/^healthy/i.test(top.disease)) status = top.confidence >= IMAGE_GUARDRAIL.minHealthy ? 'healthy' : 'inconclusive'
  else status = 'disease'
  return { status, ranked, top, margin, entropy }
}

// ------------------------------------------------------------------------------------------------
// 3. Relevance decision (gateway)
// ------------------------------------------------------------------------------------------------
/**
 * imageCheck: Gemini's { relevant, subject, quality }. Strict: anything other than a clear photo of
 * a live bird / flock, droppings or a necropsy lesion is rejected.
 * Returns { accepted, reason: null | REJECT_CODE, subject, quality }.
 */
export function decideImageRelevance(imageCheck) {
  const subject = IMAGE_SUBJECTS.includes(imageCheck?.subject) ? imageCheck.subject : 'unclear'
  const quality = IMAGE_QUALITIES.includes(imageCheck?.quality) ? imageCheck.quality : 'blurry'
  if (subject === 'not_poultry' || (imageCheck?.relevant === false && !RELEVANT_SUBJECTS.includes(subject))) return { accepted: false, reason: 'not_poultry', subject, quality }
  if (!RELEVANT_SUBJECTS.includes(subject) || imageCheck?.relevant !== true) return { accepted: false, reason: 'unclear_subject', subject, quality }
  if (quality !== 'clear') return { accepted: false, reason: quality, subject, quality }
  return { accepted: true, reason: null, subject, quality }
}

// ------------------------------------------------------------------------------------------------
// Disease reference (Supabase `diseases`) and the clinical-sign index
// ------------------------------------------------------------------------------------------------
export function normalizeClinicalText(text) {
  return String(text || '').toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
}

/** Resolver: any name / alias / ML label / slug → the `diseases` row, or null. */
export function buildDiseaseIndex(diseases) {
  const byKey = new Map()
  for (const row of diseases || []) {
    for (const name of [row.slug?.replace(/_/g, ' '), row.name_en, row.ml_label, ...(row.aliases || [])]) {
      const key = normalizeClinicalText(name)
      if (key && !byKey.has(key)) byKey.set(key, row)
    }
    // "Infectious Bursal Disease (Gumboro)" → also "infectious bursal disease"
    const plain = normalizeClinicalText(String(row.name_en || '').replace(/\(.*?\)/g, ''))
    if (plain && !byKey.has(plain)) byKey.set(plain, row)
  }
  return {
    rows: diseases || [],
    resolve(name) {
      const key = normalizeClinicalText(name)
      if (!key) return null
      if (byKey.has(key)) return byKey.get(key)
      const plain = normalizeClinicalText(String(name).replace(/\(.*?\)/g, ''))
      return byKey.get(plain) || null
    },
  }
}

/**
 * What the classifier was trained on (vision v3, docs/VISION_MODEL.md), by kind of photo. It has no
 * necropsy photos and no chronic respiratory disease class. Bumblefoot is left out on purpose: the model
 * finds the ulcers but also calls healthy soles bumblefoot (9 of 10), so its word is not used until it has
 * learned healthy soles. The AI check and the signs still find bumblefoot. Review after every retraining.
 */
export const MODEL_SCOPE = {
  droppings: ['coccidiosis', 'salmonellosis', 'newcastle_disease', 'healthy'],
  live_bird: ['fowlpox', 'infectious_coryza', 'healthy'],
  necropsy_lesion: [],
}

/** From here (and below the 80% bar) the classifier only leans to a disease: see decideDifferentials(). */
export const MODEL_LEAN_MIN = 0.6

/**
 * The classifier's disease for an AI-accepted photo, or null: { slug, confidence, sure }.
 * sure: it passed the guardrail (80%, margin, entropy). Not sure: at least 60% for one disease.
 */
export function imageModelSignal({ diseaseIndex, imageResult, subject }) {
  if (!imageResult?.top) return null
  const label = imageResult.top.disease
  const sure = imageResult.status === 'disease' || imageResult.status === 'healthy'
  if (!sure && (/^healthy/i.test(label) || imageResult.top.confidence < MODEL_LEAN_MIN)) return null
  // "Healthy droppings" says nothing about a bird, and "Healthy bird" nothing about droppings.
  if ((/^healthy droppings/i.test(label) && subject !== 'droppings') || (/^healthy bird/i.test(label) && subject !== 'live_bird')) return null
  const slug = diseaseIndex.resolve(label)?.slug || (/^healthy/i.test(label) ? 'healthy' : null)
  if (!slug || !(MODEL_SCOPE[subject] || []).includes(slug)) return null
  return { slug, confidence: imageResult.top.confidence, sure }
}

const HEALTHY_LABELS = { droppings: { name_en: 'Healthy droppings', name_bn: 'সুস্থ পায়খানা' }, live_bird: { name_en: 'Healthy bird', name_bn: 'সুস্থ পাখি' } }

/**
 * What the photo model saw, in percent, for the result card: at most three classes it is trusted with
 * for this kind of photo, and everything else together as `other`. Null when it is trusted with none
 * (organs) or the bird is a duck (it learned no duck disease). A photo match, never the chance of disease.
 */
export function photoModelScores({ diseaseIndex, imageResult, subject, duck = false }) {
  const scope = MODEL_SCOPE[subject] || []
  if (duck || !scope.length || !imageResult?.ranked?.length) return null
  const shown = []
  for (const { disease: label, confidence } of imageResult.ranked) {
    const healthy = /^healthy/i.test(label)
    if (healthy && !new RegExp(subject === 'droppings' ? 'droppings' : 'bird', 'i').test(label)) continue
    const row = healthy ? null : diseaseIndex.resolve(label)
    const slug = healthy ? 'healthy' : row?.slug
    if (!slug || !scope.includes(slug)) continue
    const percent = Math.round(confidence * 100)
    if (percent >= 1 && shown.length < 3) shown.push({ slug, ...(healthy ? HEALTHY_LABELS[subject] : { name_en: row.name_en, name_bn: row.name_bn }), percent })
  }
  const other = Math.max(0, 100 - shown.reduce((sum, item) => sum + item.percent, 0))
  return [...shown, ...(other ? [{ slug: 'other', percent: other }] : [])]
}

const SUPPORT_SCORE = { strong: 0.85, moderate: 0.65, weak: 0.4 }
const LEVELS = ['likely', 'possible', 'less_likely']

/** True when a better-ranked disease already explains all of these signs and more. */
const explainedBetter = (item, ranked) => ranked.slice(0, ranked.indexOf(item)).some((better) => better.signs.length > item.signs.length && item.signs.every((code) => better.signs.includes(code)))

/** One sign that is typical by itself AND can be seen in a photo. Notifiable diseases are never in this list. */
const TYPICAL_SIGN = { fowlpox: ['skin_scabs', 'mouth_plaques'], coccidiosis: ['bloody_droppings'] }

/**
 * Final decision. clinical: scoreSigns() rows; imageSignal: imageModelSignal(); ai: validated AI
 * rows [{ slug, support, signs, reasoning_en, reasoning_bn, evidence }] or null when the AI step did
 * not run. The photo model names what it is sure of and the AI explains it. Fixed rules, so no single
 * source can make a disease "likely":
 *   likely      strong AI support from the reference + at least 2 matching signs, one of them a key sign;
 *               or the photo model (sure, or leaning to it with 60%+) and a sign that is typical for that
 *               disease by itself; or the sure photo model and 2 matching signs, one of them a key sign.
 *               The photo ways also need AI support that is not weak.
 *   possible    the sure photo model alone;
 *               AI support (strong / moderate) + a matching sign; without AI, at least 2 sign points
 *               that no better match already explains;
 *               or at least 2 key signs, even when the AI was unsure (a missed outbreak is worse)
 *   less_likely everything else that still has a matching sign
 */
export function decideDifferentials({ diseaseIndex, clinical = [], imageSignal = null, ai = null }) {
  const named = imageSignal?.sure && imageSignal.slug !== 'healthy' ? [imageSignal.slug] : []
  const slugs = new Set([...named, ...(ai || []).map((item) => item.slug), ...clinical.filter((item) => (ai ? item.weight >= 2 && item.signs.length >= 2 : item.weight >= 2 || item.named)).map((item) => item.slug)])
  const out = []
  for (const slug of slugs) {
    const row = diseaseIndex.resolve(slug.replace(/_/g, ' '))
    if (!row || row.slug === 'healthy') continue
    const signs = clinical.find((item) => item.slug === slug) || null
    const opinion = (ai || []).find((item) => item.slug === slug) || null
    const matched = [...new Set([...(signs?.signs || []), ...(opinion?.signs || [])])]
    const image = imageSignal?.slug === slug ? imageSignal.confidence : null
    const sure = named.includes(slug)
    const keyCount = signs?.keyCount || 0
    const photoAgrees = image != null && opinion && opinion.support !== 'weak' && ((TYPICAL_SIGN[slug] || []).some((code) => matched.includes(code)) || (sure && matched.length >= 2 && keyCount >= 1))
    let level = 'less_likely'
    if (photoAgrees) level = 'likely'
    else if (opinion) {
      if (opinion.support === 'strong' && matched.length >= 2 && keyCount >= 1) level = 'likely'
      else if (opinion.support !== 'weak' && matched.length >= 1) level = 'possible'
      else if (matched.length < 1 && !sure) continue
      else if (keyCount >= 2) level = 'possible' // two typical signs are never waved away
    } else if (ai) {
      if (keyCount >= 2) level = 'possible'
    } else if (signs) {
      level = signs.weight >= 2 && (signs.keyCount >= 2 || !explainedBetter(signs, clinical)) ? 'possible' : 'less_likely'
    }
    if (sure && level === 'less_likely') level = 'possible'
    const counted = sure || photoAgrees ? image : null // a model that only leans is shown only when a sign confirms it
    const parts = [opinion ? SUPPORT_SCORE[opinion.support] : null, signs?.weight ? signs.score : null].filter((value) => value != null)
    const score = Math.min(0.95, (parts.length ? parts.reduce((sum, value) => sum + value, 0) / parts.length : 0.3) + (counted ? 0.05 : 0))
    out.push({
      slug: row.slug,
      name_en: row.name_en,
      name_bn: row.name_bn || row.name_en,
      pathogen_type: row.pathogen_type || null,
      woah_listed: Boolean(row.woah_listed),
      signals: { clinical: signs?.weight ? signs.score : null, image: counted, ai: opinion?.support || null },
      signs: matched,
      reasoning_en: opinion?.reasoning_en || '',
      reasoning_bn: opinion?.reasoning_bn || '',
      evidence: opinion?.evidence || [],
      score: Math.round(score * 100) / 100, // order only, never shown as a probability
      level,
    })
  }
  return out.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || Number(b.signals.image != null) - Number(a.signals.image != null) || b.score - a.score).slice(0, 4)
}

// ------------------------------------------------------------------------------------------------
// Biosecurity alerts
// ------------------------------------------------------------------------------------------------
export const NOTIFIABLE_SLUGS = ['avian_influenza', 'newcastle_disease']
export const ZOONOTIC_SLUGS = ['avian_influenza', 'salmonellosis']

export const BIOSECURITY_ALERTS = {
  notifiable_suspected: {
    severity: 'critical',
    en: 'Possible notifiable disease (Avian Influenza / Newcastle). Isolate the shed now, stop moving or selling birds, eggs and manure, and report to your Upazila Livestock Office or the DLS helpline 16358 today.',
    bn: 'সম্ভাব্য রিপোর্টযোগ্য রোগ (এভিয়ান ইনফ্লুয়েঞ্জা / রানীক্ষেত)। এখনই শেডটি আলাদা করুন, মুরগি, ডিম ও বিষ্ঠা সরানো বা বিক্রি বন্ধ রাখুন, এবং আজই উপজেলা প্রাণিসম্পদ অফিস বা DLS হেল্পলাইন ১৬৩৫৮-এ জানান।',
  },
  sudden_mortality: {
    severity: 'critical',
    en: 'Sudden or high mortality reported. Contact a registered veterinarian today; keep dead birds sealed for testing and do not throw carcasses in open water or fields.',
    bn: 'হঠাৎ বা বেশি মৃত্যুর তথ্য দেওয়া হয়েছে। আজই একজন রেজিস্টার্ড ভেটের সাথে যোগাযোগ করুন; পরীক্ষার জন্য মৃত মুরগি বন্ধ ব্যাগে রাখুন, খোলা পানি বা মাঠে ফেলবেন না।',
  },
  neurological_signs: {
    severity: 'critical',
    en: 'Nervous signs (twisted neck, paralysis, circling) can mean Newcastle disease or Avian Influenza. Isolate affected birds and call a veterinarian urgently.',
    bn: 'স্নায়বিক লক্ষণ (ঘাড় বাঁকা, প্যারালাইসিস, ঘুরপাক) রানীক্ষেত বা এভিয়ান ইনফ্লুয়েঞ্জার লক্ষণ হতে পারে। আক্রান্ত মুরগি আলাদা করে দ্রুত ভেট ডাকুন।',
  },
  zoonotic_risk: {
    severity: 'warning',
    en: 'This disease can infect people. Wear gloves and a mask when handling birds or droppings, and wash hands with soap afterwards.',
    bn: 'এই রোগ মানুষের মধ্যেও ছড়াতে পারে। মুরগি বা বিষ্ঠা ধরার সময় গ্লাভস ও মাস্ক পরুন, পরে সাবান দিয়ে হাত ধুয়ে নিন।',
  },
  woah_listed: {
    severity: 'warning',
    en: 'This disease is on the WOAH list of animal diseases. A veterinarian should confirm it with laboratory tests.',
    bn: 'এই রোগটি WOAH-এর প্রাণিরোগ তালিকাভুক্ত। একজন ভেটের ল্যাব পরীক্ষার মাধ্যমে নিশ্চিত করা উচিত।',
  },
  general_biosecurity: {
    severity: 'info',
    en: 'Biosecurity: separate sick birds, use a footbath at the shed door, limit visitors, and bury or burn dead birds away from water.',
    bn: 'জৈব নিরাপত্তা: অসুস্থ মুরগি আলাদা রাখুন, শেডের দরজায় ফুটবাথ ব্যবহার করুন, বাইরের লোক কম আসতে দিন, এবং মৃত মুরগি পানি থেকে দূরে মাটিচাপা দিন বা পুড়িয়ে ফেলুন।',
  },
}

const SUDDEN_MORTALITY = /(sudden(ly)?\s+(death|died|dying|mortality)|high\s+mortality|mass\s+death|many\s+(birds\s+)?(died|dead|dying)|হঠাৎ.{0,12}মৃত্যু|হঠাৎ.{0,12}মারা|অনেক.{0,12}মারা|বেশি.{0,12}মারা|গণহারে.{0,8}মারা)/iu
const NEURO_SIGNS = /(twist(ed)?\s+neck|torticollis|paraly(sis|sed|zed)|circling|tremor|star\s*gazing|ঘাড়\s*বাঁকা|ঘাড়\s*মোচড়|প্যারালাইসিস|পক্ষাঘাত|ঘুরপাক|কাঁপুনি)/iu

const MORTALITY_CODES = ['sudden_death', 'high_mortality']
const NEURO_CODES = ['twisted_neck', 'paralysis', 'tremor_circling', 'head_arched_paddling']

/**
 * Alerts for the differentials and the described signs: [{ code, severity, message_en, message_bn }].
 * signCodes: signs read by readSigns() / the AI guardrail (any language, negation understood); the
 * plain text patterns are used only when no reader ran. clinical: a notifiable disease with two key
 * signs raises the alert even if the AI ranked it low.
 */
export function biosecurityAlerts({ differentials = [], text = '', signCodes = null, clinical = [] } = {}) {
  const codes = []
  const relevant = differentials.filter((item) => item.level !== 'less_likely')
  const has = (list, pattern) => (signCodes ? list.some((code) => signCodes.includes(code)) : pattern.test(text))
  if (relevant.some((item) => NOTIFIABLE_SLUGS.includes(item.slug)) || clinical.some((item) => NOTIFIABLE_SLUGS.includes(item.slug) && item.keyCount >= 2)) codes.push('notifiable_suspected')
  if (has(MORTALITY_CODES, SUDDEN_MORTALITY)) codes.push('sudden_mortality')
  if (has(NEURO_CODES, NEURO_SIGNS)) codes.push('neurological_signs')
  if (relevant.some((item) => ZOONOTIC_SLUGS.includes(item.slug))) codes.push('zoonotic_risk')
  if (relevant.some((item) => item.woah_listed && !NOTIFIABLE_SLUGS.includes(item.slug))) codes.push('woah_listed')
  codes.push('general_biosecurity')
  return codes.map((code) => ({ code, severity: BIOSECURITY_ALERTS[code].severity, message_en: BIOSECURITY_ALERTS[code].en, message_bn: BIOSECURITY_ALERTS[code].bn }))
}

/** One-tap vet escalation is recommended for critical alerts or a likely infectious disease. */
export function shouldEscalate({ differentials = [], alerts = [] } = {}) {
  return alerts.some((item) => item.severity === 'critical') || differentials.some((item) => item.level === 'likely')
}
