// Phase 5 golden tests: image relevance guardrail, differentials and biosecurity alerts, and the
// /api/dx/analyze route with a MOCKED Gemini (no live AI calls — the free-tier quota is untouched).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Buffer } from 'node:buffer'
import express from 'express'
import {
  biosecurityAlerts,
  buildDiseaseIndex,
  combineDifferentials,
  decideImageRelevance,
  evaluateImagePredictions,
  findClinicalMatches,
  inspectImagePixels,
  shouldEscalate,
} from '../src/lib/dxPipeline.js'
import { registerDxRoutes } from '../server/dxRoutes.js'

const root = path.resolve(import.meta.dirname, '..')
const kb = JSON.parse(fs.readFileSync(path.join(root, 'src/data/knowledgeBaseSnapshot.json'), 'utf8'))
const signIndex = JSON.parse(fs.readFileSync(path.join(root, 'src/data/poultry-disease-signs.json'), 'utf8'))
const diseaseIndex = buildDiseaseIndex(kb.diseases)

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

test('differentials name only diseases in the reference table and carry biosecurity alerts', () => {
  const clinical = findClinicalMatches(signIndex, 'twisted neck, greenish diarrhea and sudden deaths in the shed')
  const differentials = combineDifferentials({
    diseaseIndex,
    clinicalMatches: clinical,
    aiDifferentials: [
      { disease: 'Newcastle Disease (Ranikhet)', support: 'strong', reasoning: 'nervous signs' },
      { disease: 'Made-up Fever', support: 'strong' },
      { disease: 'Avian Influenza', support: 'weak' },
    ],
  })
  assert.ok(differentials.every((item) => kb.diseases.some((row) => row.slug === item.slug)))
  assert.equal(differentials[0].slug, 'newcastle_disease')
  assert.match(differentials[0].name_bn, /রানীক্ষেত/)
  assert.ok(!differentials.some((item) => /made-up/i.test(item.name_en)))
  const alerts = biosecurityAlerts({ differentials, text: 'twisted neck, greenish diarrhea and sudden deaths in the shed' })
  const codes = alerts.map((item) => item.code)
  assert.ok(codes.includes('notifiable_suspected'))
  assert.ok(codes.includes('neurological_signs'))
  assert.ok(codes.includes('sudden_mortality'))
  assert.equal(codes.at(-1), 'general_biosecurity')
  assert.ok(alerts.every((item) => item.message_en && item.message_bn))
  assert.equal(shouldEscalate({ differentials, alerts }), true)
  // Bangla signs trigger the same alerts.
  assert.ok(biosecurityAlerts({ text: 'হঠাৎ অনেক মুরগি মারা যাচ্ছে, ঘাড় বাঁকা' }).some((item) => item.code === 'neurological_signs'))
})

test('a rejected or inconclusive image never contributes a score', () => {
  const inconclusive = evaluateImagePredictions([{ disease: 'Fowlpox', confidence: 0.5 }, { disease: 'Healthy', confidence: 0.5 }])
  const differentials = combineDifferentials({ diseaseIndex, imageResult: inconclusive })
  assert.deepEqual(differentials, [])
})

// ---- Route tests with a mocked Gemini ----
async function withServer({ gemini, configured = true }, run) {
  const calls = []
  const app = express()
  app.use(express.json({ limit: '10mb' }))
  registerDxRoutes(app, {
    requireAiUser: (_request, _response, next) => next(),
    geminiGenerate: async (parts, options) => {
      calls.push({ parts, options })
      return typeof gemini === 'function' ? gemini(parts) : JSON.stringify(gemini)
    },
    parseJsonResponse: (raw) => JSON.parse(raw),
    sendGeminiError: (response) => response.status(503).json({ error: 'quota' }),
    isGeminiError: () => false,
    getDiseases: async () => ({ index: diseaseIndex, source: 'snapshot' }),
    signIndex,
    supabaseUrl: '',
    supabaseAnonKey: '',
    geminiConfigured: () => configured,
    maxImageBytes: 8 * 1024 * 1024,
  })
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  const post = (body) => fetch(`http://127.0.0.1:${server.address().port}/api/dx/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (response) => ({ status: response.status, body: await response.json() }))
  try {
    await run(post, calls)
  } finally {
    server.close()
  }
}

const photo = { mimeType: 'image/jpeg', data: Buffer.from('fake-jpeg-bytes').toString('base64') }
const context = { species: 'broiler', ageDays: 24, flockSize: 1500 }

test('route: a device-rejected photo is final and makes no AI call', async () => {
  await withServer({ gemini: {} }, async (post, calls) => {
    const result = await post({ image: photo, context, onDevice: { status: 'rejectedInput', rejectReason: 'document' } })
    assert.equal(result.body.status, 'rejected')
    assert.equal(result.body.reason, 'document')
    assert.equal(calls.length, 0)
  })
})

test('route: a selfie / random object is rejected with no differentials or scores', async () => {
  await withServer({ gemini: { image_check: { relevant: false, subject: 'not_poultry', quality: 'clear' }, differentials: [{ disease: 'Fowlpox', support: 'strong' }] } }, async (post, calls) => {
    const result = await post({ image: photo, text: 'birds coughing', context, onDevice: { status: 'disease', predictions: [{ disease: 'Fowlpox', confidence: 0.93 }, { disease: 'Healthy', confidence: 0.07 }] } })
    assert.equal(calls.length, 1)
    assert.equal(result.body.status, 'rejected')
    assert.equal(result.body.reason, 'not_poultry')
    assert.equal(result.body.differentials, undefined)
    assert.ok(!JSON.stringify(result.body).includes('0.93'))
  })
})

test('route: a blurry bird photo asks for a retake', async () => {
  await withServer({ gemini: { image_check: { relevant: false, subject: 'live_bird', quality: 'blurry' }, differentials: [] } }, async (post) => {
    const result = await post({ image: photo, context, onDevice: { status: 'inconclusive', predictions: [] } })
    assert.equal(result.body.status, 'rejected')
    assert.equal(result.body.reason, 'unclear_subject')
  })
})

test('route: a relevant photo + signs gives table-only differentials, alerts and escalation', async () => {
  await withServer({
    gemini: {
      image_check: { relevant: true, subject: 'live_bird', quality: 'clear' },
      observations: ['Twisted neck in two birds'],
      differentials: [{ disease: 'Newcastle Disease (Ranikhet)', support: 'strong', reasoning: 'torticollis' }, { disease: 'Unknown Plague', support: 'strong' }],
      summary: 'Nervous signs; confirm with a vet.',
    },
  }, async (post, calls) => {
    const result = await post({
      image: photo,
      text: 'twisted neck and green diarrhea',
      context,
      appLanguage: 'en',
      onDevice: { status: 'disease', predictions: [{ disease: 'Newcastle disease', confidence: 0.88 }, { disease: 'Healthy', confidence: 0.06 }, { disease: 'Fowlpox', confidence: 0.06 }] },
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].parts.length, 2) // prompt + photo
    assert.equal(result.body.status, 'ok')
    assert.equal(result.body.imageCheck.source, 'ai')
    assert.equal(result.body.differentials[0].slug, 'newcastle_disease')
    assert.ok(result.body.differentials[0].signals.image > 0.8)
    assert.ok(!result.body.differentials.some((item) => /plague/i.test(item.name_en)))
    assert.ok(result.body.alerts.some((item) => item.code === 'notifiable_suspected'))
    assert.equal(result.body.escalate, true)
  })
})

test('route: symptoms that match the sign index need no AI call', async () => {
  await withServer({ gemini: () => { throw new Error('should not be called') } }, async (post, calls) => {
    const result = await post({ text: 'bloody droppings, ruffled feathers and weight loss', context })
    assert.equal(calls.length, 0)
    assert.equal(result.body.status, 'ok')
    assert.equal(result.body.differentials[0].slug, 'coccidiosis')
  })
})

test('route: without the AI service a photo counts only if the device guardrail accepted it', async () => {
  await withServer({ gemini: {}, configured: false }, async (post, calls) => {
    const unverified = await post({ image: photo, context, onDevice: { status: 'inconclusive', predictions: [{ disease: 'Fowlpox', confidence: 0.5 }, { disease: 'Healthy', confidence: 0.5 }] } })
    assert.equal(unverified.body.status, 'rejected')
    assert.equal(unverified.body.reason, 'unverified')
    const accepted = await post({ image: photo, context, onDevice: { status: 'disease', predictions: [{ disease: 'Fowlpox', confidence: 0.9 }, { disease: 'Healthy', confidence: 0.1 }] } })
    assert.equal(accepted.body.status, 'ok')
    assert.equal(accepted.body.imageCheck.source, 'on_device')
    assert.equal(accepted.body.differentials[0].slug, 'fowlpox')
    assert.equal(calls.length, 0)
  })
})

test('route: input validation', async () => {
  await withServer({ gemini: {} }, async (post) => {
    assert.equal((await post({})).status, 400)
    assert.equal((await post({ image: { mimeType: 'application/pdf', data: 'AAAA' } })).status, 400)
  })
})
