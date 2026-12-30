// Home tool grid: card ids, order per role, accent colours, status pills and where each card goes.
// The ids and order are shared with the Android home (lib/widgets/tool_grid.dart), so keep both in
// step (docs/ROLE_NAVIGATION_SPEC.md). Every tool lives in exactly one place: header, footer or Home.
// The footer tabs per role are here too (FOOTER_TABS), so the no-duplicate rule is tested in one file.

/**
 * Card order per role; guests use the farmer order. The tools are the same for everyone and only their
 * order differs: farm tools first for farmers, clinical ones first for vets. Bound to a role are its own
 * work queues (cases, cosign), the vets' case quiz, the medicine list with doses (vets only) and the
 * sponsorship a registered vet gives. 'withdrawal' and 'dosecalc' are one calculator, and the farmer's
 * 'withdrawal' shows only the safe sale date, never a dose; 'contribute' is a footer tab for everyone but farmers.
 */
export const HOME_TOOL_ORDER = Object.freeze({
  FARMER: ['diagnosis', 'rxscan', 'vaccines', 'sheds', 'withdrawal', 'planner', 'contribute', 'seminars', 'errata'],
  VET_STUDENT: ['diagnosis', 'rxscan', 'quiz', 'formulary', 'dosecalc', 'errata', 'seminars', 'vaccines', 'sheds', 'planner'],
  INTERN_VET: ['diagnosis', 'rxscan', 'cases', 'cosign', 'dosecalc', 'formulary', 'quiz', 'errata', 'seminars', 'vaccines', 'sheds', 'planner'],
  REGISTERED_VET: ['diagnosis', 'rxscan', 'cosign', 'dosecalc', 'formulary', 'vaccines', 'sheds', 'planner', 'seminars', 'quiz', 'sponsor', 'errata'],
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
  cases: 'toolCases',
  cosign: 'toolCosign',
  dosecalc: 'toolDosecalc',
  sponsor: 'toolSponsor',
})

/**
 * One clinical mint-emerald palette for every card (no per-card accents). Amber is used only for
 * alert pills: vaccines due / overdue, a heat-stress level, a seminar that is live now.
 */
export const TOOL_PALETTE = Object.freeze({
  light: Object.freeze({ surface: '#F2F8F4', border: '#CFE5D7', title: '#14532D', iconFrom: '#1E7E53', iconTo: '#0F766E' }),
  dark: Object.freeze({ surface: '#16251D', border: '#25402F', title: '#E3F2E8', iconFrom: '#1E7E53', iconTo: '#0F766E' }),
  alert: Object.freeze({ text: '#B45309', background: '#FEF3C7' }),
})

/**
 * Icon-badge colour per card: one muted semantic fill per tool (same hex as the Android ToolAccents).
 * Only the rounded-square icon badge takes it; card surface, border, title and pills stay the shared
 * mint palette above. Within one role no two cards share a colour.
 */
export const TOOL_BADGE_COLORS = Object.freeze({
  diagnosis: '#137A5A', // deep clinical emerald
  rxscan: '#3B5B92', // muted slate indigo
  vaccines: '#B44C62', // muted clinical rose
  sheds: '#C2642D', // muted terracotta
  withdrawal: '#2F7D3E', // forest sage
  planner: '#7A5B3E', // warm umber
  contribute: '#1A7585', // deep ocean teal
  seminars: '#634B8A', // muted clinical plum
  quiz: '#A0527A', // muted mulberry
  formulary: '#2D6F8F', // steel teal-blue
  errata: '#9A7428', // muted ochre
  cases: '#5A6B2F', // olive
  cosign: '#8A4F3A', // cedar
  dosecalc: '#2F7D3E', // forest sage (same calculator as withdrawal)
  sponsor: '#4A5A66', // slate grey
  consult: '#1E6F8E', // clinical blue
  queue: '#34507A', // slate navy
})

export function getToolBadgeColor(id) {
  return TOOL_BADGE_COLORS[id] || TOOL_PALETTE.light.iconFrom
}

/**
 * Fixed status pill per card: 'ai' (shown as "AI") or 'amr' (toolPillAmrSafe), in the emerald/teal tint.
 * Dynamic alert pills (amber) instead: Vaccines (due count), Sheds (heat level), Seminars ("Live" only
 * while a seminar is live).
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
  formulary: { tool: 'formulary' },
  errata: { profileAction: 'contributions' },
  seminars: { view: 'seminars' },
  cases: { view: 'telemedicine', section: 'pmx-intern-cases' },
  cosign: { view: 'telemedicine', section: ['pmx-cosign-queue', 'prescription-builder-heading'] },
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
 * 'history' is "History" / "ইতিহাস": the Activity & History hub (formerly Clinical Log).
 */
export const FOOTER_TABS = Object.freeze({
  FARMER: Object.freeze([
    { view: 'home', icon: 'home', labelKey: 'bottomHome' },
    { view: 'map', icon: 'map', labelKey: 'bottomMap' },
    { view: 'history', icon: 'history', labelKey: 'historyNav' },
    { view: 'telemedicine', icon: 'stethoscope', labelKey: 'consultVetNav' },
  ]),
  VET_STUDENT: Object.freeze([
    { view: 'home', icon: 'home', labelKey: 'bottomHome' },
    { view: 'map', icon: 'map', labelKey: 'bottomMap' },
    { view: 'data', icon: 'brain', labelKey: 'bottomContribute' },
    { view: 'history', icon: 'history', labelKey: 'historyNav' },
  ]),
  INTERN_VET: Object.freeze([
    { view: 'home', icon: 'home', labelKey: 'bottomHome' },
    { view: 'map', icon: 'map', labelKey: 'bottomMap' },
    { view: 'data', icon: 'brain', labelKey: 'bottomContribute' },
    { view: 'history', icon: 'history', labelKey: 'historyNav' },
  ]),
  REGISTERED_VET: Object.freeze([
    { view: 'home', icon: 'home', labelKey: 'bottomHome' },
    { view: 'telemedicine', icon: 'stethoscope', labelKey: 'patientQueueNav' },
    { view: 'map', icon: 'map', labelKey: 'bottomMap' },
    { view: 'data', icon: 'brain', labelKey: 'bottomContribute' },
  ]),
})

/** Roles that see Vet Circle in the header. Farmers and guests do not (Free Seminars is a Home card). */
const VET_CIRCLE_ROLES = new Set(['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET'])

export function showsHeaderVetCircle(role) {
  return VET_CIRCLE_ROLES.has(String(role || '').toUpperCase())
}

/**
 * Header right-side actions, left → right. The points pill shows on Home only (onHome). Rebuilt with
 * the role, so Vet Circle appears as soon as the role is switched to a vet role.
 */
export function getHeaderActions(role, { onHome = true } = {}) {
  return [
    ...(onHome ? ['points'] : []),
    ...(showsHeaderVetCircle(role) ? ['vet-circle'] : []),
    'handbook',
    'theme',
    'notifications',
    'menu',
  ]
}

/** Header buttons that open a view (points pill, theme, bell and menu are not views). */
export function getHeaderViews(role) {
  return getHeaderActions(role).filter((action) => action === 'vet-circle' || action === 'handbook')
}

/** Index of the footer tab for a view (-1 when the view is not a tab, e.g. Handbook or a Home card). */
export function getActiveFooterIndex(role, activeView) {
  const view = activeView === 'hospitals' ? 'telemedicine' : activeView
  return getFooterTabs(role).findIndex((tab) => tab.view === view)
}

/** Footer tabs for a role (unknown roles and guests get the farmer tabs). */
export function getFooterTabs(role) {
  return FOOTER_TABS[String(role || '').toUpperCase()] || FOOTER_TABS.FARMER
}

/** Views reachable from the menu / profile drawer on every role (About, Privacy). */
const MENU_VIEWS = ['team', 'privacy']

/**
 * A role whose 4 footer tabs leave out History (the Registered Vet) reaches the Activity & History
 * hub from the menu instead, so saved batches and payments are never out of reach.
 */
export function showsMenuHistory(role) {
  return !getFooterTabs(role).some((tab) => tab.view === 'history')
}

/**
 * Views this role can be on: its footer tabs, header views, the views its Home cards open, and menu
 * pages. Switching role resets the active view to Home when the current view is not in this set.
 */
export function getRoleViews(role) {
  const views = new Set([...getFooterTabs(role).map((tab) => tab.view), ...getHeaderViews(role), ...MENU_VIEWS])
  if (showsMenuHistory(role)) views.add('history')
  for (const id of getHomeToolOrder(role)) {
    const view = HOME_TOOL_TARGETS[id]?.view
    if (view) views.add(view)
  }
  if (views.has('telemedicine')) views.add('hospitals')
  return views
}
