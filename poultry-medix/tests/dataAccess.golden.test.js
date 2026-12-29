// Request-based research data access: form rules, citation placeholder, CITATION.txt and the
// migration's lock-down (no direct export for app users). No network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { buildCitationFile, citationIsFinal, citationText, parseDistricts, validateDataRequest } from '../src/lib/dataAccess.js'

const read = (relative) => fs.readFileSync(new URL(relative, import.meta.url), 'utf8')
const config = JSON.parse(read('../src/data/dataCitation.json'))
const good = { organization: '  Bangladesh Agricultural University ', purpose: 'research', purposeDetails: 'MSc thesis on Newcastle disease clusters in Mymensingh division', periodDays: 90, ethicsApproval: ' AWEC/BAU/2026/12 ', districts: 'Gazipur, gazipur ,Bogura\nময়মনসিংহ', citationAcknowledged: true }

test('form: valid request becomes a clean row (no role or status from the client)', () => {
  const { errors, value } = validateDataRequest(good)
  assert.deepEqual(errors, {})
  assert.equal(value.organization, 'Bangladesh Agricultural University')
  assert.deepEqual(value.districts, ['Gazipur', 'Bogura', 'ময়মনসিংহ'])
  assert.equal(value.period_days, 90)
  assert.equal(value.ethics_approval, 'AWEC/BAU/2026/12')
  assert.ok(!('requester_role' in value) && !('status' in value) && !('user_id' in value))
})

test('form: every rule has its own error code', () => {
  const { errors } = validateDataRequest({ organization: 'x', purpose: 'marketing', purposeDetails: 'too short', periodDays: 1000, citationAcknowledged: false })
  assert.deepEqual(errors, {
    organization: 'dataReqErrOrganization',
    purpose: 'dataReqErrPurpose',
    purposeDetails: 'dataReqErrDetails',
    periodDays: 'dataReqErrPeriod',
    ethicsApproval: 'dataReqErrEthics',
    citationAcknowledged: 'dataReqErrCitation',
  })
  assert.equal(validateDataRequest({ ...good, citationAcknowledged: 'yes' }).errors.citationAcknowledged, 'dataReqErrCitation')
  assert.equal(parseDistricts(Array.from({ length: 80 }, (_, i) => `D${i}`).join(',')).length, 64)
})

test('citation: placeholder until the team supplies the final text (nothing invented)', () => {
  assert.equal(config.status, 'pending')
  for (const key of ['citation_en', 'citation_bn', 'doi_or_url', 'license', 'version']) assert.equal(config[key], null, key)
  assert.equal(citationIsFinal(config), false)
  assert.match(citationText(config), /CITATION PENDING/)
  const file = buildCitationFile({ config, request: { id: 'r1', requester_role: 'reg_vet', organization: 'ULO Savar', purpose: 'surveillance', period_days: 30, districts: [] }, rowCount: 12, generatedAt: new Date('2026-12-14T00:00:00Z') })
  assert.match(file, /CITATION PENDING/)
  assert.match(file, /Do not try to identify any farm, farmer or user/)
  assert.match(file, /Districts: all/)
  assert.match(file, /Rows: 12/)
  const final = { ...config, status: 'final', citation_en: 'TEAM TEXT EN', citation_bn: 'TEAM TEXT BN', doi_or_url: 'https://example.org/x' }
  assert.equal(citationText(final, 'bn'), 'TEAM TEXT BN')
  assert.match(buildCitationFile({ config: final }), /TEAM TEXT EN[\s\S]*TEAM TEXT BN[\s\S]*DOI \/ URL: https:\/\/example.org\/x/)
  const doc = read('../docs/DATA_ACCESS.md')
  assert.match(doc, /<!-- CITATION-START[\s\S]*\[CITATION PENDING\][\s\S]*<!-- CITATION-END -->/)
  const android = fs.readFileSync('D:/A.Technical Skill/PoultryMedix android app/assets/data/data_citation.json', 'utf8')
  assert.deepEqual(JSON.parse(android), config)
})

test('migration: requests are owner-scoped, role set by the server, export is team-only', () => {
  const sql = read('../supabase/migrations/202612190001_data_access_requests.sql')
  assert.match(sql, /grant select, insert, delete on public\.documents to service_role/)
  assert.match(read('../supabase/migrations/202612190002_service_role_documents_sequence.sql'), /grant usage, select on sequence public\.documents_id_seq to service_role/)
  assert.match(sql, /new\.requester_role := case/)
  assert.match(sql, /new\.status := 'pending'/)
  assert.match(sql, />= 3 then\s+raise exception 'You already have 3 open requests/)
  assert.match(sql, /using \(user_id = auth\.uid\(\) or coalesce\(auth\.jwt\(\) -> 'app_metadata' ->> 'role', ''\) = 'admin'\)/)
  assert.match(sql, /revoke all on public\.data_access_requests from anon, authenticated;\s+grant select, insert on public\.data_access_requests to authenticated;/)
  assert.doesNotMatch(sql, /grant[^;]*update[^;]*data_access_requests[^;]*authenticated/)
  assert.match(sql, /where id = p_request_id and user_id = auth\.uid\(\) and status = 'pending'/)
  assert.match(sql, /revoke all on function public\.dx_research_export\(integer, text\[\]\) from public, anon, authenticated;\s+grant execute on function public\.dx_research_export\(integer, text\[\]\) to service_role;/)
  assert.match(sql, /if not \(jwt_role = 'service_role' or app_role = 'admin'\)/)
  assert.match(sql, /having count\(distinct b\.user_id\) >= 3/)
  assert.doesNotMatch(sql, /returns table \([^)]*(user_id|signs_text|upazila)/s)
})

test('apps no longer download research data directly', () => {
  assert.doesNotMatch(read('../src/lib/outbreakApi.js'), /dx_research_export|createObjectURL/)
  assert.doesNotMatch(read('../src/veterinary/CommunityOutbreakPanel.jsx'), /dx_research_export|downloadResearchCsv/)
  const script = read('../scripts/data_access_requests.mjs')
  assert.match(script, /toCsv\(rows \|\| \[\], RESEARCH_COLUMNS\)/) // formula neutralization kept
  assert.match(script, /if \(request\.status !== 'approved'\)/)
})
