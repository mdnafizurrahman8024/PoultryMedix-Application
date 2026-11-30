import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Crosshair, Layers, Link2, Loader2, MapPin, Search, X } from 'lucide-react'
import {
  BANGLADESH_CENTER,
  formatCoordinatePair,
  getCurrentGpsPosition,
  isFiniteCoordinatePair,
  isWithinBangladesh,
  parseCoordinateInput,
  reverseGeocode,
  roundCoordinate,
  searchPlaces,
} from '../lib/geoLocation.js'
import './MapPinPicker.css'

const TILE_LAYERS = {
  street: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' },
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { maxZoom: 19, attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics' },
  },
}

const PIN_ICON = L.divIcon({
  className: 'pmx-map-pin-icon',
  html: '<span class="pmx-map-pin-shape"></span>',
  iconSize: [30, 40],
  iconAnchor: [15, 38],
})

/**
 * Full-screen map pin picker. Emits { lat, lng, source: 'map_pin' | 'gps', geocode, autofill }.
 * geocode is the raw Nominatim reverse payload (or null when offline).
 */
export default function MapPinPicker({
  initialPosition = null,
  fallbackCenter = null,
  onConfirm,
  onClose,
  t,
}) {
  const mapNodeRef = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const tileRef = useRef(null)
  const reverseAbortRef = useRef(null)
  const searchAbortRef = useRef(null)

  const hasInitial = isFiniteCoordinatePair(initialPosition?.lat, initialPosition?.lng)
  const [pin, setPin] = useState(() => (hasInitial
    ? { lat: Number(initialPosition.lat), lng: Number(initialPosition.lng), source: initialPosition.source === 'gps' ? 'gps' : 'map_pin' }
    : null))
  const [layer, setLayer] = useState('street')
  const [addressLabel, setAddressLabel] = useState('')
  const [geocodePayload, setGeocodePayload] = useState(null)
  const [resolving, setResolving] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchState, setSearchState] = useState('idle')
  const [pasteText, setPasteText] = useState('')
  const [pasteError, setPasteError] = useState('')
  const [gpsState, setGpsState] = useState({ loading: false, error: '' })

  const placePin = useCallback((lat, lng, source = 'map_pin', { fly = true, zoom } = {}) => {
    const next = { lat: roundCoordinate(lat), lng: roundCoordinate(lng), source }
    setPin(next)
    if (fly && mapRef.current) {
      const targetZoom = zoom ?? Math.max(mapRef.current.getZoom(), 15)
      mapRef.current.flyTo([next.lat, next.lng], targetZoom, { animate: true, duration: 0.7 })
    }
  }, [])

  // Init map once
  useEffect(() => {
    if (!mapNodeRef.current || mapRef.current) return undefined
    const start = hasInitial
      ? [Number(initialPosition.lat), Number(initialPosition.lng)]
      : isFiniteCoordinatePair(fallbackCenter?.lat, fallbackCenter?.lng)
        ? [Number(fallbackCenter.lat), Number(fallbackCenter.lng)]
        : [BANGLADESH_CENTER.lat, BANGLADESH_CENTER.lng]
    const startZoom = hasInitial ? 16 : fallbackCenter ? 12 : 7
    const map = L.map(mapNodeRef.current, { center: start, zoom: startZoom, zoomControl: true })
    mapRef.current = map
    tileRef.current = L.tileLayer(TILE_LAYERS.street.url, TILE_LAYERS.street.options).addTo(map)
    map.on('click', (event) => placePin(event.latlng.lat, event.latlng.lng, 'map_pin', { fly: false }))
    // Modal animates in; make sure tiles fill the final size
    const sizeTimer = window.setTimeout(() => map.invalidateSize(), 120)

    return () => {
      window.clearTimeout(sizeTimer)
      map.remove()
      mapRef.current = null
      markerRef.current = null
      tileRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Swap base layer
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    tileRef.current?.remove()
    const cfg = TILE_LAYERS[layer]
    tileRef.current = L.tileLayer(cfg.url, cfg.options).addTo(map)
  }, [layer])

  // Sync marker with pin state
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (!pin) {
      markerRef.current?.remove()
      markerRef.current = null
      return
    }
    if (!markerRef.current) {
      markerRef.current = L.marker([pin.lat, pin.lng], { draggable: true, icon: PIN_ICON, keyboard: true })
        .addTo(map)
      markerRef.current.on('dragend', () => {
        const pos = markerRef.current.getLatLng()
        placePin(pos.lat, pos.lng, 'map_pin', { fly: false })
      })
    } else {
      markerRef.current.setLatLng([pin.lat, pin.lng])
    }
  }, [pin, placePin])

  // Reverse geocode the pin (debounced)
  useEffect(() => {
    if (!pin) return undefined
    const timer = window.setTimeout(async () => {
      reverseAbortRef.current?.abort()
      const controller = new AbortController()
      reverseAbortRef.current = controller
      setResolving(true)
      try {
        const payload = await reverseGeocode(pin.lat, pin.lng, { signal: controller.signal })
        if (controller.signal.aborted) return
        setGeocodePayload(payload)
        setAddressLabel(payload?.display_name || '')
      } catch {
        if (!controller.signal.aborted) {
          setGeocodePayload(null)
          setAddressLabel('')
        }
      } finally {
        if (!controller.signal.aborted) setResolving(false)
      }
    }, 450)
    return () => window.clearTimeout(timer)
  }, [pin])

  // Escape closes, body scroll locked
  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKey)
      reverseAbortRef.current?.abort()
      searchAbortRef.current?.abort()
    }
  }, [onClose])

  async function runSearch(event) {
    event?.preventDefault()
    const query = searchText.trim()
    if (query.length < 2) return
    const asCoords = parseCoordinateInput(query)
    if (asCoords && !asCoords.shortLink) {
      placePin(asCoords.lat, asCoords.lng, 'map_pin', { zoom: 16 })
      setSearchResults([])
      setSearchState('idle')
      return
    }
    searchAbortRef.current?.abort()
    const controller = new AbortController()
    searchAbortRef.current = controller
    setSearchState('loading')
    try {
      const rows = await searchPlaces(query, { signal: controller.signal })
      if (controller.signal.aborted) return
      setSearchResults(rows)
      setSearchState(rows.length ? 'done' : 'empty')
    } catch {
      if (!controller.signal.aborted) {
        setSearchResults([])
        setSearchState('error')
      }
    }
  }

  function pickSearchResult(row) {
    placePin(row.lat, row.lng, 'map_pin', { zoom: 16 })
    setSearchResults([])
    setSearchState('idle')
  }

  async function useGps() {
    setGpsState({ loading: true, error: '' })
    try {
      const pos = await getCurrentGpsPosition()
      placePin(pos.lat, pos.lng, 'gps', { zoom: 17 })
      setGpsState({ loading: false, error: '' })
    } catch (err) {
      setGpsState({ loading: false, error: err?.code === 1 ? t('mapPinGpsDenied') : t('mapPinGpsFailed') })
    }
  }

  function applyPaste(event) {
    event?.preventDefault()
    const parsed = parseCoordinateInput(pasteText)
    if (!parsed) {
      setPasteError(t('mapPinPasteInvalid'))
      return
    }
    if (parsed.shortLink) {
      setPasteError(t('mapPinPasteShortLink'))
      return
    }
    setPasteError('')
    placePin(parsed.lat, parsed.lng, 'map_pin', { zoom: 17 })
  }

  function confirm(autofill) {
    if (!pin) return
    onConfirm?.({ ...pin, geocode: geocodePayload, autofill })
  }

  const outsideBd = pin && !isWithinBangladesh(pin.lat, pin.lng)

  return createPortal(
    <div
      className="pmx-mappick-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <section className="pmx-mappick-panel" role="dialog" aria-modal="true" aria-labelledby="pmx-mappick-title">
        <header className="pmx-mappick-header">
          <div>
            <h2 id="pmx-mappick-title">{t('mapPinTitle')}</h2>
            <p>{t('mapPinSubtitle')}</p>
          </div>
          <button type="button" className="pmx-mappick-close" aria-label={t('close')} onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="pmx-mappick-tools">
          <form className="pmx-mappick-search" onSubmit={runSearch} role="search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder={t('mapPinSearchPlaceholder')}
              aria-label={t('mapPinSearchPlaceholder')}
              maxLength={160}
            />
            <button type="submit" disabled={searchState === 'loading' || searchText.trim().length < 2}>
              {searchState === 'loading' ? <Loader2 size={14} className="pmx-spin" aria-hidden="true" /> : t('mapPinSearchBtn')}
            </button>
          </form>

          <div className="pmx-mappick-actions">
            <button type="button" className="pmx-mappick-chip" onClick={useGps} disabled={gpsState.loading}>
              {gpsState.loading
                ? <Loader2 size={14} className="pmx-spin" aria-hidden="true" />
                : <Crosshair size={14} aria-hidden="true" />}
              <span>{gpsState.loading ? t('mapPinLocating') : t('mapPinUseGps')}</span>
            </button>
            <div className="pmx-mappick-layer-toggle" role="group" aria-label="Map layer">
              <Layers size={14} aria-hidden="true" />
              {['street', 'satellite'].map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={layer === key}
                  className={layer === key ? 'is-active' : ''}
                  onClick={() => setLayer(key)}
                >
                  {key === 'street' ? t('mapPinStreetLayer') : t('mapPinSatelliteLayer')}
                </button>
              ))}
            </div>
          </div>
        </div>

        {gpsState.error && <p className="pmx-mappick-msg is-error" role="alert">{gpsState.error}</p>}
        {searchState === 'empty' && <p className="pmx-mappick-msg">{t('mapPinSearchEmpty')}</p>}
        {searchState === 'error' && <p className="pmx-mappick-msg is-error" role="alert">{t('mapPinSearchError')}</p>}
        {searchResults.length > 0 && (
          <ul className="pmx-mappick-results">
            {searchResults.map((row) => (
              <li key={row.id}>
                <button type="button" onClick={() => pickSearchResult(row)}>
                  <MapPin size={13} aria-hidden="true" />
                  <span>{row.label}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="pmx-mappick-map-wrap">
          <div ref={mapNodeRef} className="pmx-mappick-map" />
        </div>

        <form className="pmx-mappick-paste" onSubmit={applyPaste}>
          <label htmlFor="pmx-mappick-paste-input">
            <Link2 size={13} aria-hidden="true" />
            <span>{t('mapPinPasteLabel')}</span>
          </label>
          <div className="pmx-mappick-paste-row">
            <input
              id="pmx-mappick-paste-input"
              type="text"
              value={pasteText}
              onChange={(event) => {
                setPasteText(event.target.value)
                if (pasteError) setPasteError('')
              }}
              placeholder={t('mapPinPastePlaceholder')}
              maxLength={600}
            />
            <button type="submit" disabled={!pasteText.trim()}>{t('mapPinPasteApply')}</button>
          </div>
          {pasteError && <p className="pmx-mappick-msg is-error" role="alert">{pasteError}</p>}
        </form>

        <footer className="pmx-mappick-footer">
          <div className="pmx-mappick-readout" aria-live="polite">
            {pin ? (
              <>
                <strong className="pmx-mappick-coords">{formatCoordinatePair(pin.lat, pin.lng)}</strong>
                <span className="pmx-mappick-source">{pin.source === 'gps' ? t('mapPinSourceGps') : t('mapPinSourceMapPin')}</span>
                {outsideBd && <span className="pmx-mappick-warn">{t('mapPinOutsideBd')}</span>}
                <span className="pmx-mappick-address">
                  {resolving ? t('mapPinResolving') : addressLabel}
                </span>
              </>
            ) : (
              <span className="pmx-mappick-address">{t('mapPinNoPinYet')}</span>
            )}
          </div>
          <div className="pmx-mappick-footer-btns">
            <button type="button" className="pmx-mappick-btn is-ghost" onClick={onClose}>{t('mapPinCancel')}</button>
            <button type="button" className="pmx-mappick-btn is-secondary" disabled={!pin} onClick={() => confirm(false)}>
              {t('mapPinConfirm')}
            </button>
            <button
              type="button"
              className="pmx-mappick-btn is-primary"
              disabled={!pin || outsideBd}
              onClick={() => confirm(true)}
            >
              {t('mapPinConfirmAutofill')}
            </button>
          </div>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
