import { useMemo, useState } from 'react'
import { Compass, Info, Layers, Sparkles, Wind } from 'lucide-react'
import {
  FARM_TYPES,
  FLOCK_SIZE_PRESETS,
  calculateShedDesign,
} from '../lib/farmBlueprintData.js'
import { useLanguage } from '../context/useLanguage.js'
import { PLANNER_FIELDS } from '../lib/plannerNumber.js'
import PlannerNumberField from './planner/PlannerNumberField.jsx'
import Shed3DView from './planner/Shed3DView.jsx'
import ShedInsights from './planner/ShedInsights.jsx'
import { usePlannerViewMode } from './planner/usePlannerViewMode.js'

function FloorPlan2D({ design, isBn }) {
  const isEc = design.activeType === 'ec'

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

  // Visual sample counts for crisp blueprint layout (proportional, never cluttered)
  const visibleBrooders = Math.min(4, Math.max(1, Math.min(design.brooderGuardsCount, 4)))
  const visibleCols = Math.min(8, Math.max(3, Math.ceil(design.feedersCount / 6)))

  return (
    <figure className="blueprint-svg-card dark:bg-gray-900 dark:border-gray-700">
      <figcaption className="blueprint-svg-caption dark:text-gray-200">
        <span>{isBn ? '২ডি আর্কিটেকচারাল ফ্লোর প্ল্যান (পূর্ব–পশ্চিম অক্ষ)' : '2D Architectural Floor Plan (East–West Axis)'}</span>
        <strong>
          {design.lengthFt} × {design.widthFt} × {design.wallHeightFt}/{design.ridgeHeightFt} ft ({design.totalAreaSqFt.toLocaleString()} sq ft)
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
            {isBn ? `দৈর্ঘ্য: ${design.lengthFt} ফু (${design.lengthM} মি)` : `L: ${design.lengthFt} ft (${design.lengthM} m)`}
          </text>
        </g>

        {/* Left Width Dimension Line */}
        <g>
          <line x1={startX - 18} y1={startY} x2={startX - 18} y2={startY + drawH} stroke="#15803d" strokeWidth="1.5" />
          <line x1={startX - 24} y1={startY} x2={startX - 12} y2={startY} stroke="#15803d" strokeWidth="1.5" />
          <line x1={startX - 24} y1={startY + drawH} x2={startX - 12} y2={startY + drawH} stroke="#15803d" strokeWidth="1.5" />
          <rect x="10" y={startY + drawH / 2 - 14} width="74" height="28" rx="4" fill="#f0fdf4" stroke="#86efac" />
          <text x="47" y={startY + drawH / 2 - 2} textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#166534">
            {isBn ? `প্রস্থ: ${design.widthFt} ফু` : `W: ${design.widthFt} ft`}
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
        <rect x={startX} y={startY} width={vestibuleW} height={drawH} fill="#fef3c7" stroke="#d97706" strokeWidth="1.2" />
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
        <text
          x={startX + 19}
          y={startY + 14}
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="700"
          fill="#92400e"
        >
          {isBn ? 'স্টোর' : 'FEED'}
        </text>

        {/* EC Mode: Evaporative Cooling Pads (West) & Exhaust Tunnel Fans (East) */}
        {isEc && (
          <>
            <rect x={startX + vestibuleW - 3} y={startY + 10} width="8" height={drawH - 20} rx="2" fill="#06b6d4" stroke="#0e7490" strokeWidth="1" />
            <rect x={startX + drawW - 8} y={startY + 12} width="8" height={drawH - 24} rx="2" fill="#334155" />
            <text x={startX + drawW + 10} y={startY + drawH / 2 - 4} fontSize="8.5" fontWeight="800" fill="#1e293b">
              {design.exhaustFansCount}× Fans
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
              <circle cx={x} cy={midY} r="4.5" fill="#38bdf8" stroke="#0369a1" strokeWidth="1" />
              <circle cx={x} cy={botY} r="5" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
            </g>
          )
        })}

        {/* Animated Airflow Vectors */}
        {isEc ? (
          // Longitudinal tunnel ventilation (West Cooling Pad -> East Exhaust Fans)
          <>
            {[0.28, 0.5, 0.72].map((ratio, idx) => {
              const ay = startY + drawH * ratio
              return (
                <line
                  key={`ec-air-${idx}`}
                  x1={interiorX + 6}
                  y1={ay}
                  x2={startX + drawW - 14}
                  y2={ay}
                  stroke="#0284c7"
                  strokeWidth="2"
                  className="blueprint-airflow-line"
                  markerEnd="url(#air-arrow)"
                />
              )
            })}
          </>
        ) : (
          // Natural North <-> South cross-ventilation
          <>
            {[0.25, 0.5, 0.75].map((ratio, idx) => {
              const ax = interiorX + interiorW * ratio
              return (
                <line
                  key={`open-air-${idx}`}
                  x1={ax}
                  y1={startY - 22}
                  x2={ax}
                  y2={startY + drawH + 22}
                  stroke="#0284c7"
                  strokeWidth="1.8"
                  className="blueprint-airflow-line"
                  markerEnd="url(#air-arrow)"
                />
              )
            })}
          </>
        )}

        {/* Elevation / Height Callout Strip inside 2D Blueprint */}
        <g transform={`translate(${startX + drawW / 2 - 128}, 264)`}>
          <rect x="0" y="0" width="256" height="20" rx="5" fill="#ecfdf5" stroke="#6ee7b7" />
          <text x="128" y="13.5" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#065f46">
            {isBn
              ? `উচ্চতা: পাশ ${design.wallHeightFt} ফু · মাঝের চূড়া ${design.ridgeHeightFt} ফু`
              : `Height (Elevation): Side ${design.wallHeightFt} ft · Center Ridge ${design.ridgeHeightFt} ft`}
          </text>
        </g>

        {/* Bottom Legend Strip inside SVG */}
        <g transform="translate(96, 306)">
          <circle cx="8" cy="0" r="5" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
          <text x="18" y="3" fontSize="9.5" fontWeight="700" fill="#475569">
            {isBn ? `ফিডার: ${design.feedersCount}টি` : `Feeders: ${design.feedersCount}`}
          </text>

          <circle cx="116" cy="0" r="4.5" fill="#38bdf8" stroke="#0369a1" strokeWidth="1" />
          <text x="125" y="3" fontSize="9.5" fontWeight="700" fill="#475569">
            {isBn ? `ড্রিংকার: ${design.drinkersCount}টি` : `Drinkers: ${design.drinkersCount}`}
          </text>

          <circle cx="228" cy="0" r="6" fill="none" stroke="#ea580c" strokeWidth="1.5" strokeDasharray="3 2" />
          <text x="239" y="3" fontSize="9.5" fontWeight="700" fill="#475569">
            {isBn ? `চিক-গার্ড: ${design.brooderGuardsCount}টি` : `Brooder Rings: ${design.brooderGuardsCount}`}
          </text>

          <line x1="348" y1="0" x2="368" y2="0" stroke="#0284c7" strokeWidth="2" markerEnd="url(#air-arrow)" />
          <text x="374" y="3" fontSize="9.5" fontWeight="700" fill="#0369a1">
            {isEc
              ? (isBn ? 'টানেল বায়ুপ্রবাহ' : 'Tunnel Airflow')
              : (isBn ? 'উত্তর–দক্ষিণ বাতাস' : 'Cross Ventilation')}
          </text>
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
}) {
  const { t } = useLanguage()
  const [shedMode, setShedMode] = useState('auto')
  const [viewMode, setViewMode] = useState('both') // 'both' | '2d' | '3d'
  const [insightMode, setInsightMode] = usePlannerViewMode('shed')
  // null = follow the recommended count for the flock; a number = the farmer's own equipment.
  const [feedersOverride, setFeedersOverride] = useState(null)
  const [drinkersOverride, setDrinkersOverride] = useState(null)
  const [outsideTemp, setOutsideTemp] = useState(30)
  const [shedChecked, setShedChecked] = useState(() => new Set())

  function toggleShedItem(id) {
    setShedChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const design = useMemo(
    () => calculateShedDesign({ flockSize, farmType, shedMode }),
    [flockSize, farmType, shedMode]
  )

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

        <div className="blueprint-view-pills" role="group" aria-label={isBn ? 'ভিউ পরিবর্তন' : 'Visualizer layout'}>
          {[
            ['both', isBn ? '২ডি + ৩ডি' : '2D + 3D'],
            ['2d', '2D'],
            ['3d', '3D'],
          ].map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={viewMode === mode ? 'is-active' : undefined}
              onClick={() => setViewMode(mode)}
            >
              {label}
            </button>
          ))}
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

      {/* Smart Scale Recommendation + Manual Toggle */}
      <div className="blueprint-recommend-bar dark:bg-gray-900/70 dark:border-gray-700">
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
                    ? `বড় ব্যাচের (${flockSize} পাখি) হিট-স্ট্রেস কমাতে ইসি/টানেল শেড উত্তম; চাইলে নিচের বাটনে খোলা শেডের সাথে তুলনা করতে পারেন।`
                    : `Recommended for commercial heat control at ${flockSize.toLocaleString()} birds. Toggle below to compare Open-Sided vs. EC dimensions.`)
                : (isBn
                    ? `নতুন ও মাঝারি উদ্যোক্তাদের (${flockSize} পাখি) জন্য কম খরচে ও বিদ্যুৎ সাশ্রয়ী খোলামেলা প্রাকৃতিক শেড সবচেয়ে উপযোগী।`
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
              onClick={() => setShedMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 2D & 3D SVG Canvas Grid */}
      <div className={`blueprint-visualizer-grid${viewMode !== 'both' ? ' is-single' : ''}`}>
        {(viewMode === 'both' || viewMode === '2d') && <FloorPlan2D design={design} isBn={isBn} />}
        {(viewMode === 'both' || viewMode === '3d') && <Shed3DView design={design} feeders={feeders} drinkers={drinkers} />}
      </div>

      {/* Exact Auto-Calculated Equipment & Structural Specs Strip */}
      <div className="blueprint-specs-grid">
        <div className="blueprint-spec-tile dark:bg-gray-900/60 dark:border-gray-700">
          <span><Compass size={14} aria-hidden="true" /> {isBn ? 'শেডের মাপ (দৈর্ঘ্য × প্রস্থ × উচ্চতা)' : 'Shed Dimensions (L × W × H)'}</span>
          <strong>{design.lengthFt} × {design.widthFt} × {design.wallHeightFt}/{design.ridgeHeightFt} ft</strong>
          <small>
            {design.totalAreaSqFt.toLocaleString()} sq ft ({design.sqFtPerBird} sq ft/{isBn ? 'পাখি' : 'bird'}) ·{' '}
            {isBn ? 'পাশ/চূড়া · পূর্ব–পশ্চিম অক্ষ' : 'Wall/Ridge H · East–West Axis'}
          </small>
        </div>

        <div className="blueprint-spec-tile dark:bg-gray-900/60 dark:border-gray-700">
          <span><Layers size={14} aria-hidden="true" /> {isBn ? 'মোট খাবার পাত্র (Feeders)' : 'Feeders Required'}</span>
          <strong>{design.feedersCount} {isBn ? 'টি বড় ফিডার' : 'Round / Pan'}</strong>
          <small>
            + {design.chickTraysCount} {isBn ? 'টি চিক ট্রে (সপ্তাহ ১)' : 'Chick Trays (Week 1)'}
          </small>
        </div>

        <div className="blueprint-spec-tile dark:bg-gray-900/60 dark:border-gray-700">
          <span><Wind size={14} aria-hidden="true" /> {isBn ? 'পানির পাত্র (Drinkers)' : 'Drinkers Required'}</span>
          <strong>{design.drinkersCount} {isBn ? 'টি বেল ড্রিংকার' : 'Auto Bell'}</strong>
          <small>
            {isBn
              ? `অথবা ${design.nippleDrinkersCount}টি নিপল + ${design.chickDrinkersCount}টি চিক পাত্র`
              : `Or ${design.nippleDrinkersCount} Nipples + ${design.chickDrinkersCount} Chick Pots`}
          </small>
        </div>

        <div className="blueprint-spec-tile dark:bg-gray-900/60 dark:border-gray-700">
          <span><Info size={14} aria-hidden="true" /> {isBn ? 'ব্রুডার গার্ড ও বাতাস' : 'Brooders & Airflow'}</span>
          <strong>{design.brooderGuardsCount} {isBn ? 'টি চিক-গার্ড রিং' : 'Brooder Guards'}</strong>
          <small>
            {design.activeType === 'ec'
              ? (isBn ? `${design.exhaustFansCount}টি টানেল ফ্যান · ${design.coolingPadSqFt} ব.ফু প্যাড` : `${design.exhaustFansCount} Tunnel Fans · ${design.coolingPadSqFt} sq ft Pad`)
              : (isBn ? `${design.roofFansCount}টি সিলিং ফ্যান · ${design.overhangFt} ফু কার্নিশ` : `${design.roofFansCount} Stir Fans · ${design.overhangFt}ft Roof Overhang`)}
          </small>
        </div>
      </div>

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
        onOutsideTempChange={setOutsideTemp}
        checked={shedChecked}
        onToggle={toggleShedItem}
        isBn={isBn}
      />

      {/* Compact Side-by-Side Open-Sided vs EC Comparison Summary */}
      <div className="blueprint-compare-note dark:bg-gray-900/40 dark:border-gray-700 dark:text-gray-300">
        <span>
          <strong>{isBn ? 'তুলনা: ' : 'Design Comparison: '}</strong>
          {isBn ? 'খোলামেলা শেড' : 'Open-Sided'}: {openComparison.lengthFt}×{openComparison.widthFt} ft ({openComparison.totalAreaSqFt} sq ft) ·{' '}
          {isBn ? 'ইসি / টানেল শেড' : 'EC Tunnel'}: {ecComparison.lengthFt}×{ecComparison.widthFt} ft ({ecComparison.totalAreaSqFt} sq ft)
        </span>
        <small>
          {isBn
            ? 'সূত্র: প্রাণিসম্পদ অধিদপ্তর (DLS বাংলাদেশ) এবং Cobb / Aviagen হাউজিং ম্যানুয়াল'
            : 'Source: DLS Bangladesh & Cobb / Aviagen Housing Manuals'}
        </small>
      </div>
    </section>
  )
}
