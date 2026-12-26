// Phase 7 golden tests: anonymized escalation report, community outbreak layer, research CSV and
// the migration's privacy guarantees. No network, no AI.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  buildEscalationReport,
  helplineHref,
  MIN_REPORTERS,
  RESEARCH_COLUMNS,
  smsHref,
  summarizeCommunityOutbreaks,
  toCsv,
} from '../src/lib/outbreakReport.js'

const result = {
  differentials: [
    { slug: 'newcastle_disease', name_en: 'Newcastle Disease', name_bn: 'রানীক্ষেত', level: 'likely' },
    { slug: 'avian_influenza', name_en: 'Avian Influenza', name_bn: 'বার্ড ফ্লু', level: 'possible' },
    { slug: 'coccidiosis', name_en: 'Coccidiosis', name_bn: 'রক্ত আমাশয়', level: 'less_likely' },
  ],
  alerts: [
    { code: 'notifiable_suspected', severity: 'critical', message_en: 'Report to the ULO or DLS 16358. Keep birds inside and stop sales.', message_bn: 'ULO বা DLS ১৬৩৫৮-এ জানান।' },
    { code: 'general_biosecurity', severity: 'info', message_en: 'Biosecurity tips.', message_bn: 'জৈব নিরাপত্তা।' },
  ],
}
const context = { species: 'broiler', ageDays: 28, flockSize: 1200, district: 'Gazipur', farmerName: 'Rahim', phone: '01700000000' }
const day = new Date('2026-12-14T08:00:00Z')

test('escalation report: flock facts and suspicions only, never personal data', () => {
  const en = buildEscalationReport({ result, context, language: 'en', date: day })
  assert.match(en, /District: Gazipur/)
  assert.match(en, /Flock: broiler, 28 days old, 1200 birds/)
  assert.match(en, /Newcastle Disease \(Likely\); Avian Influenza \(Possible\)/)
  assert.doesNotMatch(en, /Coccidiosis/) // less-likely differentials are not reported
  assert.match(en, /Report to the ULO or DLS 16358\./)
  assert.doesNotMatch(en, /stop sales/) // only the first sentence of each alert
  assert.doesNotMatch(en, /Biosecurity tips/) // info-level alerts stay in the app
  assert.doesNotMatch(en, /Rahim|01700000000/)
  const bn = buildEscalationReport({ result, context, language: 'bn', date: day })
  assert.match(bn, /তারিখ: ২০২৬-১২-১৪/)
  assert.match(bn, /রানীক্ষেত \(সম্ভাবনা বেশি\)/)
  assert.match(bn, /২৮ দিন বয়স/)
})

test('helpline and SMS links cannot be injected', () => {
  assert.equal(helplineHref(), 'tel:16358')
  assert.equal(helplineHref('16358"><script>'), 'tel:16358')
  const sms = smsHref('Line 1\nNewcastle & AI? yes')
  assert.ok(sms.startsWith('sms:?body='))
  assert.doesNotMatch(sms.slice(10), /[\n&?\s]/)
})

test('community layer merges districts case-insensitively and keeps k-anonymity', () => {
  const rows = [
    { district: 'Gazipur', disease_slug: 'newcastle_disease', cases: 6, reporters: 4, escalated: 2, likely: 4, last_report: '2026-12-10' },
    { district: 'gazipur ', disease_slug: 'coccidiosis', cases: 3, reporters: 3, escalated: 0, likely: 1, last_report: '2026-12-12' },
    { district: 'Bogura', disease_slug: 'coccidiosis', cases: 5, reporters: 3, escalated: 1, likely: 0, last_report: '2026-12-01' },
    { district: 'Rajshahi', disease_slug: 'avian_influenza', cases: 9, reporters: 2, escalated: 9, likely: 9 }, // below k: dropped
  ]
  const out = summarizeCommunityOutbreaks(rows, { notifiable: ['avian_influenza', 'newcastle_disease'] })
  assert.equal(MIN_REPORTERS, 3)
  assert.deepEqual(out.map((entry) => entry.district), ['Gazipur', 'Bogura'])
  assert.equal(out[0].cases, 9)
  assert.equal(out[0].escalated, 2)
  assert.equal(out[0].diseases[0].slug, 'newcastle_disease')
  assert.equal(out[0].severity, 'critical') // notifiable disease
  assert.equal(out[0].lastReport, '2026-12-12')
  assert.equal(out[1].severity, 'high')
  assert.deepEqual(summarizeCommunityOutbreaks(null), [])
})

test('research CSV: fixed anonymized columns, RFC 4180 quoting, no spreadsheet formulas', () => {
  const csv = toCsv([
    { week_start: '2026-12-07', district: 'Cox\'s Bazar, Chattogram', source: 'app', species: 'broiler', age_band: '22-42 d', flock_band: '1000-4999', disease_slug: 'newcastle_disease', match_level: 'likely', cases: 4, reporters: 3, with_photo: 2, ai_used: 1, notifiable_alerts: 4, escalated: 1, user_id: 'secret' },
    { week_start: '2026-12-07', district: '=HYPERLINK("http://x")', species: '-1+1', disease_slug: '@SUM(A1)', cases: -2 },
  ])
  const lines = csv.trimEnd().split('\r\n')
  assert.equal(lines[0], RESEARCH_COLUMNS.join(','))
  assert.ok(!lines[0].includes('user_id') && !csv.includes('secret'))
  assert.match(lines[1], /^2026-12-07,"Cox's Bazar, Chattogram",app,broiler,22-42 d,/)
  assert.match(lines[2], /,"'=HYPERLINK\(""http:\/\/x""\)",,'-1\+1,/)
  assert.match(lines[2], /,'@SUM\(A1\),/)
  assert.match(lines[2], /,-2,/) // real numbers are left alone
  assert.ok(csv.endsWith('\r\n'))
})

test('Phase 7 migration (as first applied): aggregates only, k >= 3, escalation owner-only', () => {
  const sql = fs.readFileSync(new URL('../supabase/migrations/202612180002_phase7_outbreak_escalation_export.sql', import.meta.url), 'utf8')
  assert.equal((sql.match(/having count\(distinct [lb]\.user_id\) >= 3/g) || []).length, 2)
  assert.match(sql, /grant execute on function public\.dx_outbreak_summary\(integer\) to anon, authenticated/)
  assert.match(sql, /revoke all on function public\.dx_research_export\(integer\) from public, anon/)
  assert.match(sql, /p\.role in \('vet_student', 'intern_vet', 'reg_vet'\)/)
  assert.match(sql, /where id = p_log_id and user_id = auth\.uid\(\) and escalated_at is null/)
  assert.doesNotMatch(sql, /returns table \([^)]*(user_id|signs_text|upazila)/s)
  assert.doesNotMatch(sql, /grant (select|insert|update)[^;]*smart_diagnosis_logs[^;]*anon/i)
})
