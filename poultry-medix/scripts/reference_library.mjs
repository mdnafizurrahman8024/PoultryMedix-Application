// Phase 6 reference library helpers: per-page PDF text, disease coverage (which source discusses
// which disease, on which pages) and page-aware chunks for the documents vector store.
//
//   node scripts/reference_library.mjs coverage   → writes src/data/referenceCoverage.json
//
// Coverage is computed from the documents themselves (term hits per page), so every citation the
// app shows points to a real file and real pages.
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { PDFParse } from 'pdf-parse'

const here = path.dirname(fileURLToPath(import.meta.url))
export const projectRoot = path.resolve(here, '..')

export async function loadManifest() {
  return JSON.parse(await fs.readFile(path.join(here, 'reference_manifest.json'), 'utf8'))
}

export function cleanPageText(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/-- \d+ of \d+ --/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** [{ page, text }] for every page with text. */
export async function extractPages(filePath) {
  const parser = new PDFParse({ data: await fs.readFile(filePath) })
  try {
    const result = await parser.getText()
    return (result.pages || []).map((p) => ({ page: p.num, text: cleanPageText(p.text) })).filter((p) => p.text.length > 40)
  } finally {
    await parser.destroy()
  }
}

/** Page-aware chunks (~1200 chars, 200 overlap, never crossing pages). */
export function chunkPages(pages, { size = 1200, overlap = 200 } = {}) {
  const chunks = []
  for (const { page, text } of pages) {
    const step = size - overlap
    for (let start = 0; start < text.length; start += step) {
      const content = text.slice(start, start + size).trim()
      if (content.length > 80) chunks.push({ page, content })
      if (start + size >= text.length) break
    }
  }
  return chunks
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** One matcher per disease: names and aliases; ≤ 3-letter aliases match only in upper case (IB, ND). */
export function diseaseMatchers(diseases) {
  return diseases.filter((d) => d.slug !== 'healthy').map((d) => {
    const names = [...new Set([d.name_en.replace(/\(.*?\)/g, '').trim(), d.slug.replace(/_/g, ' '), ...(d.aliases || []), d.ml_label].filter(Boolean))]
    const long = names.filter((n) => n.length > 3).map((n) => escapeRe(n.toLowerCase()).replace(/\\ /g, '\\s+'))
    const short = names.filter((n) => n.length <= 3).map((n) => escapeRe(n.toUpperCase()))
    return {
      slug: d.slug,
      long: long.length ? new RegExp(`\\b(${long.join('|')})\\b`, 'gi') : null,
      short: short.length ? new RegExp(`\\b(${short.join('|')})\\b`, 'g') : null,
    }
  })
}

export function countHits(matcher, text) {
  return (matcher.long ? (text.match(matcher.long) || []).length : 0) + (matcher.short ? (text.match(matcher.short) || []).length : 0)
}

async function buildCoverage() {
  const manifest = await loadManifest()
  const kb = JSON.parse(await fs.readFile(path.join(projectRoot, 'src/data/knowledgeBaseSnapshot.json'), 'utf8'))
  const matchers = diseaseMatchers(kb.diseases)
  const coverage = {}
  for (const source of manifest.sources) {
    if (source.tier > 2) continue // retrieval only, never a primary citation
    const pages = await extractPages(path.join(manifest.directory, source.file))
    for (const m of matchers) {
      const perPage = pages.map((p) => ({ page: p.page, hits: countHits(m, p.text) })).filter((p) => p.hits > 0)
      const total = perPage.reduce((sum, p) => sum + p.hits, 0)
      // A source "covers" a disease when it discusses it repeatedly (≥ 4 mentions), not in passing.
      if (total < 4) continue
      const top = perPage.sort((a, b) => b.hits - a.hits).slice(0, 3).map((p) => p.page).sort((a, b) => a - b)
      ;(coverage[m.slug] ||= []).push({ code: source.code, pages: top, mentions: total, tier: source.tier })
    }
    console.log(`${source.code}: ${pages.length} pages`)
  }
  for (const slug of Object.keys(coverage)) {
    // Drop sources that mention the disease only in passing (e.g. as a differential in another
    // disease's chapter); the Bangladesh STG is always kept.
    const best = Math.max(...coverage[slug].map((c) => c.mentions))
    coverage[slug] = coverage[slug].filter((c) => c.code === 'DLS-STG-2022' || c.mentions >= Math.max(4, best * 0.12))
    coverage[slug].sort((a, b) => a.tier - b.tier || b.mentions - a.mentions)
    coverage[slug] = coverage[slug].slice(0, 6).map(({ code, pages, mentions }) => ({ code, pages, mentions }))
  }
  const out = path.join(projectRoot, 'src/data/referenceCoverage.json')
  await fs.writeFile(out, `${JSON.stringify({ generated_on: new Date().toISOString().slice(0, 10), coverage }, null, 2)}\n`)
  console.log(`Wrote ${out}: ${Object.keys(coverage).length} diseases covered`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === 'coverage') {
  buildCoverage().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
