import { useMemo, useState } from 'react'
import Icon from './Icon.jsx'
import { computeWithdrawalDates, formatSafeDate } from '../lib/rxAudit.js'

function todayIso() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function TissueLine({ tissue, result, t, language }) {
  const label = t(tissue === 'meat' ? 'rxDatesMeat' : 'rxDatesEgg')
  let text
  let tone = 'ok'
  if (result.kind === 'date') {
    text = result.days === 0 ? t('rxDatesSameDay', { date: formatSafeDate(result.date, language) }) : t('rxDatesFrom', { date: formatSafeDate(result.date, language), days: language === 'bn' ? String(result.days).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : result.days })
  } else if (result.kind === 'never') {
    tone = 'stop'
    text = result.status === 'banned' ? t('rxDatesBanned') : tissue === 'egg' ? t(result.status === 'prohibited' ? 'rxDatesEggNever' : 'rxDatesEggNotRecommended') : t('rxDatesNever')
  } else {
    tone = 'unknown'
    text = t('rxDatesNone')
  }
  return (
    <div className={`rx-dates-line is-${tone}`}>
      <span className="rx-dates-tissue">{label}</span>
      <strong>{text}</strong>
      {result.incomplete && result.kind === 'date' && <small>{t('rxDatesIncomplete')}</small>}
    </div>
  )
}

/**
 * Withdrawal date calculator: from the last dose date, the earliest date meat (slaughter / sale)
 * and eggs are safe for the whole prescription, using the upper end of each BD range.
 */
export default function RxSafeDates({ medicines, productionType, t, language }) {
  const [lastDose, setLastDose] = useState(todayIso)
  const dates = useMemo(() => computeWithdrawalDates(medicines, { lastDoseIso: lastDose, productionType }), [medicines, lastDose, productionType])
  const onlyNonAntimicrobial = dates.perMedicine.length > 0 && dates.perMedicine.every((item) => item.note === 'not_antimicrobial')
  if (!medicines?.length) return null

  return (
    <section className="rx-dates" aria-labelledby="rx-dates-title">
      <div className="rx-dates-head">
        <Icon name="calculator" size={17} />
        <h5 id="rx-dates-title">{t('rxDatesTitle')}</h5>
      </div>
      <p className="rx-dates-prompt is-highlight"><Icon name="calculator" size={15} /> <span>{t('rxDatesPrompt')}</span></p>
      <label className="rx-dates-input">
        <span>{t('rxDatesLastDose')}</span>
        <input type="date" value={lastDose} onChange={(event) => setLastDose(event.target.value || todayIso())} />
      </label>
      {onlyNonAntimicrobial ? (
        <p className="rx-alert is-info">{t('rxDatesNotAntimicrobial')}</p>
      ) : (
        <div className="rx-dates-lines">
          {dates.tissues.map((tissue) => <TissueLine key={tissue} tissue={tissue} result={dates.overall[tissue]} t={t} language={language} />)}
        </div>
      )}
      {dates.perMedicine.length > 1 && !onlyNonAntimicrobial && (
        <details className="rx-dates-detail">
          <summary>{t('rxDatesPerMedicine')}</summary>
          <ul>
            {dates.perMedicine.map((item, index) => (
              <li key={`${item.name}-${index}`}>
                <strong>{item.name}</strong>
                {item.note === 'not_antimicrobial'
                  ? ` — ${t('rxDatesNotAntimicrobialShort')}`
                  : dates.tissues.map((tissue) => {
                    const result = item[tissue]
                    const value = result?.kind === 'date' ? formatSafeDate(result.date, language) : result?.kind === 'never' ? t('rxDatesNeverShort') : t('rxDatesNoneShort')
                    return ` — ${t(tissue === 'meat' ? 'rxDatesMeat' : 'rxDatesEgg')}: ${value}`
                  }).join('')}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="rx-context-hint">{t('rxDatesHint')}</p>
    </section>
  )
}
