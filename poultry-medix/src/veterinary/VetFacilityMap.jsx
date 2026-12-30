import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Crosshair, ExternalLink, Globe2, Loader2, MapPin, Maximize2, Minimize2, Navigation, PhoneCall, Route, Stethoscope, X } from 'lucide-react'
import { formatDistanceKm } from '../lib/geoLocation.js'
import { DLS_EMERGENCY_HELPLINE } from '../lib/uloDirectory.js'
import { CATEGORY_COLORS, buildDirectionsUrl, buildTelHref, matchesFinderFilter } from '../lib/vetFacilityFinder.js'
import { COUNTRY_BOUNDS, clusterFacilities, fetchRoute, formatMinutes, formatRoad } from '../lib/vetMap.js'

const TYPES = ['all', 'govt', 'vth', 'partner', 'community']
const GLYPHS = {
  govt: '<path d="M12 6v12M6 12h12"/>',
  vth: '<path d="M3 10l9-5 9 5-9 5-9-5z"/><path d="M7 12.5V17c3 2 7 2 10 0v-4.5"/>',
  partner: '<path d="M6 4v5a4 4 0 0 0 8 0V4"/><path d="M10 13v2a4 4 0 0 0 8 0v-2"/>',
  community: '<circle cx="12" cy="9" r="3"/><path d="M6 19c0-3 3-5 6-5s6 2 6 5"/>',
  osm: '<path d="M12 6v12M6 12h12"/>',
}

const digits = (n, bn) => (bn ? String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : String(n))

function pinIcon(f, selected) {
  const node = document.createElement('span')
  node.className = `pmx-vmap-pin${f.approx ? ' is-approx' : ''}${selected ? ' is-selected' : ''}`
  node.style.setProperty('--cat', CATEGORY_COLORS[f.category] || '#475569')
  node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[f.category] || GLYPHS.osm}</svg>`
  if (f.shortName) {
    const label = document.createElement('b')
    label.textContent = f.shortName
    node.append(label)
  }
  const size = selected ? 34 : f.category === 'govt' || f.category === 'osm' ? 22 : 28
  return L.divIcon({ className: 'pmx-vmap-icon', html: node, iconSize: [size, size], iconAnchor: [size / 2, size / 2] })
}

function clusterIcon(count, bn) {
  const size = count > 60 ? 46 : count > 15 ? 40 : 34
  return L.divIcon({ className: 'pmx-vmap-icon', html: `<span class="pmx-vmap-cluster">${digits(count, bn)}</span>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] })
}

/**
 * Every vet hospital of the country on one map. Choosing one opens its details; "Show the way"
 * draws the road from the user's place, with distance, time and turns.
 */
export default function VetFacilityMap({ rows, origin, originText, pending = [], selectedId, onSelect, onUseGps, gpsLoading, onPickStart, onConsult, districtLabel, language, t }) {
  const bn = language === 'bn'
  const sheetRef = useRef(null)
  const nodeRef = useRef(null)
  const mapRef = useRef(null)
  const layerRef = useRef(null)
  const routeLayerRef = useRef(null)
  const abortRef = useRef(null)
  const [type, setType] = useState('all')
  const [zoom, setZoom] = useState(7)
  const [full, setFull] = useState(false)
  const [route, setRoute] = useState({ state: 'idle', forId: '', data: null })
  const [stepsOpen, setStepsOpen] = useState(false)

  const shown = useMemo(() => rows.filter((f) => matchesFinderFilter(f, type)), [rows, type])
  const counts = useMemo(() => Object.fromEntries(TYPES.map((k) => [k, rows.filter((f) => matchesFinderFilter(f, k)).length])), [rows])
  const selected = useMemo(() => rows.find((f) => f.id === selectedId) || pending.find((f) => f.id === selectedId) || null, [rows, pending, selectedId])
  const routeKey = selected && origin ? `${selected.id}|${origin.lat},${origin.lng}` : ''
  const activeRoute = route.forId === routeKey && routeKey ? route : { state: 'idle', data: null }

  useEffect(() => {
    const map = L.map(nodeRef.current, { zoomControl: false, zoomSnap: 0.5 })
    map.fitBounds(COUNTRY_BOUNDS)
    L.control.zoom({ position: 'topright' }).addTo(map)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    routeLayerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    setZoom(map.getZoom())
    map.on('zoomend', () => setZoom(map.getZoom()))
    const watcher = new ResizeObserver(() => map.invalidateSize())
    watcher.observe(nodeRef.current)
    return () => {
      watcher.disconnect()
      abortRef.current?.abort()
      map.remove()
      mapRef.current = null
    }
  }, [])

  // Full screen closes with Escape
  useEffect(() => {
    if (!full) return undefined
    const onKey = (e) => e.key === 'Escape' && setFull(false)
    window.addEventListener('keydown', onKey)
    document.body.classList.add('pmx-vmap-open')
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('pmx-vmap-open')
    }
  }, [full])

  useEffect(() => {
    const layer = layerRef.current
    const map = mapRef.current
    if (!layer || !map) return
    layer.clearLayers()
    const { singles, clusters } = clusterFacilities(shown, zoom, selectedId)
    for (const c of clusters) {
      const label = t('vmClusterLabel', { count: digits(c.count, bn) })
      L.marker([c.lat, c.lng], { icon: clusterIcon(c.count, bn), title: label, alt: label })
        .on('click', () => map.flyTo([c.lat, c.lng], Math.min(map.getZoom() + 2, 12), { duration: 0.5 }))
        .addTo(layer)
    }
    for (const f of singles) {
      const name = bn ? f.nameBn || f.nameEn : f.nameEn
      const isSelected = f.id === selectedId
      L.marker([f.lat, f.lng], { icon: pinIcon(f, isSelected), title: name, alt: name, zIndexOffset: isSelected ? 2000 : f.category === 'govt' || f.category === 'osm' ? 0 : 500 })
        .on('click', () => onSelect(f.id))
        .addTo(layer)
    }
    for (const row of pending) {
      L.circleMarker([row.lat, row.lng], { radius: row.id === selectedId ? 10 : 7, color: CATEGORY_COLORS.community, weight: 3, fillColor: '#ffffff', fillOpacity: 0.9 })
        .on('click', () => onSelect(row.id))
        .addTo(layer)
    }
    if (origin) {
      L.marker([origin.lat, origin.lng], {
        icon: L.divIcon({ className: 'pmx-vmap-icon', html: '<span class="pmx-vmap-me"></span>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        title: t('vmYou'), alt: t('vmYou'), zIndexOffset: 1500,
      }).addTo(layer)
    }
  }, [shown, zoom, selectedId, pending, origin, bn, t, onSelect])

  const selLat = selected?.lat
  const selLng = selected?.lng
  useEffect(() => {
    const map = mapRef.current
    if (!map || selLat == null) return
    // The details cover the lower half, so the mark goes to the upper part
    const z = Math.max(map.getZoom(), 12)
    const point = map.project([selLat, selLng], z).add([0, map.getSize().y * 0.3])
    map.flyTo(map.unproject(point, z), z, { duration: 0.6 })
  }, [selectedId, selLat, selLng])

  const routeData = activeRoute.data
  const hasWay = activeRoute.state === 'ok'
  useEffect(() => {
    const layer = routeLayerRef.current
    if (!layer || !mapRef.current) return
    layer.clearLayers()
    if (!routeData) return
    L.polyline(routeData.points, { color: '#ffffff', weight: 9, opacity: 0.9, interactive: false }).addTo(layer)
    const line = L.polyline(routeData.points, { color: '#1d4ed8', weight: 5, interactive: false }).addTo(layer)
    mapRef.current.stop()
    mapRef.current.fitBounds(line.getBounds(), { paddingTopLeft: [60, 50], paddingBottomRight: [50, (sheetRef.current?.offsetHeight || 0) + 40] })
  }, [routeData])

  const showRoute = useCallback(async () => {
    if (!selected || !origin) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setStepsOpen(false)
    setRoute({ state: 'loading', forId: routeKey, data: null })
    const data = await fetchRoute(origin, selected, { signal: controller.signal })
    if (!controller.signal.aborted) setRoute({ state: data ? 'ok' : 'error', forId: routeKey, data })
  }, [selected, origin, routeKey])

  function chooseType(next) {
    setType(next)
    const list = rows.filter((f) => matchesFinderFilter(f, next))
    if (selectedId) onSelect('')
    if (next !== 'all' && next !== 'govt' && list.length) mapRef.current?.fitBounds(list.map((f) => [f.lat, f.lng]), { padding: [40, 40], maxZoom: 12 })
    else mapRef.current?.fitBounds(COUNTRY_BOUNDS)
  }

  const place = selected ? [bn && selected.upazilaBn ? selected.upazilaBn : selected.upazila, districtLabel(selected.district)].filter(Boolean).join(', ') : ''
  const services = selected ? (bn ? selected.servicesBn || selected.services : selected.services) : ''

  return (
    <section className={`pmx-vmap${full ? ' is-full' : ''}`} aria-label={t('finderMapView')}>
      <div className="pmx-vmap-types" role="group" aria-label={t('filterTypeLabel')}>
        {TYPES.map((k) => (
          <button key={k} type="button" className={type === k ? 'is-active' : ''} aria-pressed={type === k} onClick={() => chooseType(k)}>
            {k !== 'all' && <i style={{ background: CATEGORY_COLORS[k] }} aria-hidden="true" />}
            {t(`vmType_${k}`)} <b>{digits(counts[k], bn)}</b>
          </button>
        ))}
      </div>

      <div className="pmx-vmap-stage">
        <div ref={nodeRef} className="pmx-vmap-canvas" />
        <div className="pmx-vmap-tools">
          <button type="button" onClick={() => setFull((v) => !v)} aria-label={t(full ? 'vmSmall' : 'vmFull')} title={t(full ? 'vmSmall' : 'vmFull')}>
            {full ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
          </button>
          <button type="button" onClick={() => { onSelect(''); mapRef.current?.fitBounds(COUNTRY_BOUNDS) }} aria-label={t('vmCountry')} title={t('vmCountry')}>
            <Globe2 size={18} aria-hidden="true" />
          </button>
          <button type="button" disabled={!origin} onClick={() => { onSelect(''); mapRef.current?.flyTo([origin.lat, origin.lng], 10, { duration: 0.6 }) }} aria-label={t('vmNearMe')} title={t('vmNearMe')}>
            <Crosshair size={18} aria-hidden="true" />
          </button>
        </div>
        {type === 'partner' && counts.partner === 0 && <p className="pmx-vmap-note" role="status">{t('vmNoPartner')}</p>}

        {selected && (
          <div ref={sheetRef} className="pmx-vmap-sheet" role="region" aria-label={bn ? selected.nameBn : selected.nameEn} style={{ '--cat': CATEGORY_COLORS[selected.category] }}>
            <div className="pmx-vmap-sheet-head">
              <div>
                <span className="pmx-vmap-cat">{t(`finderCat_${selected.category}`)}</span>
                <h3>{bn ? selected.nameBn || selected.nameEn : selected.nameEn}</h3>
                <p>{[place, selected.distanceKm != null && formatDistanceKm(selected.distanceKm, language)].filter(Boolean).join(' · ')}</p>
                {selected.category === 'partner' && <p>{[selected.vetName, selected.designation].filter(Boolean).join(' · ')}</p>}
              </div>
              <button type="button" className="pmx-vmap-close" onClick={() => onSelect('')} aria-label={t('close')}><X size={18} aria-hidden="true" /></button>
            </div>
            {!hasWay && services && <p className="pmx-finder-services">{services}</p>}
            {(!hasWay || selected.approx) && <p className={`pmx-vmap-where${selected.approx ? ' is-approx' : ''}`}>
              <MapPin size={14} aria-hidden="true" />
              {t(selected.nearTown ? 'vmPlaceTown' : selected.approx ? 'vmPlaceApprox' : selected.campusLocation ? 'vmPlaceCampus' : 'vmPlaceExact')}
            </p>}

            {hasWay && (
              <div className="pmx-vmap-route" role="status">
                <strong>{formatRoad(routeData.km, language)} · {formatMinutes(routeData.minutes, language)}</strong>
                <span>{t('vmByCar')}</span>
                <button type="button" onClick={() => setStepsOpen((v) => !v)} aria-expanded={stepsOpen}>
                  {t('vmSteps')} <ChevronDown size={15} aria-hidden="true" style={{ transform: stepsOpen ? 'rotate(180deg)' : 'none' }} />
                </button>
                {stepsOpen && (
                  <ol>
                    {routeData.steps.map((s, i) => (
                      <li key={i}>
                        <span>{t(s.key)}{s.road ? ` — ${s.road}` : ''}</span>
                        {s.key !== 'vmStepArrive' && <em>{formatRoad(s.meters / 1000, language)}</em>}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
            {activeRoute.state === 'error' && <p className="pmx-vmap-where is-approx" role="status">{t('vmRouteFailed')}</p>}

            {hasWay ? null : origin ? (
              <p className="pmx-vmap-from">
                {t('vmFrom')}: {originText} · <button type="button" className="pmx-finder-link" onClick={onPickStart}>{t('vmPickStart')}</button>
              </p>
            ) : (
              <p className="pmx-vmap-from">{t('vmNeedStart')}</p>
            )}
            <div className="pmx-finder-actions">
              {origin ? (
                !hasWay && (
                  <button type="button" className="pmx-finder-btn is-primary" onClick={showRoute} disabled={activeRoute.state === 'loading'}>
                    {activeRoute.state === 'loading' ? <Loader2 size={14} className="pmx-spin" aria-hidden="true" /> : <Route size={14} aria-hidden="true" />}
                    {t('vmShowWay')}
                  </button>
                )
              ) : (
                <>
                  <button type="button" className="pmx-finder-btn is-primary" onClick={onUseGps} disabled={gpsLoading}>
                    {gpsLoading ? <Loader2 size={14} className="pmx-spin" aria-hidden="true" /> : <Crosshair size={14} aria-hidden="true" />} {t('mapPinUseGps')}
                  </button>
                  <button type="button" className="pmx-finder-btn" onClick={onPickStart}><MapPin size={14} aria-hidden="true" /> {t('vmPickStart')}</button>
                </>
              )}
              <a className={`pmx-finder-btn${hasWay ? ' is-primary' : ''}`} href={buildDirectionsUrl(selected)} target="_blank" rel="noopener noreferrer">
                <Navigation size={14} aria-hidden="true" /> Google Maps <ExternalLink size={12} aria-hidden="true" />
              </a>
              <a className="pmx-finder-btn" href={buildTelHref(selected.phone)}>
                <PhoneCall size={14} aria-hidden="true" /> {selected.phone ? t('finderCall') : t('finderCallDls', { number: digits(DLS_EMERGENCY_HELPLINE, bn) })}
              </a>
              {hasWay ? <button type="button" className="pmx-finder-btn" onClick={() => setRoute({ state: 'idle', forId: '', data: null })}>
                <X size={14} aria-hidden="true" /> {t('vmHideWay')}
              </button> : <button type="button" className="pmx-finder-btn" onClick={() => onConsult(selected)}>
                <Stethoscope size={14} aria-hidden="true" /> {selected.category === 'partner' ? t('finderBookTelemedicine') : t('finderConsultOnline')}
              </button>}
            </div>
          </div>
        )}
      </div>

      <p className="pmx-vmap-legend">
        <span><i className="is-me" /> {t('vmYou')}</span>
        <span><i className="is-exact" /> {t('vmLegendExact')}</span>
        <span><i className="is-approx" /> {t('vmLegendApprox')}</span>
        <span><i className="is-cluster" /> {t('vmLegendCluster')}</span>
      </p>
    </section>
  )
}
