/**
 * Guide for a mixed farm: several flocks (kind of bird, number, age) on one farm. Which of them must be
 * kept apart, in what order to visit them, the vaccines, feed and cost of each, and the sizes for the
 * farm map (lib/farmMap.js). Pure data; mirrored by Flutter lib/features/farm/planner/mixed_farm.dart.
 *
 * Sources:
 *  - One species and one production type per farm: WOAH Terrestrial Code, chapter 6.5, article 6.5.4.
 *  - Keep species and ages apart, do not mix ducks with chickens, new birds alone for two weeks: FAO,
 *    HPAI prevention and biosecurity (A0632E, chapter 5).
 *  - Youngest first, oldest last, sick birds last or by another person; 3–4 weeks alone for new birds:
 *    New Mexico State University Extension, Biosecurity: protecting your birds from disease.
 *  - Wild waterfowl often carry avian influenza without signs; aflatoxin harms ducklings more than
 *    chickens and quail; no nicarbazin for layers; protein and niacin needs (NRC 1994); 110 g of feed a
 *    day for a laying hen; ulcerative enteritis: MSD Veterinary Manual.
 *  - Feed of a Khaki Campbell duck (12.5 kg to 20 weeks, then 120 g a day) and of a pullet (8.5 kg to
 *    laying): Tamil Nadu Agricultural University.
 *  - No source was found for visiting ducks last (`DUCKS_LAST` is our own caution), for an official
 *    quail vaccine schedule, or for feed figures of Sonali and Desi birds.
 */
import { DAM_COST_DEFAULTS, FARM_TYPES, calculateFcrAndBreakEven, calculateShedDesign } from './farmBlueprintData.js'
import { SAME_AGE_DAYS, mapSizes } from './farmMap.js'
import { normalizeSystem, outdoorPlan } from './rearingSystem.js'

export const MIXED_MAX = 5
export const DUCKS_LAST = true
export const PRICE_KEYS = Object.freeze(['docPriceBdt', 'feedBagPriceBdt', 'miscPerBirdBdt'])
export const START_FLOCKS = Object.freeze([
  Object.freeze({ id: 'g1', type: 'Sonali', flock: 500, age: 1, system: 'closed', prices: Object.freeze({}) }),
  Object.freeze({ id: 'g2', type: 'Duck', flock: 200, age: 30, system: 'semi', prices: Object.freeze({}) }),
])

/** Feed of a grown bird, grams a day, and kilograms up to the first egg; only figures with a source. */
export const FEED_FACTS = Object.freeze({
  Layer: Object.freeze({ dailyG: 110, layKg: 8.5 }),
  Duck: Object.freeze({ dailyG: 120, layKg: 12.5 }),
})
/** Kinds with their own sentence about protein (fpMixFeed_<id>). */
export const PROTEIN_KNOWN = Object.freeze(['Broiler', 'Layer', 'Duck', 'Quail'])

const TYPES = FARM_TYPES.map((f) => f.id)
const whole = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d)

/** Saved flocks → safe ones, or null when there is nothing to use. */
export function readFlocks(raw) {
  if (!Array.isArray(raw)) return null
  const out = []
  for (const g of raw) {
    if (!g || !TYPES.includes(g.type) || typeof g.id !== 'string' || !/^g\d+$/.test(g.id) || out.some((p) => p.id === g.id) || out.length >= MIXED_MAX) continue
    const prices = {}
    for (const k of PRICE_KEYS) if (Number.isFinite(g.prices?.[k]) && g.prices[k] >= 0) prices[k] = Math.min(20000, g.prices[k])
    out.push({ id: g.id, type: g.type, flock: whole(g.flock, 10, 100000, 500), age: whole(g.age, 1, 700, 1), system: normalizeSystem(g.system, g.type), prices })
  }
  return out.length ? out : null
}

/** One more flock: the first kind that is not there yet. */
export function addFlock(flocks) {
  if (flocks.length >= MIXED_MAX) return flocks
  let n = 1
  while (flocks.some((g) => g.id === `g${n}`)) n += 1
  const type = TYPES.find((id) => !flocks.some((g) => g.type === id)) ?? TYPES[0]
  return [...flocks, { id: `g${n}`, type, flock: 500, age: 1, system: 'closed', prices: {} }]
}

/** How two flocks go together: { level: 'avoid' | 'apart' | 'same', why }. */
export function pairAdvice(a, b) {
  if (a.type === b.type) return Math.abs(a.age - b.age) <= SAME_AGE_DAYS ? { level: 'same', why: 'same' } : { level: 'apart', why: 'ages' }
  const has = (type) => a.type === type || b.type === type
  if (has('Duck')) return { level: 'avoid', why: 'duck' }
  if (has('Broiler') && has('Layer')) return { level: 'avoid', why: 'broilerLayer' }
  return { level: 'apart', why: has('Quail') ? 'quail' : 'chickens' }
}

const LEVELS = ['avoid', 'apart', 'same']

/** Every pair of flocks, the most serious first: [{ a, b, level, why }] with the ids of the flocks. */
export function flockPairs(flocks) {
  const out = []
  flocks.forEach((a, i) => flocks.slice(i + 1).forEach((b) => out.push({ a: a.id, b: b.id, ...pairAdvice(a, b) })))
  return LEVELS.flatMap((level) => out.filter((p) => p.level === level))
}

/** The flocks in the order to visit them: youngest first, ducks after the other birds. */
export function visitOrder(flocks) {
  const byAge = flocks.map((g, i) => [g, i]).sort((a, b) => a[0].age - b[0].age || a[1] - b[1]).map((p) => p[0])
  return [...byAge.filter((g) => g.type !== 'Duck'), ...byAge.filter((g) => g.type === 'Duck')]
}

/** Vaccines of a flock with their state at its age: past | repeat (due again and again) | now | next | later. */
export function flockVaccines(flock, schedules) {
  let next = false
  return (schedules[flock.type] ?? []).map((v) => {
    let state = 'later'
    if (v.maxDay < flock.age) state = v.repeatDays > 0 ? 'repeat' : 'past'
    else if (v.minDay <= flock.age) state = 'now'
    else if (!next) {
      state = 'next'
      next = true
    }
    return { ...v, state }
  })
}

/** Feed rules that matter for these flocks. */
export function feedRules(flocks) {
  const has = (type) => flocks.some((g) => g.type === type)
  return ['bins', ...(has('Duck') ? ['mould', 'niacin'] : []), ...(has('Layer') ? ['layer'] : [])]
}

/** Shed, yard, feed and cost of one flock for one batch. priced = the farmer or the app has its prices; a chick may cost nothing when the farmer hatches it, but only the farmer can say so. */
export function flockPlan(flock) {
  const system = normalizeSystem(flock.system, flock.type)
  const design = calculateShedDesign({ flockSize: flock.flock, farmType: flock.type, system })
  const outdoor = outdoorPlan({ system, farmType: flock.type, flock: flock.flock, lengthFt: design.lengthFt, widthFt: design.widthFt })
  const preset = DAM_COST_DEFAULTS[flock.type]
  const prices = { docPriceBdt: preset.docPriceBdt, feedBagPriceBdt: preset.feedBagPriceBdt, miscPerBirdBdt: preset.miscPerBirdBdt, ...flock.prices }
  const cost = calculateFcrAndBreakEven({ ...preset, ...prices, flockSize: flock.flock })
  return { flock, system, design, outdoor, prices, cost, days: preset.cycleDays, priced: (prices.docPriceBdt > 0 || flock.prices?.docPriceBdt === 0) && prices.feedBagPriceBdt > 0 }
}

/** Sum of the batches; flocks without prices count for feed but not for money. */
export function farmTotals(plans) {
  const priced = plans.filter((p) => p.priced)
  return {
    birds: plans.reduce((n, p) => n + p.flock.flock, 0),
    bags: plans.reduce((n, p) => n + p.cost.feedBagsRounded, 0),
    cost: priced.reduce((n, p) => n + p.cost.totalProductionCost, 0),
    unpriced: plans.filter((p) => !p.priced).map((p) => p.flock.id),
  }
}

/** Sizes for the farm map: one shed design per flock and one pond for all ducks that need one. */
export function mixedSizes(plans) {
  const groups = {}
  for (const p of plans) {
    groups[p.flock.id] = { ...mapSizes({ lengthFt: p.design.lengthFt, widthFt: p.design.widthFt, ec: p.design.activeType === 'ec', plan: p.outdoor }), bird: p.flock.type, age: p.flock.age }
  }
  const all = Object.values(groups)
  const longest = all.reduce((a, b) => (b.lengthFt > a.lengthFt ? b : a))
  return {
    lengthFt: longest.lengthFt,
    widthFt: longest.widthFt,
    yardFt: 0,
    pondDecimal: Math.round(all.reduce((n, g) => n + g.pondDecimal, 0) * 10) / 10,
    ec: false,
    groups,
  }
}

/**
 * The guide as a list of printable blocks, the same on the web and the phone:
 * title | warn | h | p | li | small | table { head, rows } | map. `x` = { t, num, bn, bird(type),
 * name(flockId), date, schedules, issues: [text], land: text }.
 */
export function mixedReport(flocks, x) {
  const { t, num, name, bird, bn } = x
  const plans = flocks.map(flockPlan)
  const totals = farmTotals(plans)
  const money = (v) => `৳${num(Math.round(v))}`
  const out = [
    { k: 'title', text: t('fpMixTitle'), sub: x.date },
    { k: 'warn', text: t('fpMixOneFarm') },
    { k: 'h', text: t('fpMixFlocks') },
    {
      k: 'table',
      head: [t('fpMixBird'), t('fpMixCount'), t('fpMixAge'), t('fpSystemTitle'), t('fpFarmItem_shed')],
      rows: plans.map((p) => [name(p.flock.id), num(p.flock.flock), num(p.flock.age), t(`fpSystem_${p.system}`), `${num(p.design.lengthFt)} × ${num(p.design.widthFt)} ${t('fpFt')}`]),
    },
  ]
  const pairs = flockPairs(flocks)
  if (pairs.length) {
    out.push({ k: 'h', text: t('fpMixPairs') })
    const said = new Set()
    for (const p of pairs) {
      const why = said.has(p.why) ? '' : ` ${t(`fpMixPair_${p.why}`)}`
      said.add(p.why)
      out.push({ k: 'li', text: `${name(p.a)} + ${name(p.b)}: ${t(`fpMixLevel_${p.level}`)}${bn ? '।' : '.'}${why}` })
    }
  }
  out.push({ k: 'h', text: t('fpMixOrder') })
  visitOrder(flocks).forEach((g, i) => out.push({ k: 'li', n: i + 1, text: `${name(g.id)} (${t('fpMixDays', { n: num(g.age) })})` }))
  for (const id of ['new', 'sick', 'boots', 'tools', 'wild', ...(flocks.some((g) => g.type === 'Duck') ? ['pond'] : [])]) out.push({ k: 'li', text: t(`fpMixRule_${id}`) })
  out.push({ k: 'small', text: t('fpMixOrderWhy') })
  out.push({ k: 'h', text: t('fpMixTab_vaccine') })
  for (const g of flocks) {
    const list = flockVaccines(g, x.schedules)
    out.push({ k: 'p', text: `${name(g.id)} (${t('fpMixDays', { n: num(g.age) })})`, bold: true })
    if (!list.length) out.push({ k: 'p', text: t('fpMixVacNone') })
    else {
      out.push({
        k: 'table',
        head: [t('fpMixVacDay'), t('fpMixVacName'), t('fpMixVacRoute'), ''],
        rows: list.map((v) => [dayRange(v, num), bn ? v.nameBn : v.name, bn ? v.routeBn : v.route, v.state === 'later' ? '' : t(`fpMixVac_${v.state}`)]),
      })
    }
  }
  out.push({ k: 'small', text: `${t('fpMixVacMix')} ${t('fpMixVacSource')}` })
  out.push({ k: 'h', text: t('fpMixTab_cost') })
  out.push({
    k: 'table',
    head: [t('fpMixBird'), t('fpMixBatch'), t('fpMixBags'), t('fpBudgetChicks'), t('fpBudgetFeed'), t('fpBudgetMisc'), t('fpMixSum')],
    rows: [
      ...plans.map((p) => [name(p.flock.id), daysText(p.days, num), num(p.cost.feedBagsRounded), ...(p.priced ? [money(p.cost.totalChickCost), money(p.cost.totalFeedCost), money(p.cost.totalMiscCost), money(p.cost.totalProductionCost)] : ['–', '–', '–', t('fpMixNoPrice')])]),
      [t('fpMixAll'), '', num(totals.bags), '', '', '', totals.cost > 0 ? money(totals.cost) : '–'],
    ],
  })
  if (totals.unpriced.length) out.push({ k: 'small', text: t('fpMixPart', { names: totals.unpriced.map(name).join(', ') }) })
  out.push({ k: 'small', text: t('fpMixCostNote') })
  for (const type of [...new Set(flocks.map((g) => g.type))]) out.push({ k: 'li', text: `${bird(type)}: ${feedText(type, t, num)}` })
  for (const id of feedRules(flocks)) out.push({ k: 'li', text: t(`fpMixFeedRule_${id}`) })
  out.push({ k: 'h', text: t('fpMixTab_map') }, { k: 'p', text: x.land, bold: true }, { k: 'map' })
  for (const text of x.issues) out.push({ k: 'li', text })
  out.push({ k: 'small', text: `${t('fpMixSources')} ${t('fpProvisional')}${bn ? '।' : '.'}` })
  return out
}

/** "4–5" of a vaccine's days. */
export const dayRange = (v, num) => (v.minDay === v.maxDay ? num(v.minDay) : `${num(v.minDay)}–${num(v.maxDay)}`)

/** "126–135 (Grower)" → "126–135"; the note under the costs says that layers are counted until laying. */
export const daysText = (days, num) => num(days.replace(/ *\(.*\)/, ''))

/** What is known about the feed of one kind of bird. */
export function feedText(type, t, num) {
  const f = FEED_FACTS[type]
  return [
    PROTEIN_KNOWN.includes(type) ? t(`fpMixFeed_${type}`) : t('fpMixFeed_none'),
    ...(f ? [t('fpMixFeedGrown', { g: num(f.dailyG), kg: num(f.layKg) })] : []),
  ].join(' ')
}
