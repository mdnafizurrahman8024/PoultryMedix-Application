import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Moon, Plus, RotateCcw, RotateCw, Sun, Tag, Trash2, Undo2, Wand2, Wind } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import { FARM_TYPES } from '../../lib/farmBlueprintData.js'
import {
  FARM_TYPES_ON_MAP, LAND_MAX, LAND_MIN, MAP_MAX, MAP_RULES, MIXED_RULES,
  addToMap, arrange, issueText as textOf, itemName, landDecimal, landFor, mapIssues, mapSizes, newFarmMap, readFarmMap, resizeLand, settle, settleAll, syncFlocks,
} from '../../lib/farmMap.js'
import { buildFarmScene } from '../../lib/farmScene.js'
import { PLANNER_FIELDS } from '../../lib/plannerNumber.js'
import FarmMap2D from './FarmMap2D.jsx'
import Orbit3D from './Orbit3D.jsx'
import PlannerNumberField from './PlannerNumberField.jsx'
import { useDarkTheme } from './useDarkTheme.js'
import './planner.css'

const STORE_KEY = 'pmx.farmPlanner.map'
const MIXED_KEY = 'pmx.farmPlanner.mixedMap'
const LAND_FIELD = Object.freeze({ min: LAND_MIN, max: LAND_MAX, decimals: 0, step: 10 })
const TURNS = ['shed', 'chick', 'store', 'change', 'litter', 'home', 'pond']

function readSaved(key) {
  try {
    return readFarmMap(JSON.parse(window.localStorage.getItem(key) || 'null'))
  } catch {
    return null
  }
}
function store(key, map) {
  try {
    if (map) window.localStorage.setItem(key, JSON.stringify(map))
    else window.localStorage.removeItem(key)
  } catch {
    // Private browsing / storage full: the map simply is not remembered.
  }
}

/**
 * Whole farm: land, everything on it, the distances and the same farm in 3D. The sheds are all of one
 * design, or, on a mixed farm, one per flock: `mixed` = { sizes, shedName(flockId) }. onMap hears of
 * every map that is kept: { map, issues: [text], names }.
 */
export default function FarmMapPlanner({ design, outdoor, farmType, onEditShed, mixed = null, onMap = null }) {
  const { t, language } = useLanguage()
  const num = (v) => localDigits(typeof v === 'number' ? v.toLocaleString('en-US') : v, language)
  const storeKey = mixed ? MIXED_KEY : STORE_KEY
  const save = (next) => store(storeKey, next)
  const flocks = mixed?.sizes
  const sizes = useMemo(
    () => flocks ?? mapSizes({ lengthFt: design.lengthFt, widthFt: design.widthFt, ec: design.activeType === 'ec', plan: outdoor }),
    [flocks, design, outdoor],
  )
  const [own, setOwn] = useState(() => readSaved(storeKey)) // null = the farmer has changed nothing yet
  const untouched = own === null
  const fresh = useMemo(() => (untouched ? newFarmMap(sizes) : null), [untouched, sizes])
  const [past, setPast] = useState([]) // earlier maps for "undo"
  const [draft, setDraft] = useState(null) // while a thing is being dragged
  const moving = useRef(null) // the draft as the last pointer event left it
  const [landFrom, setLandFrom] = useState(null) // the map before the land was being typed: 2000 passes 200 on the way
  const [selected, setSelected] = useState(null)
  const [wind, setWind] = useState('summer')
  const [viewMode, setViewMode] = useState('both')
  const [names, setNames] = useState(true)
  const [nightChoice, setNightChoice] = useState(null)
  const dark = useDarkTheme()
  const night = nightChoice ?? dark

  const map = useMemo(() => (!own ? fresh : sizes.groups ? syncFlocks(own, sizes) : { ...own, items: settleAll(own.items, own.land, sizes) }), [own, fresh, sizes])
  const shown = draft ?? map
  const { land, items } = shown
  const issues = useMemo(() => mapIssues(items, land, sizes), [items, land, sizes])
  const fixes = issues.filter((i) => i.level === 'fix').length
  const looks = issues.length - fixes
  // Land that would hold all of this with every distance kept; worked out only when something is wrong.
  const bigger = useMemo(() => {
    if (draft || !mapIssues(map.items, map.land, sizes).some((i) => i.level === 'fix')) return null
    if (!mapIssues(arrange(map.items, map.land, sizes), map.land, sizes).some((i) => i.level === 'fix')) return null
    const best = landFor(map.items, sizes)
    return best.ok ? best : null
  }, [draft, map, sizes])

  const words = { t, num, shedName: mixed?.shedName }
  const nameOf = (id) => itemName(items, id, words)
  function change(next) {
    setPast((p) => [...p.slice(-19), own])
    setOwn(next)
    save(next)
    setDraft(null)
    setLandFrom(null)
  }
  function changeLand(next) {
    const base = landFrom ?? map
    const resized = resizeLand(base, next, sizes)
    if (!landFrom) setPast((p) => [...p.slice(-19), own])
    setLandFrom(base)
    setOwn(resized)
    save(resized)
    setDraft(null)
  }
  function undo() {
    const last = past[past.length - 1]
    setPast((p) => p.slice(0, -1))
    setOwn(last)
    save(last)
    setDraft(null)
    setLandFrom(null)
    setSelected(null)
  }
  const sheds = items.filter((it) => it.type === 'shed').length
  const edit = (id, patch) => change({ ...map, items: map.items.map((it) => (it.id === id ? settle({ ...it, ...patch }, land, sizes, sheds) : it)) })
  const chosen = items.find((it) => it.id === selected)
  const addable = FARM_TYPES_ON_MAP.filter((type) => !(mixed && type === 'shed') && items.filter((it) => it.type === type).length < MAP_MAX[type])

  const ponds = items.filter((it) => it.type === 'pond').length
  // Ducks that need a pond get it back at once, so their last pond cannot be deleted; without such ducks a pond keeps a size of its own.
  const pondStays = Boolean(mixed) && sizes.pondDecimal > 0 && ponds === 1
  const pondOwnSize = Boolean(mixed) && !(sizes.pondDecimal > 0)
  const noPond = sizes.pondDecimal > 0 && !items.some((it) => it.type === 'pond') // a map made before the ducks came
  function add(type) {
    const next = addToMap(map, type, sizes)
    change(next)
    setSelected(next.items[next.items.length - 1].id)
  }

  const issueText = (i) => textOf(i, items, words)

  useEffect(() => {
    if (!onMap || draft) return
    onMap({ map, issues: issues.map(issueText), names: items.map((it) => nameOf(it.id)) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, draft, sizes, language, onMap])

  const scene = useMemo(() => buildFarmScene({ map, sizes, wind, birdsOut: !night }), [map, sizes, wind, night])
  const shedName = mixed?.shedName
  const opts = useMemo(() => ({
    night,
    names,
    dims: false,
    north: t('fpCompassN'),
    format: (key, value) => {
      // The sheds of a mixed farm are numbered in the order of the flocks.
      if (key === 'shed' && shedName) return shedName(Object.keys(sizes.groups)[Math.max(0, value - 1)])
      const name = t(`fpFarmItem_${key}`)
      if (key === 'pond') return `${name} ${t('fpOutDecimal', { n: localDigits(value, language) })}`
      return value ? `${name} ${localDigits(value, language)}` : name
    },
  }), [t, language, night, names, sizes, shedName])

  const bird = FARM_TYPES.find((f) => f.id === farmType)
  return (
    <section className="blueprint-card fp-farm dark:bg-gray-800 dark:border-gray-700" aria-labelledby="fp-farm-title">
      <div className="fp-farm-head">
        <h2 id="fp-farm-title">{t(mixed ? 'fpMixMapTitle' : 'fpFarmTitle')}</h2>
        <p>{t(mixed ? 'fpMixMapIntro' : 'fpFarmIntro')}</p>
      </div>

      {!mixed && <div className="fp-farm-shed">
        <span>{t('fpFarmPer', { n: num(design.flockSize), bird: language === 'bn' ? bird?.labelBn : bird?.labelEn, l: num(design.lengthFt), w: num(design.widthFt) })}</span>
        <button type="button" className="fp-3d-btn" onClick={onEditShed}>{t('fpFarmEditShed')}</button>
      </div>}

      <div className="blueprint-controls-grid">
        <PlannerNumberField id="fp-land-l" label={t('fpLandL')} value={land.l} onChange={(v) => changeLand({ ...land, l: v })} spec={LAND_FIELD} unit={t('fpFt')} />
        <PlannerNumberField id="fp-land-w" label={t('fpLandW')} value={land.w} onChange={(v) => changeLand({ ...land, w: v })} spec={LAND_FIELD} unit={t('fpFt')} />
      </div>

      <div className="fp-farm-bar">
        <strong>{t('fpLandArea', { n: num(landDecimal(land)) })}</strong>
        <div className="blueprint-view-pills" role="group" aria-label={t('fpFarmTitle')}>
          {[['both', '2D + 3D'], ['2d', '2D'], ['3d', '3D']].map(([mode, label]) => (
            <button key={mode} type="button" className={viewMode === mode ? 'is-active' : undefined} aria-pressed={viewMode === mode} onClick={() => setViewMode(mode)}>{label}</button>
          ))}
        </div>
      </div>

      <div className={`fp-farm-status ${fixes ? 'is-fix' : looks ? 'is-look' : 'is-ok'}`} role="status">
        {fixes || looks ? <AlertTriangle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
        <span>{fixes ? t('fpFarmFix', { n: num(fixes) }) : looks ? t('fpFarmLook', { n: num(looks) }) : t('fpFarmOk')}</span>
      </div>

      {viewMode !== '3d' && (
        <>
          <FarmMap2D
            map={shown}
            sizes={sizes}
            issues={issues}
            selected={selected}
            wind={wind}
            nameOf={nameOf}
            onSelect={setSelected}
            onMove={(id, x, y) => {
              moving.current = { ...map, items: map.items.map((it) => (it.id === id ? settle({ ...it, x, y }, land, sizes, sheds) : it)) }
              setDraft(moving.current)
            }}
            onDrop={(cancelled) => {
              if (cancelled || !moving.current) setDraft(null)
              else change(moving.current)
              moving.current = null
            }}
          />
          {chosen ? (
            <div className="fp-farm-chosen">
              <strong>{nameOf(chosen.id)}</strong>
              <div className="fp-farm-actions">
                {TURNS.includes(chosen.type) && (
                  <button type="button" className="fp-3d-btn" onClick={() => edit(chosen.id, { rot: !chosen.rot })}><RotateCw size={16} aria-hidden="true" /><span>{t('fpFarmRotate')}</span></button>
                )}
                {!(chosen.type === 'shed' && (mixed || sheds === 1)) && !(chosen.type === 'pond' && pondStays) && (
                  <button type="button" className="fp-3d-btn is-danger" onClick={() => {
                    setSelected(null)
                    change({ ...map, items: map.items.filter((it) => it.id !== chosen.id) })
                  }}><Trash2 size={16} aria-hidden="true" /><span>{t('fpFarmDelete')}</span></button>
                )}
              </div>
              {chosen.type === 'pond' && (
                <PlannerNumberField key={chosen.id} id="fp-farm-pond" label={t('fpFarmPondSize')} value={chosen.dec ?? 0} onChange={(v) => {
                  if (v > 0 || !pondOwnSize) edit(chosen.id, { dec: v > 0 ? v : undefined })
                }} spec={PLANNER_FIELDS.ownPondDecimal} unit={t('fpDecimalUnit')} hint={pondOwnSize ? undefined : t(sizes.pondDecimal > 0 ? 'fpFarmPondHint' : 'fpFarmPondHintAny')} />
              )}
            </div>
          ) : <p className="fp-3d-hint">{t('fpFarmHint')}</p>}
        </>
      )}

      {issues.length > 0 && (
        <ul className="fp-farm-issues">
          {issues.slice(0, 8).map((i) => (
            <li key={`${i.kind}-${i.rule ?? ''}-${i.a}-${i.b}-${i.season ?? ''}`} className={`is-${i.level}`}>
              <button type="button" onClick={() => setSelected(i.a)}>{issueText(i)}</button>
            </li>
          ))}
          {issues.length > 8 && <li className="is-more">{t('fpFarmMore', { n: num(issues.length - 8) })}</li>}
        </ul>
      )}
      {noPond && (
        <div className="fp-farm-bigger">
          <span>{t('fpFarmNoPond')}</span>
          <button type="button" className="fp-3d-btn" onClick={() => add('pond')}>{t('fpFarmAddPond')}</button>
        </div>
      )}
      {bigger && (
        <div className="fp-farm-bigger">
          <span>{t('fpFarmSmall', { n: num(landDecimal(bigger.land)) })}</span>
          <button type="button" className="fp-3d-btn" onClick={() => change({ land: bigger.land, items: bigger.items })}>{t('fpFarmGrow', { l: num(bigger.land.l), w: num(bigger.land.w) })}</button>
        </div>
      )}

      <div className="fp-farm-actions">
        <button type="button" className="fp-3d-btn is-active" onClick={() => change({ ...map, items: arrange(map.items, land, sizes) })}><Wand2 size={16} aria-hidden="true" /><span>{t('fpFarmArrange')}</span></button>
        <button type="button" className="fp-3d-btn" disabled={!past.length} onClick={undo}><Undo2 size={16} aria-hidden="true" /><span>{t('fpFarmUndo')}</span></button>
        <button type="button" className="fp-3d-btn" disabled={!own} onClick={() => {
          setSelected(null)
          change(null)
        }}><RotateCcw size={16} aria-hidden="true" /><span>{t('fpFarmReset')}</span></button>
      </div>
      <p className="fp-3d-hint">{t('fpFarmArrangeHint')}</p>

      {addable.length > 0 && (
        <div className="fp-farm-add">
          <span className="blueprint-control-label" id="fp-farm-add">{t('fpFarmAdd')}</span>
          <div className="fp-farm-actions" role="group" aria-labelledby="fp-farm-add">
            {addable.map((type) => (
              <button key={type} type="button" className="fp-3d-btn" onClick={() => add(type)}><Plus size={16} aria-hidden="true" /><span>{t(`fpFarmItem_${type}`)}</span></button>
            ))}
          </div>
        </div>
      )}

      <div className="fp-farm-wind">
        <span className="blueprint-control-label" id="fp-farm-wind"><Wind size={15} aria-hidden="true" /> {t('fpWindTitle')}</span>
        <div className="fp-seg" role="radiogroup" aria-labelledby="fp-farm-wind">
          {['summer', 'winter'].map((s) => (
            <button key={s} type="button" role="radio" aria-checked={wind === s} className={wind === s ? 'is-active' : undefined} onClick={() => setWind(s)}>{t(`fpWind_${s}`)}</button>
          ))}
        </div>
      </div>

      {viewMode !== '2d' && (
        <Orbit3D
          scene={scene}
          opts={opts}
          title={t('fpFarm3d')}
          size={`${num(land.l)} × ${num(land.w)} ${t('fpFt')}`}
          aria={t('fpFarmAria', { n: num(items.length), l: num(land.l), w: num(land.w) })}
          hint={t('fpFarm3dHint')}
          presets={['reset', 'top']}
          toggles={[
            ['names', t('fpShowNames'), Tag, names, () => setNames((on) => !on)],
            ['night', night ? t('fpNight') : t('fpDay'), night ? Moon : Sun, night, () => setNightChoice(!night)],
          ]}
        />
      )}

      <details className="fp-extras fp-out-rules">
        <summary>{t('fpFarmRules')}</summary>
        <ul>
          {mixed && MIXED_RULES.map((r) => <li key={r.id}>{t(`fpMapRule_${r.id}`, { n: num(r.need) })}</li>)}
          {MAP_RULES.map((r) => <li key={r.id}>{t(`fpMapRule_${r.id}`, { n: num(r.need) })}</li>)}
          {['wind', 'store', 'fixed'].map((id) => <li key={id}>{t(`fpMapTip_${id}`)}</li>)}
        </ul>
        <small>{t('fpFarmSource')} {t('fpProvisional')}.</small>
      </details>
    </section>
  )
}
