import { useEffect, useMemo, useState } from 'react'
import { ChartColumn } from 'lucide-react'
import FoldSection from '../components/FoldSection.jsx'
import { MonthColumns, RankedBars } from '../components/AnalysisView.jsx'
import { readAppNumbers } from '../lib/appNumbers.js'
import { loadReferenceBundle } from '../lib/diseaseReference.js'
import { fetchAppNumbers } from '../lib/medicineUseApi.js'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

/** Users by mode, consultations, prescriptions and diseases of the whole app, for all time or one month. Same section as Android AppNumbersSection. */
export default function AppNumbersPanel({ t, language }) {
  const bn = language === 'bn'
  const num = (value) => (bn ? toBn(value) : String(value))
  const [month, setMonth] = useState('')
  const [reply, setReply] = useState({ status: 'loading', data: null })
  const [names, setNames] = useState({})

  useEffect(() => {
    let active = true
    fetchAppNumbers(month).then((data) => { if (active) setReply({ status: data ? 'ready' : 'offline', data }) })
    return () => { active = false }
  }, [month])
  useEffect(() => { loadReferenceBundle().then((bundle) => setNames(bundle.diseases)).catch(() => {}) }, [])

  const app = useMemo(() => readAppNumbers(reply.data), [reply.data])
  const [months, setMonths] = useState([])
  if (app.months.length && app.months.join() !== months.join()) setMonths(app.months)
  const monthName = (key) => `${t(`muMonth_${key.slice(5)}`)} ${num(key.slice(0, 4))}`
  const disease = (key) => (bn ? names[key]?.name_bn : names[key]?.name_en) || key.replace(/_/g, ' ')
  const bars = (title, rows, label) => (
    <>
      <h3 className="pm-chart-heading">{title}</h3>
      <RankedBars ariaLabel={title} emptyText={t('muGroupTooSmall')} keepOrder rows={rows.map((row) => ({ id: row.key, label: label(row.key), value: row.count, display: num(row.count) }))} />
    </>
  )
  const columns = (title, rows) => rows.length > 0 && (
    <>
      <h3 className="pm-chart-heading">{title}</h3>
      <MonthColumns ariaLabel={title} emptyText={t('muGroupTooSmall')} hiddenText={t('muGroupTooSmall')} rows={rows.map((row) => ({ id: row.key, label: t(`muMonth_${row.key.slice(5)}`), full: monthName(row.key), value: row.count, display: num(row.count) }))} />
    </>
  )

  return (
    <FoldSection
      id="app-numbers"
      icon={ChartColumn}
      title={t('anTitle')}
      summary={reply.status === 'loading' ? t('communityLoading') : app.ready ? t('anSummary', { users: num(app.users), consults: num(app.consults) }) : t('muNone')}
    >
      <div className="pm-use">
        <div className="pm-use-filters">
          <label>
            <span>{t('anMonth')}</span>
            <select value={month} onChange={(event) => setMonth(event.target.value)}>
              <option value="">{t('anAllMonths')}</option>
              {months.map((key) => <option key={key} value={key}>{monthName(key)}</option>)}
            </select>
          </label>
        </div>
        {reply.status === 'offline' && <p className="pm-chart-empty">{t('muOffline')}</p>}
        {app.ready && (
          <>
            <dl className="pm-use-tiles">
              <div><dt>{t(month ? 'anNewUsers' : 'anUsers')}</dt><dd>{num(app.users)}</dd></div>
              <div><dt>{t('anConsults')}</dt><dd>{num(app.consults)}</dd></div>
              <div><dt>{t('anRx')}</dt><dd>{num(app.prescriptions)}</dd></div>
              <div><dt>{t('anReports')}</dt><dd>{num(app.reports)}</dd></div>
            </dl>
            {bars(t('anModes'), app.byMode, (key) => t(`anMode_${key}`))}
            {columns(t('anUsersByMonth'), app.usersByMonth)}
            {columns(t('anConsultsByMonth'), app.consultsByMonth)}
            {bars(t('anDiseases'), app.byDisease, disease)}
          </>
        )}
        <p className="dx-reference-note">{t('anNote')}</p>
      </div>
    </FoldSection>
  )
}
