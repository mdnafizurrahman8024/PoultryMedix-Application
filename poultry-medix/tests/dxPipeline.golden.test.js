// Golden tests for Smart Disease Diagnosis: guardrails, fixed decision rules, biosecurity alerts, and
// the /api/dx/analyze route with MOCKED AI steps (no live AI calls).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Buffer } from 'node:buffer'
import express from 'express'
import {
  biosecurityAlerts,
  buildDiseaseIndex,
  decideDifferentials,
  decideImageRelevance,
  evaluateImagePredictions,
  imageModelSignal,
  inspectImagePixels,
  photoModelScores,
  shouldEscalate,
} from '../src/lib/dxPipeline.js'
import { offlineDiagnosis } from '../src/lib/dxOffline.js'
import { createVisionEngine } from '../src/lib/visionEngine.js'
import { readSigns, scoreSigns } from '../src/lib/dxSigns.js'
import { registerDxRoutes } from '../server/dxRoutes.js'
import { createModelChain } from '../server/geminiChain.js'
import { createPubMedAbstracts } from '../server/dxEvidence.js'
import { dropMedicineSentences, photoMatchWords, readGuard, tidyBangla } from '../server/dxReason.js'

const root = path.resolve(import.meta.dirname, '..')
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
const kb = read('src/data/knowledgeBaseSnapshot.json')
const lexicon = read('src/data/dxSignLexicon.json')
const bundle = read('src/data/diseaseReferenceSnapshot.json')
const reference = { library: bundle.sources, diseases: bundle.diseases, source: 'bundle' }
const diseaseIndex = buildDiseaseIndex(kb.diseases)
const clinicalFor = (text) => scoreSigns(lexicon, readSigns(lexicon, text))

function rgba(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y)
      const i = (y * width + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = 255
    }
  }
  return data
}

test('pixel gate rejects blank frames and paper documents, accepts a colourful scene', () => {
  assert.equal(inspectImagePixels(rgba(64, 64, () => [120, 120, 120]), 64, 64).reason, 'blank')
  // White paper with dark handwriting strokes every 6th row.
  assert.equal(inspectImagePixels(rgba(64, 64, (_x, y) => (y % 6 === 0 ? [35, 35, 45] : [245, 245, 240])), 64, 64).reason, 'document')
  // Brown / red / green textured scene (feathers, comb, litter).
  const scene = rgba(64, 64, (x, y) => [140 + ((x * 7) % 90), 60 + ((y * 5) % 80), 30 + ((x + y) % 50)])
  assert.equal(inspectImagePixels(scene, 64, 64).reason, null)
})

test('model guardrail: only confident, well-separated predictions count', () => {
  const confident = evaluateImagePredictions([{ disease: 'Newcastle disease', confidence: 0.91 }, { disease: 'Fowlpox', confidence: 0.05 }, { disease: 'Healthy', confidence: 0.04 }])
  assert.equal(confident.status, 'disease')
  const flat = evaluateImagePredictions([{ disease: 'Newcastle disease', confidence: 0.4 }, { disease: 'Fowlpox', confidence: 0.35 }, { disease: 'Healthy', confidence: 0.25 }])
  assert.equal(flat.status, 'inconclusive')
  const close = evaluateImagePredictions([{ disease: 'Newcastle disease', confidence: 0.82 }, { disease: 'Fowlpox', confidence: 0.7 }])
  assert.equal(close.status, 'inconclusive')
  assert.equal(evaluateImagePredictions([{ disease: 'Healthy', confidence: 0.95 }, { disease: 'Fowlpox', confidence: 0.05 }]).status, 'healthy')
})

test('relevance decision is strict: only clear birds, droppings or necropsy lesions pass', () => {
  assert.deepEqual(decideImageRelevance({ relevant: false, subject: 'not_poultry', quality: 'clear' }).reason, 'not_poultry')
  assert.equal(decideImageRelevance({ relevant: true, subject: 'live_bird', quality: 'blurry' }).reason, 'blurry')
  assert.equal(decideImageRelevance({ relevant: true, subject: 'egg', quality: 'clear' }).reason, 'unclear_subject')
  assert.equal(decideImageRelevance({ relevant: true, subject: 'banana', quality: 'clear' }).reason, 'unclear_subject')
  assert.equal(decideImageRelevance(null).accepted, false)
  for (const subject of ['live_bird', 'droppings', 'necropsy_lesion']) {
    assert.equal(decideImageRelevance({ relevant: true, subject, quality: 'clear' }).accepted, true, subject)
  }
})

test('decision rules: no single source can make a disease likely', () => {
  const clinical = clinicalFor('bloody droppings, dull birds, eating less')
  const ai = (support, signs) => [{ slug: 'coccidiosis', support, signs, reasoning_en: '', reasoning_bn: '', evidence: [1] }]
  const top = (input) => decideDifferentials({ diseaseIndex, ...input })[0]
  assert.equal(top({ clinical }).level, 'possible') // no AI: never above possible
  assert.equal(top({ clinical, ai: ai('strong', ['bloody_droppings', 'dullness']) }).level, 'likely')
  assert.equal(top({ clinical: clinicalFor('bloody droppings'), ai: ai('strong', ['bloody_droppings']) }).level, 'possible') // one sign
  assert.equal(top({ clinical, ai: ai('weak', ['bloody_droppings']) }).level, 'less_likely')
  // Without AI, one shared sign is not enough when a better match explains it and more.
  const levels = Object.fromEntries(decideDifferentials({ diseaseIndex, clinical: clinicalFor('twisted neck, green diarrhea, sudden deaths') }).map((item) => [item.slug, item.level]))
  assert.deepEqual([levels.newcastle_disease, levels.avian_influenza, levels.necrotic_enteritis], ['possible', 'possible', 'less_likely'])
  // Two key signs stay possible even when the AI returns nothing.
  assert.equal(top({ clinical: clinicalFor('twisted neck and green diarrhea'), ai: [] }).level, 'possible')
})

test('decision rules: the photo model names a disease, "likely" needs a second source', () => {
  const pox = (support, signs = ['skin_scabs']) => [{ slug: 'fowlpox', support, signs, reasoning_en: '', reasoning_bn: '', evidence: [1] }]
  const scabs = scoreSigns(lexicon, { present: ['skin_scabs'], absent: [], mentioned: [] })
  const sure = { slug: 'fowlpox', confidence: 0.94, sure: true }
  const lean = { slug: 'fowlpox', confidence: 0.68, sure: false }
  const level = (input) => decideDifferentials({ diseaseIndex, ...input })[0]?.level
  // Alone, however confident: possible, never likely. Leaning alone: nothing.
  assert.equal(level({ imageSignal: { ...sure, confidence: 0.999 } }), 'possible')
  assert.equal(level({ imageSignal: sure, ai: [] }), 'possible')
  assert.equal(level({ imageSignal: sure, ai: pox('weak', []) }), 'possible')
  assert.equal(level({ imageSignal: lean }), undefined)
  // The typical sign, seen or written, with the model: likely. Without the model, or a doubting AI: possible.
  assert.equal(level({ imageSignal: sure, clinical: scabs, ai: pox('moderate') }), 'likely')
  assert.equal(level({ imageSignal: lean, clinical: scabs, ai: pox('moderate') }), 'likely')
  assert.equal(level({ clinical: scabs, ai: pox('strong') }), 'possible')
  assert.notEqual(level({ imageSignal: lean, clinical: scabs, ai: pox('weak') }), 'likely')
  // A leaning model that nothing confirms is not shown as "the photo model says so".
  assert.equal(decideDifferentials({ diseaseIndex, imageSignal: lean, clinical: scabs, ai: pox('weak') })[0].signals.image, null)
  assert.equal(decideDifferentials({ diseaseIndex, imageSignal: lean, clinical: scabs, ai: pox('moderate') })[0].signals.image, 0.68)
  // A notifiable disease needs two signs, one of them a key sign, next to the sure model.
  const nd = (codes) => decideDifferentials({ diseaseIndex, imageSignal: { slug: 'newcastle_disease', confidence: 0.95, sure: true }, clinical: scoreSigns(lexicon, { present: codes, absent: [], mentioned: [] }), ai: [{ slug: 'newcastle_disease', support: 'moderate', signs: codes, evidence: [1] }] }).find((item) => item.slug === 'newcastle_disease').level
  assert.deepEqual([nd(['green_droppings']), nd(['green_droppings', 'twisted_neck'])], ['possible', 'likely'])
  // At the same level the disease the model saw comes first.
  const list = decideDifferentials({ diseaseIndex, imageSignal: sure, clinical: clinicalFor('bloody droppings, dull birds, eating less') })
  assert.equal(list[0].slug, 'fowlpox')
})

test('the classifier counts only for photo types it was trained on', () => {
  const fowlpox = evaluateImagePredictions([{ disease: 'Fowlpox', confidence: 0.99 }, { disease: 'Healthy ', confidence: 0.01 }])
  assert.equal(imageModelSignal({ diseaseIndex, imageResult: fowlpox, subject: 'live_bird' }).slug, 'fowlpox')
  assert.equal(imageModelSignal({ diseaseIndex, imageResult: fowlpox, subject: 'droppings' }), null)
  const gumboro = evaluateImagePredictions([{ disease: 'Gumboro disease Or Infectious Bursal Disease ', confidence: 0.99 }, { disease: 'Healthy ', confidence: 0.01 }])
  assert.equal(imageModelSignal({ diseaseIndex, imageResult: gumboro, subject: 'live_bird' }), null)
  const only = (disease) => evaluateImagePredictions([{ disease, confidence: 0.97 }, { disease: 'Fowlpox', confidence: 0.03 }])
  // The model calls healthy soles bumblefoot too, so that answer is not used.
  assert.equal(imageModelSignal({ diseaseIndex, imageResult: only('Bumblefoot'), subject: 'live_bird' }), null)
  // A photo that is no bird and no droppings makes no claim, however sure the model is.
  assert.equal(only('Not poultry').status, 'inconclusive')
  // The same for a sick bird whose disease the model was never taught.
  assert.equal(only('Other or unclear problem').status, 'inconclusive')
  assert.equal(imageModelSignal({ diseaseIndex, imageResult: only('Not poultry'), subject: 'live_bird' }), null)
  // From 60% it leans to a disease; never to "healthy".
  const at = (disease, confidence) => imageModelSignal({ diseaseIndex, subject: 'live_bird', imageResult: evaluateImagePredictions([{ disease, confidence }, { disease: 'Other or unclear problem', confidence: 1 - confidence }]) })
  assert.deepEqual([at('Fowlpox', 0.94).sure, at('Fowlpox', 0.68).sure, at('Fowlpox', 0.59), at('Healthy bird', 0.8)], [true, false, null, null])
  // "Healthy" needs more certainty than a disease, and counts only for the kind of photo it was learned from.
  const share = (disease) => evaluateImagePredictions([{ disease, confidence: 0.9 }, { disease: 'Bumblefoot', confidence: 0.1 }]).status
  assert.deepEqual([share('Healthy bird'), share('Fowlpox')], ['inconclusive', 'disease'])
  assert.equal(imageModelSignal({ diseaseIndex, imageResult: only('Healthy droppings'), subject: 'droppings' }).slug, 'healthy')
  assert.equal(imageModelSignal({ diseaseIndex, imageResult: only('Healthy droppings'), subject: 'live_bird' }), null)
  assert.equal(imageModelSignal({ diseaseIndex, imageResult: only('Healthy bird'), subject: 'droppings' }), null)
})

test('every classifier label maps to a reference disease', () => {
  const labels = read('public/models/vision/ops.json').labels
  assert.equal(labels.length, 10)
  for (const label of labels) if (!/^(healthy|not poultry|other or unclear)/i.test(label)) assert.ok(diseaseIndex.resolve(label), label)
})

test('alerts follow the signs in any language and respect "no"', () => {
  const codes = (text) => {
    const signs = readSigns(lexicon, text)
    return biosecurityAlerts({ signCodes: signs.present, clinical: scoreSigns(lexicon, signs) }).map((item) => item.code)
  }
  for (const text of ['twisted neck, greenish diarrhea and sudden deaths in the shed', 'ঘাড় বাঁকা, সবুজ পায়খানা, হঠাৎ মুরগি মারা যাচ্ছে', 'gharh baka, sobuj paykhana, hotat mara jacche']) {
    const found = codes(text)
    for (const code of ['notifiable_suspected', 'neurological_signs', 'sudden_mortality']) assert.ok(found.includes(code), `${code}: ${text}`)
    assert.equal(found.at(-1), 'general_biosecurity')
  }
  assert.deepEqual(codes('no sudden deaths, no twisted neck'), ['general_biosecurity'])
  assert.ok(biosecurityAlerts({ text: 'হঠাৎ অনেক মুরগি মারা যাচ্ছে, ঘাড় বাঁকা' }).some((item) => item.code === 'neurological_signs'))
  assert.equal(shouldEscalate({ alerts: biosecurityAlerts({ signCodes: ['sudden_death'] }) }), true)
})

test('medicine names and doses are removed from AI text', () => {
  assert.equal(dropMedicineSentences('Keep litter dry. Give amoxicillin 20 mg per kg. Call a vet.'), 'Keep litter dry. Call a vet.')
  assert.equal(dropMedicineSentences('লিটার শুকনো রাখুন। এনরোফ্লক্সাসিন দিন। ভেট ডাকুন।'), 'লিটার শুকনো রাখুন। ভেট ডাকুন।')
})

test('the age in the text is converted by code, not by the AI', () => {
  const days = (age) => readGuard({ ...GUARD, age }, lexicon).ageDays
  assert.deepEqual([days({ value: 13, unit: 'weeks' }), days({ value: 20, unit: 'days' }), days({ value: 2, unit: 'months' }), days(null), days({ value: 5, unit: 'years' })], [91, 20, 60, null, null])
})

test('AI Bangla is tidied: Hindi letters and mixed full stops', () => {
  assert.equal(tidyBangla('রক্ত-মিশ্রित মল আছে [1].'), 'রক্ত-মিশ্রিত মল আছে [1]।')
  assert.equal(tidyBangla('ভেট ডাকুন।. ঠিক আছে。'), 'ভেট ডাকুন। ঠিক আছে।')
  assert.equal(tidyBangla('পশু চিকিৎসকের পরামর্শ নিন।'), 'প্রাণিচিকিৎসকের পরামর্শ নিন।')
})

test('model chain: a slow or failing model is replaced by the next one', async () => {
  const slow = createModelChain({ models: ['a', 'b'], hedgeMs: 20, generate: (_p, _c, { model }) => (model === 'a' ? new Promise((resolve) => setTimeout(resolve, 500, '"a"')) : Promise.resolve('"b"')) })
  assert.deepEqual(await slow([], {}, JSON.parse), { value: 'b', model: 'b' })
  const broken = createModelChain({ models: ['a', 'b'], hedgeMs: 5000, generate: async (_p, _c, { model }) => (model === 'a' ? 'not json' : '1') })
  assert.equal((await broken([], {}, JSON.parse)).model, 'b')
  const down = createModelChain({ models: ['a', 'b'], hedgeMs: 5000, generate: async () => { throw new Error('busy') } })
  await assert.rejects(down([]), /busy/)
  const stuck = createModelChain({ models: ['a'], totalMs: 30, generate: () => new Promise(() => {}) })
  await assert.rejects(stuck([]), /in time/)
})

test("the photo model's percentage is a photo match, never an accuracy", () => {
  assert.equal(photoMatchWords('The photo model identified coccidiosis with 84% accuracy [14].', 84), 'The photo model identified coccidiosis with 84% photo match [14].')
  assert.equal(photoMatchWords('It has an accuracy of 84 percent and is 84% confident.', 84), 'It has a photo match of 84 percent and is 84% photo match.')
  assert.equal(photoMatchWords('ছবির মডেল ৮৪% নির্ভুলতার সাথে রোগটি চিনেছে। ৮৪ শতাংশ নিশ্চয়তা আছে।', 84), 'ছবির মডেল ৮৪% ছবির মিলের সাথে রোগটি চিনেছে। ৮৪ শতাংশ ছবির মিল আছে।')
  const other = 'Mortality can reach 90%, and 184% accuracy is not ours.'
  assert.equal(photoMatchWords(other, 84), other)
  assert.equal(photoMatchWords('50% chance', null), '50% chance')
})

test('outside references keep only PubMed records that have an abstract', async () => {
  const abstractsFor = createPubMedAbstracts({
    pubmedFor: async () => [{ pmid: '11', title: 'A' }, { pmid: '22', title: 'B' }],
    fetchImpl: async () => new Response('<PubmedArticle><PMID Version="1">11</PMID><AbstractText Label="X">Birds &amp; <i>virus</i></AbstractText></PubmedArticle><PubmedArticle><PMID>22</PMID></PubmedArticle>'),
  })
  assert.deepEqual(await abstractsFor({ name_en: 'Marek' }), [{ pmid: '11', title: 'A', abstract: 'Birds & virus' }])
})

// ---- Route tests with mocked AI steps ----
const GUARD = { language: 'English', about_poultry_health: true, text_signs: [], image_signs: [], absent_signs: [], other_signs: [] }
const reasonFor = (...rows) => ({ enough_information: true, differentials: rows, summary_en: 'Fits [1].', summary_bn: 'মিলেছে [1]।' })

async function withServer({ guard = GUARD, reason = reasonFor(), configured = true, abstracts = [] }, run) {
  const calls = { guard: [], reason: [] }
  const ask = (name, answers) => {
    const queue = Array.isArray(answers) ? [...answers] : null
    return async (parts, _config, parse) => {
      calls[name].push(parts)
      const answer = queue ? queue.shift() : answers
      if (answer instanceof Error) throw answer
      return { value: parse(JSON.stringify(answer)), model: 'mock' }
    }
  }
  const app = express()
  app.use(express.json({ limit: '10mb' }))
  registerDxRoutes(app, {
    requireAiUser: (_request, _response, next) => next(),
    askGuard: ask('guard', guard),
    askReason: ask('reason', reason),
    parseJsonResponse: (raw) => JSON.parse(raw),
    getDiseases: async () => ({ index: diseaseIndex, source: 'snapshot' }),
    getReference: async () => reference,
    documentsFor: async () => [],
    abstractsFor: async () => abstracts,
    lexicon,
    supabaseUrl: '',
    supabaseAnonKey: '',
    geminiConfigured: () => configured,
    maxImageBytes: 8 * 1024 * 1024,
  })
  // fetch() refuses a few low port numbers ("bad port", all up to 10080), so take a higher one.
  let server
  do {
    server?.close()
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
  } while (server.address().port <= 10080)
  const post = (body) => fetch(`http://127.0.0.1:${server.address().port}/api/dx/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (response) => ({ status: response.status, body: await response.json() }))
  try {
    await run(post, calls)
  } finally {
    server.close()
  }
}

const photo = { mimeType: 'image/jpeg', data: Buffer.from('fake-jpeg-bytes').toString('base64') }
const context = { species: 'broiler', ageDays: 24, flockSize: 1500 }
const model = (disease, confidence) => ({ status: 'disease', predictions: [{ disease, confidence }, { disease: 'Healthy ', confidence: 1 - confidence }] })

test('route: a device-rejected photo without text is final and makes no AI call', async () => {
  await withServer({}, async (post, calls) => {
    const { body } = await post({ image: photo, context, onDevice: { status: 'rejectedInput', rejectReason: 'document' } })
    assert.deepEqual([body.status, body.reason, calls.guard.length], ['rejected', 'document', 0])
  })
})

test('route: the rice-goat photo gives no disease, whatever the classifier says', async () => {
  await withServer({ guard: { ...GUARD, image_check: { relevant: false, subject: 'not_poultry', quality: 'clear' }, image_signs: ['skin_scabs'] } }, async (post, calls) => {
    const { body } = await post({ image: photo, context, onDevice: model('Fowlpox', 0.999) })
    assert.deepEqual([body.status, body.reason, calls.reason.length], ['rejected', 'not_poultry', 0])
    assert.ok(!/fowlpox|0\.999/i.test(JSON.stringify(body)))
  })
})

test('route: wrong photo + real signs → the photo is ignored and the text is still answered', async () => {
  await withServer({
    guard: { ...GUARD, image_check: { relevant: false, subject: 'not_poultry', quality: 'clear' }, text_signs: ['bloody_droppings', 'fever', 'low_feed'] },
    reason: reasonFor({ slug: 'coccidiosis', support: 'strong', signs: ['bloody_droppings', 'low_feed'], reason_en: 'Blood fits [14]. Also [999].', reason_bn: 'রক্ত মেলে [১৪]।' }),
  }, async (post, calls) => {
    const { body } = await post({ image: photo, text: 'my chicken has a red diarrhoea fever and loss of appetite', context, onDevice: model('Fowlpox', 0.999) })
    assert.equal(body.status, 'ok')
    assert.equal(body.photoIgnored, 'not_poultry')
    assert.equal(body.imageCheck, null)
    assert.equal(body.imageModel, null)
    assert.ok(!JSON.stringify(body.differentials).includes('fowlpox'))
    assert.ok(!calls.reason[0][0].text.includes('Photo classifier (weak hint, often wrong): fowlpox'))
    const top = body.differentials[0]
    assert.deepEqual([top.slug, top.level], ['coccidiosis', 'likely'])
    // Citations: the coccidiosis entry is cited and renumbered; the invented [999] is gone.
    assert.ok(body.evidence.some((item) => /Coccidiosis/.test(item.locator)))
    assert.ok(!top.reasoning_en.includes('999'))
    assert.ok(top.reasoning_en && top.reasoning_bn && body.summary_en && body.summary_bn)
  })
})

test('route: the AI cannot invent signs, diseases, medicines or species', async () => {
  await withServer({
    guard: { ...GUARD, text_signs: ['cough', 'made_up_sign'] },
    reason: { ...reasonFor(
      { slug: 'made_up_plague', support: 'strong', signs: ['cough'] },
      { slug: 'coccidiosis', support: 'strong', signs: ['bloody_droppings'] }, // sign never observed
      { slug: 'duck_viral_hepatitis', support: 'strong', signs: ['cough'] }, // wrong species
      { slug: 'infectious_bronchitis', support: 'strong', signs: ['cough'], reason_en: 'Cough fits. Give tylosin 1 g per litre.', reason_bn: 'কাশি মেলে।' },
    ) },
  }, async (post) => {
    const { body } = await post({ text: 'birds coughing', context })
    assert.deepEqual(body.differentials.filter((item) => item.signals.ai).map((item) => item.slug), ['infectious_bronchitis'])
    assert.equal(body.differentials[0].level, 'possible')
    assert.ok(!/tylosin/i.test(JSON.stringify(body)))
    assert.ok(body.questions.length > 0)
    assert.deepEqual(body.understood.signs.map((sign) => sign.code), ['cough'])
  })
})

test('route: on an accepted photo the model names the disease and the AI explains it', async () => {
  const guard = { ...GUARD, image_check: { relevant: true, subject: 'live_bird', quality: 'clear' }, image_signs: ['skin_scabs'], observations_en: ['Scabs on the comb'], observations_bn: ['ঝুঁটিতে গুটি'] }
  await withServer({ guard, reason: reasonFor({ slug: 'fowlpox', support: 'strong', signs: ['skin_scabs'], reason_en: 'Fits.', reason_bn: 'মেলে।' }) }, async (post, calls) => {
    const { body } = await post({ image: photo, context, onDevice: model('Fowlpox', 0.97) })
    assert.equal(body.differentials[0].level, 'likely')
    assert.match(calls.reason[0][0].text, /PHOTO MODEL: .* recognised fowlpox \(97% photo match\)/)
    assert.deepEqual([body.differentials[0].slug, body.differentials[0].signals.image, body.stages[1].status], ['fowlpox', 0.97, 'done'])
    assert.equal(body.imageCheck.subject, 'live_bird')
  })
  // The AI sees no sign: the model's disease stays "possible", explained from the book.
  await withServer({ guard: { ...guard, image_signs: [] }, reason: reasonFor({ slug: 'fowlpox', support: 'weak', signs: [], reason_en: 'No scab is visible [1].', reason_bn: 'গুটি দেখা যায় না [1]।' }) }, async (post) => {
    const { body } = await post({ image: photo, context, onDevice: model('Fowlpox', 0.999) })
    assert.deepEqual([body.differentials.length, body.differentials[0].level, body.determined], [1, 'possible', true])
    assert.match(body.differentials[0].reasoning_en, /No scab/)
  })
  // Ducks: the model learned none of their diseases.
  await withServer({ guard: { ...guard, image_signs: [], duck: true } }, async (post) => {
    const { body } = await post({ image: photo, context, onDevice: model('Fowlpox', 0.999) })
    assert.deepEqual([body.differentials.length, body.stages[1].status], [0, 'inconclusive'])
  })
})

test('offline: same shape, written signs only, a photo alone is refused', () => {
  const run = (options) => offlineDiagnosis({ lexicon, diseaseIndex, context, ...options })
  const result = run({ text: 'রক্ত পায়খানা, ঝিমুনি', language: 'bn', hasPhoto: true })
  assert.deepEqual([result.differentials[0].slug, result.differentials[0].level, result.photoIgnored], ['coccidiosis', 'possible', 'unverified'])
  assert.ok(result.differentials.every((item) => item.level !== 'likely'))
  assert.equal(run({ hasPhoto: true }).reason, 'unverified')
  assert.deepEqual([run({ text: 'আমার ছেলের জ্বর আর কাশি' }).reason, run({ text: 'who won the match' }).reason], ['off_topic', 'off_topic'])
  assert.deepEqual([run({ text: 'my bird is not healthy' }).determined, run({ text: 'my bird is not healthy' }).questions.length > 0], [false, true])
})

test('web photo model: same network as the Android app, plain JavaScript', () => {
  const buffer = fs.readFileSync(path.join(root, 'public/models/vision/ops-weights.bin'))
  const engine = createVisionEngine(read('public/models/vision/ops.json'), new Float32Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length)))
  const result = engine.predict(new Uint8ClampedArray(224 * 224 * 4).fill(127))
  assert.equal(result.length, 10)
  assert.ok(Math.abs(result.reduce((sum, item) => sum + item.confidence, 0) - 1) < 1e-4)
  assert.equal(result.at(-1).disease, 'Other or unclear problem')
})

test('route: a sign the farmer denied is never used', async () => {
  await withServer({ guard: { ...GUARD, text_signs: ['cough'], absent_signs: ['bloody_droppings'] } }, async (post, calls) => {
    const { body } = await post({ text: 'রক্ত পায়খানা নেই, কিন্তু কাশি আছে', context, appLanguage: 'bn' })
    assert.deepEqual(body.understood.absent.map((sign) => sign.code), ['bloody_droppings'])
    assert.ok(!body.differentials.some((item) => item.slug === 'coccidiosis'))
    assert.match(calls.reason[0][0].text, /absent: bloody droppings/)
  })
})

test('route: text that is not about birds is refused; vague text asks questions', async () => {
  await withServer({ guard: { ...GUARD, about_poultry_health: false } }, async (post, calls) => {
    const { body } = await post({ text: 'who won the cricket match' })
    assert.deepEqual([body.status, body.reason, calls.reason.length], ['rejected', 'off_topic', 0])
    // A sign is written, but of a child, not of a bird.
    const child = await post({ text: 'my son has fever and cough' })
    assert.deepEqual([child.body.status, child.body.reason, calls.reason.length], ['rejected', 'off_topic', 0])
  })
  await withServer({ configured: false }, async (post) => {
    const { body } = await post({ text: 'আমার ছেলের জ্বর আর কাশি', appLanguage: 'bn' })
    assert.deepEqual([body.status, body.reason], ['rejected', 'off_topic'])
  })
  await withServer({}, async (post, calls) => {
    const { body } = await post({ text: 'my bird is not healthy' })
    assert.deepEqual([body.status, body.differentials.length, body.determined, calls.reason.length], ['ok', 0, false, 0])
    assert.ok(body.questions.length > 0 && body.questions.every((q) => q.en && q.bn))
  })
})

test('route: AI down → sign match only, never above possible, photo never judged', async () => {
  for (const options of [{ configured: false }, { guard: new Error('busy') }]) {
    await withServer(options, async (post) => {
      const text = await post({ text: 'রক্ত পায়খানা, ঝিমুনি, খাবার খায় না', image: photo, context, onDevice: model('Fowlpox', 0.99) })
      assert.equal(text.body.differentials[0].slug, 'coccidiosis')
      assert.ok(text.body.differentials.every((item) => item.level !== 'likely' && item.slug !== 'fowlpox'))
      assert.equal(text.body.photoIgnored, 'unverified')
      assert.equal(text.body.needsAiButUnavailable, true)
      const only = await post({ image: photo, context, onDevice: model('Fowlpox', 0.99) })
      assert.deepEqual([only.body.status, only.body.reason], ['rejected', 'unverified'])
    })
  }
  await withServer({ guard: { ...GUARD, text_signs: ['twisted_neck', 'green_droppings'] }, reason: new Error('busy') }, async (post) => {
    const { body } = await post({ text: 'twisted neck and green diarrhea', context })
    assert.ok(body.alerts.some((item) => item.code === 'notifiable_suspected'))
    assert.equal(body.escalate, true)
    assert.equal(body.stages.find((item) => item.code === 'ai').status, 'unavailable')
  })
})

test('route: a disease outside the database needs verified references', async () => {
  const options = {
    guard: { ...GUARD, other_signs: ['one leg forward, one leg back', 'grey eyes'] },
    abstracts: [{ pmid: '123', title: 'Marek disease review', journal: 'Avian Pathol', year: '2020', abstract: 'Text' }],
  }
  const outside = { ...reasonFor(), outside: { name_en: "Marek's disease", name_bn: 'মারেক্স রোগ' } }
  await withServer({ ...options, reason: [outside, { supported: true, summary_en: 'It is a herpesvirus disease [1].', summary_bn: 'এটি হার্পিসভাইরাস রোগ [১]।' }] }, async (post) => {
    const { body } = await post({ text: 'one leg forward one leg back, grey eyes', context })
    assert.equal(body.differentials.length, 0)
    assert.equal(body.external.name_bn, 'মারেক্স রোগ')
    assert.equal(body.external.evidence[0].url, 'https://pubmed.ncbi.nlm.nih.gov/123/')
  })
  // Uncited or unsupported explanations are not shown.
  await withServer({ ...options, reason: [outside, { supported: true, summary_en: 'Trust me.', summary_bn: 'বিশ্বাস করুন।' }] }, async (post) => {
    assert.equal((await post({ text: 'one leg forward one leg back, grey eyes', context })).body.external, null)
  })
})

test('route: input validation', async () => {
  await withServer({}, async (post) => {
    assert.equal((await post({})).status, 400)
    assert.equal((await post({ image: { mimeType: 'application/pdf', data: 'AAAA' } })).status, 400)
  })
})

test('photo model percentages: only classes trusted for this kind of photo, the rest as "other"', () => {
  const imageResult = evaluateImagePredictions([
    { disease: 'Poultry coccidiosis', confidence: 0.9 }, { disease: 'Bumblefoot', confidence: 0.04 },
    { disease: 'Healthy droppings', confidence: 0.03 }, { disease: 'Healthy bird', confidence: 0.03 },
  ])
  const droppings = photoModelScores({ diseaseIndex, imageResult, subject: 'droppings' })
  assert.deepEqual(droppings.map((item) => [item.slug, item.percent]), [['coccidiosis', 90], ['healthy', 3], ['other', 7]])
  assert.ok(droppings[0].name_bn && droppings[1].name_en === 'Healthy droppings')
  // A foot photo: the model is not trusted with bumblefoot, so it is not named.
  const foot = evaluateImagePredictions([{ disease: 'Bumblefoot', confidence: 0.99 }, { disease: 'Healthy bird', confidence: 0.01 }])
  assert.deepEqual(photoModelScores({ diseaseIndex, imageResult: foot, subject: 'live_bird' }).map((item) => [item.slug, item.percent]), [['healthy', 1], ['other', 99]])
  assert.equal(photoModelScores({ diseaseIndex, imageResult, subject: 'necropsy_lesion' }), null)
  assert.equal(photoModelScores({ diseaseIndex, imageResult, subject: 'droppings', duck: true }), null)
  assert.equal(photoModelScores({ diseaseIndex, imageResult: null, subject: 'droppings' }), null)
})
