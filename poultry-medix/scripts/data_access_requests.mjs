#!/usr/bin/env node
// PoultryMedix team workflow for research data access requests (run locally, never in the browser).
//
//   node scripts/data_access_requests.mjs list [--status pending|approved|all]
//   node scripts/data_access_requests.mjs approve <request-id> [--note "text"]
//   node scripts/data_access_requests.mjs reject  <request-id> --note "reason shown to the requester"
//   node scripts/data_access_requests.mjs export  <request-id> [--ethics "approval no."] [--note "text"]
//   node scripts/data_access_requests.mjs purge-tests [--yes]
//
// TEMPORARY LOCAL-TEST BYPASS (docs/LOCAL_TEST_BYPASS.md): requests filed by a local Dev Guest without
// signing in are listed with a [LOCAL TEST] tag and have no account email. `purge-tests` deletes every
// flagged test request and test diagnosis log (dry run without --yes).
//
// `export` needs an approved request. It calls the team-only dx_research_export (k >= 3, aggregated),
// and rx_use_export (medicines given or prescribed, consented people only), writes data-exports/<id>/
// (two CSVs with formula neutralization + UTF-8 BOM, CITATION.txt, REQUEST.json)
// and marks the request fulfilled. Send the folder to the requester's account email (printed) through
// the team's usual channel. data-exports/ is gitignored.
//
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in poultry-medix/.env (server-side only).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { buildCitationFile, citationIsFinal } from '../src/lib/dataAccess.js'
import { RESEARCH_COLUMNS, toCsv } from '../src/lib/outbreakReport.js'
import { USE_EXPORT_COLUMNS } from '../src/lib/medicineUse.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
dotenv.config({ path: path.join(root, '.env'), quiet: true })

const [command, id, ...rest] = process.argv.slice(2)
const flag = (name) => {
  const all = [id, ...rest]
  const index = all.indexOf(`--${name}`)
  return index >= 0 ? all[index + 1] : undefined
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function usage(message) {
  if (message) console.error(message)
  console.error('Usage: node scripts/data_access_requests.mjs list [--status pending|approved|all] | approve <id> [--note ..] | reject <id> --note .. | export <id> | purge-tests [--yes]')
  process.exit(1)
}

const url = process.env.SUPABASE_URL?.trim()
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
if (!url || !serviceKey) usage('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in poultry-medix/.env.')
const supabase = createClient(url, serviceKey, { auth: { persistSession: false } })

async function fetchRequest(requestId) {
  if (!UUID.test(requestId || '')) usage('Give a request id (uuid).')
  const { data, error } = await supabase.from('data_access_requests').select('*').eq('id', requestId).single()
  if (error) throw new Error(`Request not found: ${error.message}`)
  return data
}

async function emailOf(userId) {
  if (!userId) return '[LOCAL TEST] no account: local Dev Guest test request'
  try {
    const { data } = await supabase.auth.admin.getUserById(userId)
    return data?.user?.email || '(no email on the account)'
  } catch {
    return '(could not read the account email)'
  }
}

async function setStatus(requestId, status, note, from) {
  const patch = { status, updated_at: new Date().toISOString(), reviewed_at: new Date().toISOString() }
  if (note !== undefined) patch.team_note = String(note).slice(0, 1000)
  if (status === 'fulfilled') patch.fulfilled_at = new Date().toISOString()
  const { data, error } = await supabase.from('data_access_requests').update(patch).eq('id', requestId).in('status', from).select('id,status').maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error(`Request is not in status ${from.join(' / ')}.`)
  return data
}

async function main() {
  if (command === 'list') {
    const status = flag('status') || 'pending'
    let query = supabase.from('data_access_requests').select('id,created_at,requester_role,organization,purpose,period_days,districts,status,user_id,is_local_test').order('created_at')
    if (status !== 'all') query = query.eq('status', status)
    const { data, error } = await query
    if (error) throw new Error(error.message)
    if (!data.length) return console.log(status === 'all' ? 'No requests.' : `No ${status} requests.`)
    for (const r of data) {
      console.log(`${r.is_local_test ? '[LOCAL TEST] ' : ''}${r.id}  ${r.created_at.slice(0, 10)}  ${r.status.padEnd(9)} ${r.requester_role.padEnd(11)} ${r.purpose.padEnd(12)} ${r.period_days}d  ${r.organization}${r.districts.length ? `  [${r.districts.join(', ')}]` : ''}  <${await emailOf(r.user_id)}>`)
    }
    return
  }
  if (command === 'approve') return console.log(await setStatus(id, 'approved', flag('note'), ['pending']))
  if (command === 'reject') {
    if (!flag('note')) usage('Give the requester a reason with --note.')
    return console.log(await setStatus(id, 'rejected', flag('note'), ['pending', 'approved']))
  }
  if (command === 'export') {
    const request = await fetchRequest(id)
    if (request.status !== 'approved') throw new Error(`Approve the request first (status is ${request.status}).`)
    // A research study needs its ethics approval on record before any data leave.
    if (request.purpose === 'research' && !request.ethics_approval) {
      const ethics = flag('ethics')?.trim().slice(0, 160)
      if (!ethics) throw new Error('This is a research request without an ethics approval. Ask the requester, then add --ethics "committee and number" (or "not needed: reason").')
      const { error: ethicsError } = await supabase.from('data_access_requests').update({ ethics_approval: ethics }).eq('id', request.id)
      if (ethicsError) throw new Error(ethicsError.message)
      request.ethics_approval = ethics
    }
    const scope = { p_days: request.period_days, p_districts: request.districts.length ? request.districts : null }
    const { data: rows, error } = await supabase.rpc('dx_research_export', scope)
    if (error) throw new Error(error.message)
    const { data: useRows, error: useError } = await supabase.rpc('rx_use_export', scope)
    if (useError) throw new Error(`Medicine use: ${useError.message}`)
    const citation = JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'dataCitation.json'), 'utf8'))
    const day = new Date().toISOString().slice(0, 10)
    const folder = path.join(root, '..', 'data-exports', request.id)
    fs.mkdirSync(folder, { recursive: true })
    const csvName = `poultrymedix-research-${request.period_days}d-${day}.csv`
    fs.writeFileSync(path.join(folder, csvName), `﻿${toCsv(rows || [], RESEARCH_COLUMNS)}`)
    fs.writeFileSync(path.join(folder, `poultrymedix-medicine-use-${request.period_days}d-${day}.csv`), `﻿${toCsv(useRows || [], USE_EXPORT_COLUMNS)}`)
    fs.writeFileSync(path.join(folder, 'CITATION.txt'), buildCitationFile({ config: citation, request, rowCount: `${rows?.length || 0} suspected-disease rows, ${useRows?.length || 0} medicine-use rows` }))
    const { user_id: _omit, local_test_key: _key, ...publicRequest } = request
    fs.writeFileSync(path.join(folder, 'REQUEST.json'), `${JSON.stringify(publicRequest, null, 2)}\n`)
    await setStatus(request.id, 'fulfilled', flag('note'), ['approved'])
    console.log(`Wrote ${rows?.length || 0} disease rows and ${useRows?.length || 0} medicine-use rows to ${folder}`)
    console.log(`Send to: ${await emailOf(request.user_id)}`)
    if (!citationIsFinal(citation)) console.warn('Note: the citation is still a placeholder (src/data/dataCitation.json status "pending").')
    return
  }
  if (command === 'purge-tests') {
    const apply = [id, ...rest].includes('--yes')
    const counts = {}
    for (const table of ['data_access_requests', 'smart_diagnosis_logs']) {
      const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq('is_local_test', true)
      if (error) throw new Error(`${table}: ${error.message}`)
      counts[table] = count || 0
      if (apply && count) {
        const { error: deleteError } = await supabase.from(table).delete().eq('is_local_test', true).is('user_id', null)
        if (deleteError) throw new Error(`${table}: ${deleteError.message}`)
      }
    }
    console.log(`${apply ? 'Deleted' : 'Would delete (add --yes)'}: ${counts.data_access_requests} test request(s), ${counts.smart_diagnosis_logs} test diagnosis log(s). Real user rows are never touched.`)
    return
  }
  usage()
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
