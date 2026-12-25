import { CloudSun, Droplets, Thermometer } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import { BIRD_STAGES } from '../../lib/shedBirds.js'
import './planner.css'

const PRESETS = [
  ['cool', 20, 60],
  ['warm', 30, 70],
  ['hot', 38, 75],
]

/** Bird age, weather and equipment choices that the 3D shed reacts to at once. */
export default function ShedClimateBar({ species, stage, onStageChange, layerColor, onLayerColorChange, feederType, onFeederTypeChange, tempC, onTempChange, humidity, onHumidityChange, climate, isEc, fans, ventMode, liveWeather }) {
  const { t, language } = useLanguage()
  const num = (v) => localDigits(v, language)
  const days = BIRD_STAGES[species] ?? BIRD_STAGES.Broiler
  const live = liveWeather && Number.isFinite(liveWeather.temperature) && Number.isFinite(liveWeather.humidity) ? liveWeather : null
  const doing = [
    isEc
      ? t(climate.fansOn < fans ? 'fpClimateFansRest' : 'fpClimateFans', { on: num(climate.fansOn), n: num(fans) })
      : climate.fansOn > 0 ? t('fpClimateCeilingOn') : t('fpClimateCeilingOff'),
    isEc
      ? climate.padsOn ? t('fpClimatePadsWet') : ventMode === 'extraction' ? t('fpClimatePadsDry') : t('fpClimatePadsMode')
      : t('fpClimateCurtain', { n: num(climate.curtainPct) }),
  ]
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
      <div className="fp-climate-row">
        <label className="fp-climate-slider">
          <span className="fp-climate-label"><Thermometer size={16} strokeWidth={1.5} aria-hidden="true" />{t('fpClimateTemp')}</span>
          <input type="range" min="5" max="45" step="1" value={Math.min(45, Math.max(5, tempC))} onChange={(e) => onTempChange(Number(e.target.value))} />
          <output>{num(tempC)} °C</output>
        </label>
        <label className="fp-climate-slider">
          <span className="fp-climate-label"><Droplets size={16} strokeWidth={1.5} aria-hidden="true" />{t('fpClimateHumidity')}</span>
          <input type="range" min="30" max="100" step="1" value={humidity} onChange={(e) => onHumidityChange(Number(e.target.value))} />
          <output>{num(humidity)}%</output>
        </label>
        <div className="fp-climate-quick">
          {PRESETS.map(([id, temp, rh]) => (
            <button key={id} type="button" className="fp-3d-btn" onClick={() => { onTempChange(temp); onHumidityChange(rh) }}>
              {t(`fpClimate_${id}`)}
            </button>
          ))}
          {live && (
            <button type="button" className="fp-3d-btn" onClick={() => { onTempChange(live.temperature); onHumidityChange(live.humidity) }}>
              <CloudSun size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>{t('fpClimateLive', { temp: num(live.temperature), rh: num(live.humidity) })}</span>
            </button>
          )}
        </div>
      </div>
      <p className={`fp-climate-status is-${climate.heat}`} aria-live="polite">
        <strong>{t(`fpHeat_${climate.heat}`)}</strong>
        <span>{t('fpClimateTarget', { min: num(climate.minC), max: num(climate.maxC) })} · {doing.join(' · ')}</span>
      </p>
      <div className="fp-climate-row">
        {seg(t('fpStageLabel'), days.map((d, i) => [i, t(`fpStage_${i}`, { n: num(d) })]), stage, onStageChange)}
        {species === 'Layer' && seg(t('fpLayerColor'), [['brown', t('fpLayerBrown')], ['white', t('fpLayerWhite')]], layerColor, onLayerColorChange)}
        {seg(t('fpFeederType'), [['round', t('fpFeederRound')], ['linear', t('fpFeederLinear')]], feederType, onFeederTypeChange)}
      </div>
    </div>
  )
}
