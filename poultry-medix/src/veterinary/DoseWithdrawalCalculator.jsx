import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Calculator, CalendarCheck, CheckCircle2, ClipboardPlus, Droplets, Search, X } from 'lucide-react'
import { useLanguage } from '../context/useLanguage.js'
import { loadKnowledgeBaseSnapshot } from '../lib/knowledgeBase.js'
import { recordActivity } from '../lib/activityStore.js'
import { withdrawalBatchItem } from '../lib/activityHistory.js'
import {
  DEFAULT_WATER_PER_BIRD_L,
  calculateDose,
  defaultTreatmentDays,
  formatAmountRange,
  isoDay,
  parseLabelDose,
  pickedMedicine,
  searchMedicines,
} from '../lib/doseWithdrawal.js'
import './DoseWithdrawalCalculator.css'

const toBnDigits = (s) => String(s).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])

/**
 * Dose & Withdrawal Calculator (Home cards `withdrawal` and `dosecalc`). Data: the offline drug
 * knowledge base; maths: lib/doseWithdrawal.js (same rules as the Android app).
 * saleDateOnly (farmers): only the last treatment day and the safe sale date, no dose anywhere.
 * initialMedicine: slug of the generic to start with (from the medicine list).
 */
export default function DoseWithdrawalCalculator({ saleDateOnly = false, initialMedicine = '' }) {
  const { t, language } = useLanguage()
  const [kb, setKb] = useState(null)
  const [kbError, setKbError] = useState(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(null)
  const [birds, setBirds] = useState('')
  const [avgWeight, setAvgWeight] = useState('')
  const [waterPerBird, setWaterPerBird] = useState(String(DEFAULT_WATER_PER_BIRD_L))
  const [mode, setMode] = useState('label')
  const [mgPerKg, setMgPerKg] = useState('')
  const [start, setStart] = useState(() => isoDay(new Date()))
  const [daysInput, setDaysInput] = useState('')
  const [production, setProduction] = useState('meat')
  const [savedBatchKey, setSavedBatchKey] = useState('')

  useEffect(() => {
    let active = true
    loadKnowledgeBaseSnapshot().then((data) => {
      if (!active) return
      setKb(data)
      if (initialMedicine) setPicked(pickedMedicine(data, initialMedicine))
    }).catch(() => { if (active) setKbError(true) })
    return () => { active = false }
  }, [initialMedicine])

  const matches = useMemo(() => (picked ? [] : searchMedicines(kb, query)), [kb, query, picked])
  const label = useMemo(() => parseLabelDose(picked?.standardDose), [picked])
  const labelDays = defaultTreatmentDays(label)
  const days = Number(daysInput) > 0 ? Number(daysInput) : labelDays
  const effectiveMode = mode === 'label' && !label.usable ? 'mgkg' : mode
  const needsWeight = effectiveMode === 'mgkg' || label.kind === 'bodyWeight'
  const ready = saleDateOnly ? Boolean(picked && start) : Boolean(picked && Number(birds) > 0 && (!needsWeight || Number(avgWeight) > 0) && (effectiveMode !== 'mgkg' || Number(mgPerKg) > 0) && start)

  const result = useMemo(() => {
    if (!picked) return null
    return calculateDose({
      antimicrobial: picked.antimicrobial,
      label,
      birds: Number(birds) || 0,
      avgWeightKg: Number(avgWeight) || 0,
      waterPerBirdL: Number(waterPerBird) || 0,
      start: start || isoDay(new Date()),
      days,
      production,
      mgPerKg: effectiveMode === 'mgkg' ? (Number(mgPerKg) || 0) : null,
    })
  }, [picked, label, birds, avgWeight, waterPerBird, start, days, production, effectiveMode, mgPerKg])

  const step = (key) => (saleDateOnly ? t(key).replace(/^[\d০-৯]+\.\s*/, '') : t(key))
  const num = (value) => (language === 'bn' ? toBnDigits(value) : String(value))
  const fmtDate = (date) => (date ? date.toLocaleDateString(language === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
  const fmtL = (n) => num(Math.round(n * 100) / 100)

  function withdrawalText(w, tissue) {
    if (w.status === 'zero') return t('dwcZeroDays')
    if (w.status === 'days' && w.days != null) return t('dwcDaysCount', { count: num(w.days) })
    if (w.status === 'banned') return t('dwcBdBanned')
    if (w.status === 'prohibited') return t('dwcProhibited')
    if (w.status === 'not_recommended') return tissue === 'egg' ? t('dwcNotForLayers') : t('dwcNotRecommended')
    return t('dwcNoData')
  }

  // "Save as batch log": one Flock & Health entry in History per distinct calculation.
  const batchKey = picked && result ? [picked.key, birds, start, days, production, result.safeFrom?.getTime?.() || ''].join('|') : ''
  const batchSaved = Boolean(batchKey) && batchKey === savedBatchKey
  function saveBatchLog() {
    if (!picked || !result || batchSaved) return
    recordActivity(withdrawalBatchItem({
      medicine: picked.label,
      birds: Number(birds) || 0,
      start,
      lastDay: result.lastDay,
      safeFrom: result.safeFrom || null,
      production,
    }))
    setSavedBatchKey(batchKey)
  }

  const banned = Boolean(result?.banned)
  const bdStatus = picked?.antimicrobial?.bd_status
  const showMeat = production !== 'eggs'
  const showEgg = production !== 'meat'
  const warnings = []
  if (result && !banned) {
    if (showMeat && result.meatClear == null) warnings.push(`${t('dwcMeat')}: ${withdrawalText(result.meat, 'meat')}`)
    if (showEgg && result.eggClear == null) warnings.push(`${t('dwcEggs')}: ${withdrawalText(result.egg, 'egg')}`)
  }

  return (
    <section className="pm-dwc" aria-labelledby="pm-dwc-title">
      <header className="pm-dwc-head">
        <span className="pm-dwc-icon" aria-hidden="true"><Calculator size={22} /></span>
        <div>
          <h2 id="pm-dwc-title">{t(saleDateOnly ? 'toolWithdrawal' : 'dwcTitle')}</h2>
          <p>{t(saleDateOnly ? 'dwcSaleIntro' : 'dwcSubtitle')}</p>
        </div>
      </header>

      <div className="pm-dwc-layout">
        <div className="pm-dwc-form">
          <fieldset className="pm-dwc-block">
            <legend>{step('dwcStepMedicine')}</legend>
            {picked ? (
              <div className={`pm-dwc-picked${bdStatus === 'banned' ? ' is-banned' : ''}`}>
                <div>
                  <strong>{picked.label}</strong>
                  {picked.sub && <small>{picked.sub}</small>}
                  {!saleDateOnly && <small>{t('dwcLabelDose')}: {picked.standardDose || t('dwcNoLabelDose')}</small>}
                  {bdStatus && <span className={`pm-dwc-pill is-${bdStatus}`}>{bdStatus === 'banned' ? t('dwcBdBanned') : bdStatus === 'prescription_only' ? t('dwcBdRx') : t('dwcBdUnknown')}</span>}
                </div>
                <button type="button" className="pm-dwc-change" onClick={() => { setPicked(null); setDaysInput('') }}>
                  <X size={14} aria-hidden="true" /> {t('dwcChange')}
                </button>
              </div>
            ) : (
              <>
                <label className="pm-dwc-search">
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('dwcSearchPlaceholder')}
                    aria-label={t('dwcStepMedicine')}
                  />
                </label>
                {!kb && !kbError && <p className="pm-dwc-hint">{t('pleaseWait')}</p>}
                {kbError && <p className="pm-dwc-hint is-error">{t('dwcKbError')}</p>}
                {kb && query.trim().length >= 2 && matches.length === 0 && <p className="pm-dwc-hint">{t('dwcNoMatch')}</p>}
                {matches.length > 0 && (
                  <ul className="pm-dwc-matches">
                    {matches.map((m) => (
                      <li key={m.key}>
                        <button type="button" onClick={() => { setPicked(m); setQuery(''); setDaysInput('') }}>
                          <strong>{m.label}</strong>
                          <small>{[m.sub, saleDateOnly ? '' : m.standardDose].filter(Boolean).join(' · ')}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </fieldset>

          <fieldset className="pm-dwc-block pm-dwc-grid">
            <legend>{step('dwcStepFlock')}</legend>
            <label>{t('dwcBirds')}<input type="number" inputMode="numeric" min="1" value={birds} onChange={(e) => setBirds(e.target.value)} /></label>
            {!saleDateOnly && <label>{t('dwcAvgWeight')}<input type="number" inputMode="decimal" min="0" step="0.01" value={avgWeight} onChange={(e) => setAvgWeight(e.target.value)} /></label>}
            {!saleDateOnly && <label>{t('dwcWaterPerBird')}<input type="number" inputMode="decimal" min="0" step="0.01" value={waterPerBird} onChange={(e) => setWaterPerBird(e.target.value)} /></label>}
          </fieldset>

          {!saleDateOnly && <fieldset className="pm-dwc-block">
            <legend>{t('dwcStepDoseMode')}</legend>
            <div className="pm-dwc-segment" role="radiogroup" aria-label={t('dwcStepDoseMode')}>
              <button type="button" role="radio" aria-checked={effectiveMode === 'label'} className={effectiveMode === 'label' ? 'is-active' : ''} disabled={!label.usable} onClick={() => setMode('label')}>{t('dwcModeLabel')}</button>
              <button type="button" role="radio" aria-checked={effectiveMode === 'mgkg'} className={effectiveMode === 'mgkg' ? 'is-active' : ''} onClick={() => setMode('mgkg')}>{t('dwcModeMgKg')}</button>
            </div>
            {picked && !label.usable && <p className="pm-dwc-hint">{label.kind === 'feed' ? t('dwcFeedDoseNote') : t('dwcNoLabelDoseHint')}</p>}
            {effectiveMode === 'mgkg' && (
              <label className="pm-dwc-inline">{t('dwcMgPerKg')}<input type="number" inputMode="decimal" min="0" step="0.1" value={mgPerKg} onChange={(e) => setMgPerKg(e.target.value)} /></label>
            )}
          </fieldset>}

          <fieldset className="pm-dwc-block pm-dwc-grid">
            <legend>{step('dwcStepCourse')}</legend>
            <label>{t('dwcStartDate')}<input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label>{t('dwcDays')}<input type="number" inputMode="numeric" min="1" max="60" value={daysInput} placeholder={String(labelDays)} onChange={(e) => setDaysInput(e.target.value)} /></label>
          </fieldset>

          <fieldset className="pm-dwc-block">
            <legend>{step('dwcStepProduction')}</legend>
            <div className="pm-dwc-segment" role="radiogroup" aria-label={t('dwcStepProduction')}>
              {[['meat', 'dwcProdMeat'], ['eggs', 'dwcProdEggs'], ['both', 'dwcProdBoth']].map(([id, key]) => (
                <button key={id} type="button" role="radio" aria-checked={production === id} className={production === id ? 'is-active' : ''} onClick={() => setProduction(id)}>{t(key)}</button>
              ))}
            </div>
          </fieldset>
        </div>

        <aside className="pm-dwc-result" aria-live="polite">
          <h3>{t('dwcResults')}</h3>
          {!picked ? (
            <p className="pm-dwc-hint">{t('dwcPickMedicine')}</p>
          ) : banned ? (
            <div className="pm-dwc-alert is-danger" role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{t('dwcBannedWarning')}</span>
            </div>
          ) : !ready ? (
            <p className="pm-dwc-hint">{t('dwcFillFlock')}</p>
          ) : (
            <>
              <dl className="pm-dwc-out">
                {!saleDateOnly && effectiveMode === 'label' && label.kind === 'water' && (
                  <div><dt><Droplets size={15} aria-hidden="true" /> {t('dwcFlockWater')}</dt><dd>{fmtL(result.waterLitres)} L</dd></div>
                )}
                {!saleDateOnly && <div>
                  <dt>{effectiveMode === 'mgkg' ? t('dwcPerDayActive') : t('dwcPerDayProduct')}</dt>
                  <dd>
                    {num(formatAmountRange(result.amountMin, result.amountMax))} {result.unit}
                    {result.unit === 'mg' && <small> ({num(formatAmountRange(result.amountMin / 1000, result.amountMax / 1000))} g)</small>}
                  </dd>
                </div>}
                {!saleDateOnly && <div><dt>{t('dwcTotalCourse')}</dt><dd>{num(formatAmountRange(result.amountMin * days, result.amountMax * days))} {result.unit}</dd></div>}
                <div><dt><CalendarCheck size={15} aria-hidden="true" /> {t('dwcLastDay')}</dt><dd>{fmtDate(result.lastDay)}</dd></div>
                {showMeat && <div><dt>{t('dwcMeatWithdrawal')}</dt><dd>{withdrawalText(result.meat, 'meat')}{result.meatClear && <small> · {t('dwcSellFrom', { date: fmtDate(result.meatClear) })}</small>}</dd></div>}
                {showEgg && <div><dt>{t('dwcEggWithdrawal')}</dt><dd>{withdrawalText(result.egg, 'egg')}{result.eggClear && <small> · {t('dwcSellFrom', { date: fmtDate(result.eggClear) })}</small>}</dd></div>}
              </dl>
              {result.safeFrom ? (
                <div className="pm-dwc-safe">
                  <span>{t('dwcSafeFrom')}</span>
                  <strong>{fmtDate(result.safeFrom)}</strong>
                </div>
              ) : (
                <div className="pm-dwc-alert is-warning" role="status">
                  <AlertTriangle size={18} aria-hidden="true" />
                  <span>{t('dwcSafeUnknown')}{warnings.length > 0 && <><br />{warnings.join(' · ')}</>}</span>
                </div>
              )}
            </>
          )}
          {picked && ready && !banned && (
            <div className="pm-dwc-save">
              <button type="button" className="pm-dwc-save-btn" onClick={saveBatchLog} disabled={batchSaved}>
                {batchSaved ? <CheckCircle2 size={16} aria-hidden="true" /> : <ClipboardPlus size={16} aria-hidden="true" />}
                <span>{batchSaved ? t('dwcBatchSaved') : t('dwcSaveBatch')}</span>
              </button>
              {batchSaved && <small role="status">{t('dwcBatchSavedHint')}</small>}
            </div>
          )}
          <p className="pm-dwc-note">{t('dwcFooterNote')}</p>
        </aside>
      </div>
    </section>
  )
}
