import * as tmImage from '@teachablemachine/image'
import diseaseSigns from '../data/poultry-disease-signs.json'
import { postToAiGateway } from './aiServiceAdapter.js'
import { evaluateImagePredictions, inspectImagePixels } from './dxPipeline.js'

let teachableModelPromise
const teachableModelBase = new URL('https://teachablemachine.withgoogle.com/models/i4VE4hlCa/')

async function loadPoultryImageModel() {
  const load = tmImage.load || tmImage.default?.load
  if (typeof load !== 'function') throw new Error('The Teachable Machine image loader is missing from the installed package.')

  try {
    const localModelUrl = '/models/vision/model.json'
    const localMetadataUrl = '/models/vision/metadata.json'
    return await load(localModelUrl, localMetadataUrl)
  } catch (localError) {
    console.info('[smart-diagnosis] Loading remote Teachable Machine model fallback', localError?.message)
    const modelUrl = new URL('model.json', teachableModelBase).href
    const metadataUrl = new URL('metadata.json', teachableModelBase).href
    return load(modelUrl, metadataUrl)
  }
}

export function canonicalDiseaseName(name) {
  const normalized = normalizeClinicalText(name)
  const matched = diseaseSigns.find((entry) => [entry.disease, ...entry.aliases]
    .some((alias) => normalizeClinicalText(alias) === normalized))
  return matched?.disease || name
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    if (!(file instanceof Blob)) {
      reject(new Error('The selected prescription file is not readable as a browser file.'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('The selected file could not be converted to Base64.'))
        return
      }
      const separator = reader.result.indexOf(',')
      if (separator < 0 || !reader.result.slice(separator + 1)) {
        reject(new Error('The selected file produced an empty Base64 image payload.'))
        return
      }
      resolve(reader.result.slice(separator + 1))
    }
    reader.onerror = () => reject(reader.error || new Error('The selected file could not be read.'))
    reader.onabort = () => reject(new Error('Reading the selected file was cancelled.'))
    reader.readAsDataURL(file)
  })
}

export async function classifyPoultryImage(file) {
  if (!(file instanceof Blob) || !file.type.startsWith('image/')) {
    throw new Error('The Teachable Machine poultry classifier accepts image files only.')
  }
  if (!teachableModelPromise) {
    teachableModelPromise = loadPoultryImageModel().catch((error) => {
      teachableModelPromise = undefined
      console.error('[smart-diagnosis] Teachable Machine image model failed to load.', {
        modelUrl: new URL('model.json', teachableModelBase).href,
        message: error?.message || String(error),
        error,
      })
      throw new Error(`Teachable Machine image model could not load: ${error?.message || 'unknown model loading error'}`, { cause: error })
    })
  }

  const model = await teachableModelPromise
  const imageUrl = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = imageUrl
    await image.decode()
    const predictions = await model.predict(image)
    const deduplicatedMap = new Map()
    for (const { className, probability } of predictions) {
      const canonical = canonicalDiseaseName(className)
      const existing = deduplicatedMap.get(canonical)
      if (existing === undefined || probability > existing) {
        deduplicatedMap.set(canonical, probability)
      }
    }
    const ranked = Array.from(deduplicatedMap.entries())
      .map(([disease, confidence]) => ({ disease, confidence }))
      .sort((first, second) => second.confidence - first.confidence)
    const top = ranked[0]
    if (!top) throw new Error('The image model did not return a classification.')
    console.info('[smart-diagnosis] Teachable Machine image predictions received', ranked)
    return { label: top.disease, confidence: top.confidence, predictions: ranked }
  } catch (error) {
    console.error('[smart-diagnosis] Teachable Machine image classification failed.', error)
    throw error
  } finally {
    URL.revokeObjectURL(imageUrl)
  }
}

function normalizeClinicalText(text) {
  return text.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
}

export function findLocalClinicalMatches(text) {
  const normalized = normalizeClinicalText(text)
  if (!normalized) return []
  return diseaseSigns.map((entry) => {
    const nameMatch = [entry.disease, ...entry.aliases].some((name) => normalized.includes(normalizeClinicalText(name)))
    const matchedSigns = entry.signs.filter((sign) => normalized.includes(normalizeClinicalText(sign)))
    const score = nameMatch ? 0.98 : matchedSigns.length ? Math.min(0.92, 0.48 + matchedSigns.length * 0.14) : 0
    return { disease: entry.disease, score, matchedSigns, confident: nameMatch || matchedSigns.length >= 2 }
  }).filter((match) => match.confident).sort((first, second) => second.score - first.score).slice(0, 3)
}

function asPercent(value) {
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`
}

export async function analyzeSmartDiagnosis({ text, imageFile, audioFile, accessToken, appLanguage = 'en', onModelWarning }) {
  const localMatches = text ? findLocalClinicalMatches(text) : []
  let clinicalMatches = localMatches
  let clinicalAnswer = localMatches.length
    ? `The built-in clinical-sign index found these possible matches: ${localMatches.map((match) => `${match.disease}${match.matchedSigns.length ? ` (matching signs: ${match.matchedSigns.join(', ')})` : ''}`).join('; ')}. This is a screening aid, not a diagnosis.`
    : ''
  let sources = localMatches.length ? ['Built-in poultry clinical-sign index (local match; triage only)'] : []

  if (text && !localMatches.length) {
    const result = await postToAiGateway('/api/diagnose', { text, attachments: [], structuredMode: true, appLanguage }, { accessToken })
    clinicalMatches = Array.isArray(result.predictions) ? result.predictions.map((item) => ({
      disease: item.disease,
      score: Number(item.clinical_sign_match) / 100,
    })).filter((item) => item.disease && Number.isFinite(item.score)) : []
    clinicalAnswer = result.differential_diagnosis || result.answer || ''
    sources = Array.isArray(result.sources) ? result.sources : []
  }

  let visualResult = null
  if (imageFile) {
    try {
      visualResult = await classifyPoultryImage(imageFile)
    } catch (error) {
      onModelWarning?.(error)
    }
  }

  const imageMatches = visualResult?.predictions || []
  const rankedImages = imageMatches.slice(0, 3)
  const candidateNames = [...new Set([
    ...clinicalMatches.map(({ disease }) => disease),
    ...rankedImages.map(({ disease }) => disease),
  ])]
  const predictions = candidateNames.map((disease) => {
    const clinical = clinicalMatches.find((match) => canonicalDiseaseName(match.disease) === canonicalDiseaseName(disease))
    const visual = imageMatches.find((match) => canonicalDiseaseName(match.disease) === canonicalDiseaseName(disease))
    const availableSignals = [clinical?.score, visual?.confidence].filter((score) => Number.isFinite(score))
    const overall = availableSignals.length ? availableSignals.reduce((sum, score) => sum + score, 0) / availableSignals.length : null
    return {
      disease,
      overall_probability: overall === null ? 'N/A' : asPercent(overall),
      breakdown: {
        clinical_sign_match: text ? (clinical ? asPercent(clinical.score) : clinicalAnswer ? 'N/A' : 'No confident local match') : 'N/A',
        image_match: imageFile ? (visual ? asPercent(visual.confidence) : 'N/A') : 'N/A',
        audio_match: 'N/A',
      },
    }
  }).sort((first, second) => Number.parseInt(second.overall_probability, 10) - Number.parseInt(first.overall_probability, 10))

  const limitations = []
  if (audioFile) limitations.push('Audio was received, but this Teachable Machine model contains an image classifier only; no audio classification was performed.')
  if (imageFile && !visualResult) limitations.push('The image model was unavailable, so no image classification was included.')
  if (text && !localMatches.length && !clinicalMatches.length) limitations.push('No confident clinical-sign match was returned from the available references.')
  const differential_diagnosis = [clinicalAnswer, limitations.join(' ')].filter(Boolean).join('\n\n')
    || 'Results are supporting signals for triage only and are not a diagnosis. Please consult a poultry veterinarian.'
  const answer = `${differential_diagnosis}\n\nMatch percentages are model/sign-match scores, not calibrated disease probabilities. Confirm findings with a poultry veterinarian.`
  return {
    answer,
    predictions,
    differential_diagnosis,
    sources,
    visualResult,
    audioAnalysisAvailable: false,
  }
}

/**
 * Phase 5 pixel gate in the browser: centre-crops the photo to 224 px and checks it for blank,
 * paper-document or grayscale frames before any model runs. Returns { reason } (null = accepted).
 */
export async function inspectImageFile(file) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    try {
      await image.decode()
    } catch {
      return { reason: 'undecodable' }
    }
    if (image.naturalWidth < 64 || image.naturalHeight < 64) return { reason: 'tooSmall' }
    const size = 224
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size)
    return inspectImagePixels(context.getImageData(0, 0, size, size).data, size, size)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Phase 5 Smart Diagnosis: pixel gate → on-device classifier + guardrail → gateway
 * /api/dx/analyze (Gemini relevance check, differentials from the `diseases` table, biosecurity
 * alerts, research log). Returns the gateway result plus { onDevice }, or
 * { status: 'rejected', reason, stage } — a rejected photo never produces disease scores.
 */
export async function runSmartDiagnosisPipeline({ text = '', imageFile = null, context = {}, appLanguage = 'en', accessToken, onModelWarning }) {
  let onDevice = null
  let image = null
  if (imageFile) {
    const gate = await inspectImageFile(imageFile)
    if (gate.reason) return { status: 'rejected', reason: gate.reason, stage: 'device' }
    try {
      const visual = await classifyPoultryImage(imageFile)
      const verdict = evaluateImagePredictions(visual.predictions)
      onDevice = { status: verdict.status, predictions: visual.predictions.slice(0, 20), top: verdict.top }
    } catch (error) {
      onModelWarning?.(error)
      onDevice = { status: 'inconclusive', predictions: [], top: null }
    }
    image = { mimeType: imageFile.type || 'image/jpeg', data: await readFileAsBase64(imageFile) }
  }
  const result = await postToAiGateway('/api/dx/analyze', {
    text,
    image,
    context,
    onDevice: onDevice && { status: onDevice.status, predictions: onDevice.predictions },
    appLanguage,
    platform: 'web',
  }, { accessToken })
  return { ...result, onDevice }
}

export async function requestDiagnosis({ text, files, accessToken, visualFile, visualResult, userRole, appLanguage }) {
  const attachments = await Promise.all(files.filter((file) => file !== visualFile).map(async (file) => ({
    name: file.name,
    mimeType: file.type,
    data: await readFileAsBase64(file),
  })))
  // userRole is honoured by the gateway only for the development admin account; everyone else gets
  // the access level stored in their own profile.
  return postToAiGateway('/api/diagnose', { text, attachments, visualResult, userRole, appLanguage }, { accessToken })
}

export async function runMultimodalDiagnosis({ text, files, visualFile, accessToken, userRole, appLanguage, onModelWarning }) {
  let visualResult = null
  const image = visualFile === null ? null : visualFile || files.find((file) => file.type.startsWith('image/'))
  if (image) {
    try {
      visualResult = await classifyPoultryImage(image)
    } catch (error) {
      onModelWarning(error)
    }
  }
  const result = await requestDiagnosis({ text, files, accessToken, visualFile: image, visualResult, userRole, appLanguage })
  return { ...result, visualResult }
}

/**
 * Prescription OCR (Phase 2): the gateway reads the image, matches each medicine against the
 * Supabase drug knowledge base deterministically, audits withdrawal periods for the flock context
 * and logs the scan (signed-in users). context: see RxContextForm (prescribedBy, productionType,
 * targetDisease, optional location).
 */
export async function scanPrescription(file, language = 'en', { accessToken, context, recordId, imagePath, confirmFirst = false } = {}) {
  if (!(file instanceof Blob)) throw new Error(language === 'bn' ? 'প্রেসক্রিপশন ফাইল পাওয়া যায়নি।' : 'No prescription file was provided.')
  const data = await readFileAsBase64(file)
  return postToAiGateway('/api/rx/extract', { name: file.name, mimeType: file.type, data, context, recordId, imagePath, confirmFirst }, { accessToken })
}

/** Confirmation step: local + online (RxNorm / openFDA) suggestions for an edited name (no AI call). */
export async function suggestMedicineName(name, { accessToken } = {}) {
  return postToAiGateway('/api/rx/suggest', { name }, { accessToken })
}

/** Confirmation step: the corrected medicine names → withdrawal audit + log (no AI call). */
export async function confirmPrescriptionMedicines({ medicines, context, transcription, fileName, recordId, imagePath }, { accessToken } = {}) {
  return postToAiGateway('/api/rx/confirm', { medicines, context, transcription, fileName, recordId, imagePath }, { accessToken })
}

/** Manual drug search: one brand or generic name → deterministic match + withdrawal audit. */
export async function searchMedicineWithdrawal(query, { accessToken, context, infoOnly = false } = {}) {
  // infoOnly: "just viewing info" — no flock context, never logged as antibiotic use on a flock.
  return postToAiGateway('/api/rx/withdrawal', infoOnly ? { query, context, infoOnly: true } : { query, context }, { accessToken })
}
