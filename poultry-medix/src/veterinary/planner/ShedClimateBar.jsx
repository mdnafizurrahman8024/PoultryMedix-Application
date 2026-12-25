import { CloudSun, Droplets, Fan, PanelTop, RefreshCw, Thermometer } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import { BIRD_STAGES } from '../../lib/shedBirds.js'
import { ventilationWhy, weatherTime } from './ventilationWhy.js'
import './planner.css'

const WHY_ICONS = { fans: Fan, pads: Droplets, curtain: PanelTop }

const PRESETS = [
  ['cool', 20, 60],
  ['warm', 30, 70],
  ['hot', 38, 55],
]

/**
 * Bird age, weather and equipment choices that the 3D shed reacts to at once, with the reason for
 * every fan, pad and curtain. `weather` = plannerWeather(): it follows the live weather until the
 * farmer sets their own number; `onManual(null)` goes back to the live weather.
 */
export default function ShedClimateBar({ species, stage, onStageChange, layerColor, onLayerColorChange, feederType, onFeederTypeChange, weather, onManual, hasLive, onRefreshWeather, climate, isEc }) {
  const { t, language } = useLanguage()
  const num = (v) => localDigits(v, language)
  const days = BIRD_STAGES[species] ?? BIRD_STAGES.Broiler
  const { tempC, humidity, source } = weather
  const at = weatherTime(weather.at, language, num, source === 'saved')
  const why = ventilationWhy(t, num, climate, { tempC, humidity, isEc })
  const seg = (label, options, value, onChange) => (
    <div className="fp-climate-field">
      <span className="fp-climate-label">{label}</span>
      <div className="fp-seg" role="radiogroup" aria-label={label}>
        {options.map(([id, text]) => (
          <button key={id} type="button" role="radio" aria-checked={value === id} className={value === id ? 'is-active' : undefined} onClick={() => onChange(id)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
  return (
    <div className="fp-climate" role="group" aria-label={t('fpClimateTitle')}>
      <div className={`fp-climate-source is-${source}`}>
        <CloudSun size={16} strokeWidth={1.5} aria-hidden="true" />
        <span>{t(`fpWeather_${source}`, { temp: num(tempC), rh: num(humidity), at })}</span>
        {source === 'manual' && hasLive && (
          <button type="button" className="fp-3d-btn" onClick={() => onManual(null)}>{t('fpWeatherFollow')}</button>
        )}
        {(source === 'example' || source === 'saved') && onRefreshWeather && (
          <button type="button" className="fp-3d-btn" onClick={onRefreshWeather}>
            <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{t('fpWeatherGet')}</span>
          </button>
        )}
      </div>
      <div className="fp-climate-row">
        <label className="fp-climate-slider">
          <span className="fp-climate-label"><Thermometer size={16} strokeWidth={1.5} aria-hidden="true" />{t('fpClimateTemp')}</span>
          <input type="range" min="5" max="45" step="1" value={Math.min(45, Math.max(5, tempC))} onChange={(e) => onManual({ tempC: Number(e.target.value), humidity })} />
          <output>{num(tempC)} °C</output>
        </label>
        <label className="fp-climate-slider">
          <span className="fp-climate-label"><Droplets size={16} strokeWidth={1.5} aria-hidden="true" />{t('fpClimateHumidity')}</span>
          <input type="range" min="30" max="100" step="1" value={humidity} onChange={(e) => onManual({ tempC, humidity: Number(e.target.value) })} />
          <output>{num(humidity)}%</output>
        </label>
        <div className="fp-climate-quick">
          {PRESETS.map(([id, temp, rh]) => (
            <button key={id} type="button" className="fp-3d-btn" onClick={() => onManual({ tempC: temp, humidity: rh })}>
              {t(`fpClimate_${id}`)}
            </button>
          ))}
        </div>
      </div>
      <div className={`fp-climate-status is-${climate.heat}`} aria-live="polite">
        <strong>{t(`fpHeat_${climate.heat}`)}</strong>
        <span>{t('fpClimateTarget', { min: num(climate.minC), max: num(climate.maxC) })}</span>
      </div>
      <ul className="fp-climate-why">
        {why.map(({ id, title, text }) => {
          const Icon = WHY_ICONS[id]
          return (
            <li key={id}>
              <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
              <p><strong>{title}</strong>{text && <span>{text}</span>}</p>
            </li>
          )
        })}
      </ul>
      <details className="fp-climate-note">
        <summary>{t('fpWhyCheckTitle')}</summary>
        <p>{t('fpWhyCheck')}</p>
        <p><a href="https://aviagen.com/assets/Tech_Center/Broiler_Breeder_Tech_Articles/English/AviagenEssentialVentilationManagement-2019-EN.pdf" target="_blank" rel="noreferrer">{t('fpWhySource')}</a></p>
      </details>
      <div className="fp-climate-row">
        {seg(t('fpStageLabel'), days.map((d, i) => [i, t(`fpStage_${i}`, { n: num(d) })]), stage, onStageChange)}
        {species === 'Layer' && seg(t('fpLayerColor'), [['brown', t('fpLayerBrown')], ['white', t('fpLayerWhite')]], layerColor, onLayerColorChange)}
        {seg(t('fpFeederType'), [['round', t('fpFeederRound')], ['linear', t('fpFeederLinear')]], feederType, onFeederTypeChange)}
      </div>
    </div>
  )
}
