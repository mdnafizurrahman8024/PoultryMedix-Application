import { useMemo, useState } from 'react'
import { Sparkles, Wind } from 'lucide-react'
import {
  FARM_TYPES,
  FLOCK_SIZE_PRESETS,
  calculateShedDesign,
} from '../lib/farmBlueprintData.js'
import { useLanguage } from '../context/useLanguage.js'
import { localDigits } from '../lib/plural.js'
import { PLANNER_FIELDS } from '../lib/plannerNumber.js'
import { AIR_SPACE_PER_BIRD_CFT } from '../lib/provisionalLectureStandards.js'
import { BIRD_STAGES } from '../lib/shedBirds.js'
import { plannerWeather, shedClimate } from '../lib/shedClimate.js'
import { normalizeSystem, outdoorPlan, pondDrawing } from '../lib/rearingSystem.js'
import { SHED_PALETTE, birdMarkerCount } from '../lib/shed3dScene.js'
import {
  VENTILATION_MODES,
  airSpacePerBird,
  airSpaceStatus,
  defaultVentilationMode,
  normalizeVentilationMode,
  padLayout,
  ventilationPlan,
} from '../lib/shedVentilation.js'
import PlannerNumberField from './planner/PlannerNumberField.jsx'
import { OutdoorCard, SystemPicker, YardMap2D } from './planner/RearingPanel.jsx'
import Shed3DView from './planner/Shed3DView.jsx'
import ShedClimateBar from './planner/ShedClimateBar.jsx'
import ShedInsights from './planner/ShedInsights.jsx'
import { usePlannerViewMode } from './planner/usePlannerViewMode.js'

function FloorPlan2D({ design, isBn, ventMode, drinkerType, t }) {
  const isEc = design.activeType === 'ec'
  const plan = ventilationPlan(ventMode)
  const num = (v) => localDigits(v, isBn ? 'bn' : 'en')

  // Scaled shed box inside SVG: preserve aspect ratio cleanly within max 440x155 box
  const maxBoxW = 430
  const maxBoxH = 152
  const aspect = design.widthFt / Math.max(design.lengthFt, 1)
  const drawW = maxBoxW
  const drawH = Math.min(maxBoxH, Math.max(88, Math.round(drawW * aspect * 1.45)))
  const startX = 104
  const startY = Math.round((300 - drawH) / 2) + 8

  const vestibuleW = 38
  const interiorX = startX + vestibuleW
  const interiorW = drawW - vestibuleW - 8
  // Pads: outside the west end wall on both sides of the door, the rest on both side walls.
  const pads = isEc && ventMode === 'extraction' ? padLayout({ ...design, padSqFt: design.coolingPadSqFt }) : null
  const padEndH = pads ? Math.min(drawH * 0.4, (pads.endWidthFt / design.widthFt) * drawH) : 0
  // In the tunnel shed the entry takes only the middle: a store room there would block the pads.
  const entryH = pads ? Math.max(34, drawH - 2 * padEndH - 16) : drawH
  const padSideW = pads ? (pads.sideLengthFt / design.lengthFt) * drawW : 0

  // Visual sample counts for crisp blueprint layout (proportional, never cluttered)
  const visibleBrooders = Math.min(4, Math.max(1, Math.min(design.brooderGuardsCount, 4)))
  const visibleCols = Math.min(8, Math.max(3, Math.ceil(design.feedersCount / 6)))

  return (
    <figure className="blueprint-svg-card dark:bg-gray-900 dark:border-gray-700">
      <figcaption className="blueprint-svg-caption dark:text-gray-200">
        <span>{isBn ? '২ডি আর্কিটেকচারাল ফ্লোর প্ল্যান (পূর্ব–পশ্চিম অক্ষ)' : '2D Architectural Floor Plan (East–West Axis)'}</span>
        <strong>
          {num(`${design.lengthFt} × ${design.widthFt} × ${design.wallHeightFt}/${design.ridgeHeightFt}`)} {t('fpFt')} ({num(design.totalAreaSqFt.toLocaleString())} {t('fpSqFt')})
        </strong>
      </figcaption>

      <svg
        viewBox="0 0 640 330"
        className="blueprint-svg-canvas"
        role="img"
        aria-label={
          isBn
            ? `দৈর্ঘ্য ${design.lengthFt} ফু, প্রস্থ ${design.widthFt} ফু ও উচ্চতা ${design.wallHeightFt}-${design.ridgeHeightFt} ফুটের ২ডি শেড ফ্লোর প্ল্যান`
            : `2D poultry shed floor plan, ${design.lengthFt} ft L by ${design.widthFt} ft W, wall height ${design.wallHeightFt} ft and ridge ${design.ridgeHeightFt} ft`
        }
      >
        {/* Background blueprint grid */}
        <defs>
          <pattern id="bp-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="currentColor" strokeOpacity="0.06" strokeWidth="1" />
          </pattern>
          <marker id="air-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
            <path d="M 0 0 L 6 3 L 0 6 z" fill="#0284c7" />
          </marker>
        </defs>
        <rect x="0" y="0" width="640" height="330" rx="10" fill="url(#bp-grid)" />

        {/* East-West Sun-Safe Orientation Compass */}
        <g transform="translate(566, 48)">
          <circle cx="0" cy="0" r="24" fill="none" stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="3 2" />
          <path d="M 0 -19 L 4 -5 L 0 -8 L -4 -5 Z" fill="#dc2626" />
          <path d="M 0 19 L 4 5 L 0 8 L -4 5 Z" fill="#64748b" />
          <path d="M -20 0 L 20 0" stroke="#0f766e" strokeWidth="1.5" />
          <text x="0" y="-27" textAnchor="middle" fontSize="10" fontWeight="800" fill="#dc2626">N</text>
          <text x="0" y="34" textAnchor="middle" fontSize="9" fontWeight="700" fill="#64748b">S</text>
          <text x="-29" y="3" textAnchor="middle" fontSize="10" fontWeight="800" fill="#0f766e">W</text>
          <text x="29" y="3" textAnchor="middle" fontSize="10" fontWeight="800" fill="#0f766e">E</text>
        </g>

        {/* Sun arc note */}
        <text x="320" y="24" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#64748b">
          {isBn
            ? 'পূর্ব ↔ পশ্চিম লম্বা অক্ষ (সরাসরি রোদ এড়াতে উত্তর–দক্ষিণে জালি)'
            : 'East ↔ West Long Axis (Blocks Direct Morning/Afternoon Sun Inside Shed)'}
        </text>

        {/* Top Length Dimension Line */}
        <g>
          <line x1={startX} y1={startY - 16} x2={startX + drawW} y2={startY - 16} stroke="#15803d" strokeWidth="1.5" />
          <line x1={startX} y1={startY - 22} x2={startX} y2={startY - 10} stroke="#15803d" strokeWidth="1.5" />
          <line x1={startX + drawW} y1={startY - 22} x2={startX + drawW} y2={startY - 10} stroke="#15803d" strokeWidth="1.5" />
          <rect x={startX + drawW / 2 - 78} y={startY - 26} width="156" height="18" rx="4" fill="#f0fdf4" stroke="#86efac" />
          <text x={startX + drawW / 2} y={startY - 14} textAnchor="middle" fontSize="10" fontWeight="800" fill="#166534">
            {isBn ? `দৈর্ঘ্য: ${num(design.lengthFt)} ফু (${num(design.lengthM)} মি)` : `L: ${design.lengthFt} ft (${design.lengthM} m)`}
          </text>
        </g>

        {/* Left Width Dimension Line */}
        <g>
          <line x1={startX - 18} y1={startY} x2={startX - 18} y2={startY + drawH} stroke="#15803d" strokeWidth="1.5" />
          <line x1={startX - 24} y1={startY} x2={startX - 12} y2={startY} stroke="#15803d" strokeWidth="1.5" />
          <line x1={startX - 24} y1={startY + drawH} x2={startX - 12} y2={startY + drawH} stroke="#15803d" strokeWidth="1.5" />
          <rect x="10" y={startY + drawH / 2 - 14} width="74" height="28" rx="4" fill="#f0fdf4" stroke="#86efac" />
          <text x="47" y={startY + drawH / 2 - 2} textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#166534">
            {isBn ? `প্রস্থ: ${num(design.widthFt)} ফু` : `W: ${design.widthFt} ft`}
          </text>
          <text x="47" y={startY + drawH / 2 + 10} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#15803d">
            ({design.widthM} m)
          </text>
        </g>

        {/* Outer Roof Overhang shadow */}
        {!isEc && (
          <rect
            x={startX - 5}
            y={startY - 7}
            width={drawW + 10}
            height={drawH + 14}
            rx="6"
            fill="none"
            stroke="#94a3b8"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
        )}

        {/* Main Shed Slab */}
        <rect
          x={startX}
          y={startY}
          width={drawW}
          height={drawH}
          rx="4"
          fill={isEc ? '#f8fafc' : '#fcfdf9'}
          stroke={isEc ? '#1e293b' : '#334155'}
          strokeWidth="2.5"
        />

        {/* Open-sided wire-mesh wall highlight on North/South walls */}
        {!isEc && (
          <>
            <line x1={startX + vestibuleW} y1={startY} x2={startX + drawW - 6} y2={startY} stroke="#16a34a" strokeWidth="3.5" strokeDasharray="7 3" />
            <line x1={startX + vestibuleW} y1={startY + drawH} x2={startX + drawW - 6} y2={startY + drawH} stroke="#16a34a" strokeWidth="3.5" strokeDasharray="7 3" />
          </>
        )}

        {/* West Entry Biosecurity Footbath & Feed Store Vestibule */}
        <rect x={startX} y={startY + (drawH - entryH) / 2} width={vestibuleW} height={entryH} fill="#fef3c7" stroke="#d97706" strokeWidth="1.2" />
        <rect x={startX + 4} y={startY + drawH / 2 - 14} width="28" height="28" rx="3" fill="#bbf7d0" stroke="#15803d" strokeWidth="1" />
        <text
          x={startX + 19}
          y={startY + drawH / 2 + 3}
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="800"
          fill="#14532d"
        >
          DIP
        </text>
        {!pads && (
          <text x={startX + 19} y={startY + 14} textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#92400e">
            {isBn ? 'স্টোর' : 'FEED'}
          </text>
        )}

        {/* EC cooling pads (air-intake end, west); fans where the ventilation mode puts them (east exhaust / west supply) */}
        {pads && [
          [startX - 9, startY + 4, 8, padEndH],
          [startX - 9, startY + drawH - 4 - padEndH, 8, padEndH],
          ...(padSideW > 4 ? [[startX + 4, startY - 9, padSideW, 8], [startX + 4, startY + drawH + 1, padSideW, 8]] : []),
        ].map(([x, y, w, h], i) => (
          <rect key={`pad-${i}`} x={x} y={y} width={w} height={h} rx="2" fill="#06b6d4" stroke="#0e7490" strokeWidth="1" />
        ))}
        {plan.fans === 'east' && (
          <>
            <rect x={startX + drawW - 8} y={startY + 12} width="8" height={drawH - 24} rx="2" fill="#334155" />
            <text x={startX + drawW + 10} y={startY + drawH / 2 - 4} fontSize="8.5" fontWeight="800" fill="#1e293b">
              {design.activeType === 'ec' ? design.exhaustFansCount : design.roofFansCount}× {t('fpLegendFans')}
            </text>
          </>
        )}
        {plan.fans === 'west' && (
          <>
            <rect x={startX + vestibuleW + 6} y={startY + 12} width="8" height={drawH - 24} rx="2" fill="#334155" />
            <text x={startX - 4} y={startY + drawH + 16} fontSize="8.5" fontWeight="800" fill="#1e293b">
              {design.activeType === 'ec' ? design.exhaustFansCount : design.roofFansCount}× {t('fpLegendFans')}
            </text>
          </>
        )}

        {/* Brooder Guard Rings (dashed orange rings in clean brooding zone) */}
        {Array.from({ length: visibleBrooders }).map((_, idx) => {
          const rx = interiorX + (interiorW / (visibleBrooders + 1)) * (idx + 1)
          const ry = startY + drawH / 2
          const r = Math.min(26, drawH * 0.24)
          return (
            <circle
              key={`bg-${idx}`}
              cx={rx}
              cy={ry}
              r={r}
              fill="rgba(251, 146, 60, 0.08)"
              stroke="#ea580c"
              strokeWidth="1.4"
              strokeDasharray="4 3"
            />
          )
        })}

        {/* Feeder & Drinker Rows */}
        {Array.from({ length: visibleCols }).map((_, cIdx) => {
          const x = interiorX + 18 + (cIdx * (interiorW - 34)) / Math.max(visibleCols - 1, 1)
          const topY = startY + drawH * 0.24
          const midY = startY + drawH * 0.5
          const botY = startY + drawH * 0.76
          return (
            <g key={`col-${cIdx}`}>
              <circle cx={x} cy={topY} r="5" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
              {drinkerType !== 'nipple' && <circle cx={x} cy={midY} r="4.5" fill="#38bdf8" stroke="#0369a1" strokeWidth="1" />}
              <circle cx={x} cy={botY} r="5" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
            </g>
          )
        })}
        {drinkerType === 'nipple' && [0.38, 0.62].map((ratio) => (
          <g key={`nipple-${ratio}`}>
            <line x1={interiorX + 10} y1={startY + drawH * ratio} x2={startX + drawW - 12} y2={startY + drawH * ratio} stroke="#1d4ed8" strokeWidth="2" />
            {Array.from({ length: 12 }).map((_, i) => (
              <circle key={i} cx={interiorX + 14 + (i * (interiorW - 26)) / 11} cy={startY + drawH * ratio} r="1.8" fill="#38bdf8" />
            ))}
          </g>
        ))}

        {/* Airflow for the active ventilation mode (plan view; ⊙ = air leaving up through the roof) */}
        {plan.arrows.map((path, idx) => (
          <polyline
            key={`air-${ventMode}-${idx}`}
            points={path.map(([u, v]) => `${interiorX + u * interiorW},${startY + v * drawH}`).join(' ')}
            fill="none"
            stroke="#0284c7"
            strokeWidth="1.9"
            strokeLinejoin="round"
            className="blueprint-airflow-line"
            markerEnd="url(#air-arrow)"
          />
        ))}
        {plan.ducts.map(([u, v], idx) => (
          <rect key={`duct-${idx}`} x={interiorX + u * interiorW - 6} y={startY + v * drawH - 6} width="12" height="12" rx="2" fill="#e2e8f0" stroke="#64748b" strokeWidth="1.2" />
        ))}
        {plan.up.map(([u, v], idx) => (
          <g key={`up-${idx}`}>
            <circle cx={interiorX + u * interiorW} cy={startY + v * drawH} r="6.5" fill="#e0f2fe" stroke="#0284c7" strokeWidth="1.4" />
            <circle cx={interiorX + u * interiorW} cy={startY + v * drawH} r="2" fill="#0284c7" />
          </g>
        ))}

        {/* Elevation / Height Callout Strip inside 2D Blueprint */}
        <g transform={`translate(${startX + drawW / 2 - 128}, 264)`}>
          <rect x="0" y="0" width="256" height="20" rx="5" fill="#ecfdf5" stroke="#6ee7b7" />
          <text x="128" y="13.5" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#065f46">
            {isBn
              ? `উচ্চতা: পাশ ${num(design.wallHeightFt)} ফু · মাঝের চূড়া ${num(design.ridgeHeightFt)} ফু`
              : `Height (Elevation): Side ${design.wallHeightFt} ft · Center Ridge ${design.ridgeHeightFt} ft`}
          </text>
        </g>

        {/* Bottom key inside the SVG: symbols only — the counts are listed once under the views */}
        <g transform="translate(96, 306)">
          <circle cx="8" cy="0" r="5" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
          <text x="18" y="3" fontSize="9.5" fontWeight="700" fill="#475569">{t('fpLegendFeeders')}</text>
          <circle cx="116" cy="0" r="4.5" fill="#38bdf8" stroke="#0369a1" strokeWidth="1" />
          <text x="125" y="3" fontSize="9.5" fontWeight="700" fill="#475569">
            {drinkerType === 'nipple' ? t('fpDrinkerNipple') : t('fpDrinkerBell')}
          </text>
          <circle cx="228" cy="0" r="6" fill="none" stroke="#ea580c" strokeWidth="1.5" strokeDasharray="3 2" />
          <text x="239" y="3" fontSize="9.5" fontWeight="700" fill="#475569">{t('fpLegendBrooders')}</text>
          <line x1="330" y1="0" x2="350" y2="0" stroke="#0284c7" strokeWidth="2" markerEnd="url(#air-arrow)" />
          <text x="356" y="3" fontSize="9.5" fontWeight="700" fill="#0369a1">{t(`fpVent_${ventMode}`)}</text>
        </g>
      </svg>
    </figure>
  )
}

export default function ShedBlueprintVisualizer({
  flockSize,
  onFlockSizeChange,
  farmType,
  onFarmTypeChange,
  isBn,
  liveWeather,
  onRefreshWeather,
  shedMode, // 'auto' | 'open' | 'ec'; these three belong to the page: the farm map uses them too
  onShedModeChange: setShedMode,
  systemChoice, // closed | semi | pond (ducks)
  onSystemChange: setSystemChoice,
  ownPond, // the farmer's pond in decimals, 0 = none given
  onOwnPondChange: setOwnPond,
}) {
  const { t } = useLanguage()
  const num = (v) => localDigits(v, isBn ? 'bn' : 'en')
  const [viewMode, setViewMode] = useState('both') // 'both' | '2d' | '3d'
  const [drinkerType, setDrinkerType] = useState('bell') // 'bell' | 'nipple'
  const [ventChoice, setVentChoice] = useState(null) // null = default for the shed type
  const [insightMode, setInsightMode] = usePlannerViewMode('shed')
  // null = follow the recommended count for the flock; a number = the farmer's own equipment.
  const [feedersOverride, setFeedersOverride] = useState(null)
  const [drinkersOverride, setDrinkersOverride] = useState(null)
  const [feederType, setFeederType] = useState('round') // 'round' | 'linear'
  const [layerColor, setLayerColor] = useState('brown') // 'brown' | 'white'
  const [stage, setStage] = useState(2) // 0 brooding · 1 growing · 2 ready for market / laying
  // null = follow the live weather of the farm; { tempC, humidity } = the farmer's own numbers.
  const [ownWeather, setOwnWeather] = useState(null)
  const weather = plannerWeather(ownWeather, liveWeather)
  const { tempC: outsideTemp, humidity } = weather
  const [shedChecked, setShedChecked] = useState(() => new Set())

  function toggleShedItem(id) {
    setShedChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const system = normalizeSystem(systemChoice, farmType)
  const design = useMemo(
    () => calculateShedDesign({ flockSize, farmType, shedMode, system }),
    [flockSize, farmType, shedMode, system]
  )
  const outdoor = useMemo(
    () => outdoorPlan({ system, farmType, flock: design.flockSize, lengthFt: design.lengthFt, widthFt: design.widthFt, ownPondDecimal: ownPond }),
    [system, farmType, design, ownPond]
  )
  const pond = useMemo(() => pondDrawing(outdoor), [outdoor])

  const openComparison = useMemo(
    () => calculateShedDesign({ flockSize, farmType, shedMode: 'open' }),
    [flockSize, farmType]
  )
  const ecComparison = useMemo(
    () => calculateShedDesign({ flockSize, farmType, shedMode: 'ec' }),
    [flockSize, farmType]
  )

  const isRecommendedEc = design.recommendedType === 'ec'
  const feeders = feedersOverride ?? design.feedersCount
  const drinkers = drinkersOverride ?? design.drinkersCount
  const isEc = design.activeType === 'ec'
  const ventMode = normalizeVentilationMode(ventChoice, design.activeType)
  const defaultVent = defaultVentilationMode(design.activeType)
  const shownDrinkers = drinkerType === 'nipple' ? design.nippleDrinkersCount : drinkers
  const fans = isEc ? design.exhaustFansCount : design.roofFansCount
  const ageDays = (BIRD_STAGES[farmType] ?? BIRD_STAGES.Broiler)[stage]
  const climate = useMemo(
    () => shedClimate({ species: farmType, ageDays, tempC: outsideTemp, humidity, type: design.activeType, fans, ventMode }),
    [farmType, ageDays, outsideTemp, humidity, design.activeType, fans, ventMode]
  )
  // Air space = shed volume (gable roof included) ÷ birds; guarded against 0 / NaN.
  const airSpace = airSpacePerBird(design, flockSize)
  const airStatus = airSpaceStatus(airSpace)
  const airRange = { min: num(AIR_SPACE_PER_BIRD_CFT.value.min), max: num(AIR_SPACE_PER_BIRD_CFT.value.max) }
  const markers = birdMarkerCount(flockSize)
  const birdsPerDot = markers > 0 ? Math.round((flockSize / markers) * 10) / 10 : 0
  const areaM2 = Number.isFinite(design.totalAreaSqM) ? design.totalAreaSqM : Math.round(design.totalAreaSqFt * 0.0929 * 10) / 10

  return (
    <section className="blueprint-card dark:bg-gray-800 dark:border-gray-700" aria-labelledby="shed-blueprint-heading">
      <div className="blueprint-section-head">
        <div>
          <span className="veterinary-kicker">
            {isBn ? '১ · ২ডি ফ্লোর প্ল্যান ও ৩৬০° থ্রিডি শেড' : '1 · INTERACTIVE 2D & 360° 3D SHED ARCHITECT'}
          </span>
          <h2 id="shed-blueprint-heading">
            {isBn ? 'আধুনিক পোল্ট্রি শেড নকশা ও সরঞ্জামের হিসাব' : '2D Architectural Floor Plan & 3D Shed Visualizer'}
          </h2>
          <p>
            {isBn
              ? 'পাখির সংখ্যা ও জাত নির্বাচন করলে বাংলাদেশ DLS ও Cobb/Aviagen স্ট্যান্ডার্ড অনুযায়ী মাপ, বায়ুপ্রবাহ ও সরঞ্জাম স্বয়ংক্রিয়ভাবে হিসাব হবে।'
              : 'Select flock size and species for exact dimensions, East–West orientation, airflow dynamics, and Cobb/Aviagen/DLS equipment counts.'}
          </p>
        </div>

      </div>

      {/* Controls: Target Flock Size + Farm Type */}
      <div className="blueprint-controls-grid">
        <div>
          <PlannerNumberField
            id="custom-flock-size-input"
            label={t('fpFlockSize')}
            value={flockSize}
            onChange={onFlockSizeChange}
            spec={PLANNER_FIELDS.flockSize}
            unit={t('fpBirdsUnit')}
            presets={FLOCK_SIZE_PRESETS}
            hint={t('fpFlockHint')}
          />
        </div>

        <div>
          <span className="blueprint-control-label">
            {isBn ? 'খামারের ধরন / প্রজাতি (Farm Type)' : 'Farm Type / Species'}
          </span>
          <div className="blueprint-chip-row" role="radiogroup" aria-label="Farm Type">
            {FARM_TYPES.map((ft) => (
              <button
                key={ft.id}
                type="button"
                role="radio"
                aria-checked={farmType === ft.id}
                className={`blueprint-chip${farmType === ft.id ? ' is-active' : ''}`}
                onClick={() => onFarmTypeChange(ft.id)}
              >
                {isBn ? ft.labelBn : ft.labelEn}
              </button>
            ))}
          </div>
        </div>
      </div>

      <SystemPicker system={system} farmType={farmType} onChange={(s) => {
        setSystemChoice(s)
        setVentChoice(null)
      }} />

      {/* Smart Scale Recommendation + Manual Toggle: only a closed shed can be an EC shed */}
      {!outdoor && <div className="blueprint-recommend-bar dark:bg-gray-900/70 dark:border-gray-700">
        <div className="blueprint-recommend-copy">
          <Sparkles size={16} aria-hidden="true" className="shrink-0 text-emerald-700 dark:text-emerald-400" />
          <div>
            <strong>
              {isBn ? 'স্মার্ট স্কেল পরামর্শ: ' : 'Smart Scale Recommendation: '}
              {isRecommendedEc
                ? (isBn ? 'ইসি / টানেল নিয়ন্ত্রিত শেড (≥ ২,৫০০ পাখি)' : 'EC / Tunnel Controlled Shed (≥ 2,500 birds)')
                : (isBn ? 'খোলামেলা প্রাকৃতিক বায়ুচলাচল শেড (< ২,৫০০ পাখি)' : 'Open-Sided Natural Ventilation Shed (< 2,500 birds)')}
            </strong>
            <p>
              {isRecommendedEc
                ? (isBn
                    ? `বড় ব্যাচের (${num(flockSize)} পাখি) হিট-স্ট্রেস কমাতে ইসি/টানেল শেড উত্তম; চাইলে নিচের বাটনে খোলা শেডের সাথে তুলনা করতে পারেন।`
                    : `Recommended for commercial heat control at ${flockSize.toLocaleString()} birds. Toggle below to compare Open-Sided vs. EC dimensions.`)
                : (isBn
                    ? `নতুন ও মাঝারি উদ্যোক্তাদের (${num(flockSize)} পাখি) জন্য কম খরচে ও বিদ্যুৎ সাশ্রয়ী খোলামেলা প্রাকৃতিক শেড সবচেয়ে উপযোগী।`
                    : `Lower build cost and electrical resilience for ${flockSize.toLocaleString()} birds. Toggle below to compare with EC / Tunnel specs.`)}
            </p>
          </div>
        </div>

        <div className="blueprint-mode-toggle" role="group" aria-label={isBn ? 'শেডের ধরন তুলনা' : 'Shed Design Mode'}>
          {[
            ['auto', isBn ? 'প্রস্তাবিত (Auto)' : 'Auto Recommended'],
            ['open', isBn ? 'খোলামেলা প্রাকৃতিক' : 'Open-Sided Natural'],
            ['ec', isBn ? 'ইসি / টানেল শেড' : 'EC / Tunnel'],
          ].map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={shedMode === mode ? 'is-active' : undefined}
              onClick={() => {
                setShedMode(mode)
                setVentChoice(null)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>}

      {outdoor && <OutdoorCard plan={outdoor} design={design} farmType={farmType} ownPond={ownPond} onOwnPondChange={setOwnPond} />}

      {/* Compact header strip: shed + size + axis, drinker type, air space and the view switch */}
      <div className="fp-strip">
        <div className="fp-strip-main">
          <strong>
            {isEc ? t('fpShedEc') : t('fpShedOpen')} · {num(design.lengthFt)} × {num(design.widthFt)} ft ({num(design.lengthM)} × {num(design.widthM)} m)
          </strong>
          <span>
            {num(design.totalAreaSqFt.toLocaleString())} ft² ({num(areaM2)} m²) · {num(design.sqFtPerBird)} ft²/{isBn ? 'পাখি' : 'bird'} · {t('fpEwAxis')}
          </span>
        </div>
        <div className="fp-strip-controls">
          <div className="fp-seg" role="radiogroup" aria-label={t('fpDrinkerType')}>
            {[['bell', t('fpDrinkerBell')], ['nipple', t('fpDrinkerNipple')]].map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={drinkerType === id} className={drinkerType === id ? 'is-active' : undefined} onClick={() => setDrinkerType(id)}>
                {label}
              </button>
            ))}
          </div>
          <span className={`fp-air-badge is-${airStatus}`} title={t('fpProvisional')}>
            <Wind size={13} aria-hidden="true" />
            {t('fpAirSpace')}: {airSpace == null ? t('fpAirSpaceNone') : t('fpAirSpaceValue', { n: num(airSpace) })}
          </span>
          <div className="blueprint-view-pills" role="group" aria-label={isBn ? 'ভিউ পরিবর্তন' : 'Visualizer layout'}>
            {[
              ['both', isBn ? '২ডি + ৩ডি' : '2D + 3D'],
              ['2d', '2D'],
              ['3d', '3D'],
            ].map(([mode, label]) => (
              <button key={mode} type="button" className={viewMode === mode ? 'is-active' : undefined} onClick={() => setViewMode(mode)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {airStatus !== 'unknown' && (
          <p className={`fp-air-note is-${airStatus}`}>
            {t(airStatus === 'low' ? 'fpAirSpaceLow' : airStatus === 'high' ? 'fpAirSpaceHigh' : 'fpAirSpaceOk', airRange)} · <em>{t('fpProvisional')}</em>
          </p>
        )}
      </div>

      {/* Ventilation mode bar: the 2D arrows and the 3D airflow follow it */}
      <div className="fp-vent">
        <span className="fp-vent-title" id="fp-vent-title">{t('fpVentTitle')}</span>
        <div className="fp-vent-scroll" role="radiogroup" aria-labelledby="fp-vent-title">
          {VENTILATION_MODES.map((mode) => (
            <button key={mode} type="button" role="radio" aria-checked={ventMode === mode} className={`fp-vent-chip${ventMode === mode ? ' is-active' : ''}`} onClick={() => setVentChoice(mode)}>
              {t(`fpVent_${mode}`)}
              {mode === defaultVent && <small> · {t('fpVentDefault')}</small>}
            </button>
          ))}
        </div>
        <p className="fp-vent-caption" aria-live="polite">
          {t(`fpVentCap_${ventMode}`)} <em>({t('fpProvisional')})</em>
        </p>
      </div>

      {/* The 3D shed, its weather right under it, then the 2D plan */}
      <div className="blueprint-visualizer-grid is-single">
        {(viewMode === 'both' || viewMode === '3d') && (
          <Shed3DView
            design={design}
            feeders={feeders}
            feederType={feederType}
            drinkers={shownDrinkers}
            drinkerType={drinkerType}
            ventMode={ventMode}
            species={farmType}
            ageDays={ageDays}
            layerColor={layerColor}
            climate={climate}
            outdoor={outdoor}
            pond={pond}
          />
        )}
        <ShedClimateBar
          species={farmType}
          stage={stage}
          onStageChange={setStage}
          layerColor={layerColor}
          onLayerColorChange={setLayerColor}
          feederType={feederType}
          onFeederTypeChange={setFeederType}
          weather={weather}
          onManual={setOwnWeather}
          hasLive={Boolean(liveWeather)}
          onRefreshWeather={onRefreshWeather}
          climate={climate}
          isEc={isEc}
        />
        {outdoor && (viewMode === 'both' || viewMode === '2d') && <YardMap2D plan={outdoor} design={design} pond={pond} />}
        {(viewMode === 'both' || viewMode === '2d') && <FloorPlan2D design={design} isBn={isBn} ventMode={ventMode} drinkerType={drinkerType} t={t} />}
      </div>

      {/* Equipment counts, listed once: the selected drinker type only */}
      <ul className="fp-legend fp-legend--unified">
        <li><i style={{ background: SHED_PALETTE.day.feeder }} />{t('fpLegendFeeders')}: {num(feeders)}</li>
        <li><i style={{ background: SHED_PALETTE.day.drinker }} />{drinkerType === 'nipple' ? t('fpLegendNipples') : t('fpLegendBell')}: {num(shownDrinkers)}</li>
        <li><i className="is-ring" style={{ borderColor: SHED_PALETTE.day.heat }} />{t('fpLegendBrooders')}: {num(design.brooderGuardsCount)}</li>
        <li><i style={{ background: SHED_PALETTE.day.fanHub }} />{t('fpLegendFans')}: {num(fans)}</li>
        <li><i style={{ background: SHED_PALETTE.day.footbath }} />{t('fpFootbath')}</li>
        {isEc && <li><i style={{ background: SHED_PALETTE.day.pad }} />{t('fpLegendPad', { n: num(design.coolingPadSqFt) })}</li>}
        {birdsPerDot > 0 && <li><i className="is-bird" />{t('fpLegendBirds', { n: num(birdsPerDot) })}</li>}
      </ul>
      <details className="fp-extras">
        <summary>{t('fpBroodingExtras')}</summary>
        <ul className="fp-legend">
          <li>{t('fpEquipChickTrays')}: {num(design.chickTraysCount)}</li>
          <li>{t('fpEquipChickDrinkers')}: {num(design.chickDrinkersCount)}</li>
          <li>{t('fpEquipBrooderGuards')}: {num(design.brooderGuardsCount)}</li>
          {!isEc && <li>{t('fpRoofOverhang', { n: num(design.overhangFt) })}</li>}
        </ul>
      </details>

      {/* Graphical meters or Text guidelines + tick-list for the shed design */}
      <ShedInsights
        mode={insightMode}
        onModeChange={setInsightMode}
        design={design}
        farmType={farmType}
        feeders={feeders}
        drinkers={drinkers}
        overridden={feedersOverride !== null || drinkersOverride !== null}
        onFeedersChange={setFeedersOverride}
        onDrinkersChange={setDrinkersOverride}
        onUseRecommended={() => {
          setFeedersOverride(null)
          setDrinkersOverride(null)
        }}
        outsideTemp={outsideTemp}
        onOutsideTempChange={(tempC) => setOwnWeather({ tempC, humidity })}
        climate={climate}
        checked={shedChecked}
        onToggle={toggleShedItem}
        isBn={isBn}
      />

      {/* Compact Side-by-Side Open-Sided vs EC Comparison Summary */}
      {!outdoor && <div className="blueprint-compare-note dark:bg-gray-900/40 dark:border-gray-700 dark:text-gray-300">
        <span>
          <strong>{isBn ? 'তুলনা: ' : 'Design Comparison: '}</strong>
          {isBn ? 'খোলামেলা শেড' : 'Open-Sided'}: {num(`${openComparison.lengthFt}×${openComparison.widthFt}`)} {t('fpFt')} ({num(openComparison.totalAreaSqFt)} {t('fpSqFt')}) ·{' '}
          {isBn ? 'ইসি / টানেল শেড' : 'EC Tunnel'}: {num(`${ecComparison.lengthFt}×${ecComparison.widthFt}`)} {t('fpFt')} ({num(ecComparison.totalAreaSqFt)} {t('fpSqFt')})
        </span>
        <small>
          {isBn
            ? 'সূত্র: প্রাণিসম্পদ অধিদপ্তর (DLS বাংলাদেশ) এবং Cobb / Aviagen হাউজিং ম্যানুয়াল'
            : 'Source: DLS Bangladesh & Cobb / Aviagen Housing Manuals'}
        </small>
      </div>}
    </section>
  )
}
