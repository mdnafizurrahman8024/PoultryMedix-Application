/**
 * Phase 7 pure helpers (no network): the anonymized escalation report, the community outbreak
 * layer and the research CSV. Shared by the web app and the golden tests; the Android app ports them.
 *
 * Anonymity: reports carry no name, phone, farm, upazila or free text; outbreak rows are already
 * aggregated by district and suppressed below 3 distinct reporters on the server.
 */

export const DLS_HELPLINE = '16358'
export const ESCALATION_CHANNELS = ['dls_16358', 'ulo', 'telemedicine']
export const MIN_REPORTERS = 3

const LEVEL_LABEL = {
  en: { likely: 'Likely', possible: 'Possible', less_likely: 'Less likely' },
  bn: { likely: 'সম্ভাবনা বেশি', possible: 'সম্ভাব্য', less_likely: 'সম্ভাবনা কম' },
}

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

/**
 * Short anonymized report the farmer can read out on the 16358 call or send to the ULO.
 * Only flock facts, the suspected diseases and the alert codes are included.
 */
export function buildEscalationReport({ result, context = {}, language = 'en', date = new Date() } = {}) {
  const bn = language === 'bn'
  const num = (value) => (bn ? toBn(value) : String(value))
  const levels = LEVEL_LABEL[bn ? 'bn' : 'en']
  const differentials = (result?.differentials || []).filter((item) => item.level !== 'less_likely').slice(0, 3)
  const alerts = (result?.alerts || []).filter((item) => item.severity === 'critical' || item.severity === 'warning')
  const day = date.toISOString().slice(0, 10)
  const lines = [
    bn ? 'PoultryMedix — সন্দেহজনক রোগের প্রতিবেদন (নাম-পরিচয়হীন)' : 'PoultryMedix — suspected disease report (anonymized)',
    `${bn ? 'তারিখ' : 'Date'}: ${num(day)}`,
  ]
  if (context.district) lines.push(`${bn ? 'জেলা' : 'District'}: ${String(context.district).slice(0, 80)}`)
  const flock = [
    context.species ? String(context.species) : '',
    Number.isFinite(context.ageDays) ? `${num(context.ageDays)} ${bn ? 'দিন বয়স' : 'days old'}` : '',
    Number.isFinite(context.flockSize) ? `${num(context.flockSize)} ${bn ? 'টি পাখি' : 'birds'}` : '',
  ].filter(Boolean)
  if (flock.length) lines.push(`${bn ? 'ঝাঁক' : 'Flock'}: ${flock.join(', ')}`)
  if (differentials.length) {
    lines.push(`${bn ? 'সন্দেহ' : 'Suspected'}: ${differentials.map((item) => `${bn ? item.name_bn || item.name_en : item.name_en} (${levels[item.level] || item.level})`).join('; ')}`)
  }
  // First sentence of each alert keeps the SMS short enough to read out on the 16358 call.
  const firstSentence = (text) => String(text || '').split(/(?<=[.।!?])\s+/)[0]
  if (alerts.length) lines.push(`${bn ? 'সতর্কতা' : 'Alerts'}: ${alerts.map((item) => firstSentence(bn ? item.message_bn : item.message_en)).join(' ')}`)
  lines.push(bn ? 'এটি AI-সহায়ক স্ক্রিনিং; ভেট/ULO দ্বারা নিশ্চিত হওয়া প্রয়োজন।' : 'AI-assisted screening; needs confirmation by a vet / ULO.')
  return lines.join('\n')
}

/** tel: link for the DLS helpline (digits only, so nothing else can be injected). */
export function helplineHref(number = DLS_HELPLINE) {
  return `tel:${String(number).replace(/[^\d+]/g, '')}`
}

/** sms: link carrying the anonymized report (body is URL-encoded; recipient left empty for the user). */
export function smsHref(report) {
  return `sms:?body=${encodeURIComponent(String(report || '').slice(0, 1200))}`
}

const normalDistrict = (value) => String(value || '').trim().toLowerCase()

/**
 * Community layer for the map: one entry per district with its suspected diseases, the case total,
 * how many were reported to the ULO / 16358 and the severity band. Rows below MIN_REPORTERS are
 * dropped again here in case an older server returns them.
 */
export function summarizeCommunityOutbreaks(rows = [], { notifiable = [] } = {}) {
  const byDistrict = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.district || !row?.disease_slug || Number(row.reporters) < MIN_REPORTERS) continue
    const key = normalDistrict(row.district)
    const entry = byDistrict.get(key) || { district: String(row.district).trim(), cases: 0, escalated: 0, reporters: 0, diseases: [], lastReport: '' }
    const cases = Math.max(0, Number(row.cases) || 0)
    entry.cases += cases
    entry.escalated += Math.max(0, Number(row.escalated) || 0)
    entry.reporters = Math.max(entry.reporters, Number(row.reporters) || 0)
    entry.diseases.push({ slug: row.disease_slug, cases, likely: Math.max(0, Number(row.likely) || 0) })
    if (String(row.last_report || '') > entry.lastReport) entry.lastReport = String(row.last_report)
    byDistrict.set(key, entry)
  }
  return [...byDistrict.values()]
    .map((entry) => {
      entry.diseases.sort((a, b) => b.cases - a.cases)
      const hasNotifiable = entry.diseases.some((item) => notifiable.includes(item.slug))
      entry.severity = hasNotifiable || entry.cases >= 15 ? 'critical' : entry.cases >= 5 ? 'high' : 'moderate'
      entry.notifiable = hasNotifiable
      return entry
    })
    .sort((a, b) => b.cases - a.cases)
}

export const RESEARCH_COLUMNS = [
  'week_start',
  'district',
  'source',
  'species',
  'age_band',
  'flock_band',
  'disease_slug',
  'match_level',
  'cases',
  'reporters',
  'with_photo',
  'ai_used',
  'notifiable_alerts',
  'escalated',
]

/**
 * RFC 4180 CSV. Cells that a spreadsheet would run as a formula (= + - @, tab, CR) are prefixed
 * with an apostrophe so an exported file can never execute anything when opened.
 */
export function toCsv(rows = [], columns = RESEARCH_COLUMNS) {
  const cell = (value) => {
    if (value === null || value === undefined) return ''
    let text = String(value)
    if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const lines = [columns.join(',')]
  for (const row of rows) lines.push(columns.map((column) => cell(row?.[column])).join(','))
  return `${lines.join('\r\n')}\r\n`
}

export function researchCsvFilename(date = new Date(), days = 90) {
  return `poultrymedix-research-${days}d-${date.toISOString().slice(0, 10)}.csv`
}
