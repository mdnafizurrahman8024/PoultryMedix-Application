import 'leaflet/dist/leaflet.css'
import { useEffect, useMemo, useState } from 'react'
import { Circle, CircleMarker, MapContainer, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { Crosshair, Home, MapPinned, Plus, Trash2, X } from 'lucide-react'
import { useUser } from '../../context/user-context.js'
import { supabase } from '../../lib/supabase.js'
import { getCurrentGpsPosition, getProfileCoordinates } from '../../lib/geoLocation.js'
import { SEPARATION_STANDARD_IDS } from '../../lib/provisionalLectureStandards.js'
import {
  NEIGHBOR_FARM_TYPES,
  blurPoint,
  formatMeters,
  formatMiles,
  haversineMeters,
  mapRingRadii,
  normalizeStandard,
  rankNeighbors,
} from '../../lib/biosecurityRadar.js'
import { SourceBadge } from './BiosecurityRadar.jsx'
import './planner.css'

const PINS_KEY = 'poultrymedix-neighbor-pins-v1'
const AREA_CELL_KM = 10
const STATUS_COLOR = { risk: '#dc2626', caution: '#d97706', safe: '#15803d', unknown: '#64748b' }
const RING_COLOR = { gate: '#b91c1c', commercial: '#dc2626', breeder: '#475569' }

function readPins() {
  try {
    const list = JSON.parse(localStorage.getItem(PINS_KEY) || '[]')
    return Array.isArray(list)
      ? list.filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && NEIGHBOR_FARM_TYPES.includes(p.type))
      : []
  } catch {
    return []
  }
}

function writePins(pins) {
  try {
    localStorage.setItem(PINS_KEY, JSON.stringify(pins))
  } catch {
    // storage full / blocked: pins stay for this visit only
  }
}

function Recenter({ center }) {
  const map = useMap()
  useEffect(() => {
    map.setView([center.lat, center.lng], map.getZoom(), { animate: true })
  }, [center.lat, center.lng, map])
  return null
}

function ClickToPin({ active, onPick }) {
  useMapEvents({
    click(e) {
      if (active) onPick({ lat: e.latlng.lat, lng: e.latlng.lng })
    },
  })
  return null
}

/**
 * Neighbour farm map: distance rings for the selected standard around the farm (GPS or the saved
 * farm location), privacy-safe registered farms from the database (only owners who shared a precise
 * pin; drawn on a ~150 m grid, no name / phone / type) and the farmer's own pins of known neighbours,
 * stored on this device only. No sample or demo farms are ever drawn.
 */
export default function NeighborFarmMap({ t, standard, onStandardChange, ownType, onClose }) {
  const { profile, isGuest } = useUser()
  const std = normalizeStandard(standard)
  const saved = useMemo(() => {
    const p = getProfileCoordinates(profile)
    return p?.precise ? p : null
  }, [profile])
  const [center, setCenter] = useState(() => (saved ? { lat: saved.lat, lng: saved.lng, source: 'saved' } : null))
  const [gpsState, setGpsState] = useState('idle')
  const [pins, setPins] = useState(readPins)
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState(null)
  const [pendingType, setPendingType] = useState('broiler')
  const [registered, setRegistered] = useState({ points: [], areaFarms: 0, state: 'idle' })

  // Registered farms: authenticated RPC; precise (owner-consented) points only, snapped to ~150 m.
  useEffect(() => {
    if (!center || isGuest || !profile) return undefined
    let cancelled = false
    supabase
      .rpc('get_public_farm_location_points')
      .then(({ data, error }) => {
        if (cancelled) return
        if (error || !Array.isArray(data)) {
          setRegistered({ points: [], areaFarms: 0, state: 'unavailable' })
          return
        }
        const own = saved ? { lat: Number(profile.latitude), lng: Number(profile.longitude) } : null
        const points = []
        let areaFarms = 0
        data.forEach((row, i) => {
          const lat = Number(row.latitude)
          const lng = Number(row.longitude)
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
          if (row.is_precise) {
            if (own && Math.abs(own.lat - lat) < 1e-6 && Math.abs(own.lng - lng) < 1e-6) return // the user's own farm
            const b = blurPoint(lat, lng)
            if (b) points.push({ id: `reg-${i}`, ...b, type: null, source: 'registered' })
          } else {
            const km = (haversineMeters(center, { lat, lng }) ?? Infinity) / 1000
            if (km <= AREA_CELL_KM) areaFarms += Number(row.farm_count) || 0
          }
        })
        setRegistered({ points, areaFarms, state: 'ready' })
      })
      .catch(() => {
        if (!cancelled) setRegistered({ points: [], areaFarms: 0, state: 'unavailable' })
      })
    return () => {
      cancelled = true
    }
  }, [center, isGuest, profile, saved])

  function locateWithGps() {
    setGpsState('loading')
    getCurrentGpsPosition()
      .then((p) => {
        setCenter({ lat: p.lat, lng: p.lng, source: 'gps' })
        setGpsState('idle')
      })
      .catch((err) => setGpsState(err?.code === 1 ? 'denied' : 'failed'))
  }

  function savePending() {
    if (!pending) return
    const next = [...pins, { id: `pin-${Date.now()}`, lat: pending.lat, lng: pending.lng, type: pendingType, createdAt: new Date().toISOString() }]
    setPins(next)
    writePins(next)
    setPending(null)
    setAdding(false)
  }

  function removePin(id) {
    const next = pins.filter((p) => p.id !== id)
    setPins(next)
    writePins(next)
  }

  const ranked = useMemo(() => {
    if (!center) return []
    return rankNeighbors(center, [...pins.map((p) => ({ ...p, source: 'pin' })), ...registered.points], { standard: std, ownType })
  }, [center, pins, registered.points, std, ownType])
  const radii = mapRingRadii(std)
  // Open at a zoom that shows the commercial ring; outer rings (up to 48 km) are reached by zooming out.
  const firstCommercial = radii.find((r) => r.kind === 'commercial')?.meters || 1000
  const zoom = firstCommercial > 1500 ? 13 : firstCommercial > 600 ? 14 : 15

  return (
    <section className="fp-neighbor" aria-label={t('fpNeighborTitle')}>
      <header className="fp-neighbor-head">
        <strong><MapPinned size={16} aria-hidden="true" /> {t('fpNeighborTitle')}</strong>
        <button type="button" className="fp-icon-btn" onClick={onClose} aria-label={t('fpClose')}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="fp-seg" role="radiogroup" aria-label={t('fpStandardLabel')}>
        {SEPARATION_STANDARD_IDS.map((id) => (
          <button key={id} type="button" role="radio" aria-checked={std === id} className={std === id ? 'is-active' : undefined} onClick={() => onStandardChange(id)}>
            {t(`fpStandard_${id}`)}
          </button>
        ))}
      </div>

      <div className="fp-neighbor-actions">
        <button type="button" className="fp-3d-btn" onClick={locateWithGps} disabled={gpsState === 'loading'}>
          <Crosshair size={14} aria-hidden="true" /> {gpsState === 'loading' ? t('fpGpsLoading') : t('fpUseGps')}
        </button>
        {saved && (
          <button type="button" className="fp-3d-btn" onClick={() => setCenter({ lat: saved.lat, lng: saved.lng, source: 'saved' })}>
            <Home size={14} aria-hidden="true" /> {t('fpUseSavedFarm')}
          </button>
        )}
        {center && (
          <button type="button" className={`fp-3d-btn${adding ? ' is-active' : ''}`} aria-pressed={adding} onClick={() => { setAdding((a) => !a); setPending(null) }}>
            <Plus size={14} aria-hidden="true" /> {t('fpAddNeighbor')}
          </button>
        )}
      </div>
      {gpsState === 'denied' && <p className="fp-air-note is-low">{t('fpGpsDenied')}</p>}
      {gpsState === 'failed' && <p className="fp-air-note is-low">{t('fpGpsFailed')}</p>}

      {!center ? (
        <p className="fp-neighbor-empty">{t('fpNeighborNoCenter')}</p>
      ) : (
        <>
          {adding && <p className="fp-air-note">{t('fpTapToPin')}</p>}
          <div className="fp-neighbor-map">
            <MapContainer center={[center.lat, center.lng]} zoom={zoom} scrollWheelZoom style={{ height: '100%', width: '100%' }}>
              <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <Recenter center={center} />
              <ClickToPin active={adding} onPick={setPending} />
              {radii.map((r) => (
                <Circle
                  key={r.id}
                  center={[center.lat, center.lng]}
                  radius={r.meters}
                  pathOptions={{ color: RING_COLOR[r.kind] || '#475569', weight: 1.6, fillOpacity: r.kind === 'gate' ? 0.08 : 0.03, dashArray: r.dashed ? '6 6' : undefined }}
                />
              ))}
              <CircleMarker center={[center.lat, center.lng]} radius={8} pathOptions={{ color: '#14532d', fillColor: '#22c55e', fillOpacity: 1, weight: 2 }}>
                <Tooltip>{t('fpYourFarm')}</Tooltip>
              </CircleMarker>
              {ranked.map((n) => (
                <CircleMarker
                  key={n.id}
                  center={[n.lat, n.lng]}
                  radius={7}
                  pathOptions={{ color: '#0f172a', weight: 1, fillColor: STATUS_COLOR[n.status], fillOpacity: 0.9, dashArray: n.source === 'registered' ? '3 2' : undefined }}
                >
                  <Tooltip>{`${n.type ? t(`fpFarmType_${n.type}`) : t('fpRegisteredFarm')} · ${formatMeters(n.meters)}`}</Tooltip>
                </CircleMarker>
              ))}
              {pending && (
                <CircleMarker center={[pending.lat, pending.lng]} radius={8} pathOptions={{ color: '#0284c7', fillColor: '#38bdf8', fillOpacity: 0.9 }} />
              )}
            </MapContainer>
          </div>

          {pending && (
            <div className="fp-neighbor-form">
              <label>
                <span>{t('fpNeighborType')}</span>
                <select value={pendingType} onChange={(e) => setPendingType(e.target.value)}>
                  {NEIGHBOR_FARM_TYPES.map((type) => (
                    <option key={type} value={type}>{t(`fpFarmType_${type}`)}</option>
                  ))}
                </select>
              </label>
              <span className="fp-neighbor-dist">{formatMeters(haversineMeters(center, pending))}</span>
              <button type="button" className="fp-3d-btn is-active" onClick={savePending}>{t('fpSavePin')}</button>
              <button type="button" className="fp-3d-btn" onClick={() => setPending(null)}>{t('fpCancel')}</button>
            </div>
          )}

          <p className="fp-radar-note">{t('fpNeighborPrivacy')}</p>
          {registered.areaFarms > 0 && <p className="fp-radar-note">{t('fpAreaFarms', { n: registered.areaFarms, km: AREA_CELL_KM })}</p>}
          {registered.state === 'unavailable' && <p className="fp-radar-note">{t('fpRegisteredUnavailable')}</p>}

          {ranked.length === 0 ? (
            <p className="fp-neighbor-empty">{t('fpNeighborEmpty')}</p>
          ) : (
            <ul className="fp-neighbor-list">
              {ranked.map((n) => (
                <li key={n.id} className={`is-${n.status}`}>
                  <span className="fp-ring-dot" style={{ background: STATUS_COLOR[n.status] }} aria-hidden="true" />
                  <div>
                    <strong>
                      {n.type ? t(`fpFarmType_${n.type}`) : t('fpRegisteredFarm')} · {formatMeters(n.meters)} ({formatMiles(n.meters)})
                    </strong>
                    <span className={`fp-status is-${n.status}`}>{t(`fpStatus_${n.status}`)}</span>
                    {n.rule && <SourceBadge status={n.rule.status} standard={std} t={t} />}
                    <small>{t(`fpTip_${n.status}`)}</small>
                  </div>
                  {n.source === 'pin' && (
                    <button type="button" className="fp-icon-btn" onClick={() => removePin(n.id)} aria-label={t('fpRemovePin')}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <small className="fp-radar-note">{t('fpNeighborDeviceOnly')}</small>
    </section>
  )
}
