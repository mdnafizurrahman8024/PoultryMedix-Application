// Home tool grid: card ids, order per role, accent colours, status pills and where each card goes.
// The ids and order are shared with the Android home (lib/widgets/tool_grid.dart), so keep both in
// step (docs/ROLE_NAVIGATION_SPEC.md). Every tool lives in exactly one place: header, footer or Home.
// The footer tabs per role are here too (FOOTER_TABS), so the no-duplicate rule is tested in one file.

/** Card order per role. Guests use the farmer order. */
export const HOME_TOOL_ORDER = Object.freeze({
  FARMER: ['diagnosis', 'rxscan', 'vaccines', 'sheds', 'withdrawal', 'planner', 'contribute', 'seminars'],
  VET_STUDENT: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'errata', 'seminars'],
  INTERN_VET: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'errata', 'cosign', 'seminars'],
  REGISTERED_VET: ['diagnosis', 'rxscan', 'cosign', 'dosecalc', 'sponsor', 'seminars'],
})

/** Translation key of each card's title; the subtitle key is the same key + 'Sub'. */
export const TOOL_TITLES = Object.freeze({
  diagnosis: 'toolDiagnosis',
  rxscan: 'toolRxScan',
  vaccines: 'toolVaccines',
  sheds: 'toolSheds',
  withdrawal: 'toolWithdrawal',
  planner: 'toolPlanner',
  contribute: 'toolContribute',
  quiz: 'toolQuiz',
  formulary: 'toolFormulary',
  errata: 'toolErrata',
  seminars: 'toolSeminars',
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
  planner: '#A0522D',
  contribute: '#0B7285',
  quiz: '#7048E8',
  formulary: '#1971C2',
  errata: '#B7791F',
  seminars: '#5F3DC4',
  cosign: '#2F9E44',
  dosecalc: '#087F5B',
  sponsor: '#C2255C',
})

/**
 * Fixed status pill per card: 'ai' (shown as "AI") or 'amr' (toolPillAmrSafe). No fixed "Live": a
 * seminar is live only on its day (seminarStore).
 * Vaccines and Sheds show a dynamic pill instead (due count, heat level).
 */
export const TOOL_PILLS = Object.freeze({
  diagnosis: 'ai',
  rxscan: 'ai',
  withdrawal: 'amr',
  formulary: 'amr',
  dosecalc: 'amr',

})

/**
 * Where each card goes. One of:
 *  { tool }           a focused tool page on Home ('dosecalc' = Dose & Withdrawal Calculator)
 *  { view, ...opts }  a main view (vetCircleTab picks the Vet Circle tab; section scrolls to an id)
 *  { wallet }         the Points Wallet opened on that tab
 *  { profileAction }  a profile drawer page
 */
export const HOME_TOOL_TARGETS = Object.freeze({
  diagnosis: { tool: 'diagnosis' },
  rxscan: { tool: 'rxscan' },
  vaccines: { tool: 'vaccines' },
  sheds: { tool: 'sheds' },
  withdrawal: { tool: 'dosecalc' },
  planner: { view: 'blueprint' },
  contribute: { view: 'data' },
  quiz: { wallet: 'challenges' },
  formulary: { view: 'handbook' },
  errata: { profileAction: 'contributions' },
  seminars: { view: 'seminars' },
  cosign: { view: 'telemedicine', section: 'pmx-cosign-queue' },
  dosecalc: { tool: 'dosecalc' },
  sponsor: { view: 'vet-circle', vetCircleTab: 'workshops' },
})

/** Card ids for a role, in order (unknown roles and guests get the farmer set). */
export function getHomeToolOrder(role) {
  return HOME_TOOL_ORDER[String(role || '').toUpperCase()] || HOME_TOOL_ORDER.FARMER
}

/**
 * Bottom bar: exactly 4 tabs per role, in order. view = Dashboard view id; labelKey = tab text.
 * 'telemedicine' is "Consult Vet" for farmers and "Patient Queue" (the vet's side) for registered vets.
 */
export const FOOTER_TABS = Object.freeze({
  FARMER: Object.freeze([
    { view: 'home', icon: 'home', labelKey: 'bottomHome' },
    { view: 'map', icon: 'map', labelKey: 'bottomMap' },
    { view: 'history', icon: 'clipboard', labelKey: 'clinicalHistoryNav' },
    { view: 'telemedicine', icon: 'stethoscope', labelKey: 'consultVetNav' },
  ]),
  VET_STUDENT: Object.freeze([
    { view: 'home', icon: 'home', labelKey: 'bottomHome' },
    { view: 'map', icon: 'map', labelKey: 'bottomMap' },
    { view: 'data', icon: 'brain', labelKey: 'bottomContribute' },
    { view: 'history', icon: 'clipboard', labelKey: 'clinicalHistoryNav' },
  ]),
  INTERN_VET: Object.freeze([
    { view: 'home', icon: 'home', labelKey: 'bottomHome' },
    { view: 'map', icon: 'map', labelKey: 'bottomMap' },
    { view: 'data', icon: 'brain', labelKey: 'bottomContribute' },
    { view: 'history', icon: 'clipboard', labelKey: 'clinicalHistoryNav' },
  ]),
  REGISTERED_VET: Object.freeze([
    { view: 'home', icon: 'home', labelKey: 'bottomHome' },
    { view: 'telemedicine', icon: 'stethoscope', labelKey: 'patientQueueNav' },
    { view: 'map', icon: 'map', labelKey: 'bottomMap' },
    { view: 'data', icon: 'brain', labelKey: 'bottomContribute' },
  ]),
})

/** Header buttons that open a view (points pill, theme, bell and menu are not views). */
export const HEADER_VIEWS = Object.freeze(['vet-circle', 'handbook'])

/** Footer tabs for a role (unknown roles and guests get the farmer tabs). */
export function getFooterTabs(role) {
  return FOOTER_TABS[String(role || '').toUpperCase()] || FOOTER_TABS.FARMER
}

/** Views reachable from the menu / profile drawer on every role (About, Privacy). */
const MENU_VIEWS = ['team', 'privacy']

/**
 * Views this role can be on: its footer tabs, header views, the views its Home cards open, and menu
 * pages. Switching role resets the active view to Home when the current view is not in this set.
 */
export function getRoleViews(role) {
  const views = new Set([...getFooterTabs(role).map((tab) => tab.view), ...HEADER_VIEWS, ...MENU_VIEWS])
  for (const id of getHomeToolOrder(role)) {
    const view = HOME_TOOL_TARGETS[id]?.view
    if (view) views.add(view)
  }
  if (views.has('telemedicine')) views.add('hospitals')
  return views
}
