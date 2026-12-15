import { lazy, Suspense, useMemo, useState } from 'react'
import Icon from './Icon.jsx'
import SearchableSelect from './SearchableSelect.jsx'
import {
  getDistrictOptions,
  getUpazilaOptions,
  matchBangladeshLocationFromGeocode,
} from '../data/bangladeshLocations.js'
import { getCurrentGpsPosition, resolveAdminCentroid, reverseGeocode } from '../lib/geoLocation.js'
import { hasContributionLocation } from '../lib/contributeForm.js'
import './MapPinPicker.css'

const MapPinPicker = lazy(() => import('./MapPinPicker.jsx'))

/** Mandatory contribution location: District + Upazila, or a GPS / map pin (existing MapPinPicker). */
export default function ContributeLocationField({ value, onChange, t, language }) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [locating, setLocating] = useState(false)
  const [message, setMessage] = useState('')
  const isSet = hasContributionLocation(value)
  const update = (patch) => onChange({ ...value, ...patch })

  const districtOptions = useMemo(() => getDistrictOptions().map((dist) => ({
    value: dist.id,
    label: language === 'bn' ? dist.nameBn : dist.nameEn,
    sublabel: language === 'bn' ? dist.nameEn : dist.nameBn,
    searchText: `${dist.nameEn} ${dist.officialNameEn} ${dist.nameBn}`,
  })), [language])
  const upazilaOptions = useMemo(() => getUpazilaOptions(value.district).map((upz) => ({
    value: upz.nameEn,
    label: language === 'bn' ? upz.nameBn : upz.nameEn,
    sublabel: language === 'bn' ? upz.nameEn : upz.nameBn,
    searchText: `${upz.nameEn} ${upz.nameBn}`,
  })), [language, value.district])

  async function applyPoint(lat, lng, source, geocode) {
    let payload = geocode
    if (payload === undefined) {
      try { payload = await reverseGeocode(lat, lng) } catch { payload = null }
    }
    const matched = matchBangladeshLocationFromGeocode({ address: payload?.address || {}, displayName: payload?.display_name || '', lat, lon: lng })
    if (!matched.ok && matched.outsideBangladesh) {
      setMessage(t('ctbOutsideBd'))
      return
    }
    setMessage('')
    onChange({
      source,
      latitude: lat,
      longitude: lng,
      district: matched.ok ? matched.district : value.district,
      upazila: matched.ok ? (matched.upazila || '') : value.upazila,
    })
  }

  async function useGps() {
    setLocating(true)
    setMessage('')
    try {
      const position = await getCurrentGpsPosition()
      await applyPoint(position.lat, position.lng, 'gps')
    } catch {
      setMessage(t('ctbGpsFailed'))
    } finally {
      setLocating(false)
    }
  }

  const place = [value.upazila, value.district].filter(Boolean).join(', ')
  const pointText = value.latitude != null ? `${Number(value.latitude).toFixed(3)}, ${Number(value.longitude).toFixed(3)}` : ''

  return (
    <fieldset className={`pm-ctb-location${isSet ? ' is-set' : ''}`}>
      <legend><Icon name="pin" size={15} /> {t('ctbLocationHeading')}</legend>
      <p className="pm-ctb-hint">{t('ctbLocationHint')}</p>
      <div className="pm-ctb-row">
        <SearchableSelect
          id="ctb-district"
          value={value.district}
          options={districtOptions}
          placeholder={t('ctbDistrict')}
          searchPlaceholder={t('authSearchDistrictPlaceholder')}
          emptyText={t('authNoMatchesFound')}
          onChange={(district) => update({ district, upazila: '', latitude: null, longitude: null, source: 'admin_select' })}
        />
        <SearchableSelect
          id="ctb-upazila"
          value={value.upazila}
          options={upazilaOptions}
          disabled={!value.district}
          placeholder={t('ctbUpazila')}
          searchPlaceholder={t('authSearchUpazilaPlaceholder')}
          emptyText={t('authNoMatchesFound')}
          onChange={(upazila) => update({ upazila, latitude: null, longitude: null, source: 'admin_select' })}
        />
      </div>
      <div className="pm-ctb-chips">
        <button type="button" className="pm-ctb-chip" onClick={useGps} disabled={locating}>
          <Icon name="pin" size={14} /> {locating ? t('ctbLocating') : t('ctbUseGps')}
        </button>
        <button type="button" className="pm-ctb-chip" onClick={() => setPickerOpen(true)}>
          <Icon name="map" size={14} /> {t('ctbPinOnMap')}
        </button>
        {isSet && (
          <button type="button" className="pm-ctb-chip is-quiet" onClick={() => { onChange({ district: '', upazila: '', latitude: null, longitude: null, source: '' }); setMessage('') }}>
            {t('ctbClearLocation')}
          </button>
        )}
      </div>
      <p className={`pm-ctb-status${isSet ? ' is-ok' : ' is-missing'}`} role="status">
        {isSet ? t('ctbLocationSet', { place: [place, pointText].filter(Boolean).join(' · ') }) : t('ctbLocationMissing')}
      </p>
      {message && <p className="pm-ctb-warning" role="alert">{message}</p>}
      {pickerOpen && (
        <Suspense fallback={null}>
          <MapPinPicker
            initialPosition={value.latitude != null ? { lat: value.latitude, lng: value.longitude } : null}
            fallbackCenter={resolveAdminCentroid(value.district, value.upazila)}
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
