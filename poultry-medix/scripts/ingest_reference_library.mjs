// Two-tier knowledge base ingest into the Supabase documents vector store (page-level citations).
//
//   Tier 1  pmedix_ref_book   PoultryMedix Reference Book (built from src/data/diseaseReference.json
//                             until the compiled book file is set in the manifest)
//   Tier 2  textbook | research_paper | verified_online   supporting sources (scripts/reference_manifest.json)
//
//   node scripts/ingest_reference_library.mjs --dry-run                          parse + chunk only (no API calls)
//   node scripts/ingest_reference_library.mjs --source-type pmedix_ref_book      one tier / type
//   node scripts/ingest_reference_library.mjs --source DLS-STG-2022,WOAH-TM-ND   chosen sources
//   node scripts/ingest_reference_library.mjs --replace --source-type pmedix_ref_book   rebuild the book
//   node scripts/ingest_reference_library.mjs --limit 400 ...                    stop after N passages (sample run)
//
// Needs GEMINI_API_KEY and SUPABASE_SERVICE_ROLE_KEY in poultry-medix/.env (server-side only; never
// VITE_). Embeddings use gemini-embedding-001 (768-d, RETRIEVAL_DOCUMENT) in batches, with a pause
// between batches and back-off on 429 so the free tier is not exhausted. Sources already stored are
// skipped unless --replace. Each row's metadata: source_code, source_type, kb_tier (1 | 2),
// trust_tier, book_name, source_file, page or section, language, chunk_index.
import path from 'node:path'
import process from 'node:process'
import dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { SOURCE_TYPES, chunkPages, extractPages, kbTierOf, loadManifest, projectRoot, referenceBookPassages } from './reference_library.mjs'

dotenv.config({ path: path.join(projectRoot, '.env'), quiet: true })
dotenv.config({ path: path.join(projectRoot, 'server', '.env'), quiet: true })

const MODEL = 'gemini-embedding-001'
const DIMENSIONS = 768
const BATCH = 50
const PAUSE_MS = 15_000
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
const list = (value) => (value ? value.split(',').map((v) => v.trim()).filter(Boolean) : null)
const dryRun = flag('--dry-run')
const replace = flag('--replace')
const onlyCodes = list(option('--source'))
const onlyTypes = list(option('--source-type'))
const limit = option('--limit') ? Number.parseInt(option('--limit'), 10) : Infinity

async function embedBatch(texts, apiKey) {
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        requests: texts.map((text) => ({ model: `models/${MODEL}`, content: { parts: [{ text }] }, taskType: 'RETRIEVAL_DOCUMENT', outputDimensionality: DIMENSIONS })),
      }),
      signal: AbortSignal.timeout(60_000),
    })
    if (response.status === 429 || response.status >= 500) {
      const wait = Math.min(120_000, 20_000 * attempt)
      console.warn(`  Gemini ${response.status}; waiting ${wait / 1000}s (attempt ${attempt})`)
      await sleep(wait)
      continue
    }
    if (!response.ok) throw new Error(`Gemini embedding failed (${response.status}): ${(await response.text()).slice(0, 200)}`)
    const vectors = (await response.json()).embeddings?.map((e) => e.values) || []
    if (vectors.length !== texts.length || vectors.some((v) => !Array.isArray(v) || v.length !== DIMENSIONS || v.some((x) => !Number.isFinite(x)))) {
      throw new Error('Gemini returned embeddings that do not match the 768-dimension corpus.')
    }
    return vectors
  }
  throw new Error('Gemini kept refusing the embedding request (quota). Try again later.')
}

/** Passages for one manifest source: { content, page?, section?, language? }. */
async function passagesFor(manifest, source) {
  if (source.builtin && !source.file) {
    return (await referenceBookPassages(source.builtin)).map((p) => ({ content: p.content, section: p.section, language: p.language, slug: p.slug }))
  }
  const pages = await extractPages(path.join(manifest.directory, source.file))
  return chunkPages(pages).map((c) => ({ content: c.content, page: c.page }))
}

async function main() {
  for (const type of onlyTypes || []) {
    if (!SOURCE_TYPES.includes(type)) throw new Error(`Unknown --source-type ${type}. Use one of: ${SOURCE_TYPES.join(', ')}.`)
  }
  const manifest = await loadManifest()
  const sources = manifest.sources.filter((s) => s.tier <= 2 && (!onlyCodes || onlyCodes.includes(s.code)) && (!onlyTypes || onlyTypes.includes(s.source_type)))
  if (!sources.length) throw new Error('No tier-1/2 sources match the filters.')
  if (onlyCodes) {
    const missing = onlyCodes.filter((code) => !sources.some((s) => s.code === code))
    if (missing.length) throw new Error(`Not in the manifest (or trust tier 3): ${missing.join(', ')}`)
  }

  let supabase = null
  let apiKey = null
  if (!dryRun) {
    apiKey = process.env.GEMINI_API_KEY?.trim()
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
    if (!apiKey || !serviceKey || !url) throw new Error('Set GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_URL in poultry-medix/.env (or use --dry-run).')
    supabase = createClient(url, serviceKey, { auth: { persistSession: false } })
    if (replace && onlyTypes && !onlyCodes) {
      // Clean rebuild of a whole type (e.g. a new edition of the PoultryMedix Reference Book).
      for (const type of onlyTypes) {
        const { error } = await supabase.from('documents').delete().eq('metadata->>source_type', type)
        if (error) throw new Error(`delete ${type} failed: ${error.message}`)
        console.log(`Removed stored passages of type ${type}.`)
      }
    }
  }

  let total = 0
  for (const source of sources) {
    if (total >= limit) break
    const passages = (await passagesFor(manifest, source)).slice(0, Math.max(0, limit - total))
    const kbTier = kbTierOf(source.source_type)
    if (dryRun) {
      console.log(`${source.code} [${source.source_type}, tier ${kbTier}]: ${passages.length} passages`)
      total += passages.length
      continue
    }
    const { count, error: countError } = await supabase.from('documents').select('id', { count: 'exact', head: true }).eq('metadata->>source_code', source.code)
    if (countError) throw new Error(`documents count failed: ${countError.message}`)
    if (count && !replace) {
      console.log(`${source.code}: already stored (${count} passages) — skipped (use --replace to redo)`)
      continue
    }
    if (count && replace) {
      const { error } = await supabase.from('documents').delete().eq('metadata->>source_code', source.code)
      if (error) throw new Error(`delete failed: ${error.message}`)
    }
    console.log(`${source.code} [${source.source_type}]: ${passages.length} passages`)
    for (let start = 0; start < passages.length; start += BATCH) {
      const slice = passages.slice(start, start + BATCH)
      const vectors = await embedBatch(slice.map((p) => p.content), apiKey)
      const rows = slice.map((p, i) => ({
        content: p.content,
        embedding: vectors[i],
        metadata: {
          source_code: source.code,
          source_type: source.source_type,
          kb_tier: kbTier,
          trust_tier: source.tier,
          book_name: source.title,
          source_file: source.file || source.builtin,
          page: p.page ?? null,
          section: p.section ?? null,
          disease_slug: p.slug ?? null,
          language: p.language || 'en',
          chunk_index: start + i,
        },
      }))
      const { error } = await supabase.from('documents').insert(rows)
      if (error) throw new Error(`insert failed: ${error.message}`)
      total += rows.length
      console.log(`  stored ${Math.min(start + BATCH, passages.length)}/${passages.length} (run total ${total})`)
      if (start + BATCH < passages.length) await sleep(PAUSE_MS)
    }
    if (total < limit) await sleep(PAUSE_MS)
  }
  console.log(dryRun ? `Dry run: ${total} passages would be embedded (about ${Math.ceil(total / BATCH)} batch requests).` : `Done: ${total} passages stored.`)
}

main().catch((error) => {
  console.error(`Ingestion failed: ${error.message}`)
  process.exitCode = 1
})
