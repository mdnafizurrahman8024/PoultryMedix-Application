/**
 * AnalyticsView: reusable "Table / Plain" | "Graphical analysis" module (Android twin:
 * lib/widgets/analytics/analytics_view.dart). The screen keeps its own table / list as the plain view;
 * the graphical view draws KPI chips and charts from the SAME real records (no demo data: 0 records →
 * a clean empty state). The choice is remembered on this device per `id`.
 *
 * Props
 *   id           string   storage key part + DOM ids ('history', 'sheds', 'planner-budget' …)
 *   records      array    the real rows to analyse (whatever shape the screen uses)
 *   fields       array    [{ key, label, type: 'number' | 'category' | 'date', get?: (row) => value,
 *                           format?: (value) => string }]
 *                         get: read the value (default row[key]); format: a number for 'number'
 *                         fields (e.g. n => `৳${n}`), the category key → display label for 'category'.
 *   charts       array    [{ kind: 'histogram' | 'bar' | 'pie', field, valueField?, agg?: 'count' | 'sum' | 'avg',
 *                           title, topN?, where?: (row) => boolean }]
 *                         histogram: a 'number' field (adaptive bins) or a 'date' field (records over time);
 *                         bar / pie: a 'category' field, value = agg of valueField (default count);
 *                         at most topN (8) categories, the rest grouped as "Other"; where: only these rows.
 *   summaryField string?  'number' field for the KPI chips Total / Average / Min–Max (Count is always shown)
 *   table        node     the plain view (the screen's existing list / table)
 *   emptyText    string?  shown in the graphical view when there are no records
 *   defaultMode  'table' | 'graph' (default 'table')
 *
 * Example (Farm Planner budget lines):
 *   <AnalyticsView id="planner-budget" records={lines} table={<BudgetTable />} summaryField="cost"
 *     fields={[{ key: 'group', label: t('…'), type: 'category', format: (k) => groupLabel(k) },
 *              { key: 'cost', label: t('…'), type: 'number', format: (n) => `৳${fmt(n)}` }]}
 *     charts={[{ kind: 'pie', field: 'group', valueField: 'cost', agg: 'sum', title: t('…') },
 *              { kind: 'bar', field: 'group', valueField: 'cost', agg: 'sum', title: t('…') }]} />
 * Chart maths (binning, Other grouping, shares) lives in lib/analyticsCharts.js (unit-tested).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, List } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import {
  DEFAULT_TOP_N,
  OTHER_KEY,
  UNKNOWN_KEY,
  aggregateByCategory,
  groupTopN,
  histogramBins,
  niceTicks,
  pieShares,
  safePercent,
  summarizeValues,
  timeBuckets,
} from '../../lib/analyticsCharts.js'
import { useAnalyticsMode } from './useAnalyticsMode.js'
import './AnalyticsView.css'

const PALETTE_SIZE = 8

/** Width of an element, following resizes (ResizeObserver, disconnected on unmount). */
function useElementWidth(fallback = 320) {
  const ref = useRef(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => {
      const w = Math.floor(el.getBoundingClientRect().width)
      if (w > 0) setWidth(w)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

function useFormatters() {
  const { t, language } = useLanguage()
  return useMemo(() => {
    const locale = language === 'bn' ? 'bn-BD' : 'en-US'
    const formatters = new Map()
    const fmt = (value, digits) => {
      if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—'
      const n = Number(value)
      const max = digits ?? (Math.abs(n) >= 100 || Number.isInteger(n) ? 0 : Math.abs(n) >= 10 ? 1 : 2)
      if (!formatters.has(max)) formatters.set(max, new Intl.NumberFormat(locale, { maximumFractionDigits: max }))
      return formatters.get(max).format(n)
    }
    const fmtDate = (ms, unit) => {
      const opts = unit === 'month' || unit === 'months' ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }
      return new Date(ms).toLocaleDateString(language === 'bn' ? 'bn-BD' : 'en-GB', opts)
    }
    return { t, language, fmt, fmtDate }
  }, [t, language])
}

export default function AnalyticsView({ id, records, fields = [], charts = [], summaryField, table, emptyText, defaultMode = 'table' }) {
  const { t } = useLanguage()
  const [mode, setMode] = useAnalyticsMode(id, defaultMode)
  const graph = mode === 'graph'
  return (
    <div className="pm-an" data-analytics={id}>
      <div className="pm-an-switch" role="group" aria-label={t('anViewLabel')}>
        <button type="button" aria-pressed={!graph} className={!graph ? 'is-active' : ''} onClick={() => setMode('table')}>
          <List size={15} aria-hidden="true" /> <span>{t('anTablePlain')}</span>
        </button>
        <button type="button" aria-pressed={graph} className={graph ? 'is-active' : ''} onClick={() => setMode('graph')}>
          <BarChart3 size={15} aria-hidden="true" /> <span>{t('anGraphical')}</span>
        </button>
      </div>
      {graph
        ? <AnalyticsCharts id={id} records={records} fields={fields} charts={charts} summaryField={summaryField} emptyText={emptyText} />
        : table}
    </div>
  )
}

/** The graphical view alone (KPI chips + charts), for screens that place the switch themselves. */
export function AnalyticsCharts({ id, records, fields = [], charts = [], summaryField, emptyText }) {
  const f = useFormatters()
  const rows = useMemo(() => (Array.isArray(records) ? records : []), [records])
  const fieldMap = useMemo(() => new Map(fields.map((field) => [field.key, field])), [fields])
  const read = (field, row) => (field?.get ? field.get(row) : row?.[field?.key])

  if (rows.length === 0) {
    return (
      <div className="pm-an-empty" data-testid={`analytics-empty-${id}`}>
        <BarChart3 size={28} aria-hidden="true" />
        <strong>{f.t('anEmptyTitle')}</strong>
        <p>{emptyText || f.t('anEmptyText')}</p>
      </div>
    )
  }

  const summary = summaryField ? fieldMap.get(summaryField) : null
  return (
    <div className="pm-an-body">
      <KpiChips rows={rows} field={summary} read={read} f={f} />
      <div className="pm-an-grid">
        {charts.map((chart, index) => {
          const field = fieldMap.get(chart.field)
          if (!field) return null
          const key = `${chart.kind}-${chart.field}-${index}`
          const chartRows = typeof chart.where === 'function' ? rows.filter(chart.where) : rows
          if (chart.kind === 'histogram') {
            return <HistogramCard key={key} chart={chart} field={field} values={chartRows.map((row) => read(field, row))} f={f} />
          }
          const valueField = chart.valueField ? fieldMap.get(chart.valueField) : null
          const agg = valueField ? chart.agg || 'sum' : 'count'
          const fmtValue = valueField?.format && agg !== 'count' ? valueField.format : (v) => f.fmt(v)
          const grouped = groupTopN(
            aggregateByCategory(chartRows, { categoryOf: (row) => read(field, row), valueOf: valueField ? (row) => read(valueField, row) : undefined, agg }),
            chart.topN || DEFAULT_TOP_N,
          ).map((item) => ({
            ...item,
            label: item.key === OTHER_KEY ? f.t('anOther') : item.key === UNKNOWN_KEY ? f.t('anUnknown') : (field.format ? field.format(item.key) : item.key),
            display: fmtValue(item.value),
          }))
          return chart.kind === 'pie'
            ? <DonutCard key={key} chart={chart} items={grouped} f={f} fmtValue={fmtValue} />
            : <BarsCard key={key} chart={chart} items={grouped} f={f} />
        })}
      </div>
    </div>
  )
}

function KpiChips({ rows, field, read, f }) {
  const s = field ? summarizeValues(rows.map((row) => read(field, row))) : null
  const show = (v) => (v === null ? '—' : field?.format ? field.format(v) : f.fmt(v))
  const chips = [['count', f.t('anCount'), f.fmt(rows.length)]]
  if (s) {
    chips.push(['total', f.t('anTotal'), s.count ? show(s.total) : '—'])
    chips.push(['avg', f.t('anAverage'), show(s.average)])
    chips.push(['range', f.t('anMinMax'), s.count ? `${show(s.min)} – ${show(s.max)}` : '—'])
  }
  return (
    <dl className="pm-an-kpis">
      {chips.map(([id, label, value]) => (
        <div key={id} className="pm-an-kpi">
          <dt>{label}{id !== 'count' ? <small> · {field.label}</small> : null}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ChartCard({ title, children, readout }) {
  return (
    <figure className="pm-an-card">
      <figcaption>{title}</figcaption>
      {children}
      {readout !== undefined && <p className="pm-an-readout" aria-live="polite">{readout}</p>}
    </figure>
  )
}

function HistogramCard({ chart, field, values, f }) {
  const [ref, width] = useElementWidth()
  const [active, setActive] = useState(null)
  const model = useMemo(() => {
    if (field.type === 'date') {
      const tb = timeBuckets(values)
      return { n: tb.count, bars: tb.buckets.map((b) => ({ count: b.count, label: f.fmtDate(b.start, tb.unit) })) }
    }
    const h = histogramBins(values)
    const show = (v) => (field.format ? field.format(v) : f.fmt(v))
    return {
      n: h.count,
      bars: h.bins.map((b) => ({ count: b.count, label: h.integer && b.lo === b.hi ? show(b.lo) : `${show(b.lo)}–${show(b.hi)}` })),
    }
  }, [values, field, f])

  if (model.n === 0) return <ChartCard title={chart.title}><p className="pm-an-none">{f.t('anNoValues')}</p></ChartCard>

  const H = 170
  const left = 34
  const bottom = 34
  const top = 8
  const W = Math.max(220, width)
  const plotW = W - left - 6
  const plotH = H - top - bottom
  const maxCount = Math.max(1, ...model.bars.map((b) => b.count))
  const ticks = niceTicks(maxCount, 4)
  const yMax = ticks[ticks.length - 1] || 1
  const slot = plotW / model.bars.length
  const gap = slot > 8 ? 2 : 0.5
  const labelEvery = Math.max(1, Math.ceil(model.bars.length / Math.max(1, Math.floor(plotW / 70))))
  const pick = active !== null && model.bars[active] ? model.bars[active] : null

  return (
    <ChartCard
      title={chart.title}
      readout={pick ? `${pick.label}: ${f.fmt(pick.count)} (${f.fmt(safePercent(pick.count, model.n))}%)` : f.t('anTapHint')}
    >
      <div ref={ref} className="pm-an-svgwrap">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={chart.title} onMouseLeave={() => setActive(null)}>
          {ticks.map((tick) => {
            const y = top + plotH - (tick / yMax) * plotH
            return (
              <g key={tick} className="pm-an-axis">
                <line x1={left} x2={W - 6} y1={y} y2={y} />
                <text x={left - 5} y={y + 3.5} textAnchor="end">{f.fmt(tick)}</text>
              </g>
            )
          })}
          {model.bars.map((bar, i) => {
            const h = (bar.count / yMax) * plotH
            const x = left + i * slot + gap / 2
            return (
              <g key={i}>
                <rect
                  className={`pm-an-hbar${active === i ? ' is-active' : ''}`}
                  x={x}
                  y={top + plotH - h}
                  width={Math.max(0.5, slot - gap)}
                  height={Math.max(0, h)}
                  rx={slot > 10 ? 3 : 0}
                />
                {/* Full-height hit area so short bars are easy to tap. */}
                <rect
                  className="pm-an-hit"
                  x={left + i * slot}
                  y={top}
                  width={slot}
                  height={plotH}
                  tabIndex={0}
                  role="button"
                  aria-label={`${bar.label}: ${f.fmt(bar.count)}`}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onClick={() => setActive(i)}
                >
                  <title>{`${bar.label}: ${f.fmt(bar.count)}`}</title>
                </rect>
                {i % labelEvery === 0 && (
                  <text className="pm-an-xlabel" x={left + i * slot + slot / 2} y={H - bottom + 14} textAnchor="middle">
                    {bar.label.length > 12 ? `${bar.label.slice(0, 11)}…` : bar.label}
                  </text>
                )}
              </g>
            )
          })}
          <line className="pm-an-baseline" x1={left} x2={W - 6} y1={top + plotH} y2={top + plotH} />
          <text className="pm-an-xlabel" x={left + plotW / 2} y={H - 4} textAnchor="middle">{f.t('anRecordsAxis')}</text>
        </svg>
      </div>
    </ChartCard>
  )
}

function BarsCard({ chart, items, f }) {
  const [active, setActive] = useState(null)
  if (items.length === 0) return <ChartCard title={chart.title}><p className="pm-an-none">{f.t('anNoValues')}</p></ChartCard>
  const max = Math.max(...items.map((it) => Math.abs(it.value)), 0) || 1
  const total = items.reduce((sum, it) => sum + it.value, 0)
  const pick = active !== null ? items[active] : null
  return (
    <ChartCard title={chart.title} readout={pick ? `${pick.label}: ${pick.display} (${f.fmt(safePercent(pick.value, total))}%)` : f.t('anTapHint')}>
      <ul className="pm-an-bars">
        {items.map((it, i) => (
          <li key={it.key}>
            <button
              type="button"
              className={`pm-an-bars__row${it.key === OTHER_KEY ? ' is-other' : ''}${active === i ? ' is-active' : ''}`}
              title={`${it.label}: ${it.display}`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
            >
              <span className="pm-an-bars__label">{it.label}</span>
              <span className="pm-an-bars__track" aria-hidden="true">
                <span className="pm-an-bars__bar" style={{ width: `${it.value > 0 ? Math.max(2, (it.value / max) * 100) : 0}%` }} />
              </span>
              <span className="pm-an-bars__value">{it.display}</span>
            </button>
          </li>
        ))}
      </ul>
    </ChartCard>
  )
}

function DonutCard({ chart, items, f, fmtValue }) {
  const [active, setActive] = useState(null)
  const { slices, total } = pieShares(items)
  if (slices.length === 0) return <ChartCard title={chart.title}><p className="pm-an-none">{f.t('anNoValues')}</p></ChartCard>
  const size = 168
  const r = 62
  const stroke = 26
  const C = 2 * Math.PI * r
  const gap = slices.length > 1 ? 1.5 : 0
  const offsets = slices.reduce((acc, slice, i) => [...acc, i === 0 ? 0 : acc[i - 1] + slices[i - 1].share * C], [])
  const pick = active !== null ? slices[active] : null
  const colourOf = (slice, i) => (slice.key === OTHER_KEY ? 'pm-an-other' : `pm-an-c${i % PALETTE_SIZE}`)
  const totalText = fmtValue(total)
  return (
    <ChartCard title={chart.title} readout={pick ? `${pick.label}: ${pick.display} · ${f.fmt(pick.percent)}%` : f.t('anTapHint')}>
      <div className="pm-an-donut">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={chart.title} onMouseLeave={() => setActive(null)}>
          <circle className="pm-an-donut__track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
          {slices.map((slice, i) => {
            const len = slice.share * C
            const dash = Math.max(0.01, len - (len > gap * 2 ? gap : 0))
            return (
              <circle
                key={slice.key}
                className={`pm-an-slice ${colourOf(slice, i)}${active === i ? ' is-active' : ''}`}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                strokeWidth={active === i ? stroke + 4 : stroke}
                strokeDasharray={`${dash} ${C - dash}`}
                strokeDashoffset={-offsets[i]}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
                tabIndex={0}
                role="button"
                aria-label={`${slice.label}: ${slice.display} · ${f.fmt(slice.percent)}%`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onClick={() => setActive(i)}
              >
                <title>{`${slice.label}: ${slice.display} · ${f.fmt(slice.percent)}%`}</title>
              </circle>
            )
          })}
          <text className="pm-an-donut__total" x={size / 2} y={size / 2 + 2} textAnchor="middle">{totalText}</text>
          <text className="pm-an-donut__caption" x={size / 2} y={size / 2 + 18} textAnchor="middle">{f.t('anTotal')}</text>
        </svg>
        <ul className="pm-an-legend">
          {slices.map((slice, i) => (
            <li key={slice.key}>
              <button type="button" className={active === i ? 'is-active' : ''} onClick={() => setActive(i)} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)}>
                <i className={`pm-an-swatch ${colourOf(slice, i)}`} aria-hidden="true" />
                <span className="pm-an-legend__label">{slice.label}</span>
                <span className="pm-an-legend__value">{f.fmt(slice.percent)}% <small>({slice.display})</small></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ChartCard>
  )
}
