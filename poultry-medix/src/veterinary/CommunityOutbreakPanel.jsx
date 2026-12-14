import L from 'leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Phone, Users } from 'lucide-react'
import { BANGLADESH_DISTRICT_COORDINATES } from '../lib/analyticsEngine.js'
import { NOTIFIABLE_SLUGS } from '../lib/dxPipeline.js'
import { loadReferenceBundle } from '../lib/diseaseReference.js'
import { downloadResearchCsv, fetchCommunityOutbreaks } from '../lib/outbreakApi.js'
import { DLS_HELPLINE, helplineHref, summarizeCommunityOutbreaks } from '../lib/outbreakReport.js'
import { requestUloDirectoryModal } from '../lib/uloDirectory.js'

const SEVERITY_COLOR = { critical: '#b91c1c', high: '#c2410c', moderate: '#7c3aed' }
const RESEARCH_ROLES = new Set(['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET', 'ADMIN', 'DLS_OFFICER'])
const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

function coordinatesFor(name) {
  const clean = String(name || '').trim().toLowerCase()
  return Object.entries(BANGLADESH_DISTRICT_COORDINATES).find(([key]) => key.toLowerCase() === clean)?.[1] || null
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

/**
 * Phase 7 community layer: suspected diseases from PoultryMedix Smart Diagnosis, aggregated by
 * district on the server and shown only when at least 3 different users reported them. Adds the
 * one-click anonymized research CSV for students, interns, Registered Vets and DLS officers.
 */
export default function CommunityOutbreakPanel({ mapRef, t, language, role }) {
  const bn = language === 'bn'
  const num = (value) => (bn ? toBn(value) : String(value))
  const [days, setDays] = useState(30)
  const [rows, setRows] = useState({ status: 'loading', data: [] })
  const [names, setNames] = useState({})
  const [showOnMap, setShowOnMap] = useState(true)
  const [exportState, setExportState] = useState({ status: 'idle', message: '' })
  const layerRef = useRef(null)

  useEffect(() => {
    let active = true
    fetchCommunityOutbreaks(days).then((data) => active && setRows({ status: 'ready', data }))
    return () => {
      active = false
    }
  }, [days])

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

  async function exportCsv() {
    setExportState({ status: 'loading', message: '' })
    try {
      const count = await downloadResearchCsv(90)
      setExportState({ status: 'done', message: t('researchExportDone', { count: num(count) }) })
    } catch (error) {
      setExportState({ status: 'error', message: error.message || t('researchExportError') })
    }
  }

  return (
    <section className="community-outbreak-card dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700" aria-labelledby="community-outbreak-title">
      <div className="map-card-heading map-card-heading--wrap">
        <div>
          <h2 id="community-outbreak-title">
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

      {rows.status === 'loading' && <p className="rx-context-hint">{t('communityLoading')}</p>}
      {rows.status === 'ready' && districts.length === 0 && <p className="rx-context-hint">{t('communityEmpty')}</p>}
      {districts.length > 0 && (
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

      {RESEARCH_ROLES.has(String(role || '').toUpperCase()) && (
        <div className="research-export">
          <div>
            <strong>{t('researchExportTitle')}</strong>
            <p>{t('researchExportHint')}</p>
          </div>
          <button type="button" className="diagnosis-submit" onClick={exportCsv} disabled={exportState.status === 'loading'}>
            <Download size={15} aria-hidden="true" />
            <span>{t(exportState.status === 'loading' ? 'researchExporting' : 'researchExportBtn')}</span>
          </button>
          {exportState.message && <p className={`rx-alert is-${exportState.status === 'error' ? 'warning' : 'info'}`} role="status">{exportState.message}</p>}
        </div>
      )}
    </section>
  )
}
