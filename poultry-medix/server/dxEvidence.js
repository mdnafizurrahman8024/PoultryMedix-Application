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
import { buildEvidence, evidencePrompt, explainModeFor, pubmedQueryFor, referenceText, verifyCitations } from '../src/lib/dxEvidence.js'
import { tidyBangla } from './dxReason.js'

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
        const select = 'slug,name_en,name_bn,aliases,pathogen_type,causative_agent,woah_listed,report_urgently,zoonotic,review_status,differential_slugs,reference,disease_sources(pages,evidence_sources(code,title,publisher,url,trust_tier,source_type))'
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
            library[s.code] = { ...(library[s.code] || {}), title: s.title, publisher: s.publisher, url: s.url, tier: s.trust_tier, source_type: s.source_type, kb_tier: s.source_type === 'pmedix_ref_book' ? 1 : 2 }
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
      const find = async (field) => {
        const search = new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: '3', sort: 'relevance', tool: 'poultrymedix', term: pubmedQueryFor(disease, { slug, field }) })
        const s = await fetchImpl(`${EUTILS}/esearch.fcgi?${search}`, { signal: AbortSignal.timeout(8000) })
        if (!s.ok) throw new Error(`esearch ${s.status}`)
        return ((await s.json())?.esearchresult?.idlist || []).filter((id) => /^\d{1,8}$/.test(id))
      }
      let ids = await find('ti')
      // Outside the database the abstracts are read by the AI, which refuses those that do not fit, so a
      // mention in the abstract may still help. A plain source list never gets that second try.
      if (!ids.length && slug.startsWith('outside:')) ids = await find('tiab')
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

const decodeXml = (value) => value.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

/** PubMed reviews with their abstracts, for a disease that is not in the PoultryMedix database. */
export function createPubMedAbstracts({ pubmedFor, fetchImpl = fetch }) {
  return async function abstractsFor(disease) {
    const records = await pubmedFor(`outside:${disease.name_en.toLowerCase()}`, { name_en: disease.name_en, aliases: [] })
    if (!records.length) return []
    try {
      const params = new URLSearchParams({ db: 'pubmed', retmode: 'xml', tool: 'poultrymedix', id: records.map((item) => item.pmid).join(',') })
      const response = await fetchImpl(`${EUTILS}/efetch.fcgi?${params}`, { signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw new Error(`efetch ${response.status}`)
      const abstracts = new Map()
      for (const article of (await response.text()).split('<PubmedArticle>').slice(1)) {
        const pmid = article.match(/<PMID[^>]*>(\d+)<\/PMID>/)?.[1]
        const abstract = [...article.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/g)].map((match) => decodeXml(match[1])).join(' ')
        if (pmid && abstract) abstracts.set(pmid, abstract.slice(0, 2500))
      }
      return records.filter((item) => abstracts.has(item.pmid)).map((item) => ({ ...item, abstract: abstracts.get(item.pmid) }))
    } catch (error) {
      console.warn('[dx-evidence] PubMed abstracts unavailable.', error.message)
      return []
    }
  }
}

/**
 * Passages from the ingested tier-2 sources that name the disease (lexical, no AI call). The
 * PoultryMedix Reference Book is already the structured reference, so its passages are skipped here;
 * results are spread across sources (at most two per source), best trust tier first.
 */
export function createDocumentSearch({ supabaseUrl, supabaseAnonKey, fetchImpl = fetch }) {
  return async function documentsFor(disease, { limit = 4 } = {}) {
    if (!supabaseUrl || !supabaseAnonKey) return []
    const names = [String(disease.name_en || '').replace(/\(.*?\)/g, '').trim(), ...(disease.aliases || []).filter((a) => a.length > 4)]
      .map((n) => n.replace(/[,()*%]/g, '').trim()).filter(Boolean).slice(0, 3)
    if (!names.length) return []
    try {
      const params = new URLSearchParams({
        select: 'content,metadata',
        or: `(${names.map((n) => `content.ilike.*${n}*`).join(',')})`,
        'metadata->>source_type': 'neq.pmedix_ref_book',
        limit: '24',
      })
      const response = await fetchImpl(`${supabaseUrl}/rest/v1/documents?${params}`, {
        headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}` },
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) throw new Error(`documents returned ${response.status}`)
      const rows = (await response.json()) || []
      const perSource = new Map()
      return (Array.isArray(rows) ? rows : [])
        .map((row) => ({
          content: row.content,
          source_code: row.metadata?.source_code || null,
          source_type: row.metadata?.source_type || null,
          trust_tier: row.metadata?.trust_tier ?? 3,
          book_name: row.metadata?.book_name || null,
          page: row.metadata?.page || null,
        }))
        .sort((a, b) => a.trust_tier - b.trust_tier)
        .filter((doc) => {
          const n = perSource.get(doc.source_code) || 0
          perSource.set(doc.source_code, n + 1)
          return n < 2
        })
        .slice(0, limit)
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

const MODE_RULES = {
  farmer: [
    'Audience: a poultry FARMER. Use plain, short sentences and everyday words; no medical jargon, no Latin names beyond the disease name.',
    'Give practical farm actions, biosecurity steps and prevention, and say clearly when to call a vet or report to the Upazila Livestock Office / DLS 16358.',
    'Never name antibiotics or other drugs and never give doses: treatment is decided by a Registered Veterinarian.',
  ],
  clinical: [
    'Audience: a VETERINARY student, intern or Registered Veterinarian. Be clinically precise and complete.',
    'Cover aetiology and pathophysiology, how the clinical signs arise, post-mortem lesions and how they correlate with the signs, the key differential diagnoses and how to tell them apart, and confirmatory laboratory tests.',
    'Treatment may be discussed only as principles or drug classes, never with doses; prescriptions go through PoultryMedix Vet Co-Sign.',
  ],
}

function shapeFor(mode) {
  return mode === 'clinical'
    ? '{"en":{"summary":"4-6 sentences","pathophysiology":"2-4 sentences","differentials":["3-5 items: disease — how to distinguish it"],"lesions":["2-5 post-mortem lesion — clinical correlation"],"confirm":["1-3 laboratory tests"],"points":["3-5 actions for the clinician and farm"]},"bn":{same keys in Bangla}}'
    : '{"en":{"summary":"3-4 plain sentences","points":["3-5 short farm actions"]},"bn":{"summary":"same in Bangla","points":["same in Bangla"]}}'
}

export function registerDxEvidenceRoutes(app, deps) {
  const { requireSignedInUser, requireAiUser, geminiGenerate, parseJsonResponse, sendGeminiError, isGeminiError, getReference, pubmedFor, documentsFor, geminiConfigured } = deps

  async function gather(slug, mode = 'farmer') {
    const ref = await getReference()
    const disease = ref.diseases[slug]
    if (!disease) return null
    const maxDocuments = mode === 'clinical' ? 6 : 3
    const [documents, pubmed] = await Promise.all([documentsFor(disease, { limit: maxDocuments }), pubmedFor(slug, disease)])
    const evidence = buildEvidence({ reference: disease, library: ref.library, documents, pubmed, maxDocuments })
    return { ref, disease, evidence }
  }

  app.post('/api/dx/evidence', requireSignedInUser, async (request, response) => {
    const slug = String(request.body?.slug || '')
    if (!SLUG.test(slug)) return response.status(400).json({ error: 'Choose a disease from the result.' })
    const mode = explainModeFor(request.aiRole)
    const found = await gather(slug, mode)
    if (!found) return response.status(404).json({ error: 'This disease is not in the PoultryMedix reference yet.' })
    return response.json({ reference: publicReference(slug, found.disease), evidence: found.evidence, referenceSource: found.ref.source, mode })
  })

  app.post('/api/dx/explain', requireAiUser, async (request, response) => {
    const slug = String(request.body?.slug || '')
    if (!SLUG.test(slug)) return response.status(400).json({ error: 'Choose a disease from the result.' })
    if (!geminiConfigured()) return response.status(503).json({ error: 'The AI service is not configured.', code: 'not_configured' })
    // Depth follows the server-verified role (profiles.role), never a client claim.
    const mode = explainModeFor(request.aiRole)
    const signs = typeof request.body?.text === 'string' ? request.body.text.trim().slice(0, 1500) : ''
    const found = await gather(slug, mode)
    if (!found) return response.status(404).json({ error: 'This disease is not in the PoultryMedix reference yet.' })
    const { disease, evidence } = found
    const bookId = evidence.find((item) => item.kbTier === 1)?.id
    const prompt = [
      'You are PoultryMedix, a cautious poultry-health assistant in Bangladesh.',
      `Explain "${disease.name_en}" for this flock using ONLY the PoultryMedix Reference Book summary and the numbered evidence below.`,
      'Knowledge model: Tier 1 is the PoultryMedix Reference Book (the primary local reference); Tier 2 sources (textbooks, research papers, verified online authorities) add depth and confirmation. Ground every statement in Tier 1 where possible and use Tier 2 to deepen or confirm it.',
      ...MODE_RULES[mode],
      'Rules:',
      '- After every sentence or list item, cite the evidence number(s) it relies on, like [1] or [2, 4]. Use only numbers listed below.',
      '- If the evidence does not support a statement, leave the statement out. Never invent studies, numbers or sources.',
      '- Say clearly that this is a screening aid and a vet must confirm the diagnosis.',
      `Return JSON only: ${shapeFor(mode)}. Keep the [n] citations in both languages.`,
      '',
      `Observed signs: ${signs || '(not given)'}`,
      '',
      `PoultryMedix Reference Book (draft pending vet review)${bookId ? ` = evidence [${bookId}]` : ''}:`,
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
    let tidy = (text) => text
    const check = (value, max) => {
      const result = verifyCitations(String(value || '').slice(0, max), ids)
      result.dropped.forEach((id) => dropped.add(id))
      uncited += result.uncitedSentences
      return tidy(result.text)
    }
    const list = (value, max = 6) => (Array.isArray(value) ? value : []).slice(0, max).map((item) => check(item, 400)).filter(Boolean)
    const narrative = {}
    for (const language of ['en', 'bn']) {
      const block = parsed?.[language] || {}
      if (language === 'bn') tidy = tidyBangla
      narrative[language] = { summary: check(block.summary, 2000), points: list(block.points) }
      if (mode === 'clinical') {
        Object.assign(narrative[language], {
          pathophysiology: check(block.pathophysiology, 1500),
          differentials: list(block.differentials),
          lesions: list(block.lesions),
          confirm: list(block.confirm, 4),
        })
      }
    }
    return response.json({
      slug,
      mode,
      narrative,
      evidence,
      droppedCitations: [...dropped],
      uncitedSentences: uncited,
      reviewStatus: disease.review_status,
    })
  })
}
