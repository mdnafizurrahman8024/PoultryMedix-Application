import { useMemo, useState } from 'react'
import { Home, Moon, Ruler, Sun, Tag } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import { buildShedScene, formatFeet } from '../../lib/shed3dScene.js'
import Orbit3D from './Orbit3D.jsx'
import { useDarkTheme } from './useDarkTheme.js'

const ROOF_NEXT = { cut: 'full', full: 'off', off: 'cut' }

/**
 * The 360° shed; canvas, camera and full screen live in Orbit3D.
 * `outdoor` (lib/rearingSystem.js) adds the yard and pond; its birds stay in at night.
 * `climate` = { heat, fansOn, padsOn, curtainPct } drives fans, water, curtain and the birds.
 */
export default function Shed3DView({ design, feeders, drinkers, drinkerType = 'bell', feederType = 'round', ventMode, species, ageDays, layerColor, climate, outdoor, pond }) {
  const { t, language } = useLanguage()
  const [roof, setRoof] = useState('cut')
  const [names, setNames] = useState(true)
  const [dims, setDims] = useState(() => window.innerWidth >= 900) // a phone starts without the sizes
  const [nightChoice, setNightChoice] = useState(null) // null = follow the app theme
  const dark = useDarkTheme()
  const night = nightChoice ?? dark

  const isEc = design.activeType === 'ec'
  const fans = isEc ? design.exhaustFansCount : design.roofFansCount
  const feederCount = Number.isFinite(feeders) ? feeders : design.feedersCount
  const drinkerCount = Number.isFinite(drinkers) ? drinkers : design.drinkersCount
  const heat = climate?.heat ?? 'ok'
  const fansOn = climate?.fansOn ?? fans
  const padsOn = Boolean(climate?.padsOn)
  const curtainPct = climate?.curtainPct ?? 100
  const scene = useMemo(
    () => buildShedScene({
      lengthFt: design.lengthFt,
      widthFt: design.widthFt,
      wallHeightFt: design.wallHeightFt,
      ridgeHeightFt: design.ridgeHeightFt,
      overhangFt: design.overhangFt,
      flockSize: design.flockSize,
      species,
      ageDays,
      layerColor,
      feeders: feederCount,
      feederType,
      drinkers: drinkerCount,
      drinkerType,
      brooders: design.brooderGuardsCount,
      fans,
      fansOn,
      padSqFt: design.coolingPadSqFt,
      padsOn,
      curtainPct,
      heat,
      type: design.activeType,
      ventMode,
      roof,
      yardDepthFt: outdoor?.yardDepthFt ?? 0,
      yardSqFt: outdoor?.yardSqFt ?? 0,
      pondLengthFt: pond?.lengthFt ?? 0,
      pondDepthFt: pond?.depthFt ?? 0,
      pondDecimal: outdoor?.pondShownDecimal ?? 0,
      channel: (outdoor?.channelFt ?? 0) > 0,
      netTop: Boolean(outdoor?.netTop),
      birdsOut: !night,
    }),
    [design, species, ageDays, layerColor, feederCount, feederType, drinkerCount, drinkerType, fans, fansOn, padsOn, curtainPct, heat, ventMode, roof, outdoor, pond, night],
  )

  const opts = useMemo(() => {
    const dimNames = { length: t('fpDimLength'), width: t('fpDimWidth'), wall: t('fpDimWall'), ridge: t('fpDimRidge'), yardDepth: t('fpDimYardDepth') }
    const num = (v) => localDigits(v, language)
    return {
      night,
      names,
      dims,
      north: t('fpCompassN'),
      format: (key, value) => {
        if (dimNames[key]) return `${dimNames[key]} ${num(formatFeet(value))} ${t('fpFt')}`
        const name = t(`fpEq_${key}`)
        if (key === 'pad' || key === 'yard') return `${name} ${num(value.toLocaleString('en-US'))} ${t('fpSqFt')}`
        if (key === 'pond') return `${name} ${t('fpOutDecimal', { n: num(value) })}`
        return value ? `${name} × ${num(value)}` : name
      },
    }
  }, [t, language, night, names, dims])

  return (
    <Orbit3D
      scene={scene}
      opts={opts}
      title={t('fpView3dTitle')}
      size={`${localDigits(`${design.lengthFt} × ${design.widthFt} × ${design.wallHeightFt}/${design.ridgeHeightFt}`, language)} ${t('fpFt')}`}
      aria={t('fp3dAria', { length: localDigits(design.lengthFt, language), width: localDigits(design.widthFt, language), birds: localDigits(design.flockSize, language) })}
      toggles={[
        ['roof', t(`fpRoof_${roof}`), Home, roof === 'cut' ? null : 'on', () => setRoof((r) => ROOF_NEXT[r])],
        ['names', t('fpShowNames'), Tag, names, () => setNames((on) => !on)],
        ['dims', t('fpShowDims'), Ruler, dims, () => setDims((on) => !on)],
        ['night', night ? t('fpNight') : t('fpDay'), night ? Moon : Sun, night, () => setNightChoice(!night)],
      ]}
    />
  )
}
