import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Award,
  Building2,
  Check,
  Crosshair,
  ExternalLink,
  GraduationCap,
  List,
  Loader2,
  Map as MapIcon,
  Navigation,
  PhoneCall,
  Plus,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Users,
  X,
} from 'lucide-react'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import { POULTRYMEDIX_POINTS_UPDATED_EVENT, formatPointsValue, getPointsWalletState } from '../lib/pointsStore.js'
import { supabase } from '../lib/supabase.js'
import { resolveDistrictRecord } from '../data/bangladeshLocations.js'
import {
  formatDistanceKm,
  getCurrentGpsPosition,
} from '../lib/geoLocation.js'
import { currentCoordinates, useLiveLocation } from '../lib/liveLocation.js'
import { DLS_EMERGENCY_HELPLINE, requestTelemedicineReferral } from '../lib/uloDirectory.js'
import {
  CATEGORY_COLORS,
  FACILITY_REWARD_POINTS,
  FINDER_RADIUS_OPTIONS,
  buildDirectionsUrl,
  buildTelHref,
  fetchApprovedCommunityFacilities,
  fetchMyFacilitySubmissions,
  fetchOverpassVetFacilities,
  fetchPartnerVetClinics,
  fetchPendingFacilitySubmissions,
  getFacilityProofUrl,
  getStaticFacilities,
  matchesFinderFilter,
  mergeFacilityLayers,
  rankFacilities,
  reviewFacilitySubmission,
  submitFacility,
} from '../lib/vetFacilityFinder.js'
import AddFacilityModal from './AddFacilityModal.jsx'
import { FilterButton, FilterGroup, FilterSheet } from '../components/FilterSheet.jsx'
import './VetHospitalFinder.css'

const FILTERS = ['all', 'govt', 'vth', 'partner', 'community', 'emergency', 'lab']
const PAGE_SIZE = 30
const CATEGORY_ICONS = {
  govt: Building2,
  vth: GraduationCap,
  partner: Stethoscope,
  community: Users,
  osm: MapIcon,
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch])
}

export default function VetHospitalFinder() {
  const { language, t } = useLanguage()
  const { profile, role, isDevGuest } = useUser()
  const isBn = language === 'bn'

  // One balance everywhere: the same wallet total as the header badge and the Points Wallet.
  const [pointsRev, setPointsRev] = useState(0)
  useEffect(() => {
    const sync = () => setPointsRev((r) => r + 1)
    window.addEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, sync)
    return () => window.removeEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, sync)
  }, [])
  const walletTotal = useMemo(() => {
    void pointsRev
    return getPointsWalletState({ userId: profile?.id || '', role }).total
  }, [pointsRev, profile?.id, role])

  const live = useLiveLocation()
  const profileOrigin = useMemo(() => currentCoordinates(profile, live), [profile, live])
  const [gpsOrigin, setGpsOrigin] = useState(null)
  const origin = gpsOrigin || profileOrigin
  const [gpsLoading, setGpsLoading] = useState(false)

  const [radiusKm, setRadiusKm] = useState(25)
  const [filter, setFilter] = useState('all')
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const closeFilterSheet = () => setFilterSheetOpen(false)
  const activeFilterCount = (filter !== 'all' ? 1 : 0) + (radiusKm !== 25 ? 1 : 0)
  const [view, setView] = useState('list')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [selectedId, setSelectedId] = useState('')

  const [partners, setPartners] = useState([])
  const [community, setCommunity] = useState([])
  const [osmRefresh, setOsmRefresh] = useState(0)
  const [osmResult, setOsmResult] = useState({ key: '', status: 'idle', rows: [] })
  const osmKey = origin ? `${origin.lat},${origin.lng},${radiusKm},${osmRefresh}` : ''
  const osmState = !origin ? 'idle' : osmResult.key === osmKey ? osmResult.status : 'loading'
  const osmRows = useMemo(() => (osmResult.key === osmKey ? osmResult.rows : []), [osmResult, osmKey])

  const [sessionUser, setSessionUser] = useState(null)
  const [mySubmissions, setMySubmissions] = useState([])
  const [pendingQueue, setPendingQueue] = useState({ loaded: false, rows: [] })
  const [reviewBusyId, setReviewBusyId] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [toast, setToast] = useState(null)

  const mapNodeRef = useRef(null)
  const mapRef = useRef(null)
  const layerRef = useRef(null)
  const toastTimerRef = useRef(null)

  const appRole = String(sessionUser?.app_metadata?.role || '').toLowerCase()
  const isReviewer = appRole === 'admin' || appRole === 'dls_officer'

  const showToast = useCallback((text, tone = 'success') => {
    window.clearTimeout(toastTimerRef.current)
    setToast({ text, tone })
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200)
  }, [])

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), [])

  // Session, partner vets, approved community facilities
  useEffect(() => {
    if (isDevGuest) return undefined // the guest test build makes no server calls
    let active = true
    supabase.auth.getUser().then(({ data }) => {
      if (active) setSessionUser(data?.user || null)
    }).catch(() => {})
    fetchPartnerVetClinics(supabase).then((rows) => active && setPartners(rows))
    fetchApprovedCommunityFacilities(supabase).then((rows) => active && setCommunity(rows))
    return () => { active = false }
  }, [isDevGuest])

  useEffect(() => {
    if (!sessionUser?.id) return undefined
    let active = true
    fetchMyFacilitySubmissions(supabase, sessionUser.id).then((rows) => active && setMySubmissions(rows))
    return () => { active = false }
  }, [sessionUser?.id])

  useEffect(() => {
    if (!isReviewer) return undefined
    let active = true
    fetchPendingFacilitySubmissions(supabase).then((res) => {
      if (active) setPendingQueue({ loaded: true, rows: res.rows })
    })
    return () => { active = false }
  }, [isReviewer])

  // Live OpenStreetMap search around the origin
  useEffect(() => {
    if (!origin) return undefined
    const controller = new AbortController()
    const requestKey = `${origin.lat},${origin.lng},${radiusKm},${osmRefresh}`
    fetchOverpassVetFacilities({ lat: origin.lat, lng: origin.lng, radiusKm: radiusKm || 50, signal: controller.signal })
      .then((rows) => {
        if (!controller.signal.aborted) setOsmResult({ key: requestKey, status: 'ok', rows })
      })
      .catch(() => {
        if (!controller.signal.aborted) setOsmResult({ key: requestKey, status: 'error', rows: [] })
      })
    return () => controller.abort()
  }, [origin, radiusKm, osmRefresh])

  const merged = useMemo(() => mergeFacilityLayers({
    staticRows: getStaticFacilities(),
    partners,
    community,
    osm: osmRows,
  }), [partners, community, osmRows])

  const ranked = useMemo(
    () => rankFacilities(merged, origin, { radiusKm }).filter((f) => matchesFinderFilter(f, filter)),
    [merged, origin, radiusKm, filter]
  )

  const filterCounts = useMemo(() => {
    const inRadius = rankFacilities(merged, origin, { radiusKm })
    return Object.fromEntries(FILTERS.map((key) => [key, inRadius.filter((f) => matchesFinderFilter(f, key)).length]))
  }, [merged, origin, radiusKm])

  const visible = ranked.slice(0, visibleCount)
  const selected = ranked.find((f) => f.id === selectedId) || null

  /* ---------- Map view ---------- */
  useEffect(() => {
    if (view !== 'map' || !mapNodeRef.current) return undefined
    const center = origin ? [origin.lat, origin.lng] : [23.685, 90.3563]
    const map = L.map(mapNodeRef.current, { center, zoom: origin ? 10 : 7 })
    mapRef.current = map
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    const sizeTimer = window.setTimeout(() => map.invalidateSize(), 80)
    return () => {
      window.clearTimeout(sizeTimer)
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
    // origin changes re-center via the marker effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (view !== 'map' || !map || !layer) return
    layer.clearLayers()

    if (origin) {
      L.circleMarker([origin.lat, origin.lng], {
        radius: 9, color: '#ffffff', weight: 3, fillColor: '#dc2626', fillOpacity: 1,
      }).bindPopup(escapeHtml(t('finderMyFarm'))).addTo(layer)
      if (radiusKm) {
        L.circle([origin.lat, origin.lng], {
          radius: radiusKm * 1000, color: '#dc2626', weight: 1, dashArray: '5 6', fillOpacity: 0.03, interactive: false,
        }).addTo(layer)
      }
    }

    const bounds = []
    for (const f of ranked.slice(0, 800)) {
      const color = CATEGORY_COLORS[f.category] || '#475569'
      const marker = L.circleMarker([f.lat, f.lng], {
        radius: f.id === selectedId ? 9 : 6,
        color: '#ffffff',
        weight: f.approx ? 1 : 2,
        dashArray: f.approx ? '2 2' : null,
        fillColor: color,
        fillOpacity: f.approx ? 0.6 : 0.95,
      })
      const name = escapeHtml(isBn ? (f.nameBn || f.nameEn) : f.nameEn)
      const dist = f.distanceKm != null ? `<div style="font-size:11px;color:#475569">${escapeHtml(formatDistanceKm(f.distanceKm, language))}</div>` : ''
      marker.bindPopup(
        `<div style="font-size:12.5px;line-height:1.4;max-width:220px"><strong>${name}</strong>${dist}`
        + `<div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap">`
        + `<a href="${escapeHtml(buildTelHref(f.phone))}">${escapeHtml(t('finderCall'))}</a>`
        + `<a href="${escapeHtml(buildDirectionsUrl(f))}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('finderDirections'))}</a>`
        + `</div></div>`
      )
      marker.on('click', () => setSelectedId(f.id))
      marker.addTo(layer)
      bounds.push([f.lat, f.lng])
    }
    // Reviewers also see pending submissions (hollow markers) to check them against the base map
    if (isReviewer) {
      for (const row of pendingQueue.rows) {
        L.circleMarker([row.lat, row.lng], {
          radius: `queue-${row.dbId}` === selectedId ? 10 : 7,
          color: CATEGORY_COLORS.community,
          weight: 3,
          fillColor: '#ffffff',
          fillOpacity: 0.9,
        }).bindPopup(`<strong>${escapeHtml(row.nameEn)}</strong><div style="font-size:11px">${escapeHtml(t('finderStatus_pending'))}</div>`)
          .addTo(layer)
      }
    }

    if (origin) bounds.push([origin.lat, origin.lng])
    if (bounds.length > 1 && !selectedId) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 13 })
    }
  }, [view, ranked, origin, radiusKm, selectedId, isBn, language, t, isReviewer, pendingQueue.rows])

  function focusOnMap(facility) {
    setSelectedId(facility.id)
    setView('map')
    window.setTimeout(() => mapRef.current?.flyTo([facility.lat, facility.lng], 14, { duration: 0.6 }), 160)
  }

  /* ---------- Actions ---------- */
  async function useGps() {
    setGpsLoading(true)
    try {
      const pos = await getCurrentGpsPosition()
      setGpsOrigin({ lat: pos.lat, lng: pos.lng, source: 'gps', precise: true })
      showToast(t('finderGpsUpdated'))
    } catch (err) {
      showToast(err?.code === 1 ? t('mapPinGpsDenied') : t('mapPinGpsFailed'), 'error')
    } finally {
      setGpsLoading(false)
    }
  }

  function consultOnline(facility) {
    const concern = facility?.category === 'partner'
      ? `${t('finderPreferredVet')}: ${facility.vetName}${facility.nameEn ? ` — ${facility.nameEn}` : ''}`
      : ''
    showToast(t('finderOpeningTelemedicine'))
    requestTelemedicineReferral({
      concern,
      district: profile?.district || facility?.district || '',
      upazila: profile?.upazila || facility?.upazila || '',
    })
  }

  async function handleSubmitFacility(values, photo) {
    if (!sessionUser?.id) return { ok: false, errorKey: 'finderErrSignIn' }
    const res = await submitFacility(supabase, sessionUser.id, values, photo)
    if (res.ok) {
      setMySubmissions((prev) => [res.row, ...prev])
      if (isReviewer) setPendingQueue((prev) => ({ ...prev, rows: [...prev.rows, res.row] }))
      setAddOpen(false)
      showToast(t('finderSubmitted', { points: FACILITY_REWARD_POINTS }))
    }
    return res
  }

  async function review(row, decision) {
    setReviewBusyId(row.dbId)
    const res = await reviewFacilitySubmission(supabase, row.dbId, decision)
    setReviewBusyId('')
    if (!res.ok) {
      showToast(t('finderReviewFailed'), 'error')
      return
    }
    setPendingQueue((prev) => ({ ...prev, rows: prev.rows.filter((r) => r.dbId !== row.dbId) }))
    setMySubmissions((prev) => prev.map((r) => (r.dbId === row.dbId ? res.row : r)))
    if (decision === 'approved') {
      setCommunity((prev) => [...prev.filter((r) => r.dbId !== row.dbId), res.row])
      showToast(t('finderApprovedToast', { points: FACILITY_REWARD_POINTS }))
    } else {
      showToast(t('finderRejectedToast'), 'info')
    }
  }

  async function openProof(row) {
    const url = await getFacilityProofUrl(supabase, row.photoUrl)
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
    else showToast(t('finderProofUnavailable'), 'error')
  }

  /* ---------- Render helpers ---------- */
  function districtLabel(district) {
    const rec = resolveDistrictRecord(district)
    if (!rec) return district
    return isBn ? rec.nameBn : rec.nameEn
  }

  function renderCard(f) {
    const CatIcon = CATEGORY_ICONS[f.category] || Building2
    const name = isBn ? (f.nameBn || f.nameEn) : f.nameEn
    const place = [isBn && f.upazilaBn ? f.upazilaBn : f.upazila, districtLabel(f.district)].filter(Boolean).join(', ')
    const services = isBn ? (f.servicesBn || f.services) : f.services
    const hasVerifiedPhone = Boolean(f.phone)
    return (
      <article
        key={f.id}
        className={`pmx-finder-card${f.id === selectedId ? ' is-selected' : ''}`}
        style={{ '--cat-color': CATEGORY_COLORS[f.category] || '#475569' }}
      >
        <div className="pmx-finder-card-top">
          <span className="pmx-finder-cat">
            <CatIcon size={13} aria-hidden="true" />
            <span>{t(`finderCat_${f.category}`)}</span>
          </span>
          {f.distanceKm != null && <span className="pmx-finder-distance">{formatDistanceKm(f.distanceKm, language)}</span>}
        </div>
        <h3>{name}</h3>
        {f.category === 'partner' && (
          <p className="pmx-finder-sub">
            <ShieldCheck size={13} aria-hidden="true" />
            <span>{f.vetName}{f.designation ? ` · ${f.designation}` : ''}</span>
          </p>
        )}
        {place && <p className="pmx-finder-sub">{place}</p>}
        {services && <p className="pmx-finder-services">{services}</p>}
        <div className="pmx-finder-tags">
          {f.emergency24x7 && <span className="pmx-finder-tag is-alert">{t('finderTag247')}</span>}
          {f.isLab && <span className="pmx-finder-tag">{t('finderTagLab')}</span>}
          {f.approx && <span className="pmx-finder-tag is-muted">{t('finderTagApprox')}</span>}
          {f.campusLocation && <span className="pmx-finder-tag is-muted">{t('finderTagCampus')}</span>}
          {f.osmVerifiedPoint && <span className="pmx-finder-tag">{t('finderTagOsmPoint')}</span>}
          {f.category === 'osm' && <span className="pmx-finder-tag is-muted">{t('finderTagOsm')}</span>}
          {f.openingHours && <span className="pmx-finder-tag is-muted">{f.openingHours}</span>}
        </div>
        <div className="pmx-finder-actions">
          <a className="pmx-finder-btn" href={buildTelHref(f.phone)} title={hasVerifiedPhone ? f.phone : t('finderDlsHelplineHint')}>
            <PhoneCall size={14} aria-hidden="true" />
            <span>{hasVerifiedPhone ? t('finderCall') : t('finderCallDls', { number: DLS_EMERGENCY_HELPLINE })}</span>
          </a>
          <a className="pmx-finder-btn" href={buildDirectionsUrl(f)} target="_blank" rel="noopener noreferrer">
            <Navigation size={14} aria-hidden="true" />
            <span>{t('finderDirections')}</span>
          </a>
          <button type="button" className="pmx-finder-btn is-primary" onClick={() => consultOnline(f)}>
            <Stethoscope size={14} aria-hidden="true" />
            <span>{f.category === 'partner' ? t('finderBookTelemedicine') : t('finderConsultOnline')}</span>
          </button>
          {view === 'list' && (
            <button type="button" className="pmx-finder-btn is-ghost" onClick={() => focusOnMap(f)} aria-label={t('finderShowOnMap')}>
              <MapIcon size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </article>
    )
  }

  const statusLabel = (status) => t(`finderStatus_${status}`)

  return (
    <main className="veterinary-page pmx-finder-page w-full min-w-0 max-w-full">
      <section className="veterinary-page-heading pmx-finder-heading">
        <div>
          <span className="veterinary-kicker">{t('finderKicker')}</span>
          <h1>{t('finderTitle')}</h1>
          <p>{t('finderSubtitle')}</p>
        </div>
        <button type="button" className="pmx-finder-add-btn" onClick={() => setAddOpen(true)}>
          <Plus size={16} aria-hidden="true" />
          <span>{t('finderAddBtn')}</span>
          <span className="pmx-finder-add-reward">
            <Award size={12} aria-hidden="true" />
            {t('finderRewardBadge', { points: FACILITY_REWARD_POINTS })}
          </span>
        </button>
      </section>

      <section className="pmx-finder-origin">
        <div className="pmx-finder-origin-text">
          <strong>{t('finderMyFarm')}</strong>
          <span>
            {origin
              ? (gpsOrigin
                  ? t('finderOriginGps')
                  : origin.precise ? t('finderOriginPin') : t('finderOriginCentroid'))
              : t('finderOriginMissing')}
          </span>
        </div>
        <button type="button" className="pmx-location-detect-btn" onClick={useGps} disabled={gpsLoading}>
          {gpsLoading ? <Loader2 size={14} className="pmx-spin" aria-hidden="true" /> : <Crosshair size={14} aria-hidden="true" />}
          <span>{t('mapPinUseGps')}</span>
        </button>
      </section>

      <FilterSheet
        open={filterSheetOpen}
        onClose={closeFilterSheet}
        title={t('finderFiltersLabel')}
        onReset={() => { setFilter('all'); setRadiusKm(25); setVisibleCount(PAGE_SIZE) }}
        resetLabel={t('filterReset')}
        doneLabel={t('filterDone')}
        closeLabel={t('close')}
      >
        <FilterGroup
          label={t('filterTypeLabel')}
          language={language}
          value={filter}
          onChange={(key) => { setFilter(key); setVisibleCount(PAGE_SIZE) }}
          options={FILTERS.map((key) => ({ value: key, label: t(`finderFilter_${key}`), count: filterCounts[key] ?? 0 }))}
        />
        <FilterGroup
          label={t('finderRadiusLabel')}
          language={language}
          value={radiusKm}
          disabled={!origin}
          hint={!origin ? t('filterRadiusNeedsLocation') : ''}
          onChange={(km) => { setRadiusKm(km); setVisibleCount(PAGE_SIZE) }}
          options={FINDER_RADIUS_OPTIONS.map((km) => ({ value: km, label: km ? `${language === 'bn' ? String(km).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : km} km` : t('finderRadiusAll') }))}
        />
      </FilterSheet>

      <section className="pmx-finder-controls" aria-label={t('finderFiltersLabel')}>
        {/* Type and distance live in one Filter sheet (UI/UX redesign step 5); list/map stays out. */}
        <div className="pmx-finder-control-row">
          <FilterButton count={activeFilterCount} onClick={() => setFilterSheetOpen(true)} label={t('filterButton')} language={language} expanded={filterSheetOpen} />
          <span className="pm-filter-summary">{t(`finderFilter_${filter}`)} · {origin && radiusKm ? `${language === 'bn' ? String(radiusKm).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : radiusKm} km` : t('finderRadiusAll')}</span>
          <div className="pmx-finder-view-toggle" role="tablist" aria-label={t('finderViewLabel')}>
            <button type="button" role="tab" aria-selected={view === 'list'} className={view === 'list' ? 'is-active' : ''} onClick={() => setView('list')}>
              <List size={14} aria-hidden="true" /> {t('finderListView')}
            </button>
            <button type="button" role="tab" aria-selected={view === 'map'} className={view === 'map' ? 'is-active' : ''} onClick={() => setView('map')}>
              <MapIcon size={14} aria-hidden="true" /> {t('finderMapView')}
            </button>
          </div>
        </div>
        <p className="pmx-finder-osm-status" role="status">
          {osmState === 'loading' && <><Loader2 size={12} className="pmx-spin" aria-hidden="true" /> {t('finderOsmLoading')}</>}
          {osmState === 'ok' && <><Check size={12} aria-hidden="true" /> {t('finderOsmDone', { count: osmRows.length })}</>}
          {osmState === 'error' && (
            <>
              {t('finderOsmError')}{' '}
              <button type="button" className="pmx-finder-link" onClick={() => setOsmRefresh((n) => n + 1)}>
                <RefreshCw size={12} aria-hidden="true" /> {t('finderRetry')}
              </button>
            </>
          )}
          {!origin && t('finderOsmNeedsOrigin')}
        </p>
      </section>

      {view === 'map' && (
        <section className="pmx-finder-map-card">
          <div ref={mapNodeRef} className="pmx-finder-map" />
          <div className="pmx-finder-legend">
            <span><i style={{ background: '#dc2626' }} /> {t('finderMyFarm')}</span>
            {['govt', 'vth', 'partner', 'community', 'osm'].map((cat) => (
              <span key={cat}><i style={{ background: CATEGORY_COLORS[cat] }} /> {t(`finderCat_${cat}`)}</span>
            ))}
          </div>
          {selected && <div className="pmx-finder-selected">{renderCard(selected)}</div>}
        </section>
      )}

      {view === 'list' && (
        <section className="pmx-finder-list" aria-live="polite">
          {ranked.length === 0 ? (
            <p className="pmx-finder-empty">{t('finderEmpty')}</p>
          ) : (
            <>
              {visible.map(renderCard)}
              {ranked.length > visibleCount && (
                <button type="button" className="pmx-finder-more" onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}>
                  {t('finderShowMore', { count: ranked.length - visibleCount })}
                </button>
              )}
            </>
          )}
        </section>
      )}

      <p className="pmx-finder-accuracy-note">{t('finderAccuracyNote', { number: DLS_EMERGENCY_HELPLINE })}</p>

      {(mySubmissions.length > 0 || walletTotal > 0) && (
        <section className="pmx-finder-panel" aria-labelledby="pmx-my-facilities-title">
          <div className="pmx-finder-panel-head">
            <h2 id="pmx-my-facilities-title">{t('finderMySubmissions')}</h2>
            <span className="pmx-finder-points-badge">
              <Award size={13} aria-hidden="true" />
              {t('finderContributionPoints', { points: formatPointsValue(walletTotal) })}
            </span>
          </div>
          <ul className="pmx-finder-sub-list">
            {mySubmissions.map((row) => (
              <li key={row.id}>
                <span>{isBn ? row.nameBn : row.nameEn}</span>
                <span className={`pmx-finder-status is-${row.status}`}>
                  {statusLabel(row.status)}
                  {row.status === 'approved' && row.rewardCredited ? ` · +${FACILITY_REWARD_POINTS}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isReviewer && (
        <section className="pmx-finder-panel is-admin" aria-labelledby="pmx-admin-queue-title">
          <div className="pmx-finder-panel-head">
            <h2 id="pmx-admin-queue-title">{t('finderAdminQueue')}</h2>
            <span className="pmx-finder-points-badge">{pendingQueue.rows.length}</span>
          </div>
          {!pendingQueue.loaded ? (
            <p className="pmx-finder-empty"><Loader2 size={14} className="pmx-spin" aria-hidden="true" /></p>
          ) : pendingQueue.rows.length === 0 ? (
            <p className="pmx-finder-empty">{t('finderAdminEmpty')}</p>
          ) : (
            <ul className="pmx-finder-queue">
              {pendingQueue.rows.map((row) => (
                <li key={row.id}>
                  <div>
                    <strong>{row.nameEn}</strong>{row.nameBn && row.nameBn !== row.nameEn ? ` · ${row.nameBn}` : ''}
                    <div className="pmx-finder-sub">
                      {t(`finderType_${row.facilityType}`)} · {[row.unionName, row.upazila, districtLabel(row.district)].filter(Boolean).join(', ')}
                    </div>
                    <div className="pmx-finder-sub">
                      {row.lat.toFixed(5)}, {row.lng.toFixed(5)}{row.phone ? ` · ${row.phone}` : ''}{row.emergency24x7 ? ` · ${t('finderTag247')}` : ''}
                    </div>
                    {row.services && <div className="pmx-finder-services">{row.services}</div>}
                  </div>
                  <div className="pmx-finder-actions">
                    <button type="button" className="pmx-finder-btn is-ghost" onClick={() => focusOnMap({ ...row, id: `queue-${row.dbId}` })}>
                      <MapIcon size={14} aria-hidden="true" /> {t('finderShowOnMap')}
                    </button>
                    <a className="pmx-finder-btn is-ghost" href={`https://www.google.com/maps/search/?api=1&query=${row.lat},${row.lng}`} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={14} aria-hidden="true" /> Google Maps
                    </a>
                    {row.photoUrl && (
                      <button type="button" className="pmx-finder-btn is-ghost" onClick={() => openProof(row)}>
                        {t('finderViewProof')}
                      </button>
                    )}
                    <button type="button" className="pmx-finder-btn is-primary" disabled={reviewBusyId === row.dbId} onClick={() => review(row, 'approved')}>
                      <Check size={14} aria-hidden="true" /> {t('finderApprove', { points: FACILITY_REWARD_POINTS })}
                    </button>
                    <button type="button" className="pmx-finder-btn is-danger" disabled={reviewBusyId === row.dbId} onClick={() => review(row, 'rejected')}>
                      <X size={14} aria-hidden="true" /> {t('finderReject')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {addOpen && (
        <AddFacilityModal
          language={language}
          t={t}
          initialDistrict={profile?.district || ''}
          initialUpazila={profile?.upazila || ''}
          onSubmit={handleSubmitFacility}
          onClose={() => setAddOpen(false)}
        />
      )}

      {toast && (
        <div className={`pmx-finder-toast is-${toast.tone}`} role="status">
          {toast.text}
        </div>
      )}
    </main>
  )
}
