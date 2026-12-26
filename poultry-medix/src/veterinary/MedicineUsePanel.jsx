import { useEffect, useMemo, useState } from 'react'
import { FlaskConical, Pill } from 'lucide-react'
import SourceFilter from '../components/SourceFilter.jsx'
import FoldSection from '../components/FoldSection.jsx'
import { MonthColumns, RankedBars, SegmentedBar } from '../components/AnalysisView.jsx'
import { useUser } from '../context/user-context.js'
import { dataSourceKey } from '../lib/dataSources.js'
import { loadReferenceBundle } from '../lib/diseaseReference.js'
import { MEDICINE_NAMES_BN } from '../lib/medicineNamesBn.js'
import { readMedicineUse, USE_PERIODS } from '../lib/medicineUse.js'
import { signLabel } from '../lib/dxSigns.js'
import { fetchMedicineUse } from '../lib/medicineUseApi.js'
import { rxCategoryKey } from '../lib/rxUse.js'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

/**
 * Research graphs of medicines given to or prescribed for birds: which antibiotic, when, for what, where
 * and who gave it, from one source or all of them. Totals only (rx_use_summary); same section as Android MedicineUseSection. A Dev Guest
 * makes no database call and can open a clearly marked test sample instead (dev server only).
 */
export default function MedicineUsePanel({ t, language }) {
  const { isDevGuest } = useUser()
  const bn = language === 'bn'
  const num = (value) => (bn ? toBn(value) : String(value))
  const [days, setDays] = useState(90)
  const [district, setDistrict] = useState('')
  const [reply, setReply] = useState({ status: 'loading', data: null })
  const [districts, setDistricts] = useState([])
  const [names, setNames] = useState({})
  const [sample, setSample] = useState(false)
  const [source, setSource] = useState('all')
  const [lexicon, setLexicon] = useState(null)

  useEffect(() => {
    let active = true
    async function load() {
      if (isDevGuest) {
        const data = import.meta.env.DEV && sample ? (await import('../../tests/fixtures/medicineUse.json')).default.reply : {}
        return { status: 'ready', data }
      }
      const data = await fetchMedicineUse({ days, district, source })
      return { status: data ? 'ready' : 'offline', data }
    }
    load().then((next) => {
      if (!active) return
      setReply(next)
      // The list of districts comes from the whole country, so it stays when one is chosen.
      if (!district) setDistricts(readMedicineUse(next.data).districts)
    })
    return () => { active = false }
  }, [days, district, source, isDevGuest, sample])

  useEffect(() => {
    loadReferenceBundle().then((bundle) => setNames(bundle.diseases)).catch(() => {})
    import('../data/dxSignLexicon.json').then((module) => setLexicon(module.default || module)).catch(() => {})
  }, [])

  const use = useMemo(() => readMedicineUse(reply.data), [reply.data])
  const districtName = (name) => t(`districts.${name}`, name)
  const generic = (name) => (bn ? MEDICINE_NAMES_BN[name.toLowerCase()]?.[0] : '') || name
  const label = {
    antibiotic: (key) => (key === 'banned_other' ? t('muBannedOther') : generic(key)),
    disease: (key) => (['other', 'not_said'].includes(key) ? t(`muDisease_${key}`) : (bn ? names[key]?.name_bn : names[key]?.name_en) || key.replace(/_/g, ' ')),
    sign: (key) => (lexicon ? signLabel(lexicon, key, language) : '') || key.replace(/_/g, ' '),
    source: (key) => t(dataSourceKey(key)),
    prescriber: (key) => (key === 'unknown' ? t('muNotSaid') : t(`rxPrescriber_${key}`, key)),
    bird: (key) => t(`rxProduction_${key}`, key),
    kind: (key) => (rxCategoryKey(key) ? t(rxCategoryKey(key)) : t(`muKind_${key}`, t('muKind_other'))),
  }
  const bars = (rows, name, tone) => (
    <RankedBars
      ariaLabel={name}
      emptyText={t('muGroupTooSmall')}
      keepOrder
      rows={rows.map((row) => ({ id: row.key, label: row.key === 'rest' ? t('muRest') : tone.label(row.key), value: row.count, display: num(row.count), tone: tone.alert?.(row.key) ? 'alert' : undefined }))}
    />
  )
  const vet = use.withoutVet
  const vetText = vet.known ? `${vet.atLeast ? `${t('muAtLeast')} ` : ''}${num(vet.percentage)}%` : t('muTooFew')
  const summary = [t('muSummary', { count: num(use.antibiotics) }), vet.known && t('muSummaryVet', { share: vetText })].filter(Boolean).join(' · ')
  const testMode = isDevGuest && import.meta.env.DEV

  return (
    <FoldSection
      id="medicine-use"
      icon={Pill}
      title={t('muTitle')}
      summary={reply.status === 'loading' ? t('communityLoading') : use.hasData ? summary : t('muNone')}
    >
      <div className="pm-use">
        <p className="pm-use-intro">{t('muIntro')}</p>
        <div className="pm-use-filters">
          <label>
            <span>{t('communityWindow')}</span>
            <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
              {USE_PERIODS.map((value) => <option key={value} value={value}>{t('communityDays', { count: num(value) })}</option>)}
            </select>
          </label>
          <label>
            <span>{t('muDistrict')}</span>
            <select value={district} onChange={(event) => setDistrict(event.target.value)}>
              <option value="">{t('muAllDistricts')}</option>
              {districts.map((name) => <option key={name} value={name}>{districtName(name)}</option>)}
            </select>
          </label>
        </div>
        <SourceFilter value={source} onChange={setSource} t={t} />
        {testMode && (
          <button type="button" className="pm-use-sample" aria-pressed={sample} onClick={() => { setSample((on) => !on); setDistrict('') }}>
            <FlaskConical size={15} aria-hidden="true" /> {t(sample ? 'muSampleHide' : 'muSampleShow')}
          </button>
        )}
        {testMode && sample && <p className="rx-alert is-warning">{t('muSampleNote')}</p>}

        {reply.status === 'offline' && <p className="pm-chart-empty">{t('muOffline')}</p>}
        {reply.status === 'ready' && !use.hasData && <p className="pm-chart-empty">{t('muEmpty')}</p>}

        {use.hasData && (
          <>
            <dl className="pm-use-tiles">
              <div><dt>{t('muTileUses')}</dt><dd>{num(use.antibiotics)}</dd></div>
              <div><dt>{t('muTileNoVet')}</dt><dd>{vetText}</dd></div>
              <div className={use.banned > 0 ? 'is-alert' : undefined}><dt>{t('muTileBanned')}</dt><dd>{num(use.banned)}</dd></div>
            </dl>

            <h3 className="pm-chart-heading">{t('muByAntibiotic')}</h3>
            {bars(use.byAntibiotic, t('muByAntibiotic'), { label: label.antibiotic, alert: (key) => use.bannedNames.includes(key) })}
            {use.banned > 0 && <p className="pm-use-note">{t('muBannedNote')}</p>}

            <h3 className="pm-chart-heading">{t('miaRatios')}</h3>
            <SegmentedBar
              ariaLabel={t('miaRatios')}
              format={num}
              parts={use.tiers.filter((tier) => tier.key !== 'none' || tier.count > 0).map((tier) => ({ id: tier.key, label: t(`miaTiers.${tier.key}`), value: tier.count, percentage: tier.percentage, className: `is-${tier.key.toLowerCase()}` }))}
            />

            <h3 className="pm-chart-heading">{t('muByMonth')}</h3>
            <MonthColumns
              ariaLabel={t('muByMonth')}
              emptyText={t('muGroupTooSmall')}
              hiddenText={t('muGroupTooSmall')}
              rows={use.byMonth.map((row) => ({ id: row.key, label: t(`muMonth_${row.key.slice(5)}`), full: `${t(`muMonth_${row.key.slice(5)}`)} ${num(row.key.slice(0, 4))}`, value: row.count, display: row.count === null ? '–' : num(row.count) }))}
            />

            {source === 'all' && <>
              <h3 className="pm-chart-heading">{t('muBySource')}</h3>
              {bars(use.bySource, t('muBySource'), { label: label.source })}
            </>}
            <h3 className="pm-chart-heading">{t('muByPrescriber')}</h3>
            {bars(use.byPrescriber, t('muByPrescriber'), { label: label.prescriber })}
            <h3 className="pm-chart-heading">{t('muByDisease')}</h3>
            {bars(use.byDisease, t('muByDisease'), { label: label.disease })}
            <h3 className="pm-chart-heading">{t('muBySign')}</h3>
            {bars(use.bySign, t('muBySign'), { label: label.sign })}
            {!district && <>
              <h3 className="pm-chart-heading">{t('muByDistrict')}</h3>
              {bars(use.byDistrict, t('muByDistrict'), { label: districtName })}
            </>}
            <h3 className="pm-chart-heading">{t('muByBird')}</h3>
            {bars(use.byBird, t('muByBird'), { label: label.bird })}
            <h3 className="pm-chart-heading">{t('muByKind')}</h3>
            {bars(use.byKind, t('muByKind'), { label: label.kind })}
          </>
        )}
        <p className="dx-reference-note">{t('muPrivacy')}</p>
      </div>
    </FoldSection>
  )
}
