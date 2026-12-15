// Home tool grid: card ids, order per role, accent colours, status pills and where each card goes.
// The ids and order are shared with the Android home (lib/widgets/tool_grid.dart), so keep both in
// step. Outbreak Map, Handbook, Contribute data, Vet Circle and Clinical Log are not cards: they live
// in the header or the bottom bar already.

/** Card order per role. Guests use the farmer order. */
export const HOME_TOOL_ORDER = Object.freeze({
  FARMER: ['diagnosis', 'rxscan', 'vaccines', 'sheds', 'withdrawal', 'consult', 'planner'],
  VET_STUDENT: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'errata', 'seminars'],
  INTERN_VET: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'errata', 'seminars', 'cosign'],
  REGISTERED_VET: ['diagnosis', 'rxscan', 'queue', 'cosign', 'dosecalc', 'sponsor'],
})

/** Translation key of each card's title; the subtitle key is the same key + 'Sub'. */
export const TOOL_TITLES = Object.freeze({
  diagnosis: 'toolDiagnosis',
  rxscan: 'toolRxScan',
  vaccines: 'toolVaccines',
  sheds: 'toolSheds',
  withdrawal: 'toolWithdrawal',
  consult: 'toolConsult',
  planner: 'toolPlanner',
  quiz: 'toolQuiz',
  formulary: 'toolFormulary',
  errata: 'toolErrata',
  seminars: 'toolSeminars',
  queue: 'toolQueue',
  cosign: 'toolCosign',
  dosecalc: 'toolDosecalc',
  sponsor: 'toolSponsor',
})

/** Card accent colour (icon tile, tint, border, pill). */
export const TOOL_ACCENTS = Object.freeze({
  diagnosis: '#0F8A6B',
  rxscan: '#3B5BDB',
  vaccines: '#D6336C',
  sheds: '#E8590C',
  withdrawal: '#2B8A3E',
  consult: '#1C7ED6',
  planner: '#A0522D',
  quiz: '#7048E8',
  formulary: '#1971C2',
  errata: '#B7791F',
  seminars: '#5F3DC4',
  queue: '#0C8599',
  cosign: '#2F9E44',
  dosecalc: '#087F5B',
  sponsor: '#C2255C',
})

/**
 * Fixed status pill per card: 'ai' (shown as "AI"), 'amr' (toolPillAmrSafe) or 'live' (toolPillLive).
 * Vaccines and Sheds show a dynamic pill instead (due count, heat level).
 */
export const TOOL_PILLS = Object.freeze({
  diagnosis: 'ai',
  rxscan: 'ai',
  withdrawal: 'amr',
  formulary: 'amr',
  dosecalc: 'amr',
  consult: 'live',
  seminars: 'live',
  queue: 'live',
})

/**
 * Where each card goes. One of:
 *  { tool }           a focused tool page on Home ('rxsearch' = Rx checker opened on drug search)
 *  { view, ...opts }  a main view (vetCircleTab picks the Vet Circle tab)
 *  { wallet }         the Points Wallet opened on that tab
 *  { profileAction }  a profile drawer page
 */
export const HOME_TOOL_TARGETS = Object.freeze({
  diagnosis: { tool: 'diagnosis' },
  rxscan: { tool: 'rxscan' },
  vaccines: { tool: 'vaccines' },
  sheds: { tool: 'sheds' },
  withdrawal: { tool: 'rxsearch' },
  consult: { view: 'telemedicine' },
  planner: { view: 'blueprint' },
  quiz: { wallet: 'challenges' },
  formulary: { view: 'handbook' },
  errata: { profileAction: 'contributions' },
  seminars: { view: 'seminars' },
  queue: { view: 'telemedicine' },
  cosign: { view: 'telemedicine' },
  dosecalc: { tool: 'rxsearch' },
  sponsor: { view: 'vet-circle', vetCircleTab: 'workshops' },
})

/** Card ids for a role, in order (unknown roles and guests get the farmer set). */
export function getHomeToolOrder(role) {
  return HOME_TOOL_ORDER[String(role || '').toUpperCase()] || HOME_TOOL_ORDER.FARMER
}
