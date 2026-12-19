import { Bird, ChevronRight, ShieldCheck, Truck, Users } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { complianceScore } from '../../lib/plannerMetrics.js'
import { BIOSECURITY_BARRIERS, BIOSECURITY_CHECKLIST, BIOSECURITY_FLOW } from '../../lib/plannerGuides.js'
import { MeterBar, ProgressRing } from './PlannerUi.jsx'
import './planner.css'

const BARRIER_META = {
  vehicles: { Icon: Truck, key: 'fpBarrierVehicles' },
  visitors: { Icon: Users, key: 'fpBarrierVisitors' },
  pests: { Icon: Bird, key: 'fpBarrierPests' },
}
const RISK_KEYS = { low: 'fpRiskLow', moderate: 'fpRiskModerate', high: 'fpRiskHigh', unknown: 'fpRiskUnknown' }

/** Graphical biosecurity: dirty → clean zone flow, entry-barrier meters and the compliance ring. */
export default function BiosecurityGraphics({ checked, isBn }) {
  const { t } = useLanguage()
  const done = (ids) => ids.filter((id) => checked.has(id)).length
  const overall = complianceScore(done(BIOSECURITY_CHECKLIST.map((c) => c.id)), BIOSECURITY_CHECKLIST.length)

  return (
    <div className="fp-bio-graphics">
      <ProgressRing
        pct={overall.pct}
        status={overall.risk}
        label={t('fpComplianceTitle')}
        sublabel={`${t(RISK_KEYS[overall.risk])} · ${t('fpDoneOf', { done: overall.checked, total: overall.total })}`}
      />

      <h3 className="blueprint-subheading">{t('fpFlowTitle')}</h3>
      <ol className="fp-flow">
        {BIOSECURITY_FLOW.map((step, index) => {
          const score = complianceScore(done(step.items), step.items.length)
          return (
            <li key={step.id} className={`fp-flow-step is-${step.tone}`}>
              <div className="fp-flow-card">
                <span className="fp-flow-num">{index + 1}</span>
                <strong>{isBn ? step.titleBn : step.titleEn}</strong>
                <p>{isBn ? step.detailBn : step.detailEn}</p>
                <span className={`fp-chip is-${score.pct === 100 ? 'good' : score.pct > 0 ? 'warn' : 'muted'}`}>
                  {score.pct === 100 && <ShieldCheck size={12} aria-hidden="true" />}
                  {t('fpStepDone', { done: score.checked, total: score.total })}
                </span>
              </div>
              {index < BIOSECURITY_FLOW.length - 1 && <ChevronRight className="fp-flow-arrow" size={18} aria-hidden="true" />}
            </li>
          )
        })}
      </ol>

      <h3 className="blueprint-subheading">{t('fpBarriersTitle')}</h3>
      <div className="fp-barriers">
        {BIOSECURITY_BARRIERS.map((barrier) => {
          const ids = BIOSECURITY_CHECKLIST.filter((c) => c.barrier === barrier).map((c) => c.id)
          const score = complianceScore(done(ids), ids.length)
          const { Icon, key } = BARRIER_META[barrier]
          return (
            <div key={barrier} className="fp-barrier dark:bg-gray-900/60 dark:border-gray-700">
              <span className={`fp-barrier-icon is-${score.risk}`}><Icon size={18} aria-hidden="true" /></span>
              <MeterBar
                label={t(key)}
                fill={score.pct / 100}
                status={score.risk}
                statusText={t(RISK_KEYS[score.risk])}
                valueText={t('fpDoneOf', { done: score.checked, total: score.total })}
              />
            </div>
          )
        })}
      </div>
      <p className="fp-muted">{t('fpBioTickHint')}</p>
    </div>
  )
}
