// Phase 6: ingests the curated reference library (scripts/reference_manifest.json) into the
// Supabase documents vector store with page-level citations.
//
//   node scripts/ingest_reference_library.mjs --dry-run            parse + chunk only (no API calls)
//   node scripts/ingest_reference_library.mjs --source MSD-ND      one source
//   node scripts/ingest_reference_library.mjs                      every tier-1/2 source not yet stored
//   node scripts/ingest_reference_library.mjs --replace --source X re-ingest a source
//
// Needs GEMINI_API_KEY and SUPABASE_SERVICE_ROLE_KEY in poultry-medix/.env (server-side only; never
// VITE_). Embeddings use gemini-embedding-001 (768-d, RETRIEVAL_DOCUMENT) in batches, with a pause
// between batches and back-off on 429 so the free tier is not exhausted. Each row's metadata carries
// source_code, book_name, source_file, page and chunk_index, so answers can cite book + page.
import path from 'node:path'
import process from 'node:process'
import dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { chunkPages, extractPages, loadManifest, projectRoot } from './reference_library.mjs'

dotenv.config({ path: path.join(projectRoot, '.env'), quiet: true })
dotenv.config({ path: path.join(projectRoot, 'server', '.env'), quiet: true })

const MODEL = 'gemini-embedding-001'
const DIMENSIONS = 768
const BATCH = 50
const PAUSE_MS = 15_000
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const replace = args.includes('--replace')
const only = args.includes('--source') ? args[args.indexOf('--source') + 1] : null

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

async function main() {
  const manifest = await loadManifest()
  const sources = manifest.sources.filter((s) => s.tier <= 2 && (!only || s.code === only))
  if (!sources.length) throw new Error(only ? `No tier-1/2 source with code ${only}.` : 'No sources to ingest.')

  let supabase = null
  let apiKey = null
  if (!dryRun) {
    apiKey = process.env.GEMINI_API_KEY?.trim()
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
    if (!apiKey || !serviceKey || !url) throw new Error('Set GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_URL in poultry-medix/.env (or use --dry-run).')
    supabase = createClient(url, serviceKey, { auth: { persistSession: false } })
  }

  let total = 0
  for (const source of sources) {
    const pages = await extractPages(path.join(manifest.directory, source.file))
    const chunks = chunkPages(pages)
    total += chunks.length
    if (dryRun) {
      console.log(`${source.code}: ${pages.length} pages → ${chunks.length} chunks`)
      continue
    }
    const { count, error: countError } = await supabase.from('documents').select('id', { count: 'exact', head: true }).eq('metadata->>source_code', source.code)
    if (countError) throw new Error(`documents count failed: ${countError.message}`)
    if (count && !replace) {
      console.log(`${source.code}: already stored (${count} chunks) — skipped (use --replace to redo)`)
      continue
    }
    if (count && replace) {
      const { error } = await supabase.from('documents').delete().eq('metadata->>source_code', source.code)
      if (error) throw new Error(`delete failed: ${error.message}`)
    }
    console.log(`${source.code}: ${chunks.length} chunks`)
    for (let start = 0; start < chunks.length; start += BATCH) {
      const slice = chunks.slice(start, start + BATCH)
      const vectors = await embedBatch(slice.map((c) => c.content), apiKey)
      const rows = slice.map((chunk, i) => ({
        content: chunk.content,
        embedding: vectors[i],
        metadata: { source_code: source.code, book_name: source.title, source_file: source.file, page: chunk.page, chunk_index: start + i, tier: source.tier },
      }))
      const { error } = await supabase.from('documents').insert(rows)
      if (error) throw new Error(`insert failed: ${error.message}`)
      console.log(`  stored ${Math.min(start + BATCH, chunks.length)}/${chunks.length}`)
      if (start + BATCH < chunks.length) await sleep(PAUSE_MS)
    }
  }
  console.log(dryRun ? `Dry run: ${total} chunks would be embedded (about ${Math.ceil(total / BATCH)} batch requests).` : 'Done.')
}

main().catch((error) => {
  console.error(`Ingestion failed: ${error.message}`)
  process.exitCode = 1
})
