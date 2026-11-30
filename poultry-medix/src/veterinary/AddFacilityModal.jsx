import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Award, Crosshair, ImagePlus, Loader2, X } from 'lucide-react'
import SearchableSelect from '../components/SearchableSelect.jsx'
import Icon from '../components/Icon.jsx'
import {
  getDistrictOptions,
  getUnionOptions,
  getUpazilaOptions,
  matchBangladeshLocationFromGeocode,
} from '../data/bangladeshLocations.js'
import { formatCoordinatePair, isFiniteCoordinatePair, resolveAdminCentroid } from '../lib/geoLocation.js'
import { FACILITY_REWARD_POINTS, SUBMISSION_FACILITY_TYPES } from '../lib/vetFacilityFinder.js'
import '../components/MapPinPicker.css'

const MapPinPicker = lazy(() => import('../components/MapPinPicker.jsx'))
const MAX_PHOTO_BYTES = 2 * 1024 * 1024

export default function AddFacilityModal({ language, t, initialDistrict = '', initialUpazila = '', onSubmit, onClose }) {
  const [values, setValues] = useState({
    name: '',
    bnName: '',
    facilityType: 'govt_ulo',
    district: initialDistrict,
    upazila: initialUpazila,
    unionName: '',
    latitude: null,
    longitude: null,
    phone: '',
    services: '',
    emergency24x7: false,
  })
  const [photo, setPhoto] = useState(null)
  const [photoError, setPhotoError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const set = (field, value) => setValues((prev) => ({ ...prev, [field]: value }))
  const hasPin = isFiniteCoordinatePair(values.latitude, values.longitude)

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !pickerOpen) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, pickerOpen])

  const districtOptions = useMemo(() => getDistrictOptions().map((d) => ({
    value: d.id,
    label: language === 'bn' ? d.nameBn : d.nameEn,
    sublabel: language === 'bn' ? d.nameEn : d.nameBn,
    searchText: `${d.nameEn} ${d.officialNameEn} ${d.nameBn}`,
  })), [language])
  const upazilaOptions = useMemo(() => getUpazilaOptions(values.district).map((u) => ({
    value: u.nameEn,
    label: language === 'bn' ? u.nameBn : u.nameEn,
    sublabel: language === 'bn' ? u.nameEn : u.nameBn,
    searchText: `${u.nameEn} ${u.nameBn}`,
  })), [values.district, language])
  const unionOptions = useMemo(() => getUnionOptions(values.district, values.upazila).map((u) => ({
    value: u.nameEn,
    label: language === 'bn' ? u.nameBn : u.nameEn,
    sublabel: language === 'bn' ? u.nameEn : u.nameBn,
    searchText: `${u.nameEn} ${u.nameBn}`,
  })), [values.district, values.upazila, language])

  function handlePin({ lat, lng, geocode }) {
    setPickerOpen(false)
    setValues((prev) => {
      const next = { ...prev, latitude: lat, longitude: lng }
      const matched = matchBangladeshLocationFromGeocode({
        address: geocode?.address || {},
        displayName: geocode?.display_name || '',
        lat,
        lon: lng,
      })
      if (matched.ok) {
        next.district = matched.district
        next.upazila = matched.upazila || ''
        next.unionName = matched.unionName || ''
      }
      return next
    })
  }

  function handlePhoto(event) {
    const file = event.target.files?.[0] || null
    if (file && file.size > MAX_PHOTO_BYTES) {
      setPhotoError(t('authFileTooLarge'))
      event.target.value = ''
      return
    }
    setPhotoError('')
    setPhoto(file)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')
    setSubmitting(true)
    const result = await onSubmit(values, photo)
    setSubmitting(false)
    if (!result?.ok) setFormError(t(result?.errorKey || 'finderErrSubmit'))
  }

  return createPortal(
    <div
      className="pmx-mappick-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section className="pmx-mappick-panel pmx-finder-add-panel" role="dialog" aria-modal="true" aria-labelledby="pmx-add-facility-title">
        <header className="pmx-mappick-header">
          <div>
            <h2 id="pmx-add-facility-title">{t('finderAddTitle')}</h2>
            <p className="pmx-finder-reward-pill">
              <Award size={13} aria-hidden="true" />
              <span>{t('finderRewardBadge', { points: FACILITY_REWARD_POINTS })}</span>
            </p>
          </div>
          <button type="button" className="pmx-mappick-close" aria-label={t('close')} onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <form className="pmx-finder-form" onSubmit={handleSubmit}>
          <div className="pmx-finder-form-row">
            <label className="pmx-finder-field">
              <span>{t('finderFieldNameEn')}</span>
              <input required maxLength={160} value={values.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Upazila Livestock Office, Paba" />
            </label>
            <label className="pmx-finder-field">
              <span>{t('finderFieldNameBn')}</span>
              <input maxLength={160} value={values.bnName} onChange={(e) => set('bnName', e.target.value)} placeholder="যেমন: উপজেলা প্রাণিসম্পদ দপ্তর, পবা" />
            </label>
          </div>

          <div className="pmx-finder-field">
            <span>{t('finderFieldType')}</span>
            <div className="pmx-chip-grid" role="radiogroup" aria-label={t('finderFieldType')}>
              {SUBMISSION_FACILITY_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={values.facilityType === type}
                  className={`pmx-select-chip${values.facilityType === type ? ' is-selected' : ''}`}
                  onClick={() => set('facilityType', type)}
                >
                  {t(`finderType_${type}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="pmx-finder-pin-row">
            <button type="button" className="pmx-location-detect-btn" onClick={() => setPickerOpen(true)}>
              <Crosshair size={15} aria-hidden="true" />
              <span>{hasPin ? t('mapPinEditBtn') : t('finderFieldPin')}</span>
            </button>
            {hasPin
              ? <span className="pmx-precise-loc-coords">{formatCoordinatePair(values.latitude, values.longitude)}</span>
              : <span className="pmx-field-hint">{t('finderPinRequired')}</span>}
          </div>

          <div className="pmx-finder-form-row">
            <div className="pmx-finder-field">
              <span>{t('authDistrictLabel')}</span>
              <SearchableSelect
                id="facility-district"
                value={values.district}
                options={districtOptions}
                placeholder={t('authDistrictPlaceholder')}
                searchPlaceholder={t('authSearchDistrictPlaceholder')}
                emptyText={t('authNoMatchesFound')}
                icon={<Icon name="pin" size={17} />}
                onChange={(next) => setValues((prev) => ({ ...prev, district: next, upazila: '', unionName: '' }))}
              />
            </div>
            <div className="pmx-finder-field">
              <span>{t('authUpazilaLabel')}</span>
              <SearchableSelect
                id="facility-upazila"
                value={values.upazila}
                options={upazilaOptions}
                placeholder={t('authUpazilaPlaceholder')}
                searchPlaceholder={t('authSearchUpazilaPlaceholder')}
                useCustomTemplate={t('authUseTypedOption')}
                customTypeHint={t('authCustomUpazilaHint')}
                emptyText={t('authNoMatchesFound')}
                icon={<Icon name="map" size={17} />}
                disabled={!values.district}
                allowCustom
                onChange={(next) => setValues((prev) => ({ ...prev, upazila: next, unionName: '' }))}
              />
            </div>
          </div>

          <div className="pmx-finder-field">
            <span>{t('authUnionLabel')}</span>
            <SearchableSelect
              id="facility-union"
              value={values.unionName}
              options={unionOptions}
              placeholder={t('authUnionPlaceholder')}
              searchPlaceholder={t('authSearchUnionPlaceholder')}
              useCustomTemplate={t('authUseTypedOption')}
              customTypeHint={t('authCustomUnionHint')}
              emptyText={t('authNoMatchesFound')}
              icon={<Icon name="pin" size={17} />}
              disabled={!values.district || !values.upazila}
              allowCustom
              onChange={(next) => set('unionName', next)}
            />
          </div>

          <div className="pmx-finder-form-row">
            <label className="pmx-finder-field">
              <span>{t('finderFieldPhone')}</span>
              <input type="tel" maxLength={30} value={values.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+880 1XXXXXXXXX" />
            </label>
            <label className="pmx-finder-check">
              <input type="checkbox" checked={values.emergency24x7} onChange={(e) => set('emergency24x7', e.target.checked)} />
              <span>{t('finderField247')}</span>
            </label>
          </div>

          <label className="pmx-finder-field">
            <span>{t('finderFieldServices')}</span>
            <textarea rows={2} maxLength={400} value={values.services} onChange={(e) => set('services', e.target.value)} placeholder={t('finderFieldServicesPlaceholder')} />
          </label>

          <div className="pmx-finder-field">
            <span>{t('finderFieldPhoto')} <em className="pmx-optional-tag">{t('authOptionalBadge')}</em></span>
            <label className="pmx-upload-drop">
              <ImagePlus size={15} aria-hidden="true" />
              <span>{photo ? photo.name : t('authChooseFileBtn')}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={handlePhoto} />
            </label>
            {photoError && <p className="pmx-upload-err">{photoError}</p>}
          </div>

          {formError && <p className="pmx-mappick-msg is-error" role="alert">{formError}</p>}

          <footer className="pmx-mappick-footer">
            <p className="pmx-precise-loc-note">{t('finderReviewNote')}</p>
            <div className="pmx-mappick-footer-btns">
              <button type="button" className="pmx-mappick-btn is-ghost" onClick={onClose}>{t('mapPinCancel')}</button>
              <button type="submit" className="pmx-mappick-btn is-primary" disabled={submitting || !hasPin}>
                {submitting ? <Loader2 size={14} className="pmx-spin" aria-hidden="true" /> : t('finderSubmitBtn')}
              </button>
            </div>
          </footer>
        </form>
      </section>

      {pickerOpen && (
        <Suspense fallback={null}>
          <MapPinPicker
            initialPosition={hasPin ? { lat: values.latitude, lng: values.longitude } : null}
            fallbackCenter={resolveAdminCentroid(values.district, values.upazila)}
            onConfirm={handlePin}
            onClose={() => setPickerOpen(false)}
            t={t}
          />
        </Suspense>
      )}
    </div>,
    document.body,
  )
}
