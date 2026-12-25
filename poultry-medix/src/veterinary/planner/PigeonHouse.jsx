import { useMemo, useState } from 'react'
import { Home, Moon, Ruler, Sun, Tag } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import { FEED_G, PAIRS_FIELD, PIGEON_HOUSES, PIGEON_SIZES, PIGEON_USES, USE_START, pigeonDrawing, pigeonNeeds, pigeonNotes, pigeonParts, pigeonPlan, pigeonRules, readPigeon } from '../../lib/pigeonHouse.js'
import { buildPigeonScene } from '../../lib/pigeonScene.js'
import { SHED_PALETTE, formatFeet } from '../../lib/shed3dScene.js'
import Orbit3D from './Orbit3D.jsx'
import PlannerNumberField from './PlannerNumberField.jsx'
import { useDarkTheme } from './useDarkTheme.js'
import './planner.css'

const STORE_KEY = 'pmx.farmPlanner.pigeon'
const ROOF_NEXT = { cut: 'full', full: 'off', off: 'cut' }
const DIMS = ['pgWidth', 'pgStand', 'pgBoxes', 'pgPenDepth', 'pgLength', 'pgWall', 'pgCageW', 'pgLeg']

function readSaved() {
  try {
    return readPigeon(JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null'))
  } catch {
    return readPigeon(null)
  }
}

function Chips({ label, prefix, ids, value, onPick }) {
  const { t } = useLanguage()
  return (
    <div className="fp-pigeon-pick">
      <span className="blueprint-control-label">{t(label)}</span>
      <div className="blueprint-chip-row" role="radiogroup" aria-label={t(label)}>
        {ids.map((id) => (
          <button key={id} type="button" role="radio" aria-checked={value === id} className={`blueprint-chip${value === id ? ' is-active' : ''}`} onClick={() => onPick(id)}>{t(`${prefix}_${id}`)}</button>
        ))}
      </div>
    </div>
  )
}

/** The house with its measures: boxes from the front, a loft or cages from above. */
function Drawing({ plan, label, num }) {
  const { t } = useLanguage()
  const pal = SHED_PALETTE.day
  const d = useMemo(() => pigeonDrawing(plan), [plan])
  const W = 420
  const [left, right, top, bottom] = [70, 76, 38, 14]
  const k = Math.min((W - left - right) / d.w, 330 / d.h)
  const H = d.h * k + top + bottom
  const x = (v) => left + (W - left - right - d.w * k) / 2 + v * k
  const y = (v) => top + v * k
  const text = (tx, ty, words, anchor = 'middle') => <text x={tx} y={ty} textAnchor={anchor} fontSize="13" fontWeight="700" fill="#14532d" stroke="#ffffff" strokeWidth="3.5" paintOrder="stroke" strokeLinejoin="round">{words}</text>
  return (
    <svg viewBox={`0 0 ${W} ${Math.round(H)}`} className="blueprint-svg-canvas fp-yard-map" role="img" aria-label={label}>
      <rect width={W} height={H} rx="10" fill={plan.house === 'khop' ? '#e6f0f4' : '#dbe7c6'} />
      {d.shapes.map((s, i) => {
        if (s.k === 'rect') return <rect key={i} x={x(s.x)} y={y(s.y)} width={s.w * k} height={s.h * k} fill={pal[s.fill]} stroke={s.stroke ? pal[s.stroke] : undefined} strokeWidth="1" strokeDasharray={s.dash ? '7 3' : undefined} />
        if (s.k === 'poly') return <polygon key={i} points={s.pts.map(([a, b]) => `${x(a)},${y(b)}`).join(' ')} fill={pal[s.fill]} stroke={pal.ridgeCap} />
        if (s.k === 'tag') return <g key={i}>{text(x(s.x), y(s.y) + 5, t(s.key, { n: num(s.value ?? 0) }))}</g>
        const off = { up: [0, -12], down: [0, 12], left: [-12, 0], right: [12, 0] }[s.side]
        const [ax, ay, bx, by] = [x(s.a[0]) + off[0], y(s.a[1]) + off[1], x(s.b[0]) + off[0], y(s.b[1]) + off[1]]
        const [ex, ey] = off[0] ? [4, 0] : [0, 4]
        const words = `${num(formatFeet(s.value))} ${t('fpFt')}`
        const mid = [(ax + bx) / 2, (ay + by) / 2]
        return (
          <g key={i}>
            <path d={`M${ax} ${ay} L${bx} ${by} M${ax - ex} ${ay - ey} L${ax + ex} ${ay + ey} M${bx - ex} ${by - ey} L${bx + ex} ${by + ey}`} stroke="#1e7e53" strokeWidth="1.6" fill="none" />
            {s.side === 'up' ? text(mid[0], mid[1] - 7, words) : text(mid[0] + (s.side === 'left' ? -8 : 8), mid[1] + 5, words, s.side === 'left' ? 'end' : 'start')}
          </g>
        )
      })}
    </svg>
  )
}

/** What has to be built, by kind of house: [text key, value, note]. */
function planRows(p, t, num) {
  const ft = (v) => num(formatFeet(v))
  if (p.house === 'khop') {
    return [
      ['pgRowBoxes', t('pgRowBoxesV', { n: num(p.boxes) }), t('pgRowBoxesN')],
      ['pgRowStand', t('pgRowBoxesV', { n: num(p.units) }), t('pgRowStandN', { c: num(p.cols), t: num(p.tiers), w: ft(p.cols * p.cellW) })],
      ['pgRowDoor', t('pgRowDoorV'), t('pgRowDoorN')],
    ]
  }
  const room = ['pgRowRoom', t('pgRowRoomV', { n: num(p.rooms) }), t('pgRowRoomN', { l: num(p.roomL), w: num(p.roomW), h: num(p.wallFt) })]
  const land = ['pgRowLand', `${num(p.landSqFt)} ${t('fpSqFt')}`, '']
  if (p.house === 'loft') {
    return [
      room,
      ['pgRowPairs', t('pgRowPairsV', { n: num(p.perRoom) }), t('pgRowPairsN', { n: ft(p.floorPerPair) })],
      ['pgRowNests', t('pgRowNestsV', { n: num(p.nests) }), t('pgRowNestsN')],
      ['pgRowPen', t('pgRowPenV', { d: num(p.penFt) }), t('pgRowPenN')],
      land,
    ]
  }
  return [
    ['pgRowCage', t('pgRowCageV', { n: num(p.cages) }), t('pgRowCageN', { s: num(p.spare) })],
    ['pgRowCageSize', t('pgRowCageSizeV'), t('pgRowCageSizeN', { t: num(p.tiers) })],
    room,
    land,
  ]
}

/** Pigeon house for a hobby, a family or a business. Same as Flutter planner/pigeon_panel.dart. */
export default function PigeonHouse() {
  const { t, language } = useLanguage()
  const num = (v) => localDigits(typeof v === 'number' ? v.toLocaleString('en-US') : v, language)
  const [choice, setChoice] = useState(readSaved)
  const [roof, setRoof] = useState('cut')
  const [names, setNames] = useState(true)
  const [dims, setDims] = useState(() => window.innerWidth >= 900)
  const [nightChoice, setNightChoice] = useState(null)
  const dark = useDarkTheme()
  const night = nightChoice ?? dark

  function change(patch) {
    const next = readPigeon({ ...choice, ...patch })
    setChoice(next)
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(next))
    } catch {
      // Private browsing / storage full: the choice simply is not remembered.
    }
  }

  const plan = useMemo(() => pigeonPlan(choice), [choice])
  const needs = pigeonNeeds(plan)
  const parts = pigeonParts(plan)
  const notes = pigeonNotes(plan)
  const scene = useMemo(() => buildPigeonScene({ plan, roof, night }), [plan, roof, night])
  const opts = useMemo(() => ({
    night,
    names,
    dims,
    north: t('fpCompassN'),
    format: (key, value) => {
      const n = localDigits(value === null ? '' : DIMS.includes(key) ? formatFeet(value) : value, language)
      if (DIMS.includes(key)) return `${t(key)} ${n} ${t('fpFt')}`
      return value ? `${t(key)} × ${n}` : t(key)
    },
  }), [t, language, night, names, dims])
  const house = t(`pgHouse_${plan.house}`)
  const aria = t('pgAria', { h: house, n: num(plan.pairs) })
  const more = (shown) => parts.all > shown && <p className="fp-3d-hint">{t(`pgPart_${plan.house}`, { n: num(parts.all), s: num(shown) })}</p>
  const [lo, hi] = FEED_G[plan.size]
  const span = ([a, b], key) => t(key, { a: num(a), b: num(b) })

  return (
    <section className="blueprint-card fp-farm dark:bg-gray-800 dark:border-gray-700" aria-labelledby="fp-pigeon-title">
      <div className="fp-farm-head">
        <h2 id="fp-pigeon-title">{t('pgTitle')}</h2>
        <p>{t('pgIntro')}</p>
      </div>

      <Chips label="pgUse" prefix="pgUse" ids={PIGEON_USES} value={choice.use} onPick={(use) => change({ use, ...USE_START[use] })} />
      <div className="blueprint-controls-grid">
        <PlannerNumberField id="fp-pigeon-pairs" label={t('pgPairs')} value={choice.pairs} onChange={(pairs) => change({ pairs })} spec={PAIRS_FIELD} unit={t('pgPairUnit')} />
      </div>
      <div>
        <Chips label="pgHouse" prefix="pgHouse" ids={PIGEON_HOUSES} value={choice.house} onPick={(h) => change({ house: h })} />
        <p className="fp-system-cap" aria-live="polite">{t(`pgHouseCap_${plan.house}`)}</p>
      </div>

      <section className="fp-out" aria-labelledby="fp-pigeon-plan">
        <p id="fp-pigeon-plan" className="fp-out-title" role="heading" aria-level={3}>{t('pgPlan')}</p>
        <dl className="fp-out-rows">
          {planRows(plan, t, num).map(([key, value, note]) => (
            <div key={key}><dt>{t(key)}</dt><dd><strong>{value}</strong>{note && <span>{note}</span>}</dd></div>
          ))}
        </dl>
        {notes.map((id) => <p key={id} className="fp-out-verdict is-low">{t(`pgNote_${id}`)}</p>)}
      </section>

      <figure className="blueprint-svg-card dark:bg-gray-900 dark:border-gray-700">
        <figcaption className="blueprint-svg-caption dark:text-gray-200"><span>{t(`pgDraw_${plan.house}`)}</span><strong>{house}</strong></figcaption>
        <Drawing plan={plan} label={aria} num={num} />
        {more(parts.flat)}
      </figure>

      <div>
        <Orbit3D
          scene={scene}
          opts={opts}
          title={t('pg3d')}
          size={`${house} · ${num(plan.pairs)} ${t('pgPairUnit')}`}
          aria={aria}
          hint={t('pg3dHint')}
          presets={['reset', 'front', 'top']}
          toggles={[
            ...(plan.house === 'khop' ? [] : [['roof', t(`fpRoof_${roof}`), Home, roof === 'cut' ? null : 'on', () => setRoof((r) => ROOF_NEXT[r])]]),
            ['names', t('fpShowNames'), Tag, names, () => setNames((on) => !on)],
            ['dims', t('fpShowDims'), Ruler, dims, () => setDims((on) => !on)],
            ['night', night ? t('fpNight') : t('fpDay'), night ? Moon : Sun, night, () => setNightChoice(!night)],
          ]}
        />
        {more(parts.solid)}
      </div>

      <section className="fp-out" aria-labelledby="fp-pigeon-needs">
        <p id="fp-pigeon-needs" className="fp-out-title" role="heading" aria-level={3}>{t('pgNeeds')}</p>
        <Chips label="pgSize" prefix="pgSize" ids={PIGEON_SIZES} value={choice.size} onPick={(size) => change({ size })} />
        <dl className="fp-out-rows">
          <div><dt>{t('pgFeedDay')}</dt><dd><strong>{span(needs.feedKgDay, 'pgKg')}</strong><span>{t('pgFeedNote', { a: num(lo), b: num(hi) })}</span></dd></div>
          <div><dt>{t('pgFeedMonth')}</dt><dd><strong>{span(needs.feedKgMonth, 'pgKg')}</strong></dd></div>
          <div><dt>{t('pgGritYear')}</dt><dd><strong>{t('pgGritV', { n: num(needs.gritKgYear) })}</strong></dd></div>
          <div className="is-total"><dt>{t('pgSquabs')}</dt><dd><strong>{span(needs.squabsYear, 'pgSquabsV')}</strong><span>{t('pgSquabsNote')}</span></dd></div>
        </dl>
        <p className="fp-3d-hint">{t('pgPrice')}</p>
      </section>

      <section className="fp-out fp-out-rules" aria-labelledby="fp-pigeon-rules">
        <p id="fp-pigeon-rules" className="fp-out-title" role="heading" aria-level={3}>{t('pgRules')}</p>
        <ul>{pigeonRules(plan).map((id) => <li key={id}>{t(`pgRule_${id}`)}</li>)}</ul>
      </section>

      <details className="fp-extras fp-out-rules">
        <summary>{t('pgSourcesTitle')}</summary>
        <p>{t('pgSources')}</p>
        <small>{t('fpProvisional')}{language === 'bn' ? '।' : '.'}</small>
      </details>
    </section>
  )
}
