import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Circle, MapPin, Warehouse, X } from 'lucide-react'
import Icon from './Icon.jsx'
import SearchableSelect from './SearchableSelect.jsx'
import {
  getDistrictOptions,
  getUnionOptions,
  getUpazilaOptions,
  matchBangladeshLocationFromGeocode,
} from '../data/bangladeshLocations.js'
import { getCurrentGpsPosition, resolveAdminCentroid, reverseGeocode } from '../lib/geoLocation.js'
import { PRESCRIBER_TYPES, PRODUCTION_TYPES } from '../lib/rxAudit.js'
import {
  EMPTY_RX_LOCATION,
  hasRxLocation,
  isRxContextComplete,
  productionTypeForShedSpecies,
  profileRxLocation,
  rxLocationLabel,
} from '../lib/rxContext.js'
import './MapPinPicker.css'
import './RxContextSheet.css'

const MapPinPicker = lazy(() => import('./MapPinPicker.jsx'))

/** GPS is tried automatically once per page session (only when no profile area is known). */
let autoGpsTried = false

/** GPS / map pin / profile / ULO picker for the farm location. */
export function RxLocationFields({ location, onChange, t, language, profile }) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [locating, setLocating] = useState(false)
  const [message, setMessage] = useState('')
  const current = location || EMPTY_RX_LOCATION
  const update = (patch) => onChange({ ...current, ...patch })

  const districtOptions = useMemo(() => getDistrictOptions().map((dist) => ({
    value: dist.id,
    label: language === 'bn' ? dist.nameBn : dist.nameEn,
    sublabel: language === 'bn' ? dist.nameEn : dist.nameBn,
    searchText: `${dist.nameEn} ${dist.officialNameEn} ${dist.nameBn}`,
  })), [language])
  const upazilaOptions = useMemo(() => getUpazilaOptions(current.district).map((upz) => ({
    value: upz.nameEn,
    label: language === 'bn' ? upz.nameBn : upz.nameEn,
    sublabel: language === 'bn' ? upz.nameEn : upz.nameBn,
    searchText: `${upz.nameEn} ${upz.nameBn}`,
  })), [language, current.district])
  const unionOptions = useMemo(() => getUnionOptions(current.district, current.upazila).map((item) => ({
    value: item.nameEn,
    label: language === 'bn' ? item.nameBn : item.nameEn,
    sublabel: language === 'bn' ? item.nameEn : item.nameBn,
    searchText: `${item.nameEn} ${item.nameBn}`,
  })), [language, current.district, current.upazila])

  async function applyPoint(lat, lng, source, geocode) {
    let payload = geocode
    if (payload === undefined) {
      try { payload = await reverseGeocode(lat, lng) } catch { payload = null }
    }
    const matched = matchBangladeshLocationFromGeocode({ address: payload?.address || {}, displayName: payload?.display_name || '', lat, lon: lng })
    if (!matched.ok) {
      setMessage(t(matched.outsideBangladesh ? 'rxLocationOutsideBd' : 'rxLocationNotMatched'))
      if (matched.outsideBangladesh) return
    } else {
      setMessage('')
    }
    update({
      source,
      latitude: lat,
      longitude: lng,
      district: matched.ok ? matched.district : current.district,
      upazila: matched.ok ? matched.upazila || '' : current.upazila,
      unionName: matched.ok ? matched.unionName || '' : current.unionName,
    })
  }

  async function useGps() {
    setLocating(true)
    setMessage('')
    try {
      const position = await getCurrentGpsPosition()
      await applyPoint(position.lat, position.lng, 'gps')
    } catch {
      setMessage(t('rxLocationGpsFailed'))
    } finally {
      setLocating(false)
    }
  }

  const fromProfile = profileRxLocation(profile)
  return (
    <div className="rx-sheet-location-fields">
      <div className="rx-context-chips">
        <button type="button" className="rx-context-chip" onClick={useGps} disabled={locating}>
          <Icon name="pin" size={14} /> {locating ? t('rxLocationLocating') : t('rxLocationGps')}
        </button>
        <button type="button" className="rx-context-chip" onClick={() => setPickerOpen(true)}>
          <Icon name="map" size={14} /> {t('rxLocationPin')}
        </button>
        {fromProfile && (
          <button type="button" className="rx-context-chip" onClick={() => { onChange(fromProfile); setMessage('') }}>
            <Icon name="user" size={14} /> {t('rxLocationProfile')}
          </button>
        )}
        {hasRxLocation(current) && (
          <button type="button" className="rx-context-chip is-quiet" onClick={() => { onChange(EMPTY_RX_LOCATION); setMessage('') }}>
            {t('rxLocationClear')}
          </button>
        )}
      </div>
      <div className="rx-context-row rx-context-row--three">
        <SearchableSelect
          id="rx-district"
          value={current.district}
          options={districtOptions}
          placeholder={t('authDistrictPlaceholder')}
          searchPlaceholder={t('authSearchDistrictPlaceholder')}
          emptyText={t('authNoMatchesFound')}
          onChange={(district) => update({ district, upazila: '', unionName: '', source: current.latitude != null ? current.source : 'ulo_select' })}
        />
        <SearchableSelect
          id="rx-upazila"
          value={current.upazila}
          options={upazilaOptions}
          disabled={!current.district}
          placeholder={t('rxUloPlaceholder')}
          searchPlaceholder={t('authSearchUpazilaPlaceholder')}
          emptyText={t('authNoMatchesFound')}
          onChange={(upazila) => update({ upazila, unionName: '', source: current.latitude != null ? current.source : 'ulo_select' })}
        />
        <SearchableSelect
          id="rx-union"
          value={current.unionName}
          options={unionOptions}
          disabled={!current.upazila}
          placeholder={t('rxUnionPlaceholder')}
          searchPlaceholder={t('rxUnionPlaceholder')}
          emptyText={t('authNoMatchesFound')}
          onChange={(unionName) => update({ unionName })}
        />
      </div>
      {message && <p className="rx-context-warning" role="status">{message}</p>}
      {pickerOpen && (
        <Suspense fallback={null}>
          <MapPinPicker
            initialPosition={current.latitude != null ? { lat: current.latitude, lng: current.longitude } : null}
            fallbackCenter={resolveAdminCentroid(current.district || profile?.district || '', current.upazila || profile?.upazila || '')}
            onConfirm={({ lat, lng, source, geocode }) => {
              setPickerOpen(false)
              applyPoint(lat, lng, source === 'gps' ? 'gps' : 'map_pin', geocode ?? undefined)
            }}
            onClose={() => setPickerOpen(false)}
            t={t}
          />
        </Suspense>
      )}
    </div>
  )
}

/**
 * Compact flock sheet shown after a photo is taken / picked, or when an antibiotic search is
 * "Prescribed / used on flock": optional saved shed, who gave the medicine (2×2, required), bird type
 * (required), farm location (auto-filled, Change), optional signs and suspected disease, and "use the
 * same details for this session". Edits a draft; Continue returns it via onConfirm.
 * Same fields as Android RxContextSheet (lib/features/rxscan/rx_context.dart).
 */
export default function RxContextSheet({ initial, onConfirm, onCancel, t, language, profile, sheds = [] }) {
  // Location: kept if already set, else the profile area, else one quiet GPS attempt per session.
  const [draft, setDraft] = useState(() => {
    const location = { ...EMPTY_RX_LOCATION, ...initial?.location }
    return { ...initial, location: hasRxLocation(location) ? location : (profileRxLocation(profile) || location) }
  })
  const [autoGps] = useState(() => !autoGpsTried && !hasRxLocation(initial?.location) && !profileRxLocation(profile))
  const [locating, setLocating] = useState(autoGps)
  const [showErrors, setShowErrors] = useState(false)
  const [editLocation, setEditLocation] = useState(false)
  const [layerHint, setLayerHint] = useState(false)
  const dialogRef = useRef(null)

  useEffect(() => {
    if (!autoGps) return undefined
    autoGpsTried = true
    let cancelled = false
    ;(async () => {
      try {
        const position = await getCurrentGpsPosition()
        let geo = null
        try { geo = await reverseGeocode(position.lat, position.lng) } catch { geo = null }
        if (cancelled) return
        const matched = matchBangladeshLocationFromGeocode({ address: geo?.address || {}, displayName: geo?.display_name || '', lat: position.lat, lon: position.lng })
        if (matched.outsideBangladesh) return
        setDraft((prev) => (hasRxLocation(prev.location) ? prev : {
          ...prev,
          location: {
            source: 'gps',
            latitude: position.lat,
            longitude: position.lng,
            district: matched.ok ? matched.district : '',
            upazila: matched.ok ? matched.upazila || '' : '',
            unionName: matched.ok ? matched.unionName || '' : '',
          },
        }))
      } catch {
        // No permission / no fix: the user can set the place with Change.
      } finally {
        if (!cancelled) setLocating(false)
      }
    })()
    return () => { cancelled = true }
  }, [autoGps])

  // Escape closes; focus moves into the sheet and the page behind does not scroll.
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
    }
  }, [onCancel])

  const set = (patch) => setDraft((prev) => ({ ...prev, ...patch }))

  function pickShed(shed) {
    const type = productionTypeForShedSpecies(shed.species)
    const layer = !type && shed.species === 'Layer'
    setLayerHint(layer)
    setDraft((prev) => {
      const next = { ...prev, shedId: shed.id }
      if (type) next.productionType = type
      else if (layer && !String(prev.productionType).startsWith('layer_')) next.productionType = ''
      if (!hasRxLocation(prev.location)) next.location = profileRxLocation(profile) || prev.location
      return next
    })
  }

  function submit(event) {
    event.preventDefault()
    const next = { ...draft, clinicalSigns: String(draft.clinicalSigns || '').trim(), suspectedDisease: String(draft.suspectedDisease || '').trim() }
    if (!isRxContextComplete(next)) {
      setShowErrors(true)
      return
    }
    onConfirm(next)
  }

  const missingPrescriber = showErrors && !PRESCRIBER_TYPES.includes(draft.prescribedBy)
  const missingProduction = showErrors && !PRODUCTION_TYPES.includes(draft.productionType)
  const place = rxLocationLabel(draft.location, language)

  return createPortal(
    <div className="rx-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
      <form
        ref={dialogRef}
        tabIndex={-1}
        className="rx-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rx-sheet-title"
        onSubmit={submit}
        noValidate
      >
        <div className="rx-sheet-head">
          <div>
            <h3 id="rx-sheet-title">{t('rxSheetTitle')}</h3>
            <p>{t('rxSheetHint')}</p>
          </div>
          <button type="button" className="rx-sheet-close" onClick={onCancel} aria-label={t('cancel')}><X size={18} aria-hidden="true" /></button>
        </div>

        {sheds.length > 0 && (
          <div className="rx-sheet-field">
            <span className="rx-sheet-label">{t('rxSheetSavedShed')} <em>({t('rxOptional')})</em></span>
            <div className="rx-sheet-sheds">
              {sheds.slice(0, 12).map((shed) => (
                <button
                  key={shed.id}
                  type="button"
                  className={`rx-context-chip${draft.shedId === shed.id ? ' is-selected' : ''}`}
                  aria-pressed={draft.shedId === shed.id}
                  onClick={() => pickShed(shed)}
                >
                  <Warehouse size={14} aria-hidden="true" /> {shed.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className={`rx-sheet-field${missingPrescriber ? ' has-error' : ''}`}>
          <span className="rx-sheet-label" id="rx-sheet-prescriber">{t('rxPrescriberLabel')} *</span>
          <div className="rx-sheet-grid" role="radiogroup" aria-labelledby="rx-sheet-prescriber">
            {PRESCRIBER_TYPES.map((type) => {
              const selected = draft.prescribedBy === type
              return (
                <button key={type} type="button" role="radio" aria-checked={selected} className={`rx-sheet-choice${selected ? ' is-selected' : ''}`} onClick={() => set({ prescribedBy: type })}>
                  {selected ? <CheckCircle2 size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}
                  <span>{t(`rxPrescriber_${type}`)}</span>
                </button>
              )
            })}
          </div>
          {missingPrescriber && <p className="rx-sheet-error" role="alert">{t('rxSheetPrescriberRequired')}</p>}
        </div>

        <label className={`rx-sheet-field${missingProduction ? ' has-error' : ''}`}>
          <span className="rx-sheet-label">{t('rxProductionLabel')} *</span>
          <select value={draft.productionType} onChange={(event) => { set({ productionType: event.target.value }); setLayerHint(false) }}>
            <option value="">{t('rxProductionPlaceholder')}</option>
            {PRODUCTION_TYPES.map((type) => <option key={type} value={type}>{t(`rxProduction_${type}`)}</option>)}
          </select>
          {layerHint && <small className="rx-sheet-help">{t('rxSheetLayerHint')}</small>}
          {missingProduction && <small className="rx-sheet-error" role="alert">{t('rxProductionPlaceholder')}</small>}
        </label>

        <div className="rx-sheet-field">
          <span className="rx-sheet-label">{t('rxLocationTitle')}</span>
          <div className="rx-sheet-place">
            <MapPin size={16} aria-hidden="true" />
            <span className={place ? '' : 'is-muted'}>{locating ? t('rxLocationLocating') : (place || t('rxSheetLocationNotSet'))}</span>
            <button type="button" className="rx-sheet-link" onClick={() => setEditLocation((open) => !open)} aria-expanded={editLocation}>
              {editLocation ? t('rxSheetLocationDone') : t('rxSheetLocationChange')}
            </button>
          </div>
          {editLocation && (
            <RxLocationFields location={draft.location} onChange={(location) => set({ location })} t={t} language={language} profile={profile} />
          )}
        </div>

        <label className="rx-sheet-field">
          <span className="rx-sheet-label">{t('rxSheetSigns')} <em>({t('rxOptional')})</em></span>
          <input type="text" maxLength={200} value={draft.clinicalSigns || ''} placeholder={t('rxDiseasePlaceholder')} onChange={(event) => set({ clinicalSigns: event.target.value })} />
        </label>
        <label className="rx-sheet-field">
          <span className="rx-sheet-label">{t('rxSheetSuspected')} <em>({t('rxOptional')})</em></span>
          <input type="text" maxLength={100} value={draft.suspectedDisease || ''} onChange={(event) => set({ suspectedDisease: event.target.value })} />
        </label>

        <label className="rx-sheet-check">
          <input type="checkbox" checked={Boolean(draft.sameForSession)} onChange={(event) => set({ sameForSession: event.target.checked })} />
          <span>{t('rxSheetSameSession')}</span>
        </label>

        <div className="rx-sheet-actions">
          <button type="button" className="diagnosis-reset" onClick={onCancel}>{t('cancel')}</button>
          <button type="submit" className="diagnosis-submit">{t('rxSheetContinue')}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}

/** "To treat birds" or "Just to learn", before every scan and antibiotic search. Only treatment is counted. */
export function RxPurposePrompt({ onFlock, onInfo, onCancel, t }) {
  const dialogRef = useRef(null)
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKey)
    dialogRef.current?.focus()
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])
  return createPortal(
    <div className="rx-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
      <div ref={dialogRef} tabIndex={-1} className="rx-sheet rx-sheet--small" role="dialog" aria-modal="true" aria-labelledby="rx-purpose-title">
        <h3 id="rx-purpose-title">{t('rxPurposeTitle')}</h3>
        <p className="rx-sheet-sub">{t('rxPurposeHint')}</p>
        <div className="rx-sheet-actions rx-sheet-actions--stack">
          <button type="button" className="diagnosis-submit" onClick={onFlock}>{t('rxPurposeFlock')}</button>
          <button type="button" className="diagnosis-reset" onClick={onInfo}>{t('rxPurposeInfo')}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
