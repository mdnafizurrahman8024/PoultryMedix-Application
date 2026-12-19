import { BarChart3, FileText } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { GAUGE_MAX_C, GAUGE_MIN_C, statusTone as toneOf } from '../../lib/plannerMetrics.js'
import './planner.css'

/** Graphical | Text segmented switch for the Shed and Biosecurity sections. */
export function ViewModeToggle({ mode, onChange }) {
  const { t } = useLanguage()
  return (
    <div className="blueprint-view-pills fp-mode-toggle" role="group" aria-label={t('fpViewModeLabel')}>
      {[
        ['graphical', t('fpViewGraphical'), BarChart3],
        ['text', t('fpViewText'), FileText],
      ].map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          className={mode === value ? 'is-active' : undefined}
          onClick={() => onChange(value)}
        >
          <Icon size={13} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  )
}

/** Horizontal score meter; `fill` is 0..1 and already guarded by plannerMetrics. */
export function MeterBar({ label, valueText, fill, status, statusText }) {
  const pct = Math.round(Math.min(1, Math.max(0, Number(fill) || 0)) * 100)
  return (
    <div className={`fp-meter is-${toneOf(status)}`}>
      <div className="fp-meter-head">
        <span>{label}</span>
        {statusText && <em>{statusText}</em>}
      </div>
      <div className="fp-meter-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={valueText}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {valueText && <small>{valueText}</small>}
    </div>
  )
}

/** Circular progress ring (checked / total), 0 when the list is empty. */
export function ProgressRing({ pct, label, sublabel, status, size = 96 }) {
  const safe = Math.min(100, Math.max(0, Number(pct) || 0))
  const r = (size - 12) / 2
  const c = 2 * Math.PI * r
  return (
    <div className={`fp-ring is-${toneOf(status)}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${safe}%`}>
        <circle className="fp-ring-track" cx={size / 2} cy={size / 2} r={r} />
        <circle
          className="fp-ring-value"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeDasharray={`${(c * safe) / 100} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle">{safe}%</text>
      </svg>
      <div>
        <strong>{label}</strong>
        {sublabel && <small>{sublabel}</small>}
      </div>
    </div>
  )
}

/** Semicircle temperature gauge (0–50 °C) with the comfort band in green. */
export function HeatGauge({ tempC, band, status }) {
  const { t } = useLanguage()
  const cx = 100
  const cy = 96
  const r = 78
  const toAngle = (temp) => Math.PI * (1 - (Math.min(GAUGE_MAX_C, Math.max(GAUGE_MIN_C, temp)) - GAUGE_MIN_C) / (GAUGE_MAX_C - GAUGE_MIN_C))
  const point = (temp, rr = r) => {
    const a = toAngle(temp)
    return [cx + Math.cos(a) * rr, cy - Math.sin(a) * rr]
  }
  const arc = (from, to) => {
    const [x1, y1] = point(from)
    const [x2, y2] = point(to)
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`
  }
  const hasTemp = Number.isFinite(Number(tempC)) && tempC !== null && tempC !== ''
  const [nx, ny] = point(hasTemp ? Number(tempC) : GAUGE_MIN_C, r - 14)
  return (
    <svg className={`fp-gauge is-${toneOf(status)}`} viewBox="0 0 200 116" role="img" aria-label={`${t('fpHeatTitle')}: ${hasTemp ? `${tempC} °C` : '—'}`}>
      <path d={arc(GAUGE_MIN_C, band[0])} className="fp-gauge-cold" />
      <path d={arc(band[0], band[1])} className="fp-gauge-ok" />
      <path d={arc(band[1], band[1] + 8)} className="fp-gauge-warm" />
      <path d={arc(band[1] + 8, GAUGE_MAX_C)} className="fp-gauge-hot" />
      {hasTemp && <line x1={cx} y1={cy} x2={nx.toFixed(1)} y2={ny.toFixed(1)} className="fp-gauge-needle" />}
      <circle cx={cx} cy={cy} r="5" className="fp-gauge-hub" />
      <text x="16" y="112" className="fp-gauge-tick">{GAUGE_MIN_C}°</text>
      <text x="184" y="112" textAnchor="end" className="fp-gauge-tick">{GAUGE_MAX_C}°</text>
      <text x={cx} y="74" textAnchor="middle" className="fp-gauge-value">{hasTemp ? `${tempC}°C` : '—'}</text>
    </svg>
  )
}

/** Tick-able checklist rows (EN / BN) with a done counter. */
export function PlannerChecklist({ title, items, checked, onToggle, isBn, Icon }) {
  const { t } = useLanguage()
  const done = items.filter((item) => checked.has(item.id)).length
  return (
    <div className="blueprint-checklist-panel dark:bg-gray-900/60 dark:border-gray-700">
      <div className="blueprint-checklist-head">
        <h3>
          {Icon && <Icon size={16} aria-hidden="true" className="text-emerald-700 dark:text-emerald-400" />}
          <span>{title}</span>
        </h3>
        <span className="blueprint-progress-pill">{t('fpDoneOf', { done, total: items.length })}</span>
      </div>
      <div className="blueprint-checklist-items">
        {items.map((item) => {
          const isChecked = checked.has(item.id)
          return (
            <label key={item.id} className={`blueprint-check-item${isChecked ? ' is-checked' : ''} dark:border-gray-700`}>
              <input type="checkbox" checked={isChecked} onChange={() => onToggle(item.id)} />
              <div>
                <strong>{isBn ? item.titleBn : item.titleEn}</strong>
                {(item.detailEn || item.detailBn) && <p>{isBn ? item.detailBn : item.detailEn}</p>}
              </div>
            </label>
          )
        })}
      </div>
    </div>
  )
}
