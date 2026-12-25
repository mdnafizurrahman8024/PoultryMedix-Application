import { useId } from 'react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import { PLANNER_FIELDS } from '../../lib/plannerNumber.js'
import { systemsFor } from '../../lib/rearingSystem.js'
import { SHED_PALETTE } from '../../lib/shed3dScene.js'
import PlannerNumberField from './PlannerNumberField.jsx'
import './planner.css'

/** One question: how are the birds kept? Closed, with a yard or (ducks) with a pond. */
export function SystemPicker({ system, farmType, onChange }) {
  const { t } = useLanguage()
  const id = useId()
  return (
    <div className="fp-system">
      <span className="blueprint-control-label" id={id}>{t('fpSystemTitle')}</span>
      <div className="blueprint-chip-row" role="radiogroup" aria-labelledby={id}>
        {systemsFor(farmType).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={system === s} className={`blueprint-chip${system === s ? ' is-active' : ''}`} onClick={() => onChange(s)}>
            {t(`fpSystem_${s}`)}
          </button>
        ))}
      </div>
      <p className="fp-system-cap" aria-live="polite">{t(`fpSystemCap_${system}`)}</p>
    </div>
  )
}

/** Which rules to show for this flock, most useful first. */
function rulesFor(plan, farmType) {
  if (plan.system === 'pond') return ['start', 'bank', 'apart', 'chicks', 'flu']
  if (farmType === 'Duck') return ['drink', 'apart', 'chicks', 'flu']
  if (farmType === 'Quail') return ['quail', 'chicks', 'flu']
  return ['litter', 'grass', 'apart', 'chicks', 'flu']
}

/** Night house, yard, water and land for the flock, with the farmer's own pond and the few rules. */
export function OutdoorCard({ plan, design, farmType, ownPond, onOwnPondChange }) {
  const { t, language } = useLanguage()
  const num = (v) => localDigits(typeof v === 'number' ? v.toLocaleString('en-US') : v, language)
  const area = (sqFt) => `${num(Math.round(sqFt))} ${t('fpSqFt')}`
  const rows = [
    ['fpOutHouse', area(plan.houseSqFt), `${num(design.lengthFt)} × ${num(design.widthFt)} ${t('fpFt')} · ${t('fpOutPerBird', { n: num(design.sqFtPerBird) })}`],
    ['fpOutYard', area(plan.yardSqFt), `${num(plan.yardLengthFt)} × ${num(plan.yardDepthFt)} ${t('fpFt')} · ${t('fpOutPerBird', { n: num(plan.perBird.used) })}`],
  ]
  if (plan.channelFt > 0) rows.push(['fpOutChannel', '', t('fpOutChannelSize', { l: num(plan.channelFt) })])
  if (plan.pondDecimal > 0) rows.push(['fpOutPond', t('fpOutDecimal', { n: num(plan.pondDecimal) }), t('fpOutPondSize')])
  return (
    <section className="fp-out" aria-labelledby="fp-out-title">
      <p id="fp-out-title" className="fp-out-title" role="heading" aria-level={3}>{t('fpOutTitle')}</p>
      <dl className="fp-out-rows">
        {rows.map(([key, value, note]) => (
          <div key={key}>
            <dt>{t(key)}</dt>
            <dd>{value && <strong>{value}</strong>}<span>{note}</span></dd>
          </div>
        ))}
        <div className="is-total">
          <dt>{t('fpOutLand')}</dt>
          <dd><strong>{t('fpOutDecimal', { n: num(plan.landDecimal) })}</strong>{plan.ownPondDecimal > 0 && <span>{t('fpOutPondOwn')}: {t('fpOutDecimal', { n: num(plan.ownPondDecimal) })}</span>}</dd>
        </div>
      </dl>
      {plan.system === 'pond' && (
        <div className="fp-out-pond">
          <PlannerNumberField id="fp-own-pond" label={t('fpOwnPond')} value={ownPond} onChange={onOwnPondChange} spec={PLANNER_FIELDS.ownPondDecimal} unit={t('fpDecimalUnit')} hint={t('fpOwnPondHint')} />
          {plan.ownPondEnough !== null && (
            <p className={`fp-out-verdict ${plan.ownPondEnough ? 'is-ok' : 'is-low'}`} role="status">
              {t(plan.ownPondEnough ? 'fpOwnPondOk' : 'fpOwnPondLow', { n: num(plan.ownPondDucks), flock: num(design.flockSize) })}
            </p>
          )}
        </div>
      )}
      <details className="fp-extras fp-out-rules">
        <summary>{t('fpOutRules')}</summary>
        <ul>
          {rulesFor(plan, farmType).map((id) => (
            <li key={id}>{t(`fpRule_${id}`, plan.grass ? { min: num(plan.grass.minDecimal), max: num(plan.grass.maxDecimal) } : {})}</li>
          ))}
        </ul>
        <small>{t('fpOutSource')} {t('fpProvisional')}.</small>
      </details>
    </section>
  )
}

/** True-to-scale map from above: house, yard with fence, water channel and pond; north is up. */
export function YardMap2D({ plan, design, pond }) {
  const { t, language } = useLanguage()
  const num = (v) => localDigits(v, language)
  const pal = SHED_PALETTE.day
  const W = 420
  const H = 320
  const landW = Math.max(design.lengthFt, pond.lengthFt)
  const dyke = pond.depthFt > 0 ? 6 : 0
  const landH = design.widthFt + plan.yardDepthFt + dyke + pond.depthFt
  const k = Math.min((W - 96) / landW, (H - (plan.channelFt > 0 ? 76 : 48)) / landH)
  const cx = W / 2
  const top = (H - landH * k) / 2 + (plan.channelFt > 0 ? 0 : 8)
  const x = cx - (design.lengthFt * k) / 2
  const w = design.lengthFt * k
  const hH = design.widthFt * k
  const yY = top + hH
  const yH = plan.yardDepthFt * k
  const pY = yY + yH + dyke * k
  const pH = pond.depthFt * k
  const pW = pond.lengthFt * k
  const channelH = Math.max(3, 1.6 * k)
  const tag = (tx, ty, text, anchor = 'middle') => (
    <text x={tx} y={ty} textAnchor={anchor} fontSize="13" fontWeight="700" fill="#14532d" stroke="#ffffff" strokeWidth="3.5" paintOrder="stroke" strokeLinejoin="round">{text}</text>
  )
  // Small birds or few of them make a small yard: its name goes beside it.
  const inside = (hh) => hh > 22
  const side = x + w + 12
  return (
    <figure className="blueprint-svg-card dark:bg-gray-900 dark:border-gray-700">
      <figcaption className="blueprint-svg-caption dark:text-gray-200">
        <span>{t('fpMapTitle')}</span>
        <strong>{t('fpOutLand')}: {t('fpOutDecimal', { n: num(plan.landDecimal) })}</strong>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="blueprint-svg-canvas fp-yard-map" role="img" aria-label={t('fpMapAria', { l: num(design.lengthFt), w: num(design.widthFt), d: num(plan.yardDepthFt) })}>
        <rect width={W} height={H} rx="10" fill="#dbe7c6" />
        <rect x={x} y={yY} width={w} height={yH} fill={farmColor(plan, pal)} />
        {pH > 0 && (
          <>
            <rect x={cx - pW / 2 - 3} y={pY - 3} width={pW + 6} height={pH + 6} rx={Math.min(pW, pH) * 0.3 + 3} fill={pal.bank} opacity="0.75" />
            <rect x={cx - pW / 2} y={pY} width={pW} height={pH} rx={Math.min(pW, pH) * 0.3} fill={pal.pond} />
            <rect x={cx - 6} y={pY - dyke * k} width="12" height={dyke * k + 8} fill={pal.ramp} />
          </>
        )}
        {plan.channelFt > 0 && <rect x={x + 3} y={yY + yH - channelH - 4} width={w - 6} height={channelH} fill="#3f9fd0" />}
        <rect x={x} y={top} width={w} height={hH} fill="#b7c4ca" stroke="#55625a" strokeWidth="1.5" />
        <line x1={x} x2={x + w} y1={top + hH / 2} y2={top + hH / 2} stroke="#8a9ca5" strokeWidth="1.5" />
        <path
          d={pH > 0
            ? `M${x} ${yY} V${pY - 5} H${Math.min(x, cx - pW / 2 - 7)} V${pY + pH + 7} H${Math.max(x + w, cx + pW / 2 + 7)} V${pY - 5} H${x + w} V${yY}`
            : `M${x} ${yY} V${yY + yH} H${x + w} V${yY}`}
          fill="none" stroke="#6f5a3e" strokeWidth="2" strokeDasharray="7 3"
        />
        {hH > 22 ? tag(cx, top + hH / 2 + 5, `${t('fpOutHouse')} ${num(`${design.lengthFt} × ${design.widthFt}`)} ${t('fpFt')}`) : tag(side, top + hH / 2 + 5, t('fpOutHouse'), 'start')}
        {inside(yH) ? tag(cx, yY + yH / 2 + 5, `${t('fpOutYard')} ${num(`${plan.yardLengthFt} × ${plan.yardDepthFt}`)} ${t('fpFt')}`) : tag(side, yY + yH / 2 + 5, t('fpOutYard'), 'start')}
        {plan.channelFt > 0 && tag(cx, yY + yH + 16, t('fpOutChannel'))}
        {pH > 0 && tag(cx, pY + pH / 2 + 5, `${t('fpOutPond')} ${t('fpOutDecimal', { n: num(plan.pondShownDecimal) })}`)}
        <g transform={`translate(${W - 24}, 24)`}>
          <circle r="16" fill="#ffffff" stroke="#1e7e53" strokeOpacity="0.5" />
          <path d="M0 -11 L4 1 L-4 1 Z" fill="#c2410c" />
          <text y="12" textAnchor="middle" fontSize="10" fontWeight="700" fill="#c2410c">{t('fpCompassN')}</text>
        </g>
      </svg>
      {pH > 0 && pond.share < 0.98 && <p className="fp-3d-hint">{t('fpPondPart', { n: num(Math.max(1, Math.round(pond.share * 100))) })}</p>}
    </figure>
  )
}

function farmColor(plan, pal) {
  return plan.system === 'pond' || plan.channelFt > 0 ? pal.yardEarth : pal.yardStraw
}
