/**
 * Web client for the grounded disease reference (two-tier: PoultryMedix Reference Book + supporting sources).
 *   - The offline bundle (src/data/diseaseReferenceSnapshot.json) is loaded on demand, so the
 *     reference and its curated sources show instantly and without internet.
 *   - /api/dx/evidence adds book passages and NCBI-confirmed PubMed reviews (no AI quota).
 *   - /api/dx/explain is the opt-in, citation-checked AI narrative (one AI request).
 */
import { postToAiGateway } from './aiServiceAdapter.js'
import { buildEvidence } from './dxEvidence.js'

let bundlePromise = null

export function loadReferenceBundle() {
  bundlePromise ||= import('../data/diseaseReferenceSnapshot.json').then((module) => module.default || module)
  return bundlePromise
}

/** { reference, evidence } from the offline bundle, or null for an unknown slug. */
export async function offlineDiseaseReference(slug) {
  const bundle = await loadReferenceBundle()
  const reference = bundle.diseases[slug]
  if (!reference) return null
  return { reference: { slug, ...reference }, evidence: buildEvidence({ reference, library: bundle.sources }), referenceSource: 'bundle' }
}

// userRole only matters for the local dev guest; signed-in users get the role from their profile.
export function fetchDiseaseEvidence(slug, { accessToken, userRole } = {}) {
  return postToAiGateway('/api/dx/evidence', { slug, ...(userRole ? { userRole } : {}) }, { accessToken })
}

export function explainDisease({ slug, text = '', language = 'en', accessToken, userRole } = {}) {
  return postToAiGateway('/api/dx/explain', { slug, text, language, ...(userRole ? { userRole } : {}) }, { accessToken })
}

const normalName = (value) => String(value || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()

/** Slug for a disease name from the offline sign index (English name or alias), or null. */
export async function slugForDiseaseName(name) {
  // "Gumboro disease / IBD" → try the whole name, then each part.
  const targets = [name, ...String(name || '').split('/')].map(normalName).filter(Boolean)
  if (!targets.length) return null
  const bundle = await loadReferenceBundle()
  for (const target of targets) {
    for (const [slug, d] of Object.entries(bundle.diseases)) {
      if ([d.name_en, ...(d.aliases || []), slug.replace(/_/g, ' ')].some((n) => normalName(n) === target)) return slug
    }
  }
  return null
}

/**
 * Report-window guidance for the top differential, built from the reference (no AI call).
 * Returns { explanation, sources, isFallback }.
 */
export async function groundedExplanation({ slug, name = '', language = 'en', fallback = '' }) {
  const resolved = slug || (name ? await slugForDiseaseName(name) : null)
  const found = resolved ? await offlineDiseaseReference(resolved) : null
  if (!found) return { explanation: fallback, sources: [], isFallback: true }
  const r = found.reference[language === 'bn' ? 'bn' : 'en']
  const labels = language === 'bn'
    ? { cause: 'কারণ', signs: 'প্রধান লক্ষণ', actions: 'খামারে এখনই করণীয়', prevention: 'প্রতিরোধ', vet: 'কখন ভেট ডাকবেন', draft: 'খসড়া রেফারেন্স — রেজিস্টার্ড ভেটের যাচাই বাকি।' }
    : { cause: 'Cause', signs: 'Key signs', actions: 'What to do on the farm now', prevention: 'Prevention', vet: 'When to call a vet', draft: 'Draft reference — awaiting Registered-Vet verification.' }
  const stop = language === 'bn' ? '।' : '.'
  const explanation = [
    `${labels.cause}: ${r.cause}`,
    `${labels.signs}: ${r.signs.join('; ')}${stop}`,
    `${labels.actions}: ${r.actions.join('; ')}${stop}`,
    `${labels.prevention}: ${r.prevention}`,
    `${labels.vet}: ${r.call_vet}`,
    found.reference.review_status === 'draft' ? labels.draft : '',
  ].filter(Boolean).join('\n\n')
  const sources = found.evidence.map((item) => ({ title: item.title, url: item.url || null, provider: [item.publisher, item.locator].filter(Boolean).join(' · ') }))
  return { explanation, sources, isFallback: false }
}
