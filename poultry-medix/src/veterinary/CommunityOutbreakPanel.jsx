import L from 'leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Phone, Users } from 'lucide-react'
import { BANGLADESH_DISTRICT_COORDINATES } from '../lib/analyticsEngine.js'
import { NOTIFIABLE_SLUGS } from '../lib/dxPipeline.js'
import { loadReferenceBundle } from '../lib/diseaseReference.js'
import { fetchCommunityOutbreaks } from '../lib/outbreakApi.js'
import { DLS_HELPLINE, helplineHref, summarizeCommunityOutbreaks } from '../lib/outbreakReport.js'
import { requestUloDirectoryModal } from '../lib/uloDirectory.js'
import SourceFilter from '../components/SourceFilter.jsx'
import FoldSection from '../components/FoldSection.jsx'
import { RankedBars, ViewSwitch } from '../components/AnalysisView.jsx'
import { useAnalysisView } from '../components/useAnalysisView.js'

const SEVERITY_COLOR = { critical: '#b91c1c', high: '#c2410c', moderate: '#7c3aed' }
const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

function coordinatesFor(name) {
  const clean = String(name || '').trim().toLowerCase()
  return Object.entries(BANGLADESH_DISTRICT_COORDINATES).find(([key]) => key.toLowerCase() === clean)?.[1] || null
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

/**
 * Phase 7 community layer: suspected diseases from Smart Diagnosis, vet prescriptions and verified
 * contributions, aggregated by district on the server and shown only when at least 3 different people
 * who agreed reported them. Folded to
 * one line on the map page; the research data request has its own fold (EpidemiologyMap).
 */
export default function CommunityOutbreakPanel({ mapRef, t, language }) {
  const bn = language === 'bn'
  const num = (value) => (bn ? toBn(value) : String(value))
  const [days, setDays] = useState(30)
  const [source, setSource] = useState('all')
  const [rows, setRows] = useState({ status: 'loading', data: [] })
  const [names, setNames] = useState({})
  const [showOnMap, setShowOnMap] = useState(true)
  const [view, setView] = useAnalysisView()
  const layerRef = useRef(null)

  useEffect(() => {
    let active = true
    fetchCommunityOutbreaks(days, source).then((data) => active && setRows({ status: 'ready', data }))
    return () => {
      active = false
    }
  }, [days, source])

  useEffect(() => {
    loadReferenceBundle().then((bundle) => setNames(bundle.diseases)).catch(() => {})
  }, [])

  const districts = useMemo(() => summarizeCommunityOutbreaks(rows.data, { notifiable: NOTIFIABLE_SLUGS }), [rows.data])
  const diseaseName = (slug) => (bn ? names[slug]?.name_bn : names[slug]?.name_en) || slug.replace(/_/g, ' ')

  useEffect(() => {
    layerRef.current?.remove()
    layerRef.current = null
    const map = mapRef.current
    if (!map || !showOnMap || !districts.length) return undefined
    const layer = L.layerGroup()
    for (const entry of districts) {
      const coordinates = coordinatesFor(entry.district)
      if (!coordinates) continue
      const color = SEVERITY_COLOR[entry.severity]
      const marker = L.circleMarker(coordinates, {
        color,
        fillColor: color,
        fillOpacity: 0.25,
        dashArray: '2 5',
        radius: Math.min(26, 10 + entry.cases),
        weight: 3,
      })
      const top = entry.diseases.slice(0, 3).map((item) => `${escapeHtml(diseaseName(item.slug))} · ${num(item.cases)}`).join('<br/>')
      marker.bindPopup(`
        <div style="font-family: inherit; font-size: 13px; line-height: 1.45; max-width: 240px;">
          <strong>${escapeHtml(entry.district)}</strong>
          <div style="font-size:11px; color:#6d28d9; font-weight:800; margin:3px 0;">${escapeHtml(t('communityLayerBadge'))}</div>
          ${top}
          <div style="font-size:11px; color:#475569; margin-top:4px;">${escapeHtml(t('communityReportedToUlo', { count: num(entry.escalated) }))}</div>
        </div>
      `)
      layer.addLayer(marker)
    }
    layer.addTo(map)
    layerRef.current = layer
    return () => {
      layer.remove()
    }
    // diseaseName / num depend only on names and language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRef, districts, showOnMap, names, language, t])

  return (
    <FoldSection
      id="community"
      icon={Users}
      title={t('communityOutbreakTitle')}
      summary={rows.status === 'loading'
        ? t('communityLoading')
        : districts.length === 0 ? t('mapCommunityNone') : districts.slice(0, 3).map((entry) => entry.district).join(', ')}
      badge={districts.length > 0 ? num(districts.length) : null}
    >
    <section className="community-outbreak-card dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700" aria-labelledby="community-outbreak-title">
      <div className="map-card-heading map-card-heading--wrap">
        <div>
          <h2 id="community-outbreak-title" className="pm-fold-hide">
            <Users size={17} aria-hidden="true" /> {t('communityOutbreakTitle')}
          </h2>
          <p>{t('communityOutbreakIntro')}</p>
        </div>
        <div className="map-actions map-actions--wrap">
          <label className="community-days">
            <span>{t('communityWindow')}</span>
            <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
              {[7, 30, 90].map((value) => (
                <option key={value} value={value}>{t('communityDays', { count: num(value) })}</option>
              ))}
            </select>
          </label>
          <button type="button" aria-pressed={showOnMap} className={`zoonotic-filter-toggle${showOnMap ? ' is-active' : ''}`} onClick={() => setShowOnMap((value) => !value)}>
            <span>{t('communityShowOnMap')}</span>
          </button>
        </div>
      </div>

      <SourceFilter value={source} onChange={setSource} t={t} />
      {rows.status === 'loading' && <p className="rx-context-hint">{t('communityLoading')}</p>}
      {rows.status === 'ready' && districts.length === 0 && <p className="rx-context-hint">{t('communityEmpty')}</p>}
      {districts.length > 0 && <ViewSwitch view={view} onChange={setView} t={t} />}
      {districts.length > 0 && view === 'chart' && (
        <RankedBars
          ariaLabel={t('communityOutbreakTitle')}
          emptyText={t('mapCommunityNone')}
          rows={districts.map((entry) => ({
            id: entry.district,
            label: t(`districts.${entry.district}`, entry.district),
            value: entry.cases,
            display: num(entry.cases),
            tone: entry.notifiable ? 'alert' : undefined,
          }))}
        />
      )}
      {districts.length > 0 && view !== 'chart' && (
        <ul className="community-list">
          {districts.map((entry) => (
            <li key={entry.district} className={`community-row is-${entry.severity}`}>
              <div>
                <strong>{entry.district}</strong>
                {entry.notifiable && <span className="dx-ref-badge is-urgent">{t('dxRefReport')}</span>}
                <p>{entry.diseases.slice(0, 3).map((item) => `${diseaseName(item.slug)} (${num(item.cases)})`).join(', ')}</p>
                <small>
                  {t('communityCases', { count: num(entry.cases) })} · {t('communityReportedToUlo', { count: num(entry.escalated) })}
                </small>
              </div>
              <div className="community-row-actions">
                <a href={helplineHref()} className="map-locate-button">
                  <Phone size={13} aria-hidden="true" /> <span>{bn ? '১৬৩৫৮' : DLS_HELPLINE}</span>
                </a>
                <button type="button" className="map-locate-button" onClick={() => requestUloDirectoryModal({ district: entry.district })}>
                  {t('dxReportUlo')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="dx-reference-note">{t('communityPrivacy')}</p>
    </section>
    </FoldSection>
  )
}
