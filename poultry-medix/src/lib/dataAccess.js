/**
 * Request-based research data access (pure helpers, no network). Shared by the web request form,
 * the team's scripts/data_access_requests.mjs and the golden tests; the Android app ports them.
 *
 * The final citation text is supplied later by the PoultryMedix team in src/data/dataCitation.json.
 * Until then every surface shows a clearly marked placeholder; nothing here invents citation text.
 */

export const DATA_PURPOSES = ['research', 'surveillance', 'reporting']
export const DATA_PERIODS = [30, 90, 180, 365]
export const ELIGIBLE_APP_ROLES = new Set(['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET', 'DLS_OFFICER', 'ADMIN'])
export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'fulfilled', 'withdrawn']
export const MAX_DISTRICTS = 64

/** Splits "Gazipur, Bogura" (comma, Bangla comma or new line) into a clean, unique list. */
export function parseDistricts(text = '') {
  const seen = new Set()
  const out = []
  for (const part of String(text).split(/[,،\n;]+/)) {
    const name = part.trim().slice(0, 80)
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    out.push(name)
  }
  return out.slice(0, MAX_DISTRICTS)
}

/**
 * Validates the form and returns { errors: {field: code}, value } where value is the row to insert
 * (role and status are set by the database, never sent by the client).
 */
export function validateDataRequest(form = {}) {
  const errors = {}
  const organization = String(form.organization || '').trim()
  const purposeDetails = String(form.purposeDetails || '').trim()
  const purpose = String(form.purpose || '')
  const periodDays = Number(form.periodDays)
  if (organization.length < 2 || organization.length > 160) errors.organization = 'dataReqErrOrganization'
  if (!DATA_PURPOSES.includes(purpose)) errors.purpose = 'dataReqErrPurpose'
  if (purposeDetails.length < 20 || purposeDetails.length > 2000) errors.purposeDetails = 'dataReqErrDetails'
  if (!DATA_PERIODS.includes(periodDays)) errors.periodDays = 'dataReqErrPeriod'
  const ethicsApproval = String(form.ethicsApproval || '').trim().slice(0, 160)
  if (ethicsApproval.length < 3) errors.ethicsApproval = 'dataReqErrEthics' // the number, or why none is needed
  if (form.citationAcknowledged !== true) errors.citationAcknowledged = 'dataReqErrCitation'
  return {
    errors,
    value: {
      organization,
      purpose,
      purpose_details: purposeDetails,
      period_days: periodDays,
      districts: parseDistricts(form.districts),
      citation_acknowledged: form.citationAcknowledged === true,
      // Left out when empty, so the request also works on an older database.
      ...(ethicsApproval ? { ethics_approval: ethicsApproval } : {}),
    },
  }
}

const PLACEHOLDER = '[CITATION PENDING: the PoultryMedix team will supply the final citation text.]'

/** True once the team has filled in the citation file. */
export function citationIsFinal(config) {
  return config?.status === 'final' && Boolean(config?.citation_en)
}

/** Citation text for a language, or the placeholder marker while it is pending. */
export function citationText(config, language = 'en') {
  if (!citationIsFinal(config)) return PLACEHOLDER
  return (language === 'bn' ? config.citation_bn : null) || config.citation_en
}

/** CITATION.txt delivered with every export. */
export function buildCitationFile({ config, request, rowCount, generatedAt = new Date() } = {}) {
  const final = citationIsFinal(config)
  const lines = [
    'PoultryMedix anonymized research data',
    '======================================',
    '',
    'How to cite',
    '-----------',
    citationText(config, 'en'),
  ]
  if (final && config.citation_bn) lines.push('', config.citation_bn)
  if (final && config.doi_or_url) lines.push('', `DOI / URL: ${config.doi_or_url}`)
  if (final && config.license) lines.push(`Licence: ${config.license}`)
  if (final && config.version) lines.push(`Dataset version: ${config.version}`)
  lines.push(
    '',
    'Conditions',
    '----------',
    '- Cite PoultryMedix as the data source in every output that uses these data.',
    '- Do not try to identify any farm, farmer or user, and do not link these data with other data for that purpose.',
    '- Counts are suspected or clinical diagnoses, not laboratory-confirmed cases or prevalence estimates. The',
    '  column "source" says where a row comes from: app = AI-assisted app result, vet = diagnosis in an approved',
    '  prescription, contribute = report checked by a reviewer. Only people who agreed to research are counted.',
    '- Groups with fewer than 3 distinct reporters are left out.',
    '- In the medicine-use file, app = the user said the medicine was given, vet = prescribed (giving it is not',
    '  confirmed), contribute = reported use. It describes these people, not the use of medicines in the country.',
    '- Research with these data needs the approval of an ethics committee where the institution or journal asks for it.',
    '- One treatment can have several medicines, and then it is counted once in the row of each medicine.',
    '',
    'Request',
    '-------',
    `Request id: ${request?.id || '-'}`,
    `Requester role: ${request?.requester_role || '-'}`,
    `Organization / office: ${request?.organization || '-'}`,
    `Purpose: ${request?.purpose || '-'}`,
    `Ethics approval: ${request?.ethics_approval || 'not given'}`,
    `Period: last ${request?.period_days || '-'} days`,
    `Districts: ${request?.districts?.length ? request.districts.join(', ') : 'all'}`,
    `Rows: ${rowCount ?? '-'}`,
    `Generated (UTC): ${generatedAt.toISOString()}`,
  )
  return `${lines.join('\r\n')}\r\n`
}
