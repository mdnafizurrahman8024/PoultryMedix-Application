// Phase 6 golden tests: citation verification, evidence numbering, PubMed PMID confirmation, the
// disease reference bundle's integrity and safety, and the evidence / explain routes with a MOCKED
// Gemini and MOCKED NCBI (no live calls).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import { buildEvidence, explainModeFor, isValidPmid, pubmedQueryFor, verifyCitations } from '../src/lib/dxEvidence.js'
import { createPubMedLookup, createReferenceLoader, registerDxEvidenceRoutes } from '../server/dxEvidence.js'

const root = path.resolve(import.meta.dirname, '..')
const bundlePath = path.join(root, 'src/data/diseaseReferenceSnapshot.json')
const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'))
const kb = JSON.parse(fs.readFileSync(path.join(root, 'src/data/knowledgeBaseSnapshot.json'), 'utf8'))

test('verifyCitations keeps supplied ids and strips invented ones', () => {
  const out = verifyCitations('Newcastle disease spreads fast [1]. It is caused by a paramyxovirus [2, 9]. A 2031 trial proved it [7].', [1, 2, 3])
  assert.equal(out.text, 'Newcastle disease spreads fast [1]. It is caused by a paramyxovirus [2]. A 2031 trial proved it.')
  assert.deepEqual(out.cited, [1, 2])
  assert.deepEqual(out.dropped.sort(), [7, 9])
  assert.equal(out.uncitedSentences, 1)
  assert.deepEqual(verifyCitations('Ranges work [1-3].', [1, 2, 3]).cited, [1, 2, 3])
  assert.equal(verifyCitations('বাংলাতেও কাজ করে [4]।', [1]).text, 'বাংলাতেও কাজ করে।')
  // Bangla-digit markers are checked too (an invented [৯৯] must not slip through).
  const bnCheck = verifyCitations('রানীক্ষেত দ্রুত ছড়ায় [১, ৩]। নতুন ওষুধ আছে [৯৯]।', [1, 2, 3])
  assert.equal(bnCheck.text, 'রানীক্ষেত দ্রুত ছড়ায় [1, 3]। নতুন ওষুধ আছে।')
  assert.deepEqual(bnCheck.dropped, [99])
})

test('PMIDs must be plain numbers', () => {
  assert.ok(isValidPmid('34567890'))
  assert.ok(!isValidPmid('PMC123'))
  assert.ok(!isValidPmid('123456789'))
  assert.ok(!isValidPmid(''))
})

test('the reference bundle is complete, cites only library sources and stays drug-free for farmers', () => {
  const slugs = kb.diseases.map((d) => d.slug).filter((s) => s !== 'healthy')
  assert.deepEqual(Object.keys(bundle.diseases).sort(), slugs.sort())
  assert.equal(bundle.review_status, 'draft_pending_vet_review')
  const antimicrobials = kb.antimicrobials.flatMap((a) => [a.generic_name, ...(a.synonyms || [])]).filter((n) => n && n.length > 4).map((n) => n.toLowerCase())
  assert.ok(antimicrobials.length > 20, 'antimicrobial names loaded')
  for (const [slug, d] of Object.entries(bundle.diseases)) {
    for (const link of d.sources) {
      assert.ok(bundle.sources[link.code], `${slug} cites unknown source ${link.code}`)
      assert.ok(link.pages.every(Number.isInteger), `${slug} ${link.code} pages`)
    }
    for (const lang of ['en', 'bn']) {
      assert.ok(d[lang].signs.length >= 1 && d[lang].actions.length >= 1, `${slug} ${lang}`)
      const farmText = [...d[lang].actions, d[lang].prevention].join(' ').toLowerCase()
      for (const name of antimicrobials) assert.ok(!farmText.includes(name), `${slug} ${lang} names ${name}`)
    }
    for (const diff of d.differentials) assert.ok(bundle.diseases[diff], `${slug} → ${diff}`)
  }
  // WOAH-listed flags survive in both snapshots now.
  assert.equal(bundle.diseases.newcastle_disease.woah_listed, true)
  assert.equal(kb.diseases.find((d) => d.slug === 'infectious_bursal_disease').woah_listed, true)
  for (const url of Object.values(bundle.sources).map((s) => s.url).filter(Boolean)) assert.match(url, /^https:\/\//)
})

test('evidence numbering: library sources with pages, book passages, confirmed PubMed only', () => {
  const evidence = buildEvidence({
    reference: bundle.diseases.newcastle_disease,
    library: bundle.sources,
    documents: [{ content: 'Velogenic strains cause nervous signs…', source_code: 'MSD-ND', page: 10 }, { content: 'unrelated', source_code: 'POULTRYSITE-MYCO', page: 1 }],
    pubmed: [{ pmid: '31234567', title: 'Newcastle disease review', journal: 'Avian Pathol', year: '2020' }, { pmid: 'abc', title: 'fake' }],
  })
  assert.deepEqual(evidence.map((e) => e.id), evidence.map((_e, i) => i + 1))
  assert.ok(evidence.some((e) => e.kind === 'reference' && e.code === 'WOAH-TM-ND' && /^p\. /.test(e.locator)))
  assert.equal(evidence.filter((e) => e.kind === 'document').length, 1) // tier-3 web page excluded
  assert.equal(evidence.filter((e) => e.kind === 'pubmed').length, 1)
  assert.equal(evidence.find((e) => e.kind === 'pubmed').url, 'https://pubmed.ncbi.nlm.nih.gov/31234567/')
  assert.match(pubmedQueryFor(bundle.diseases.newcastle_disease), /"Newcastle Disease"\[ti\]/)
  assert.doesNotMatch(pubmedQueryFor(bundle.diseases.coccidiosis, { slug: 'coccidiosis' }).split(' AND ')[0], /tiab/) // a mention in the abstract is not enough
  assert.match(pubmedQueryFor(bundle.diseases.helminthiasis, { slug: 'helminthiasis' }), /"helminth infection"\[ti\]/)
})

test('PubMed lookup returns only PMIDs that esummary confirms', async () => {
  const calls = []
  const lookup = createPubMedLookup({
    fetchImpl: async (url) => {
      calls.push(String(url))
      if (String(url).includes('esearch')) return new Response(JSON.stringify({ esearchresult: { idlist: ['111', '222', 'x9'] } }))
      return new Response(JSON.stringify({ result: { uids: ['111', '222'], 111: { uid: '111', title: 'Real review.', source: 'Poult Sci', pubdate: '2021 Mar' }, 222: { uid: '222', error: 'cannot get document summary' } } }))
    },
  })
  const records = await lookup('newcastle_disease', bundle.diseases.newcastle_disease)
  assert.deepEqual(records, [{ pmid: '111', title: 'Real review', journal: 'Poult Sci', year: '2021' }])
  assert.ok(calls.every((u) => u.startsWith('https://eutils.ncbi.nlm.nih.gov/')))
  await lookup('newcastle_disease', bundle.diseases.newcastle_disease)
  assert.equal(calls.length, 2) // cached
})

test('only a disease outside the database may be searched by abstract, and only when no title fits', async () => {
  const terms = []
  const lookup = createPubMedLookup({
    fetchImpl: async (url) => {
      const term = new URL(url).searchParams.get('term')
      if (term) terms.push(term.split(' AND ')[0])
      return new Response(JSON.stringify({ esearchresult: { idlist: [] } }))
    },
  })
  assert.deepEqual(await lookup('coccidiosis', bundle.diseases.coccidiosis), [])
  assert.equal(terms.length, 1)
  await lookup("outside:marek's disease", { name_en: "Marek's disease", aliases: [] })
  assert.deepEqual(terms.slice(1), [`("Marek's disease"[ti])`, `("Marek's disease"[tiab])`])
})

async function withServer(gemini, run, role = 'farmer') {
  const calls = []
  const app = express()
  app.use(express.json())
  registerDxEvidenceRoutes(app, {
    requireSignedInUser: (_q, _r, next) => next(),
    requireAiUser: (request, _r, next) => {
      request.aiRole = role
      next()
    },
    geminiGenerate: async (parts) => {
      calls.push(parts)
      return JSON.stringify(gemini)
    },
    parseJsonResponse: (raw) => JSON.parse(raw),
    sendGeminiError: (response) => response.status(503).json({ error: 'quota' }),
    isGeminiError: () => false,
    getReference: createReferenceLoader({ supabaseUrl: '', supabaseAnonKey: '', bundlePath }),
    pubmedFor: async () => [{ pmid: '31234567', title: 'Newcastle disease: a review', journal: 'Avian Pathol', year: '2020' }],
    documentsFor: async () => [],
    geminiConfigured: () => true,
  })
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  const post = (route, body) => fetch(`http://127.0.0.1:${server.address().port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then(async (r) => ({ status: r.status, body: await r.json() }))
  try {
    await run(post, calls)
  } finally {
    server.close()
  }
}

test('route: evidence needs no AI call and returns the bilingual reference with numbered sources', async () => {
  await withServer({}, async (post, calls) => {
    const r = await post('/api/dx/evidence', { slug: 'newcastle_disease' })
    assert.equal(r.status, 200)
    assert.equal(calls.length, 0)
    assert.equal(r.body.reference.review_status, 'draft')
    assert.match(r.body.reference.bn.cause, /ভাইরাস/)
    assert.ok(r.body.evidence.length >= 3)
    assert.equal(r.body.evidence.at(-1).kind, 'pubmed')
    assert.equal((await post('/api/dx/evidence', { slug: 'DROP TABLE' })).status, 400)
    assert.equal((await post('/api/dx/evidence', { slug: 'unicorn_fever' })).status, 404)
  })
})

test('route: explain keeps real citations, strips invented ones and reports them', async () => {
  await withServer({
    en: { summary: 'Newcastle disease is a viral disease that spreads quickly [1]. A 2031 trial found a cure [99].', points: ['Isolate the flock [1, 42]', 'Call a vet [2]'] },
    bn: { summary: 'রানীক্ষেত দ্রুত ছড়ায় [1]।', points: ['ফ্লক আলাদা করুন [1]'] },
  }, async (post, calls) => {
    const r = await post('/api/dx/explain', { slug: 'newcastle_disease', text: 'twisted neck', language: 'bn' })
    assert.equal(r.status, 200)
    assert.equal(calls.length, 1)
    const prompt = calls[0][0].text
    assert.match(prompt, /\[1\] /)
    assert.match(prompt, /Use only numbers listed below/)
    assert.ok(!r.body.narrative.en.summary.includes('[99]'))
    assert.equal(r.body.narrative.en.points[0], 'Isolate the flock [1]')
    assert.deepEqual(r.body.droppedCitations.sort((a, b) => a - b), [42, 99])
    assert.equal(r.body.narrative.bn.summary, 'রানীক্ষেত দ্রুত ছড়ায় [1]।')
  })
})

test('two-tier evidence: the PoultryMedix Reference Book is [1], supporting sources follow with their type', () => {
  const evidence = buildEvidence({ reference: bundle.diseases.coccidiosis, library: bundle.sources })
  assert.equal(evidence[0].code, 'PMEDIX-REF-BOOK')
  assert.equal(evidence[0].kbTier, 1)
  assert.equal(evidence[0].sourceType, 'pmedix_ref_book')
  assert.match(evidence[0].locator, /^§ Coccidiosis/)
  assert.ok(evidence.slice(1).every((e) => e.kbTier === 2 && ['textbook', 'research_paper', 'verified_online'].includes(e.sourceType)))
  for (const [slug, d] of Object.entries(bundle.diseases)) assert.equal(d.sources[0].code, 'PMEDIX-REF-BOOK', slug)
  assert.equal(explainModeFor('farmer'), 'farmer')
  assert.equal(explainModeFor(undefined), 'farmer')
  assert.equal(explainModeFor('vet_student'), 'clinical')
  assert.equal(explainModeFor('registered_vet'), 'clinical')
})

test('route: explain depth follows the verified role (farmer plain, clinical detailed)', async () => {
  const clinicalAnswer = {
    en: { summary: 'Velogenic NDV causes systemic disease [1, 2].', pathophysiology: 'Viral replication in the gut and nerves [2].', differentials: ['Avian influenza — needs PCR [1]'], lesions: ['Proventricular haemorrhage — viscerotropic strain [2]'], confirm: ['RT-PCR [2]'], points: ['Report to ULO [1]'] },
    bn: { summary: 'রানীক্ষেত [1]।', points: ['ULO-তে জানান [1]'] },
  }
  await withServer(clinicalAnswer, async (post, calls) => {
    const r = await post('/api/dx/explain', { slug: 'newcastle_disease', text: 'twisted neck' })
    assert.equal(r.body.mode, 'clinical')
    assert.match(calls[0][0].text, /pathophysiology/i)
    assert.match(calls[0][0].text, /Tier 1: PoultryMedix Reference Book/)
    assert.equal(r.body.narrative.en.pathophysiology, 'Viral replication in the gut and nerves [2].')
    assert.deepEqual(r.body.narrative.en.confirm, ['RT-PCR [2]'])
  }, 'registered_vet')
  await withServer(clinicalAnswer, async (post, calls) => {
    const r = await post('/api/dx/explain', { slug: 'newcastle_disease' })
    assert.equal(r.body.mode, 'farmer')
    assert.match(calls[0][0].text, /Audience: a poultry FARMER/)
    assert.match(calls[0][0].text, /Never name antibiotics/)
    assert.equal(r.body.narrative.en.pathophysiology, undefined) // farmers get the plain shape only
  }, 'farmer')
})
