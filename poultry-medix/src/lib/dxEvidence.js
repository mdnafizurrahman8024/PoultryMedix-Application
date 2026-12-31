/**
 * Phase 6 — grounding and citation rules for Smart Disease Diagnosis (pure functions shared by the
 * gateway, the web app and the golden tests; the Android app reads the same offline bundle).
 *
 * Evidence is numbered [1]…[n] by the server from what it actually holds:
 *   - the curated reference library (WOAH / MSD / DLS STG / AAAP / FAO …, with page numbers),
 *   - passages from the ingested reference books (documents table, with book and page),
 *   - PubMed records whose PMIDs were confirmed by NCBI E-utilities.
 * The AI may cite only those numbers. verifyCitations() removes any other marker and reports it,
 * so a hallucinated reference can never reach the user.
 */

const CITATION = /\[(\d+(?:\s*[-–,]\s*\d+)*)\]/g

function expandIds(group) {
  const ids = []
  for (const part of group.split(',')) {
    const range = part.split(/[-–]/).map((n) => Number.parseInt(n.trim(), 10))
    if (range.length === 2 && range.every(Number.isFinite) && range[1] >= range[0] && range[1] - range[0] < 20) {
      for (let id = range[0]; id <= range[1]; id += 1) ids.push(id)
    } else if (Number.isFinite(range[0])) {
      ids.push(range[0])
    }
  }
  return ids
}

/**
 * text: AI narrative with [n] markers; allowedIds: the evidence numbers the server supplied.
 * Returns { text, cited: [ids used, in order], dropped: [unknown ids], uncitedSentences }.
 * Unknown ids are removed from markers (a marker with no valid id disappears entirely).
 */
export function verifyCitations(text, allowedIds) {
  const allowed = new Set(allowedIds)
  const cited = []
  const dropped = []
  // Models sometimes write Bangla digits inside markers ([১, ৩]); normalise them so every marker is checked.
  const normalised = String(text || '').replace(/\[[০-৯\d,\s–-]+\]/g, (marker) => marker.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))))
  const cleaned = normalised.replace(CITATION, (_match, group) => {
    const keep = []
    for (const id of expandIds(group)) {
      if (allowed.has(id)) {
        if (!keep.includes(id)) keep.push(id)
        if (!cited.includes(id)) cited.push(id)
      } else if (!dropped.includes(id)) {
        dropped.push(id)
      }
    }
    return keep.length ? `[${keep.join(', ')}]` : ''
  }).replace(/\s+([.,;:।])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim()
  const sentences = cleaned.split(/(?<=[.!?।])\s+/).filter((s) => s.trim().length > 12)
  const uncitedSentences = sentences.filter((s) => !/\[\d/.test(s)).length
  return { text: cleaned, cited, dropped, uncitedSentences }
}

/** Two-tier knowledge model: tier 1 = PoultryMedix Reference Book; tier 2 = supporting sources. */
export const BOOK_TYPE = 'pmedix_ref_book'
export const SOURCE_TYPE_LABELS = {
  pmedix_ref_book: 'PoultryMedix Reference Book',
  textbook: 'Textbook',
  research_paper: 'Research paper',
  verified_online: 'Verified online authority',
}
export const kbTierOf = (sourceType) => (sourceType === BOOK_TYPE ? 1 : 2)

/** Answer depth for a gateway role: plain farm guidance or full clinical detail. */
export function explainModeFor(role) {
  return role === 'vet_student' || role === 'registered_vet' || role === 'intern' ? 'clinical' : 'farmer'
}

/** PMIDs are 1–8 digit numbers; anything else is never shown as a PubMed reference. */
export function isValidPmid(value) {
  return /^\d{1,8}$/.test(String(value || '')) && Number(value) > 0
}

// Reviews often carry the germ in the title instead of the disease ("Avibacterium paragallinarum: …").
const TITLE_TERMS = {
  chronic_respiratory_disease: ['mycoplasma gallisepticum'],
  infectious_coryza: ['avibacterium paragallinarum'],
  fowl_typhoid: ['serovar gallinarum', 'salmonella gallinarum'],
  pullorum_disease: ['salmonella pullorum', 'biovars pullorum'],
  salmonellosis: ['salmonella infection'],
  colibacillosis: ['avian pathogenic escherichia coli'],
  helminthiasis: ['helminth infection', 'helminth infections'],
  duck_viral_hepatitis: ['duck hepatitis a virus'],
  ornithobacteriosis: ['ornithobacterium'],
}

/**
 * E-utilities search term for reviews on a disease in poultry (last ~15 years). The disease or its germ
 * must be in the TITLE: with the abstract included, one fowl adenovirus review that only mentions other
 * diseases was offered as a source for coccidiosis, Newcastle disease, Gumboro and more.
 */
export function pubmedQueryFor(disease, { slug = '', field = 'ti' } = {}) {
  const names = [...new Set([String(disease.name_en || '').replace(/\(.*?\)/g, '').trim(), ...(disease.aliases || []).filter((a) => a.length > 3)])].filter(Boolean).slice(0, 4)
  const nameTerm = [...names, ...(TITLE_TERMS[slug] || [])].map((n) => `"${n.replace(/"/g, '')}"[${field}]`).join(' OR ')
  // Poultry-disease MeSH (or poultry in the title) keeps the list on flock health; oncology work that
  // uses these viruses as tools (e.g. oncolytic Newcastle disease virus) is excluded.
  return `(${nameTerm}) AND ("Poultry Diseases"[mh] OR "Bird Diseases"[mh] OR poultry[ti] OR chicken*[ti] OR broiler*[ti] OR duck*[ti]) AND (review[pt] OR systematic review[pt]) AND ("2010"[dp] : "3000"[dp]) NOT (oncolytic[tiab] OR cancer*[tiab] OR tumor*[tiab] OR tumour*[tiab] OR human*[ti])`
}

/**
 * Numbered evidence list. reference: the disease bundle entry ({ sources: [{ code, pages }] });
 * library: { code: { title, publisher, url, tier } }; documents: [{ source_code, book_name, page,
 * content }]; pubmed: [{ pmid, title, journal, year }] (already confirmed by NCBI).
 */
export function buildEvidence({ reference = null, library = {}, documents = [], pubmed = [], maxDocuments = 4 } = {}) {
  const evidence = []
  const push = (item) => evidence.push({ id: evidence.length + 1, ...item })
  const typeOf = (source) => source?.source_type || null
  // Tier 1 (PoultryMedix Reference Book) is always numbered first, then the supporting sources.
  const links = [...(reference?.sources || [])].sort((a, b) => kbTierOf(typeOf(library[a.code])) - kbTierOf(typeOf(library[b.code])))
  for (const link of links) {
    const source = library[link.code]
    if (!source || (source.tier ?? 3) > 2) continue
    const book = typeOf(source) === BOOK_TYPE
    push({
      kind: 'reference',
      code: link.code,
      sourceType: typeOf(source),
      kbTier: kbTierOf(typeOf(source)),
      title: source.title,
      publisher: source.publisher || '',
      locator: book ? `§ ${reference?.name_en || ''}`.trim() : link.pages?.length ? `p. ${link.pages.join(', ')}` : '',
      url: source.url || null,
    })
  }
  for (const doc of documents.slice(0, maxDocuments)) {
    const content = String(doc.content || '').replace(/\s+/g, ' ').trim()
    if (!content) continue
    const source = library[doc.source_code]
    if (!source || (source.tier ?? 3) > 2) continue // only passages from the curated tier-1/2 library
    push({
      kind: 'document',
      code: doc.source_code,
      sourceType: typeOf(source),
      kbTier: kbTierOf(typeOf(source)),
      title: source.title,
      publisher: source.publisher || '',
      locator: doc.page ? `p. ${doc.page}` : '',
      url: source.url || null,
      snippet: content.slice(0, 600),
    })
  }
  for (const record of pubmed.slice(0, 3)) {
    if (!isValidPmid(record.pmid) || !record.title) continue
    push({
      kind: 'pubmed',
      code: `PMID:${record.pmid}`,
      sourceType: 'verified_online',
      kbTier: 2,
      title: String(record.title).slice(0, 300),
      publisher: [record.journal, record.year].filter(Boolean).join(', '),
      locator: `PMID ${record.pmid}`,
      url: `https://pubmed.ncbi.nlm.nih.gov/${record.pmid}/`,
    })
  }
  return evidence
}

/** Compact evidence block for the AI prompt (ids, titles, locators and passages only). */
export function evidencePrompt(evidence) {
  return evidence.map((item) => [
    `[${item.id}] ${item.kbTier === 1 ? '(Tier 1: PoultryMedix Reference Book) ' : item.sourceType ? `(Tier 2: ${SOURCE_TYPE_LABELS[item.sourceType] || item.sourceType}) ` : ''}${item.title}${item.publisher ? ` — ${item.publisher}` : ''}${item.locator ? ` (${item.locator})` : ''}`,
    item.snippet ? `    Passage: ${item.snippet}` : '',
  ].filter(Boolean).join('\n')).join('\n')
}

/** Plain-text rendering of the structured reference (one language) used as grounding context. */
export function referenceText(reference, language = 'en') {
  const r = reference?.[language] || reference?.en
  if (!r) return ''
  return [
    `Cause: ${r.cause}`,
    `Spread: ${r.spread}`,
    `Signs: ${r.signs.join('; ')}`,
    `Lesions: ${r.lesions.join('; ')}`,
    `Farm actions: ${r.actions.join('; ')}`,
    `Prevention: ${r.prevention}`,
    `When to call a vet: ${r.call_vet}`,
  ].join('\n')
}
