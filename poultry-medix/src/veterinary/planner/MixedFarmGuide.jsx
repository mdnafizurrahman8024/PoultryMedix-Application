import { useCallback, useMemo, useState } from 'react'
import { AlertTriangle, Plus, Printer, Trash2 } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import { FARM_TYPES } from '../../lib/farmBlueprintData.js'
import {
  MIXED_MAX, PRICE_KEYS, START_FLOCKS,
  addFlock, dayRange, daysText, farmTotals, feedRules, feedText, flockPairs, flockPlan, flockVaccines, mixedReport, mixedSizes, readFlocks, visitOrder,
} from '../../lib/mixedFarm.js'
import { farmMapSvg, mixedReportHtml, printHtml } from '../../lib/mixedFarmPrint.js'
import { landDecimal, mapIssues, newFarmMap, readFarmMap, syncFlocks } from '../../lib/farmMap.js'
import { PLANNER_FIELDS } from '../../lib/plannerNumber.js'
import { normalizeSystem } from '../../lib/rearingSystem.js'
import { SPECIES_VACCINE_SCHEDULES } from '../../lib/vaccineManager.js'
import FarmMapPlanner from './FarmMapPlanner.jsx'
import PlannerNumberField from './PlannerNumberField.jsx'
import { SystemPicker } from './RearingPanel.jsx'
import './planner.css'

const STORE_KEY = 'pmx.farmPlanner.mixed'
const AGE_FIELD = Object.freeze({ min: 1, max: 700, decimals: 0, step: 1 })
const TABS = ['rules', 'vaccine', 'cost', 'map']
const PRICE_LABELS = { docPriceBdt: 'fpBudgetChicks', feedBagPriceBdt: 'fpMixBagPrice', miscPerBirdBdt: 'fpMixMiscPrice' }

function readSaved() {
  try {
    return readFlocks(JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null'))
  } catch {
    return null
  }
}

/** Guide for a farm with several kinds or ages of birds: what to keep apart, whom to visit first, vaccines, feed, cost, map. */
export default function MixedFarmGuide() {
  const { t, language } = useLanguage()
  const bn = language === 'bn'
  const [flocks, setFlocks] = useState(() => readSaved() ?? START_FLOCKS.map((g) => ({ ...g })))
  const [open, setOpen] = useState(null) // the flock being edited
  const [tab, setTab] = useState('rules')
  const [kept, setKept] = useState(null) // what the map planner shows now
  const [failed, setFailed] = useState(false)

  const num = (v) => localDigits(typeof v === 'number' ? v.toLocaleString('en-US') : v, language)
  const money = (v) => `৳${num(Math.round(v))}`
  const birdOf = useCallback((type) => {
    const f = FARM_TYPES.find((p) => p.id === type)
    return (bn ? f?.labelBn : f?.labelEn) ?? type
  }, [bn])
  /** "Duck", or "Duck 2" when there are more flocks of ducks. */
  const nameOf = useCallback((id) => {
    const g = flocks.find((p) => p.id === id)
    if (!g) return ''
    const same = flocks.filter((p) => p.type === g.type)
    return same.length > 1 ? `${birdOf(g.type)} ${localDigits(same.indexOf(g) + 1, language)}` : birdOf(g.type)
  }, [flocks, birdOf, language])

  function change(next) {
    setFlocks(next)
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(next))
    } catch {
      // Private browsing / storage full: the flocks simply are not remembered.
    }
  }
  const edit = (id, patch) => change(flocks.map((g) => (g.id === id ? { ...g, ...patch } : g)))

  const plans = useMemo(() => flocks.map(flockPlan), [flocks])
  const totals = farmTotals(plans)
  const pairs = flockPairs(flocks)
  const sizes = useMemo(() => mixedSizes(plans), [plans])
  const shedName = useCallback((id) => t('fpMixShed', { bird: nameOf(id) }), [t, nameOf])
  const mixed = useMemo(() => ({ sizes, shedName }), [sizes, shedName])
  const days = (g) => t('fpMixDays', { n: num(g.age) })

  /** The map as it is on the map tab, or as it would be there when that tab was never opened. */
  function currentMap() {
    if (kept && kept.sizes === sizes && kept.language === language) return kept
    let own = null
    try {
      own = readFarmMap(JSON.parse(window.localStorage.getItem('pmx.farmPlanner.mixedMap') || 'null'))
    } catch {
      // Nothing usable was saved.
    }
    const map = own ? syncFlocks(own, sizes) : newFarmMap(sizes)
    const wrong = mapIssues(map.items, map.land, sizes).filter((i) => i.level === 'fix').length
    return { map, issues: wrong ? [t('fpFarmFix', { n: num(wrong) })] : [], names: map.items.map((it) => (it.type === 'shed' ? shedName(it.g) : t(`fpFarmItem_${it.type}`))) }
  }

  async function print() {
    setFailed(false)
    const { map, issues, names } = currentMap()
    const blocks = mixedReport(flocks, {
      t,
      num,
      bn,
      bird: birdOf,
      name: nameOf,
      date: new Date().toLocaleDateString(bn ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
      schedules: SPECIES_VACCINE_SCHEDULES,
      issues,
      land: `${num(map.land.l)} × ${num(map.land.w)} ${t('fpFt')} · ${t('fpLandArea', { n: num(landDecimal(map.land)) })}`,
    })
    const svg = farmMapSvg({ map, sizes, num, north: t('fpCompassN') })
    try {
      await printHtml(mixedReportHtml({ blocks, svg, legend: names, num, language, origin: window.location.origin }))
    } catch {
      setFailed(true)
    }
  }
  const onMap = useCallback((m) => setKept({ ...m, sizes, language }), [sizes, language])

  return (
    <section className="blueprint-card fp-mix dark:bg-gray-800 dark:border-gray-700" aria-labelledby="fp-mix-title">
      <div className="fp-farm-head">
        <h2 id="fp-mix-title">{t('fpMixTitle')}</h2>
        <p>{t('fpMixIntro')}</p>
      </div>
      <p className="fp-mix-warn"><AlertTriangle size={18} aria-hidden="true" /><span>{t('fpMixOneFarm')}</span></p>

      <div className="fp-mix-flocks">
        <h3>{t('fpMixFlocks')}</h3>
        <ul>
          {flocks.map((g) => (
            <li key={g.id} className={open === g.id ? 'is-open' : undefined}>
              <button type="button" className="fp-mix-flock" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)}>
                <strong>{nameOf(g.id)}</strong>
                <span>{t('fpMixBirds', { n: num(g.flock) })} · {days(g)} · {t(`fpSystem_${normalizeSystem(g.system, g.type)}`)}</span>
                <em>{t(open === g.id ? 'fpMixDone' : 'fpMixEdit')}</em>
              </button>
              {open === g.id && (
                <div className="fp-mix-edit">
                  <div className="blueprint-chip-row" role="radiogroup" aria-label={t('fpMixBird')}>
                    {FARM_TYPES.map((f) => (
                      <button key={f.id} type="button" role="radio" aria-checked={g.type === f.id} className={`blueprint-chip${g.type === f.id ? ' is-active' : ''}`} onClick={() => edit(g.id, { type: f.id, system: normalizeSystem(g.system, f.id), prices: {} })}>{birdOf(f.id)}</button>
                    ))}
                  </div>
                  <div className="blueprint-controls-grid">
                    <PlannerNumberField id={`fp-mix-n-${g.id}`} label={t('fpMixCount')} value={g.flock} onChange={(v) => edit(g.id, { flock: v })} spec={PLANNER_FIELDS.flockSize} unit={t('fpMixUnit')} />
                    <PlannerNumberField id={`fp-mix-age-${g.id}`} label={t('fpMixAge')} value={g.age} onChange={(v) => edit(g.id, { age: v })} spec={AGE_FIELD} unit={t('fpMixDayUnit')} />
                  </div>
                  <SystemPicker system={normalizeSystem(g.system, g.type)} farmType={g.type} onChange={(system) => edit(g.id, { system })} />
                  {flocks.length > 1 && (
                    <button type="button" className="fp-3d-btn is-danger" onClick={() => {
                      setOpen(null)
                      change(flocks.filter((p) => p.id !== g.id))
                    }}><Trash2 size={16} aria-hidden="true" /><span>{t('fpMixRemove')}</span></button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="fp-farm-actions">
          {flocks.length < MIXED_MAX && (
            <button type="button" className="fp-3d-btn" onClick={() => {
              const next = addFlock(flocks)
              change(next)
              setOpen(next[next.length - 1].id)
            }}><Plus size={16} aria-hidden="true" /><span>{t('fpMixAdd')}</span></button>
          )}
          <button type="button" className="fp-3d-btn is-active" onClick={print}><Printer size={16} aria-hidden="true" /><span>{t('fpMixPdf')}</span></button>
        </div>
        {failed && <p className="fp-mix-failed" role="alert">{t('fpMixPdfFailed')}</p>}
      </div>

      <div className="fp-seg fp-mix-tabs" role="tablist" aria-label={t('fpMixTitle')}>
        {TABS.map((id) => (
          <button key={id} type="button" role="tab" id={`fp-mix-tab-${id}`} aria-selected={tab === id} aria-controls="fp-mix-panel" className={tab === id ? 'is-active' : undefined} onClick={() => setTab(id)}>{t(`fpMixTab_${id}`)}</button>
        ))}
      </div>

      <div id="fp-mix-panel" className="fp-mix-panel" role="tabpanel" aria-labelledby={`fp-mix-tab-${tab}`}>
        {tab === 'rules' && (
          <>
            <h3>{t('fpMixPairs')}</h3>
            {pairs.length === 0 && <p>{t('fpMixPairsNone')}</p>}
            <ul className="fp-mix-pairs">
              {pairs.map((p) => (
                <li key={`${p.a}-${p.b}`} className={`is-${p.level}`}>
                  <strong>{nameOf(p.a)} + {nameOf(p.b)}</strong>
                  <em>{t(`fpMixLevel_${p.level}`)}</em>
                  <p>{t(`fpMixPair_${p.why}`)}</p>
                </li>
              ))}
            </ul>
            <h3>{t('fpMixOrder')}</h3>
            <ol className="fp-mix-order" style={bn ? { listStyleType: 'bengali' } : undefined}>
              {visitOrder(flocks).map((g) => <li key={g.id}><strong>{nameOf(g.id)}</strong> <span>{days(g)}</span></li>)}
              <li className="is-last"><strong>{t('fpMixLast')}</strong> <span>{t('fpMixRule_sick')}</span></li>
            </ol>
            <ul className="fp-mix-list">
              {['new', 'boots', 'tools', 'wild', ...(flocks.some((g) => g.type === 'Duck') ? ['pond'] : [])].map((id) => <li key={id}>{t(`fpMixRule_${id}`)}</li>)}
            </ul>
            <small>{t('fpMixOrderWhy')}</small>
          </>
        )}

        {tab === 'vaccine' && (
          <>
            {flocks.map((g) => {
              const list = flockVaccines(g, SPECIES_VACCINE_SCHEDULES)
              return (
                <div key={g.id} className="fp-mix-vaccines">
                  <h3>{nameOf(g.id)} <span>{days(g)}</span></h3>
                  {list.length === 0 ? <p>{t('fpMixVacNone')}</p> : (
                    <ul>
                      {list.map((v) => (
                        <li key={v.id} className={`is-${v.state}`}>
                          <b>{t('fpMixDays', { n: dayRange(v, num) })}</b>
                          <span>{bn ? v.nameBn : v.name}<small>{bn ? v.routeBn : v.route}</small></span>
                          {v.state !== 'later' && <em>{t(`fpMixVac_${v.state}`)}</em>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
            <p>{t('fpMixVacMix')}</p>
            <small>{t('fpMixVacSource')} {t('fpProvisional')}{bn ? '।' : '.'}</small>
          </>
        )}

        {tab === 'cost' && (
          <>
            <dl className="fp-mix-total">
              <div><dt>{t('fpMixAllFeed')}</dt><dd>{t('fpMixBagsN', { n: num(totals.bags) })}</dd></div>
              <div><dt>{t('fpMixAllCost')}</dt><dd>{totals.cost > 0 ? money(totals.cost) : '–'}</dd></div>
            </dl>
            {totals.unpriced.length > 0 && <p className="fp-mix-failed">{t('fpMixPart', { names: totals.unpriced.map(nameOf).join(', ') })}</p>}
            {plans.map((p) => {
              const id = p.flock.id
              return (
                <div key={id} className="fp-mix-cost">
                  <h3>{nameOf(id)} <span>{t('fpMixBirds', { n: num(p.flock.flock) })} · {t('fpMixBatchDays', { n: daysText(p.days, num) })}</span></h3>
                  <dl>
                    <div><dt>{t('fpBudgetFeed')}</dt><dd>{t('fpMixBagsN', { n: num(p.cost.feedBagsRounded) })}{p.priced && <> · {money(p.cost.totalFeedCost)}</>}</dd></div>
                    {p.priced ? (
                      <>
                        <div><dt>{t('fpBudgetChicks')}</dt><dd>{money(p.cost.totalChickCost)}</dd></div>
                        <div><dt>{t('fpBudgetMisc')}</dt><dd>{money(p.cost.totalMiscCost)}</dd></div>
                        <div className="is-sum"><dt>{t('fpMixSum')}</dt><dd>{money(p.cost.totalProductionCost)}</dd></div>
                      </>
                    ) : <div className="is-sum"><dt>{t('fpMixSum')}</dt><dd>{t('fpMixNoPrice')}</dd></div>}
                  </dl>
                  <p>{feedText(p.flock.type, t, num)}</p>
                  <details className="fp-extras">
                    <summary>{t('fpMixPrices')}</summary>
                    <div className="blueprint-controls-grid">
                      {PRICE_KEYS.map((k) => (
                        <PlannerNumberField key={`${k}-${p.flock.type}`} id={`fp-mix-${k}-${id}`} label={t(PRICE_LABELS[k])} value={p.prices[k]} onChange={(v) => edit(id, { prices: { ...p.flock.prices, [k]: v } })} spec={PLANNER_FIELDS[k]} unit="৳" />
                      ))}
                    </div>
                  </details>
                </div>
              )
            })}
            <h3>{t('fpMixFeedRules')}</h3>
            <ul className="fp-mix-list">{feedRules(flocks).map((id) => <li key={id}>{t(`fpMixFeedRule_${id}`)}</li>)}</ul>
            <small>{t('fpMixCostNote')}</small>
          </>
        )}

        {tab === 'map' && <FarmMapPlanner mixed={mixed} onMap={onMap} />}
      </div>

      <details className="fp-extras fp-out-rules">
        <summary>{t('fpMixSourcesTitle')}</summary>
        <p>{t('fpMixSources')}</p>
        <small>{t('fpProvisional')}{bn ? '।' : '.'}</small>
      </details>
    </section>
  )
}
