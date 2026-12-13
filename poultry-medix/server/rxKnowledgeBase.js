/**
 * Loads the drug knowledge base for the AI gateway.
 *
 * Primary: the live Supabase tables (public-read view antimicrobial_withdrawal_summary + drug_products).
 * Fallback: src/data/knowledgeBaseSnapshot.json, the offline copy generated with the seed, so
 * prescription audits keep working if Supabase is unreachable. Cached for 10 minutes; a vet edit
 * in Supabase reaches the gateway within that time.
 */
import { readFileSync } from 'node:fs'
import { buildIndex } from '../src/lib/rxAudit.js'

const TTL_MS = 10 * 60 * 1000

export function createKnowledgeBaseLoader({ supabaseUrl, supabaseAnonKey, snapshotPath }) {
  let cached = null
  let inflight = null

  function loadSnapshot() {
    const kb = JSON.parse(readFileSync(snapshotPath, 'utf8'))
    return { kb, index: buildIndex(kb), source: 'snapshot', loadedAt: Date.now() }
  }

  async function loadSupabase() {
    const headers = { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}` }
    const get = async (pathAndQuery) => {
      const response = await fetch(`${supabaseUrl}/rest/v1/${pathAndQuery}`, { headers, signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw new Error(`Supabase ${pathAndQuery.split('?')[0]} returned ${response.status}`)
      return response.json()
    }
    const [summary, products] = await Promise.all([
      get('antimicrobial_withdrawal_summary?select=antimicrobial_id,slug,generic_name,drug_class,synonyms,bd_regulatory_status,withdrawal,is_class_group'),
      get('drug_products?select=slug,antimicrobial_id,generic_label,category,trade_names,companies,pack_size,approx_mrp_bdt,standard_dose,is_antimicrobial,record_status'),
    ])
    if (!Array.isArray(summary) || !summary.length) throw new Error('Supabase knowledge base is empty')
    const slugById = new Map(summary.map((row) => [row.antimicrobial_id, row.slug]))
    const kb = {
      antimicrobials: summary.map((row) => ({
        id: row.antimicrobial_id,
        slug: row.slug,
        generic_name: row.generic_name,
        drug_class: row.drug_class,
        synonyms: row.synonyms || [],
        is_class_group: Boolean(row.is_class_group),
        bd_status: row.bd_regulatory_status || 'unknown',
        withdrawal: (row.withdrawal || []).map((item) => ({
          ...item,
          days_min: item.days_min == null ? null : Number(item.days_min),
          days_max: item.days_max == null ? null : Number(item.days_max),
        })),
      })),
      products: (products || []).map((row) => ({ ...row, antimicrobial_slug: slugById.get(row.antimicrobial_id) || null })),
    }
    return { kb, index: buildIndex(kb), source: 'supabase', loadedAt: Date.now() }
  }

  return async function getKnowledgeBase() {
    if (cached && Date.now() - cached.loadedAt < TTL_MS) return cached
    if (!inflight) {
      inflight = (async () => {
        try {
          if (!supabaseUrl || !supabaseAnonKey) throw new Error('Supabase is not configured')
          cached = await loadSupabase()
        } catch (error) {
          console.warn('[rx-kb] Using the offline snapshot:', error.message)
          // Keep a still-usable Supabase copy over the snapshot; retry Supabase after a minute.
          cached = cached?.source === 'supabase' ? { ...cached, loadedAt: Date.now() - TTL_MS + 60_000 } : { ...loadSnapshot(), loadedAt: Date.now() - TTL_MS + 60_000 }
        } finally {
          inflight = null
        }
        return cached
      })()
    }
    return inflight
  }
}
