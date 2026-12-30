/**
 * Runs the app's own diagnosis route (Gemini + database + rules) on the cases, in three ways:
 *   signs, photo, both (or each: every photo of the list alone, without the cases).   node scripts/vision/combined/run.mjs <photos.json> <out.json> <signs|photo|both|each> [part parts]
 * photos.json: [{ cls, path, predictions: [{ disease, confidence }] }] made by predict.py from unseen photos; the photo
 * is of the SAME DISEASE, not of the same flock. Nothing is written to the database: no Supabase write key is passed.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerDxRoutes, createDiseaseLoader } from '../../../server/dxRoutes.js'
import { createReferenceLoader } from '../../../server/dxEvidence.js'
import { createModelChain } from '../../../server/geminiChain.js'
import { CASES } from './cases.mjs'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]))
const key = env.GEMINI_API_KEY
const [photosFile, outFile, way, part = '0', parts = '1'] = process.argv.slice(2)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function generate(partsIn, generationConfig = {}, { timeoutMs = 60000, model } = {}) {
  // DX_CACHE=<folder>: an AI answer to exactly the same question is read again instead of asked again
  const saved = process.env.DX_CACHE && path.join(process.env.DX_CACHE, createHash('sha1').update(JSON.stringify([model, partsIn, generationConfig])).digest('hex') + '.txt')
  if (saved && fs.existsSync(saved)) return fs.readFileSync(saved, 'utf8')
  for (let attempt = 0; ; attempt += 1) {
    await paced()
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ role: 'user', parts: partsIn }], generationConfig: { temperature: 0, ...generationConfig } }), signal: AbortSignal.timeout(timeoutMs) })
    const j = await r.json().catch(() => ({}))
    if (r.ok) { const t = j.candidates?.[0]?.content?.parts?.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('\n').trim(); if (t) { if (saved) fs.writeFileSync(saved, t); return t } }
    if (attempt >= 1) { const e = new Error(`gemini ${r.status} ${String(j?.error?.message || '').slice(0, 90)}`); e.status = r.status; throw e }
    await wait(r.status === 429 ? 20000 : 1500)
  }
}
const parseJson = (raw) => JSON.parse(String(raw).replace(/^```(?:json)?\s*|\s*```$/g, ''))
const slow = new Map()
const chain = (models) => createModelChain({ slow, generate, models, hedgeMs: 70000, timeoutMs: 60000, totalMs: 160000 })
const getReference = createReferenceLoader({ bundlePath: path.join(root, 'src/data/diseaseReferenceSnapshot.json') })
// 13 AI calls a minute at most: the free quota is shared with the live app
let turn = Promise.resolve()
const paced = () => (turn = turn.then(() => wait(4600)))
let handler
registerDxRoutes({ post: (p, _m, h) => { if (p === '/api/dx/analyze') handler = h } }, {
  requireAiUser: null, askGuard: chain(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']), askReason: chain(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']),
  parseJsonResponse: parseJson, getDiseases: createDiseaseLoader({ snapshotPath: path.join(root, 'src/data/knowledgeBaseSnapshot.json') }), getReference,
  documentsFor: async () => [], abstractsFor: async () => [], lexicon: JSON.parse(fs.readFileSync(path.join(root, 'src/data/dxSignLexicon.json'), 'utf8')),
  supabaseUrl: null, supabaseAnonKey: null, geminiConfigured: () => true, maxImageBytes: 8e6, localTestBypass: null,
})
const photos = photosFile === '-' ? [] : JSON.parse(fs.readFileSync(photosFile, 'utf8'))
const seen = {}
const jobs = way === 'each' ? photos.map((photo, index) => ({ index, item: { cls: photo.cls, ok: photo.ok || [], text: '' }, photo })) : CASES.map((item, index) => { const n = (seen[item.cls] = (seen[item.cls] ?? -1) + 1); return { index, item, photo: photos.filter((p) => p.cls === item.cls)[n] } }).filter((j) => (way === 'signs' || j.photo) && j.index % Number(parts) === Number(part))
// A second run of the same command keeps the cases the AI answered and repeats only those it could not reach.
const out = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')).filter((o) => o.ai) : []
for (const { index, item, photo } of jobs) {
  if (out.some((o) => o.index === index)) continue
  const body = { text: way === 'photo' || way === 'each' ? '' : item.text, context: { species: 'other' }, appLanguage: 'en', platform: 'web' }
  if (way !== 'signs') { body.image = { mimeType: 'image/jpeg', data: fs.readFileSync(photo.path).toString('base64') }; body.onDevice = { status: 'disease', predictions: photo.predictions } }
  const t0 = Date.now()
  const res = await new Promise((resolve) => { const response = { code: 200, status(c) { this.code = c; return this }, json(b) { resolve({ code: this.code, ...b }) } }; Promise.resolve(handler({ body }, response)).catch((e) => resolve({ error: String(e) })) })
  out.push({ index, cls: item.cls, ok: item.ok, status: res.status, reason: res.reason, subject: res.imageCheck?.subject, ml: res.imageModel, signs: res.understood?.signs?.map((s) => s.code), dx: (res.differentials || []).map((d) => [d.slug, d.level]), ai: res.aiUsed && !res.needsAiButUnavailable, ms: Date.now() - t0, error: res.error })
  fs.writeFileSync(outFile, JSON.stringify(out))
  await wait(400)
}
console.log(way, part, out.length, 'done', out.filter((o) => !o.ai).length, 'without AI')
