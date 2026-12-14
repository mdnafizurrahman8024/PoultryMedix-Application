/**
 * Phase 6 — grounded disease reference and citation-checked AI explanation.
 *
 * POST /api/dx/evidence { slug }                      signed-in, no AI quota, no Gemini call
 *   → structured EN/BN reference (Supabase diseases, offline bundle fallback), the curated sources
 *     with page numbers, matching passages from the ingested reference books (documents table) and
 *     PubMed reviews whose PMIDs NCBI E-utilities confirmed.
 * POST /api/dx/explain  { slug, text, language }      AI quota, one Gemini call (EN + BN together)
 *   → a short narrative grounded ONLY in that evidence; verifyCitations() strips any [n] the server
 *     did not supply and reports it.
 */
import fs from 'node:fs'
import { buildEvidence, evidencePrompt, pubmedQueryFor, referenceText, verifyCitations } from '../src/lib/dxEvidence.js'

const REFERENCE_TTL_MS = 10 * 60 * 1000
const PUBMED_TTL_MS = 24 * 60 * 60 * 1000
const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils'
const SLUG = /^[a-z0-9][a-z0-9_]{1,79}$/

/** Disease reference: Supabase (with disease_sources → evidence_sources) or the offline bundle. */
export function createReferenceLoader({ supabaseUrl, supabaseAnonKey, bundlePath, fetchImpl = fetch }) {
  let cache = null
  const bundle = () => {
    const data = JSON.parse(fs.readFileSync(bundlePath, 'utf8'))
    return { library: data.sources, diseases: data.diseases, source: 'bundle', loadedAt: Date.now() }
  }
  return async function getReference() {
    if (cache && Date.now() - cache.loadedAt < REFERENCE_TTL_MS) return cache
    const offline = bundle()
    if (supabaseUrl && supabaseAnonKey) {
      try {
        const select = 'slug,name_en,name_bn,aliases,pathogen_type,causative_agent,woah_listed,report_urgently,zoonotic,review_status,differential_slugs,reference,disease_sources(pages,evidence_sources(code,title,publisher,url,trust_tier))'
        const response = await fetchImpl(`${supabaseUrl}/rest/v1/diseases?select=${encodeURIComponent(select)}`, {
          headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}` },
          signal: AbortSignal.timeout(8000),
        })
        if (!response.ok) throw new Error(`diseases returned ${response.status}`)
        const rows = await response.json()
        const library = { ...offline.library }
        const diseases = {}
        for (const row of rows) {
          if (!row.reference?.en) continue
          const sources = []
          for (const link of row.disease_sources || []) {
            const s = link.evidence_sources
            if (!s?.code || (s.trust_tier ?? 3) > 2) continue
            library[s.code] = { ...(library[s.code] || {}), title: s.title, publisher: s.publisher, url: s.url, tier: s.trust_tier }
            sources.push({ code: s.code, pages: link.pages || [] })
          }
          diseases[row.slug] = {
            name_en: row.name_en,
            name_bn: row.name_bn || row.name_en,
            aliases: row.aliases || [],
            pathogen_type: row.pathogen_type,
            causative_agent: row.causative_agent,
            woah_listed: Boolean(row.woah_listed),
            report_urgently: Boolean(row.report_urgently),
            zoonotic: Boolean(row.zoonotic),
            differentials: row.differential_slugs || [],
            review_status: row.review_status || 'draft',
            sources: sources.length ? sources : offline.diseases[row.slug]?.sources || [],
            en: row.reference.en,
            bn: row.reference.bn,
          }
        }
        if (!Object.keys(diseases).length) throw new Error('no disease reference rows yet')
        cache = { library, diseases, source: 'supabase', loadedAt: Date.now() }
        return cache
      } catch (error) {
        console.warn('[dx-evidence] Using the offline disease reference.', error.message)
      }
    }
    cache = offline
    return cache
  }
}

/** PubMed reviews for a disease; every PMID is confirmed by esummary before it is returned. */
export function createPubMedLookup({ fetchImpl = fetch } = {}) {
  const cache = new Map()
  return async function pubmedFor(slug, disease) {
    const hit = cache.get(slug)
    if (hit && Date.now() - hit.at < PUBMED_TTL_MS) return hit.records
    let records = []
    try {
      const search = new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: '3', sort: 'relevance', tool: 'poultrymedix', term: pubmedQueryFor(disease) })
      const s = await fetchImpl(`${EUTILS}/esearch.fcgi?${search}`, { signal: AbortSignal.timeout(8000) })
      if (!s.ok) throw new Error(`esearch ${s.status}`)
      const ids = ((await s.json())?.esearchresult?.idlist || []).filter((id) => /^\d{1,8}$/.test(id))
      if (ids.length) {
        const summary = new URLSearchParams({ db: 'pubmed', retmode: 'json', tool: 'poultrymedix', id: ids.join(',') })
        const r = await fetchImpl(`${EUTILS}/esummary.fcgi?${summary}`, { signal: AbortSignal.timeout(8000) })
        if (!r.ok) throw new Error(`esummary ${r.status}`)
        const result = (await r.json())?.result || {}
        records = ids.flatMap((id) => {
          const doc = result[id]
          if (!doc || String(doc.uid) !== id || !doc.title || doc.error) return []
          return [{ pmid: id, title: String(doc.title).replace(/\.$/, ''), journal: doc.source || doc.fulljournalname || '', year: String(doc.pubdate || '').slice(0, 4) }]
        })
      }
    } catch (error) {
      console.warn('[dx-evidence] PubMed lookup unavailable.', error.message)
      return hit?.records || []
    }
    cache.set(slug, { at: Date.now(), records })
    return records
  }
}

/** Passages from the ingested reference books that name the disease (lexical, no AI call). */
export function createDocumentSearch({ supabaseUrl, supabaseAnonKey, fetchImpl = fetch }) {
  return async function documentsFor(disease) {
    if (!supabaseUrl || !supabaseAnonKey) return []
    const names = [String(disease.name_en || '').replace(/\(.*?\)/g, '').trim(), ...(disease.aliases || []).filter((a) => a.length > 4)]
      .map((n) => n.replace(/[,()*%]/g, '').trim()).filter(Boolean).slice(0, 3)
    if (!names.length) return []
    try {
      const params = new URLSearchParams({ select: 'content,metadata', or: `(${names.map((n) => `content.ilike.*${n}*`).join(',')})`, limit: '4' })
      const response = await fetchImpl(`${supabaseUrl}/rest/v1/documents?${params}`, {
        headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}` },
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) throw new Error(`documents returned ${response.status}`)
      const rows = await response.json()
      return (Array.isArray(rows) ? rows : []).map((row) => ({
        content: row.content,
        source_code: row.metadata?.source_code || null,
        book_name: row.metadata?.book_name || null,
        page: row.metadata?.page || null,
      }))
    } catch (error) {
      console.warn('[dx-evidence] Reference passages unavailable.', error.message)
      return []
    }
  }
}

function publicReference(slug, disease) {
  const rest = { ...disease }
  delete rest.aliases
  return { slug, ...rest }
}

export function registerDxEvidenceRoutes(app, deps) {
  const { requireSignedInUser, requireAiUser, geminiGenerate, parseJsonResponse, sendGeminiError, isGeminiError, getReference, pubmedFor, documentsFor, geminiConfigured } = deps

  async function gather(slug) {
    const ref = await getReference()
    const disease = ref.diseases[slug]
    if (!disease) return null
    const [documents, pubmed] = await Promise.all([documentsFor(disease), pubmedFor(slug, disease)])
    const evidence = buildEvidence({ reference: disease, library: ref.library, documents, pubmed })
    return { ref, disease, evidence }
  }

  app.post('/api/dx/evidence', requireSignedInUser, async (request, response) => {
    const slug = String(request.body?.slug || '')
    if (!SLUG.test(slug)) return response.status(400).json({ error: 'Choose a disease from the result.' })
    const found = await gather(slug)
    if (!found) return response.status(404).json({ error: 'This disease is not in the PoultryMedix reference yet.' })
    return response.json({ reference: publicReference(slug, found.disease), evidence: found.evidence, referenceSource: found.ref.source })
  })

  app.post('/api/dx/explain', requireAiUser, async (request, response) => {
    const slug = String(request.body?.slug || '')
    if (!SLUG.test(slug)) return response.status(400).json({ error: 'Choose a disease from the result.' })
    if (!geminiConfigured()) return response.status(503).json({ error: 'The AI service is not configured.', code: 'not_configured' })
    const signs = typeof request.body?.text === 'string' ? request.body.text.trim().slice(0, 1500) : ''
    const found = await gather(slug)
    if (!found) return response.status(404).json({ error: 'This disease is not in the PoultryMedix reference yet.' })
    const { disease, evidence } = found
    const prompt = [
      'You are PoultryMedix, a cautious poultry-health assistant for farmers and veterinarians in Bangladesh.',
      `Explain "${disease.name_en}" for this flock using ONLY the reference summary and the numbered evidence below.`,
      'Rules:',
      '- After every sentence, cite the evidence number(s) it relies on, like [1] or [2, 4]. Use only numbers listed below.',
      '- If the evidence does not support a statement, leave the statement out. Never invent studies, numbers or sources.',
      '- Do not name antibiotics or give doses; treatment is decided by a Registered Veterinarian.',
      '- Say clearly that this is a screening aid and a vet must confirm the diagnosis.',
      'Return JSON only: {"en":{"summary":"3-4 sentences","points":["3-5 short farm actions"]},"bn":{"summary":"same in Bangla","points":["same in Bangla"]}}. Keep the [n] citations in both languages.',
      '',
      `Farmer's observed signs: ${signs || '(not given)'}`,
      '',
      'Reference summary (PoultryMedix, draft pending vet review):',
      referenceText(disease, 'en'),
      '',
      'Evidence:',
      evidencePrompt(evidence) || '(none)',
    ].join('\n')
    let parsed
    try {
      parsed = parseJsonResponse(await geminiGenerate([{ text: prompt }], { responseMimeType: 'application/json' }))
    } catch (error) {
      if (isGeminiError?.(error)) return sendGeminiError(response, error, 'The AI explanation is not available right now.')
      return response.status(502).json({ error: 'The AI service returned an unreadable answer. Please try again.' })
    }
    const ids = evidence.map((item) => item.id)
    const dropped = new Set()
    let uncited = 0
    const narrative = {}
    for (const language of ['en', 'bn']) {
      const block = parsed?.[language] || {}
      const summary = verifyCitations(String(block.summary || '').slice(0, 1500), ids)
      const points = (Array.isArray(block.points) ? block.points : []).slice(0, 6).map((point) => verifyCitations(String(point).slice(0, 300), ids))
      for (const item of [summary, ...points]) {
        item.dropped.forEach((id) => dropped.add(id))
        uncited += item.uncitedSentences
      }
      narrative[language] = { summary: summary.text, points: points.map((p) => p.text).filter(Boolean) }
    }
    return response.json({
      slug,
      narrative,
      evidence,
      droppedCitations: [...dropped],
      uncitedSentences: uncited,
      reviewStatus: disease.review_status,
    })
  })
}
