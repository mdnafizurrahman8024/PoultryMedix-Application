import { medicineTier, STEWARD_SOURCES } from '../lib/stewardship.js'
import './RxContextSheet.css'

const STEPS = ['stewBefore', 'stewDuring', 'stewAfter']

/**
 * How to use an antibiotic well: before, during and after. Shown once under the checked medicines
 * when at least one is an antibiotic that may be used here. Never gives a dose. Same card as Android
 * RxStewardCard (lib/features/rxscan/rx_steward_card.dart).
 */
export default function RxStewardCard({ medicines, t }) {
  if (!medicines.some((drug) => drug.withdrawalStatus !== 'banned_bd' && medicineTier(drug))) return null
  return (
    <section className="rx-steward" aria-labelledby="rx-steward-title">
      <h5 id="rx-steward-title">{t('stewTitle')}</h5>
      <p className="rx-use-hint">{t('stewIntro')}</p>
      {STEPS.map((step, index) => (
        <details key={step} open={index === 0}>
          <summary>{t(step)}</summary>
          <ul>{[1, 2, 3, 4].map((n) => <li key={n}>{t(`${step}${n}`)}</li>)}</ul>
        </details>
      ))}
      <p className="rx-steward-note">
        {t('stewNote')}{' '}
        {STEWARD_SOURCES.map((source, index) => (
          <span key={source.url}>{index > 0 && ' · '}<a href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a></span>
        ))}
      </p>
    </section>
  )
}
