import { AlertTriangle, BarChart3, List } from 'lucide-react'
import './AnalysisView.css'

/**
 * List / Chart switch for the analysis sections (Outbreak Map). The numbers stay available as a
 * list; the chart is a second view of the same data. One choice applies to every section and is
 * remembered on this device (useAnalysisView.js). The Android app has the same views (lib/widgets/analysis_view.dart).
 */
export function ViewSwitch({ view, onChange, t }) {
  return (
    <div className="pm-view-switch" role="group" aria-label={t('analysisViewLabel')}>
      <button type="button" aria-pressed={view === 'list'} className={view === 'list' ? 'is-active' : ''} onClick={() => onChange('list')}>
        <List size={15} aria-hidden="true" /> <span>{t('analysisViewList')}</span>
      </button>
      <button type="button" aria-pressed={view === 'chart'} className={view === 'chart' ? 'is-active' : ''} onClick={() => onChange('chart')}>
        <BarChart3 size={15} aria-hidden="true" /> <span>{t('analysisViewChart')}</span>
      </button>
    </div>
  )
}

/**
 * Ranked horizontal bars, one hue, largest first, values printed at the bar end. A row with
 * tone 'alert' (zoonotic) is drawn in the critical status colour and carries an icon, never colour alone.
 * keepOrder: rows are already in order (a last row "all others" stays last).
 * rows: [{ id, label, value, display?, tone?, onClick? }]
 */
export function RankedBars({ rows, ariaLabel, emptyText, keepOrder = false }) {
  const list = keepOrder ? rows : [...rows].sort((a, b) => b.value - a.value)
  const max = Math.max(1, ...list.map((r) => r.value))
  const total = list.reduce((sum, r) => sum + r.value, 0)
  if (list.length === 0) return <p className="pm-chart-empty">{emptyText}</p>
  return (
    <ul className="pm-ranked-bars" aria-label={ariaLabel}>
      {list.map((row) => {
        const share = total ? Math.round((row.value / total) * 100) : 0
        const tip = `${row.label}: ${row.display ?? row.value} · ${share}%`
        const Tag = row.onClick ? 'button' : 'div'
        return (
          <li key={row.id}>
            <Tag
              type={row.onClick ? 'button' : undefined}
              className={`pm-ranked-bars__row${row.tone === 'alert' ? ' is-alert' : ''}`}
              data-tip={tip}
              title={tip}
              tabIndex={row.onClick ? undefined : 0}
              onClick={row.onClick}
            >
              <span className="pm-ranked-bars__label">
                {row.tone === 'alert' && <AlertTriangle size={12} aria-label="!" />}
                <span>{row.label}</span>
              </span>
              <span className="pm-ranked-bars__track" aria-hidden="true">
                <span className="pm-ranked-bars__bar" style={{ width: `${row.value > 0 ? Math.max(2, (row.value / max) * 100) : 0}%` }} />
              </span>
              <span className="pm-ranked-bars__value">{row.display ?? row.value}</span>
            </Tag>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * One column for each month in time order, one hue, the count printed above it. A month without a count
 * (value null) was left out for privacy: it shows its mark but no column, so it is not read as zero.
 * rows: [{ id, label, full, value, display }]
 */
export function MonthColumns({ rows, ariaLabel, emptyText, hiddenText }) {
  const max = Math.max(1, ...rows.map((row) => row.value || 0))
  if (rows.length === 0) return <p className="pm-chart-empty">{emptyText}</p>
  return (
    <ul className="pm-months" aria-label={ariaLabel}>
      {rows.map((row) => {
        const tip = `${row.full}: ${row.value === null ? hiddenText : row.display}`
        return (
          <li key={row.id} className="pm-months__month" tabIndex={0} title={tip} aria-label={tip}>
            <span className="pm-months__value">{row.display}</span>
            <span className="pm-months__column" style={{ height: `${row.value ? Math.max(3, (row.value / max) * 100) : 0}px` }} />
            <span className="pm-months__label">{row.label}</span>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * One whole split into a few parts (WHO importance classes): each part a block with its share printed on it
 * where it fits, plus a legend of names and counts.
 * parts: [{ id, label, value, percentage, className }]
 */
export function SegmentedBar({ parts, ariaLabel, format = String }) {
  const shown = parts.filter((p) => p.value > 0)
  return (
    <figure className="pm-segmented" aria-label={ariaLabel}>
      <div className="pm-segmented__bar">
        {shown.length === 0 && <span className="pm-segmented__empty" />}
        {shown.map((p) => (
          <span key={p.id} className={`pm-segmented__part ${p.className}`} style={{ flexGrow: p.value }} title={`${p.label}: ${format(p.percentage)}% (${format(p.value)})`}>
            {p.percentage >= 12 ? `${format(p.percentage)}%` : ''}
          </span>
        ))}
      </div>
      <figcaption className="pm-segmented__legend">
        {parts.map((p) => (
          <span key={p.id}>
            <i className={`pm-segmented__swatch ${p.className}`} aria-hidden="true" />
            <strong>{p.label}</strong> {format(p.percentage)}% ({format(p.value)})
          </span>
        ))}
      </figcaption>
    </figure>
  )
}
