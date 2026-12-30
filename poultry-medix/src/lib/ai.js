import { withCloserLook } from './closerLook.js'
import { postToAiGateway } from './aiServiceAdapter.js'
import { loadReferenceBundle } from './diseaseReference.js'
import { offlineDiagnosis } from './dxOffline.js'
import { buildDiseaseIndex, evaluateImagePredictions, inspectImagePixels } from './dxPipeline.js'
import { loadVisionEngine } from './visionEngine.js'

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

/** Centre-crops the photo to the 224 × 224 pixels that the pixel gate and the classifier both read. */
async function readPhotoPixels(file) {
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
    context.imageSmoothingQuality = 'high'
    const read = (x, y, part) => {
      context.clearRect(0, 0, size, size)
      context.drawImage(image, x, y, part, part, 0, 0, size, size)
      return context.getImageData(0, 0, size, size).data
    }
    const pixels = read((image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side)
    return { reason: inspectImagePixels(pixels, size, size).reason, pixels, read, width: image.naturalWidth, height: image.naturalHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The diagnosis when the gateway cannot be reached: written signs matched on this device only. */
export async function runOfflineDiagnosis({ text = '', context = {}, appLanguage = 'en', hasPhoto = false }) {
  const [lexicon, bundle] = await Promise.all([
    import('../data/dxSignLexicon.json').then((module) => module.default || module),
    loadReferenceBundle(),
  ])
  const diseaseIndex = buildDiseaseIndex(Object.entries(bundle.diseases).map(([slug, disease]) => ({ slug, ...disease })))
  return offlineDiagnosis({ lexicon, diseaseIndex, text, context, language: appLanguage, hasPhoto })
}

/**
 * Smart Diagnosis: pixel gate → on-device classifier → gateway /api/dx/analyze (AI guardrail,
 * PoultryMedix database, AI reasoning, verified references). The classifier's output is only sent
 * along: the gateway uses it after its own photo check, and it is never shown by itself.
 * A photo the device refuses is never uploaded; written signs are still answered (photoIgnored).
 */
export async function runSmartDiagnosisPipeline({ text = '', imageFile = null, context = {}, appLanguage = 'en', accessToken }) {
  let onDevice = null
  let image = null
  let photoIgnored = null
  if (imageFile) {
    const photo = await readPhotoPixels(imageFile)
    if (photo.reason && !text) return { status: 'rejected', reason: photo.reason, stage: 'device' }
    if (photo.reason) photoIgnored = photo.reason
    else {
      try {
        const engine = await loadVisionEngine()
        const predictions = withCloserLook(engine.predict(photo.pixels), photo.width, photo.height, (square) => engine.predict(photo.read(...square)))
          .sort((first, second) => second.confidence - first.confidence)
        onDevice = { status: evaluateImagePredictions(predictions).status, predictions }
      } catch (error) {
        // The AI still checks the photo; the result says that the photo model was not used.
        console.warn('[smart-diagnosis] On-device photo model unavailable.', error)
        onDevice = { status: 'inconclusive', predictions: [] }
      }
      image = { mimeType: imageFile.type || 'image/jpeg', data: await readFileAsBase64(imageFile) }
    }
  }
  const result = await postToAiGateway('/api/dx/analyze', { text, image, context, onDevice, appLanguage, platform: 'web' }, { accessToken })
  return photoIgnored && result.status === 'ok' ? { ...result, photoIgnored } : result
}

/**
 * Chat with attachments. The photo itself goes to the AI, which is told to say so when it is not a
 * clear poultry photo; the on-device classifier is not used here, because it names a disease for any
 * picture. userRole is honoured by the gateway only for the development admin account.
 */
export async function askAboutFiles({ text, files, accessToken, userRole, appLanguage }) {
  const attachments = await Promise.all(files.map(async (file) => ({
    name: file.name,
    mimeType: file.type,
    data: await readFileAsBase64(file),
  })))
  return postToAiGateway('/api/diagnose', { text, attachments, userRole, appLanguage }, { accessToken })
}

/**
 * Prescription OCR (Phase 2): the gateway reads the image, matches each medicine against the
 * Supabase drug knowledge base deterministically, audits withdrawal periods for the flock context
 * and logs the scan (signed-in users). context: see RxContextForm (prescribedBy, productionType,
 * targetDisease, optional location).
 */
export async function scanPrescription(file, language = 'en', { accessToken, context, recordId, imagePath, confirmFirst = false, infoOnly = false } = {}) {
  if (!(file instanceof Blob)) throw new Error(language === 'bn' ? 'প্রেসক্রিপশন ফাইল পাওয়া যায়নি।' : 'No prescription file was provided.')
  const data = await readFileAsBase64(file)
  return postToAiGateway('/api/rx/extract', { name: file.name, mimeType: file.type, data, context, recordId, imagePath, confirmFirst, infoOnly }, { accessToken })
}

/** Confirmation step: local + online (RxNorm / openFDA) suggestions for an edited name (no AI call). */
export async function suggestMedicineName(name, { accessToken } = {}) {
  return postToAiGateway('/api/rx/suggest', { name }, { accessToken })
}

/** Confirmation step: the corrected medicine names → withdrawal audit + log (no AI call). */
export async function confirmPrescriptionMedicines({ medicines, context, transcription, fileName, recordId, imagePath, infoOnly = false }, { accessToken } = {}) {
  return postToAiGateway('/api/rx/confirm', { medicines, context, transcription, fileName, recordId, imagePath, infoOnly }, { accessToken })
}

/** After a check for treatment: was the medicine given, for how many days, to how many birds. */
export async function saveMedicineUse(use, { accessToken } = {}) {
  return postToAiGateway('/api/rx/use', use, { accessToken })
}

/** Manual drug search: one brand or generic name → deterministic match + withdrawal audit. */
export async function searchMedicineWithdrawal(query, { accessToken, context, infoOnly = false } = {}) {
  // infoOnly: "just viewing info" — no flock context, never logged as antibiotic use on a flock.
  return postToAiGateway('/api/rx/withdrawal', infoOnly ? { query, context, infoOnly: true } : { query, context }, { accessToken })
}
