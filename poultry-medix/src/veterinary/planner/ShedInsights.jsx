import { ClipboardCheck, Fan, Gauge, Thermometer, Users } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { PLANNER_FIELDS } from '../../lib/plannerNumber.js'
import {
  EQUIPMENT_TARGETS,
  equipmentRatio,
  heatComfort,
  statusTone,
  stockingDensity,
  ventilationAdvice,
} from '../../lib/plannerMetrics.js'
import { SHED_CHECKLIST, SHED_GUIDELINES } from '../../lib/plannerGuides.js'
import PlannerNumberField from './PlannerNumberField.jsx'
import { HeatGauge, MeterBar, PlannerChecklist, ViewModeToggle } from './PlannerUi.jsx'
import './planner.css'

const STATUS_KEYS = { ok: 'fpStatusOk', tight: 'fpStatusTight', over: 'fpStatusOver', none: 'fpStatusNone', empty: 'fpStatusEmpty' }
const HEAT_KEYS = { cold: 'fpHeatCold', ok: 'fpHeatOk', warm: 'fpHeatWarm', hot: 'fpHeatHot', unknown: 'fpHeatUnknown' }

/** Shed design check: Graphical meters (density, heat, ventilation, equipment) or Text guidelines + tick-list. */
export default function ShedInsights({
  mode,
  onModeChange,
  design,
  farmType,
  feeders,
  drinkers,
  overridden,
  onFeedersChange,
  onDrinkersChange,
  onUseRecommended,
  outsideTemp,
  onOutsideTempChange,
  climate,
  checked,
  onToggle,
  isBn,
}) {
  const { t, language } = useLanguage()
  const fmt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString(language === 'bn' ? 'bn-BD' : 'en-US'))
  const birds = design.flockSize
  const density = stockingDensity({ flock: birds, areaSqFt: design.totalAreaSqFt, sqFtPerBird: design.sqFtPerBird })
  const heat = heatComfort(outsideTemp, farmType)
  const isEc = design.activeType === 'ec'
  const advice = ventilationAdvice(design.activeType, outsideTemp, isEc ? design.exhaustFansCount : design.roofFansCount)
  // Same fans, pads and curtains as the 3D shed shows (it also knows the birds' age and the humidity).
  const vent = climate ? { ...advice, fansOn: isEc ? climate.fansOn : advice.fansOn, padsOn: climate.padsOn, curtainPct: isEc ? null : climate.curtainPct } : advice
  const ratios = [
    ['fpPerFeeder', equipmentRatio(birds, feeders, EQUIPMENT_TARGETS.feeder), EQUIPMENT_TARGETS.feeder],
    ['fpPerDrinker', equipmentRatio(birds, drinkers, EQUIPMENT_TARGETS.drinker), EQUIPMENT_TARGETS.drinker],
    ['fpPerBrooder', equipmentRatio(birds, design.brooderGuardsCount, EQUIPMENT_TARGETS.brooder), EQUIPMENT_TARGETS.brooder],
  ]

  return (
    <section className="fp-insights" aria-labelledby="fp-shed-check-heading">
      <div className="fp-insights-head">
        <h3 id="fp-shed-check-heading" className="blueprint-subheading">{t('fpShedCheckTitle')}</h3>
        <ViewModeToggle mode={mode} onChange={onModeChange} />
      </div>

      {mode === 'graphical' ? (
        <div className="fp-card-grid">
          <article className="fp-card dark:bg-gray-900/60 dark:border-gray-700">
            <h4><Users size={15} aria-hidden="true" />{t('fpDensityTitle')}</h4>
            <MeterBar
              label={t('fpDensityTitle')}
              fill={density.fill}
              status={density.status}
              statusText={t(STATUS_KEYS[density.status] || 'fpStatusNone')}
              valueText={t('fpDensityValue', { value: fmt(density.perM2), limit: fmt(density.limitPerM2) })}
            />
          </article>

          <article className="fp-card dark:bg-gray-900/60 dark:border-gray-700">
            <h4><Thermometer size={15} aria-hidden="true" />{t('fpHeatTitle')}</h4>
            <HeatGauge tempC={outsideTemp} band={heat.band} status={heat.status} />
            <p className={`fp-status-line is-${statusTone(heat.status)}`}>{t(HEAT_KEYS[heat.status])}</p>
            <small className="fp-muted">{t('fpComfortBand', { min: fmt(heat.band[0]), max: fmt(heat.band[1]) })}</small>
            <PlannerNumberField
              label={t('fpOutsideTemp')}
              value={outsideTemp}
              onChange={onOutsideTempChange}
              spec={PLANNER_FIELDS.outsideTempC}
              unit="°C"
            />
          </article>

          <article className="fp-card dark:bg-gray-900/60 dark:border-gray-700">
            <h4><Fan size={15} aria-hidden="true" />{t('fpVentTitle')}</h4>
            {isEc ? (
              <>
                {vent.totalFans > 0 ? (
                  <div className="fp-fan-row" role="img" aria-label={t('fpFansOn', { on: vent.fansOn, total: vent.totalFans })}>
                    {Array.from({ length: Math.min(12, vent.totalFans) }).map((_, i) => (
                      <span key={i} className={i < Math.round((vent.fansOn / vent.totalFans) * Math.min(12, vent.totalFans)) ? 'is-on' : undefined} />
                    ))}
                  </div>
                ) : (
                  <p className="fp-status-line is-bad">{t('fpNoFans')}</p>
                )}
                <p className="fp-status-line">{t('fpFansOn', { on: fmt(vent.fansOn), total: fmt(vent.totalFans) })}</p>
                <span className={`fp-chip is-${vent.padsOn ? 'info' : 'muted'}`}>{t(vent.padsOn ? 'fpPadsOn' : 'fpPadsOff')}</span>
              </>
            ) : (
              <MeterBar
                label={t('fpVentTitle')}
                fill={(vent.curtainPct || 0) / 100}
                status={vent.curtainPct >= 75 ? 'tight' : 'ok'}
                valueText={t('fpCurtainOpen', { pct: fmt(vent.curtainPct) })}
              />
            )}
          </article>

          <article className="fp-card fp-card-wide dark:bg-gray-900/60 dark:border-gray-700">
            <h4><Gauge size={15} aria-hidden="true" />{t('fpEquipTitle')}</h4>
            {ratios.map(([key, ratio, target]) => (
              <MeterBar
                key={key}
                label={t(key)}
                fill={ratio.fill}
                status={ratio.status}
                statusText={t(STATUS_KEYS[ratio.status] || 'fpStatusNone')}
                valueText={ratio.status === 'none'
                  ? t('fpRatioNone', { needed: fmt(ratio.needed) })
                  : t('fpRatioValue', { value: fmt(ratio.perUnit), target: fmt(target) })}
              />
            ))}
            <div className="fp-equip-fields">
              <PlannerNumberField label={t('fpYourFeeders')} value={feeders} onChange={onFeedersChange} spec={PLANNER_FIELDS.feeders} />
              <PlannerNumberField label={t('fpYourDrinkers')} value={drinkers} onChange={onDrinkersChange} spec={PLANNER_FIELDS.drinkers} />
            </div>
            {overridden && (
              <button type="button" className="fp-link-btn" onClick={onUseRecommended}>{t('fpUseRecommended')}</button>
            )}
          </article>
        </div>
      ) : (
        <div className="fp-text-grid">
          <div className="fp-guide-list">
            <h4 className="fp-guide-title">{t('fpGuidelines')}</h4>
            {SHED_GUIDELINES.map((g) => (
              <article key={g.id} className="blueprint-zone-card dark:bg-gray-900/60">
                <strong>{isBn ? g.titleBn : g.titleEn}</strong>
                <p>{isBn ? g.detailBn : g.detailEn}</p>
              </article>
            ))}
          </div>
          <PlannerChecklist
            title={t('fpChecklist')}
            items={SHED_CHECKLIST}
            checked={checked}
            onToggle={onToggle}
            isBn={isBn}
            Icon={ClipboardCheck}
          />
        </div>
      )}
    </section>
  )
}
