// Medicine-use data (phase 1): only checks made to treat birds are recorded and counted.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { parseRxUse, readCount, rxCategoryKey } from '../src/lib/rxUse.js'
import { toRxContextPayload } from '../src/lib/rxContext.js'
import { buildIndex } from '../src/lib/rxAudit.js'
import { registerRxRoutes } from '../server/rxRoutes.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const snapshot = JSON.parse(read('../src/data/knowledgeBaseSnapshot.json'))

test('days and birds: Bangla or English digits, sensible limits', () => {
  assert.equal(readCount('১,২০০'), 1200)
  assert.equal(readCount(''), null)
  assert.ok(Number.isNaN(readCount('5 days')))
  assert.deepEqual(parseRxUse({ status: 'given', birds: '৫০০', medicines: [{ index: 1, days: '৫' }] }), { status: 'given', birds: 500, medicines: [{ index: 1, days: 5 }] })
  assert.deepEqual(parseRxUse({ status: 'given', birds: '', medicines: [{ index: 0 }] }), { status: 'given', birds: null, medicines: [{ index: 0, days: null }] })
  assert.deepEqual(parseRxUse({ status: 'not_yet', birds: '9', medicines: [{ index: 0 }] }), { status: 'not_yet', birds: null, medicines: [] })
  for (const bad of [null, { status: 'maybe' }, { status: 'given', medicines: [] }, { status: 'given', medicines: [{ index: 0, days: 61 }] }, { status: 'given', medicines: [{ index: 0, days: 0 }] }, { status: 'given', birds: 'many', medicines: [{ index: 0 }] }, { status: 'given', medicines: [{ index: -1 }] }]) {
    assert.equal(parseRxUse(bad), null, JSON.stringify(bad))
  }
})

test('every medicine kind in the database has a label in both languages', () => {
  const kinds = new Set(snapshot.products.map((product) => product.category))
  for (const lang of ['bn', 'en']) {
    const texts = JSON.parse(read(`../src/locales/${lang}/translation.json`))
    for (const kind of kinds) assert.ok(texts[rxCategoryKey(kind)], `${lang} ${kind}`)
  }
  assert.equal(rxCategoryKey('something_else'), '')
})

// The real routes with a stand-in for Express and the database.
let calls = []
let reject = null
let rpcReply = true
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body)
  calls.push({ path: String(url).split('/rest/v1/')[1], body })
  const error = reject?.(body)
  return error ? new Response(error, { status: 400 }) : new Response(JSON.stringify(rpcReply), { status: 200 })
}

const routes = {}
const pass = (request, response, next) => next()
const app = { post: (path, ...handlers) => { [path].flat().forEach((item) => { routes[item] = handlers.at(-1) }) }, get() {} }
registerRxRoutes(app, {
  requireAiUser: pass, requireSignedInUser: pass, getKnowledgeBase: async () => ({ index: buildIndex(snapshot), source: 'snapshot' }),
  geminiGenerate: async () => { throw new Error('no AI in tests') }, parseJsonResponse: JSON.parse, sendGeminiError: (error, response) => response.status(500).json({ error: String(error) }),
  createGeminiEmbedding: async () => null, matchVeterinaryDocs: async () => [], supabaseUrl: 'https://db.test', supabaseAnonKey: 'k', maxFileBytes: 1e6, geminiConfigured: false,
})
async function call(path, body, user = {}) {
  let status = 200
  let json = null
  const response = { status(code) { status = code; return this }, json(value) { json = value; return this } }
  await routes[path]({ body, userId: 'u1', authorizationHeader: 'Bearer t', ...user }, response, (error) => { throw error })
  return { status, json }
}
const flock = toRxContextPayload({ prescribedBy: 'registered_vet', productionType: 'broiler', locationSource: 'none' }, 'bn')
const logs = () => calls.filter((item) => item.path === 'prescription_analysis_logs')
beforeEach(() => { calls = []; reject = null; rpcReply = true })

test('a check for treatment is saved with its purpose and the kind of every medicine', async () => {
  const { json } = await call('/api/rx/confirm', { medicines: [{ name: 'Doxivet' }, { name: 'Ciprofloxacin' }], context: flock })
  assert.equal(logs().length, 1)
  const row = logs()[0].body
  assert.equal(row.purpose, 'treatment')
  assert.equal(json.recordId, row.id)
  assert.equal(json.saved, true)
  assert.deepEqual(row.medicines.map((item) => [item.category, item.antimicrobial]), [['antibiotic', true], ['antibiotic', true]])
})

test('a check to learn needs no flock details and is never saved', async () => {
  const scan = await call('/api/rx/confirm', { medicines: [{ name: 'Doxivet' }], context: { platform: 'web', appLanguage: 'bn' }, infoOnly: true })
  assert.equal(scan.status, 200)
  assert.deepEqual([scan.json.saved, scan.json.recordId, scan.json.infoOnly], [false, null, true])
  assert.equal(scan.json.medicines[0].inputName, 'Doxivet')
  const search = await call('/api/rx/withdrawal', { query: 'Doxivet', infoOnly: true, context: { platform: 'web', appLanguage: 'bn' } })
  assert.deepEqual([search.json.saved, search.json.recordId], [false, null])
  assert.equal(logs().length, 0)
  assert.equal((await call('/api/rx/confirm', { medicines: [{ name: 'Doxivet' }], context: { platform: 'web' } })).status, 400)
})

test('before the database has the new column the record is still kept, without a purpose', async () => {
  reject = (body) => ('purpose' in body ? `Could not find the 'purpose' column` : null)
  const { json } = await call('/api/rx/confirm', { medicines: [{ name: 'Doxivet' }], context: flock })
  assert.equal(json.saved, true)
  assert.equal(logs().length, 2)
  assert.ok(!('purpose' in logs()[1].body))
})

test('the answer goes to the user’s own record; test users never reach the database', async () => {
  const recordId = '7b2f8f0e-1111-4222-8333-444455556666'
  const answer = { recordId, status: 'given', birds: 500, medicines: [{ index: 0, days: 5 }] }
  assert.deepEqual((await call('/api/rx/use', answer)).json, { saved: true })
  assert.deepEqual(calls[0], { path: 'rpc/rx_record_use', body: { p_record: recordId, p_status: 'given', p_birds: 500, p_medicines: [{ index: 0, days: 5 }] } })
  rpcReply = false
  assert.deepEqual((await call('/api/rx/use', answer)).json, { saved: false })
  calls = []
  assert.deepEqual((await call('/api/rx/use', answer, { isDevGuest: true })).json, { saved: false })
  assert.deepEqual((await call('/api/rx/use', { ...answer, recordId: 'x' })).json, { saved: false })
  assert.equal((await call('/api/rx/use', { ...answer, birds: 'abc' })).status, 400)
  const tester = await call('/api/rx/confirm', { medicines: [{ name: 'Doxivet' }], context: flock }, { isDevGuest: true })
  assert.equal(tester.json.saved, false)
  assert.equal(calls.length, 0)
})

test('graphs: treatment only, real antibiotic names only, nothing filled in', async () => {
  const store = new Map()
  globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: (key) => store.delete(key) }
  const { savePrescriptionLog, updatePrescriptionUse } = await import('../src/lib/clinicalLogsStore.js')
  const { getLiveAntibioticAnalytics } = await import('../src/lib/analyticsEngine.js')
  const doxy = { tradeName: 'Doxivet', antimicrobials: [{ genericName: 'Doxycycline' }] }
  const vitamin = { tradeName: 'Vitamin AD3E', genericName: 'Vitamin A', antimicrobials: [] }
  savePrescriptionLog({ id: 'learn', source: 'image_scan', medications: [doxy] })
  assert.equal(getLiveAntibioticAnalytics('all', '').total, 0)
  savePrescriptionLog({ id: 'treat', source: 'image_scan', purpose: 'treatment', medications: [vitamin, doxy, { tradeName: 'Unknown name' }] })
  const all = getLiveAntibioticAnalytics('all', '')
  assert.equal(all.total, 1)
  assert.equal(all.classes[0].generics[0].name, 'Doxycycline')
  assert.equal(getLiveAntibioticAnalytics('all', 'Rajshahi').total, 0)
  assert.doesNotMatch(JSON.stringify(all), /2nd Gen|7 days|5 days|Veterinary Formulator|Analyzed Medicine/)
  updatePrescriptionUse('treat', { status: 'given', birds: 10, medicines: [{ index: 0, days: 3 }] })
  assert.equal(getLiveAntibioticAnalytics('all', '').total, 0)
  updatePrescriptionUse('treat', { status: 'given', birds: 10, medicines: [{ index: 1, days: 3 }] })
  assert.equal(getLiveAntibioticAnalytics('all', '').total, 1)
  updatePrescriptionUse('treat', { status: 'not_given', birds: null, medicines: [] })
  assert.equal(getLiveAntibioticAnalytics('all', '').total, 0)
})

test('database file: own record only, treatment only, and no free text in the export', () => {
  const sql = read('../supabase/migrations/202612310001_rx_treatment_use.sql')
  assert.match(sql, /l\.id = p_record and l\.user_id = auth\.uid\(\) and l\.purpose = 'treatment'/)
  assert.match(sql, /revoke all on function public\.rx_record_use\(uuid, text, integer, jsonb\) from public, anon;/)
  assert.equal(sql.match(/where l\.purpose = 'treatment';/g).length, 2)
  const view = sql.slice(sql.indexOf('create or replace view public.rx_medicine_use_export'))
  assert.doesNotMatch(view, /user_id|transcription|file_name|latitude|'name'|clinical_signs/)
})
