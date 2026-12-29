/**
 * After a consultation: three days of care (one tap a day, the vet's list of patients), then the rating and
 * one question on day 7. After a disease check: "how are the birds" on day 3 and day 7. And the public totals.
 * (202701090001_ratings_followups_history.sql, docs/RATINGS_AND_FOLLOWUPS.md).
 * Android twin: lib/features/care/care_followup.dart.
 */
import { readActivity, recordActivity } from './activityStore.js'
import { dhakaDateStr } from './consultBooking.js'
import { isServerNotReadyError } from './vetDirectory.js'

export const CARE_PROMPTS_KEY = 'poultrymedix_care_prompts_v1'
export const CARE_SWITCH_KEY = 'poultrymedix_care_followup_v1'
export const CARE_EVENT = 'poultrymedix:care-followup'

const DAY = 86_400_000
export const RATE_ASK_DAYS = 7
export const RATE_CHANGE_DAYS = 7
export const RATE_NEW_DAYS = 30
export const CARE_DAYS = [1, 2, 3]
export const FOLLOWUP_DAYS = [3, 7]
const ANSWER_DAYS = [...CARE_DAYS, 7]
const ASK_UNTIL = { 3: 7, 7: 21 }

export const STATES = ['recovered', 'better', 'same', 'worse']
/** The three buttons; 'recovered' only comes from older answers and counts as good. */
export const ASK_STATES = ['better', 'same', 'worse']
export const STATE_LABEL = { recovered: 'cvGood', better: 'cvGood', same: 'cvSame', worse: 'cvBad' }
export const DEATHS = ['none', 'few', 'many']
export const CHECKED = ['same', 'other', 'no']
/** Eating and drinking. */
export const FEED = ['normal', 'less', 'none']
export const MAX_DEAD = 999999
export const RATING_TICKS = ['listened', 'clear', 'again']

const ms = (v) => (typeof v === 'number' ? v : Date.parse(v))
const oneOf = (list, v) => (list.includes(v) ? v : null)
const bool = (v) => (typeof v === 'boolean' ? v : null)

export const needsHelp = (a) => Boolean(a && (['same', 'worse'].includes(a.state) || a.deaths === 'many'))

// ---------------------------------------------------------------- rows

function normalizeRating(r) {
  const stars = Number(r?.stars)
  if (!(stars >= 1 && stars <= 5)) return null
  return { stars, onTime: oneOf(['yes', 'late', 'no'], r.on_time), listened: bool(r.listened), clear: bool(r.clear), again: bool(r.again), note: String(r.note || ''), at: String(r.at || ''), hidden: r.hidden === true }
}

/** How many died, typed in Bangla or English digits: 1 to MAX_DEAD, or null. */
export function deadCount(text) {
  const n = Number(String(text ?? '').trim().replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)))
  return Number.isInteger(n) && n >= 1 && n <= MAX_DEAD ? n : null
}

const normalizeAnswers = (answers) => Object.fromEntries(ANSWER_DAYS.filter((d) => STATES.includes(answers?.[d]?.state)).map((d) => [d, { state: answers[d].state, deaths: oneOf(DEATHS, answers[d].deaths), dead: deadCount(answers[d].dead), feed: oneOf(FEED, answers[d].feed) }]))

export function normalizeCareRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r?.ref && Number.isFinite(ms(r.ended_at))).map((r) => ({
    ref: String(r.ref),
    vetId: String(r.vet_id || ''),
    name: String(r.name || ''),
    nameBn: String(r.name_bn || r.name || ''),
    endedAt: String(r.ended_at),
    rating: normalizeRating(r.rating),
    answers: normalizeAnswers(r.answers),
  }))
}

/** my_care_patients: the order is the server's (who waits for help first, then the worst). */
export function normalizeCarePatients(rows) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r?.ref).map((r) => {
    const answers = normalizeAnswers(r.answers)
    const last = answers[Math.max(...Object.keys(answers).map(Number))] || null
    return {
      ref: String(r.ref),
      name: String(r.name || ''),
      species: String(r.species || ''),
      birds: Number(r.birds) || 0,
      day: Math.max(0, Number(r.day) || 0),
      answers,
      last,
      waiting: Boolean(r.help_at && !r.replied_at && needsHelp(last)),
      unread: Number(r.unread) || 0,
    }
  })
}

const percent = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))

/** Totals per vet id. Stars and percentages are null while fewer than five people answered. */
export function normalizeVetRatings(rows) {
  const byId = {}
  for (const r of Array.isArray(rows) ? rows : []) {
    if (r?.id && Number(r.count) > 0) byId[r.id] = { count: Number(r.count), stars: percent(r.stars), onTime: percent(r.on_time), listened: percent(r.listened), clear: percent(r.clear), again: percent(r.again) }
  }
  return byId
}

/** list_vet_ratings: also for visitors. {} when it cannot be read. */
export async function fetchVetRatings({ client = null, isDevGuest = false, local = null } = {}) {
  try {
    if (isDevGuest) return normalizeVetRatings(local?.listVetRatings())
    const { data, error } = await client.rpc('list_vet_ratings')
    return error ? {} : normalizeVetRatings(data)
  } catch {
    return {}
  }
}

/** care_results: totals for everybody, also for visitors. { ok, data }; data null = not live yet. */
export async function fetchCareResults(client) {
  try {
    const { data, error } = await client.rpc('care_results')
    if (error) return { ok: false, notReady: isServerNotReadyError(error) || String(error.status || '') === '404' }
    const n = (key) => Number(data?.[key]) || 0
    return {
      ok: true,
      data: {
        from: n('from') || 10,
        consults: n('consults'),
        freeCalls: n('free_calls'),
        stars: percent(data?.stars),
        ratings: n('ratings'),
        shares: [
          { key: 'rsGood', value: percent(data?.good), count: n('answered') },
          { key: 'rsReplied', value: percent(data?.replied_12h), count: n('help') },
          { key: 'rsChecks', value: percent(data?.checks_good), count: n('checks_answered') },
          { key: 'rsSame', value: percent(data?.same_disease), count: n('examined') },
        ],
      },
    }
  } catch {
    return { ok: false, notReady: false }
  }
}

// ---------------------------------------------------------------- what to ask

export function canRate(row, now = Date.now()) {
  if (!row) return false
  if (!row.rating) return ms(now) <= ms(row.endedAt) + RATE_NEW_DAYS * DAY
  return !row.rating.hidden && ms(now) <= ms(row.rating.at) + RATE_CHANGE_DAYS * DAY
}

/** Whole days in Bangladesh since the consultation: 0 on the same day, 1 on the next morning. */
export const careDay = (endedAt, now = Date.now()) => Math.max(0, Math.round((Date.parse(dhakaDateStr(ms(now))) - Date.parse(dhakaDateStr(ms(endedAt)))) / DAY))

/** The three days of care, newest first: { consult, day 0..3, answer of today or null }. At most three. */
export function careCards(consults = [], now = Date.now()) {
  return [...consults].sort((a, b) => ms(b.endedAt) - ms(a.endedAt)).map((consult) => {
    const day = careDay(consult.endedAt, now)
    return { consult, day, answer: consult.answers?.[day] || null }
  }).filter((c) => c.day <= 3).slice(0, 3)
}

/** After the days of care: day 3 when nobody answered it (until day 6), then day 7 (until day 20); or 0. */
export function lateConsultDay(endedAt, answers = {}, now = Date.now()) {
  const day = careDay(endedAt, now)
  if (day < 4 || answers[3]?.state === 'recovered') return 0
  return FOLLOWUP_DAYS.find((d) => day >= d && day < ASK_UNTIL[d] && !answers[d]) || 0
}

/** Disease checks: the day whose question is open now, or 0. */
export function openFollowupDay(fromMs, answers = {}, now = Date.now()) {
  const age = (ms(now) - ms(fromMs)) / DAY
  if (answers[3]?.state === 'recovered') return 0
  return FOLLOWUP_DAYS.find((d) => age >= d && age < ASK_UNTIL[d] && !answers[d]) || 0
}

/** Disease checks of this device; a check that was repeated within a day counts once, as the newest. */
export function checksToAsk(activity) {
  const checks = (Array.isArray(activity) ? activity : []).filter((i) => i.kind === 'diagnosis' && Number.isFinite(ms(i.at))).sort((a, b) => ms(b.at) - ms(a.at))
  return checks.filter((c, i) => i === 0 || ms(checks[i - 1].at) - ms(c.at) > DAY)
}

/** Everything that could be asked now, the first one is shown. */
export function carePrompts({ consults = [], activity = [], put = {}, on = true, now = Date.now() } = {}) {
  const waits = (key) => put[key]?.done || (put[key]?.until && ms(put[key].until) > ms(now))
  const newest = [...consults].sort((a, b) => ms(b.endedAt) - ms(a.endedAt))
  const out = []
  for (const c of newest) if (!c.rating && careDay(c.endedAt, now) >= 4 && careDay(c.endedAt, now) < 4 + RATE_ASK_DAYS) out.push({ key: `rate:${c.ref}`, type: 'rate', consult: c })
  if (on) {
    for (const c of newest) {
      const day = lateConsultDay(c.endedAt, c.answers, now)
      if (day) out.push({ key: `consult:${c.ref}:${day}`, type: 'followup', source: 'consult', ref: c.ref, day, consult: c })
    }
    for (const check of checksToAsk(activity)) {
      const day = openFollowupDay(check.at, check.data?.followups, now)
      if (day) out.push({ key: `diagnosis:${check.id}:${day}`, type: 'followup', source: 'diagnosis', ref: check.id, day, check })
    }
  }
  return out.filter((p) => !waits(p.key))
}

/** Today's question of the three days, when it is not answered yet; for the notification and the list. */
export function careReminder({ consults = [], on = true, now = Date.now() } = {}) {
  const card = on ? careCards(consults, now).find((c) => c.day >= 1 && !c.answer) : null
  return card ? { key: `consult:${card.consult.ref}:${card.day}`, type: 'care', consult: card.consult, day: card.day } : null
}

/** Title and one line of a question, for the Home card, the notification and the Notifications list. */
export function carePromptText(p, { t, isBn = false, digits = String, nowMs = Date.now() }) {
  const vet = (isBn ? p.consult?.nameBn : p.consult?.name) || p.consult?.name || ''
  if (p.type === 'care') return { title: t('cvAsk'), body: `${t('cvTitle')} · ${vet}` }
  if (p.type === 'rate') return { title: t('crTitle', { name: vet }), body: t('crIntro') }
  if (p.source === 'consult') return { title: t('cfTitle'), body: t('cfConsult', { days: digits(daysSince(p.consult.endedAt, nowMs)), name: vet }) }
  const disease = p.check.data?.slug ? (isBn && p.check.data.titleBn) || p.check.title : ''
  return { title: t('cfTitle'), body: t(disease ? 'cfDiagnosis' : 'cfDiagnosisPlain', { days: digits(daysSince(p.check.at, nowMs)), disease }) }
}

/** Whole days since the consultation or the check, for the text of the card. */
export const daysSince = (from, now = Date.now()) => Math.max(0, Math.floor((ms(now) - ms(from)) / DAY))

// ---------------------------------------------------------------- kept on this device

const storage = () => (typeof window === 'undefined' ? null : window.localStorage)
export const careChanged = () => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CARE_EVENT)) }

export function readPutAside(s = storage()) {
  try {
    const parsed = JSON.parse(s?.getItem(CARE_PROMPTS_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** Later (one day), or never again for this question. The newest 200 are kept. */
export function putAside(key, { never = false, now = Date.now(), s = storage() } = {}) {
  const all = readPutAside(s)
  delete all[key]
  all[key] = never ? { done: true } : { until: new Date(ms(now) + DAY).toISOString() }
  try {
    s?.setItem(CARE_PROMPTS_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200))))
  } catch {
    // storage full: asked again next time
  }
  careChanged()
}

/** "Do not ask about this" ends both days of that record. */
export function neverAsk(prompt, options = {}) {
  if (prompt.type === 'rate') return putAside(prompt.key, { ...options, never: true })
  for (const d of FOLLOWUP_DAYS) putAside(`${prompt.source}:${prompt.ref}:${d}`, { ...options, never: true })
}

export function followupsOn(s = storage()) {
  try {
    return s?.getItem(CARE_SWITCH_KEY) !== 'off'
  } catch {
    return true
  }
}

export function setFollowupsOn(on, s = storage()) {
  try {
    if (on) s?.removeItem(CARE_SWITCH_KEY)
    else s?.setItem(CARE_SWITCH_KEY, 'off')
  } catch {
    // optional
  }
  careChanged()
}

// ---------------------------------------------------------------- the server, or the Dev Guest's own store

const CODES = ['not_signed_in', 'not_found', 'not_yet', 'too_late', 'invalid', 'too_many']

export function createCareApi({ client = null, isDevGuest = false, local = null } = {}) {
  async function run(name, params, localFn) {
    try {
      if (isDevGuest) return { ok: true, data: localFn() }
      if (typeof client?.rpc !== 'function') return { ok: false, code: 'not_ready' }
      const { data, error } = await client.rpc(name, params)
      if (error) return { ok: false, code: isServerNotReadyError(error) || String(error.status || '') === '404' ? 'not_ready' : 'network' }
      return { ok: true, data }
    } catch {
      return { ok: false, code: 'network' }
    }
  }
  async function save(name, params, localFn) {
    const res = await run(name, params, localFn)
    if (!res.ok) return { ok: false, code: res.code }
    return { ok: res.data?.ok === true, code: CODES.includes(res.data?.code) ? res.data.code : res.data?.ok === true ? '' : 'network', help: res.data?.help === true }
  }
  return {
    async mine() {
      const res = await run('my_care_followups', {}, () => local.myCareFollowups())
      return { ok: res.ok && Array.isArray(res.data), rows: normalizeCareRows(res.data) }
    },
    rate(ref, { stars, onTime = null, listened = null, clear = null, again = null, note = '' }) {
      const p = { stars, on_time: onTime, listened, clear, again, note: String(note).trim().slice(0, 300) }
      return save('rate_consult', { p_ref: ref, p }, () => local.rateConsult(ref, p))
    },
    answer({ source, ref, day, state, deaths = null, dead = null, feed = null, checked = null, disease = null }) {
      const p = { source, ref, day, state, deaths, dead: ['few', 'many'].includes(deaths) ? dead : null, feed, checked, disease }
      return save('save_care_followup', { p }, () => local.saveCareFollowup(p))
    },
    async forgetCheck(id) {
      return run('forget_my_check', { p_id: id }, () => true)
    },
  }
}

/** The answer to a disease check stays in the record itself; `sent` false = still to be sent. */
export function keepCheckAnswer(id, day, answer) {
  const item = readActivity().find((i) => i.id === id)
  if (!item) return null
  const saved = recordActivity({ ...item, data: { ...item.data, followups: { ...item.data?.followups, [day]: answer } } })
  careChanged()
  return saved
}

/** Answers that did not reach the server (no internet) are sent again. */
export async function sendWaitingAnswers(api) {
  for (const item of readActivity()) {
    if (item.kind !== 'diagnosis') continue
    for (const d of FOLLOWUP_DAYS) {
      const a = item.data?.followups?.[d]
      if (!a || a.sent !== false) continue
      const res = await api.answer({ source: 'diagnosis', ref: item.id, day: d, disease: item.data?.slug || null, state: a.state, deaths: a.deaths, checked: a.checked })
      if (!res.ok && ['network', 'not_ready'].includes(res.code)) return
      keepCheckAnswer(item.id, d, { ...a, sent: true })
    }
  }
}

/** "3:worse:many" → { day, state, deaths }; the line the vet gets in the messages. */
export function parseFollowupLine(body) {
  const [day, state, deaths] = String(body || '').split(':')
  return ANSWER_DAYS.map(String).includes(day) && STATES.includes(state) ? { day: Number(day), state, deaths: oneOf(DEATHS, deaths) } : null
}

export function followupLineText(body, t, digits = String) {
  const a = parseFollowupLine(body)
  if (!a) return ''
  const values = { day: digits(a.day), state: t(STATE_LABEL[a.state]), deaths: a.deaths ? t(`cfDeaths_${a.deaths}`) : '' }
  return t(a.deaths ? 'cmFollowup' : 'cmFollowupShort', values)
}
