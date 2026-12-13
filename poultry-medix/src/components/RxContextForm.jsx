import { lazy, Suspense, useMemo, useState } from 'react'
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
import { EMPTY_RX_CONTEXT, saveRxContext } from '../lib/rxContext.js'
import '../components/MapPinPicker.css'

const MapPinPicker = lazy(() => import('./MapPinPicker.jsx'))

/**
 * Simplified flock context asked before every prescription scan or manual drug search:
 * who prescribed it, disease / signs, bird type, and an optional location (GPS, map pin,
 * profile, or Upazila Livestock Office / union pick). No veterinarian name or registration number.
 */
export default function RxContextForm({ value, onChange, t, language, profile, showErrors = false }) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [locating, setLocating] = useState(false)
  const [locationMessage, setLocationMessage] = useState('')
  const location = value.location || EMPTY_RX_CONTEXT.location

  const update = (patch) => {
    const next = { ...value, ...patch }
    onChange(next)
    saveRxContext(next)
  }
  const updateLocation = (patch) => update({ location: { ...location, ...patch } })

  const districtOptions = useMemo(() => getDistrictOptions().map((dist) => ({
    value: dist.id,
    label: language === 'bn' ? dist.nameBn : dist.nameEn,
    sublabel: language === 'bn' ? dist.nameEn : dist.nameBn,
    searchText: `${dist.nameEn} ${dist.officialNameEn} ${dist.nameBn}`,
  })), [language])
  const upazilaOptions = useMemo(() => getUpazilaOptions(location.district).map((upz) => ({
    value: upz.nameEn,
    label: language === 'bn' ? upz.nameBn : upz.nameEn,
    sublabel: language === 'bn' ? upz.nameEn : upz.nameBn,
    searchText: `${upz.nameEn} ${upz.nameBn}`,
  })), [language, location.district])
  const unionOptions = useMemo(() => getUnionOptions(location.district, location.upazila).map((item) => ({
    value: item.nameEn,
    label: language === 'bn' ? item.nameBn : item.nameEn,
    sublabel: language === 'bn' ? item.nameEn : item.nameBn,
    searchText: `${item.nameEn} ${item.nameBn}`,
  })), [language, location.district, location.upazila])

  async function applyPoint(lat, lng, source, geocode) {
    let payload = geocode
    if (payload === undefined) {
      try { payload = await reverseGeocode(lat, lng) } catch { payload = null }
    }
    const matched = matchBangladeshLocationFromGeocode({ address: payload?.address || {}, displayName: payload?.display_name || '', lat, lon: lng })
    if (!matched.ok) {
      setLocationMessage(t(matched.outsideBangladesh ? 'rxLocationOutsideBd' : 'rxLocationNotMatched'))
      if (matched.outsideBangladesh) return
    } else {
      setLocationMessage('')
    }
    updateLocation({
      source,
      latitude: lat,
      longitude: lng,
      district: matched.ok ? matched.district : location.district,
      upazila: matched.ok ? matched.upazila || '' : location.upazila,
      unionName: matched.ok ? matched.unionName || '' : location.unionName,
    })
  }

  async function useGps() {
    setLocating(true)
    setLocationMessage('')
    try {
      const position = await getCurrentGpsPosition()
      await applyPoint(position.lat, position.lng, 'gps')
    } catch {
      setLocationMessage(t('rxLocationGpsFailed'))
    } finally {
      setLocating(false)
    }
  }

  function useProfile() {
    const lat = Number(profile?.latitude)
    const lng = Number(profile?.longitude)
    const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && profile?.latitude != null
    updateLocation({
      source: 'profile',
      latitude: hasPoint ? lat : null,
      longitude: hasPoint ? lng : null,
      district: profile?.district || '',
      upazila: profile?.upazila || '',
      unionName: profile?.union_name || '',
    })
    setLocationMessage('')
  }

  const missingPrescriber = showErrors && !PRESCRIBER_TYPES.includes(value.prescribedBy)
  const missingProduction = showErrors && !PRODUCTION_TYPES.includes(value.productionType)
  const missingDisease = showErrors && String(value.targetDisease || '').trim().length < 2
  const hasLocation = Boolean(location.district || location.latitude != null)

  return (
    <fieldset className="rx-context-form">
      <legend>{t('rxContextTitle')}</legend>
      <p className="rx-context-hint">{t('rxContextHint')}</p>

      <div className={`rx-context-field${missingPrescriber ? ' has-error' : ''}`}>
        <span className="rx-context-label" id="rx-prescriber-label">{t('rxPrescriberLabel')} *</span>
        <div className="rx-context-chips" role="radiogroup" aria-labelledby="rx-prescriber-label">
          {PRESCRIBER_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={value.prescribedBy === type}
              className={`rx-context-chip${value.prescribedBy === type ? ' is-selected' : ''}`}
              onClick={() => update({ prescribedBy: type })}
            >
              {t(`rxPrescriber_${type}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="rx-context-row">
        <label className={`rx-context-field${missingDisease ? ' has-error' : ''}`}>
          <span className="rx-context-label">{t('rxDiseaseLabel')} *</span>
          <input
            type="text"
            maxLength={300}
            value={value.targetDisease}
            placeholder={t('rxDiseasePlaceholder')}
            onChange={(event) => update({ targetDisease: event.target.value })}
          />
        </label>
        <label className={`rx-context-field${missingProduction ? ' has-error' : ''}`}>
          <span className="rx-context-label">{t('rxProductionLabel')} *</span>
          <select value={value.productionType} onChange={(event) => update({ productionType: event.target.value })}>
            <option value="">{t('rxProductionPlaceholder')}</option>
            {PRODUCTION_TYPES.map((type) => <option key={type} value={type}>{t(`rxProduction_${type}`)}</option>)}
          </select>
        </label>
      </div>

      <details className="rx-context-location" open={hasLocation || undefined}>
        <summary>
          <Icon name="pin" size={15} />
          <span>{t('rxLocationTitle')}</span>
          <em>{t('rxOptional')}</em>
        </summary>
        <p className="rx-context-hint">{t('rxLocationHint')}</p>
        <div className="rx-context-chips">
          <button type="button" className="rx-context-chip" onClick={useGps} disabled={locating}>
            <Icon name="pin" size={14} /> {locating ? t('rxLocationLocating') : t('rxLocationGps')}
          </button>
          <button type="button" className="rx-context-chip" onClick={() => setPickerOpen(true)}>
            <Icon name="map" size={14} /> {t('rxLocationPin')}
          </button>
          {profile?.district && (
            <button type="button" className="rx-context-chip" onClick={useProfile}>
              <Icon name="user" size={14} /> {t('rxLocationProfile')}
            </button>
          )}
          {hasLocation && (
            <button type="button" className="rx-context-chip is-quiet" onClick={() => { updateLocation(EMPTY_RX_CONTEXT.location); setLocationMessage('') }}>
              {t('rxLocationClear')}
            </button>
          )}
        </div>
        <div className="rx-context-row rx-context-row--three">
          <SearchableSelect
            id="rx-district"
            value={location.district}
            options={districtOptions}
            placeholder={t('authDistrictPlaceholder')}
            searchPlaceholder={t('authSearchDistrictPlaceholder')}
            emptyText={t('authNoMatchesFound')}
            onChange={(district) => updateLocation({ district, upazila: '', unionName: '', source: location.latitude != null ? location.source : 'ulo_select' })}
          />
          <SearchableSelect
            id="rx-upazila"
            value={location.upazila}
            options={upazilaOptions}
            disabled={!location.district}
            placeholder={t('rxUloPlaceholder')}
            searchPlaceholder={t('authSearchUpazilaPlaceholder')}
            emptyText={t('authNoMatchesFound')}
            onChange={(upazila) => updateLocation({ upazila, unionName: '', source: location.latitude != null ? location.source : 'ulo_select' })}
          />
          <SearchableSelect
            id="rx-union"
            value={location.unionName}
            options={unionOptions}
            disabled={!location.upazila}
            placeholder={t('rxUnionPlaceholder')}
            searchPlaceholder={t('rxUnionPlaceholder')}
            emptyText={t('authNoMatchesFound')}
            onChange={(unionName) => updateLocation({ unionName })}
          />
        </div>
        {location.latitude != null && (
          <p className="rx-context-hint">{t('rxLocationPinned')}: {Number(location.latitude).toFixed(3)}, {Number(location.longitude).toFixed(3)}</p>
        )}
        {locationMessage && <p className="rx-context-warning" role="status">{locationMessage}</p>}
      </details>

      {pickerOpen && (
        <Suspense fallback={null}>
          <MapPinPicker
            initialPosition={location.latitude != null ? { lat: location.latitude, lng: location.longitude } : null}
            fallbackCenter={resolveAdminCentroid(location.district || profile?.district || '', location.upazila || profile?.upazila || '')}
            onConfirm={({ lat, lng, source, geocode }) => {
              setPickerOpen(false)
              applyPoint(lat, lng, source === 'gps' ? 'gps' : 'map_pin', geocode ?? undefined)
            }}
            onClose={() => setPickerOpen(false)}
            t={t}
          />
        </Suspense>
      )}
    </fieldset>
  )
}
