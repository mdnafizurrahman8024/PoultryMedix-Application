import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Crosshair, FileCheck2, ImagePlus, Loader2, MapPin, Upload, X } from 'lucide-react'
import Icon from './Icon.jsx'
import SearchableSelect from './SearchableSelect.jsx'
import { useLanguage } from '../context/useLanguage.js'
import {
  BD_VET_UNIVERSITIES,
  FARMER_FARM_TYPES,
  FARMER_SHED_TYPES,
  STUDENT_INTEREST_TAGS,
  VET_STUDENT_YEARS,
  getDistrictOptions,
  getUnionOptions,
  getUpazilaOptions,
  matchBangladeshLocationFromGeocode,
} from '../lib/roleAccessControl.js'
import {
  formatCoordinatePair,
  isFiniteCoordinatePair,
  resolveAdminCentroid,
  reverseGeocode,
} from '../lib/geoLocation.js'
import { getLiveLocation } from '../lib/liveLocation.js'
import AvatarCropper from './AvatarCropper.jsx'
import { MAX_SOURCE_BYTES } from '../lib/avatarCrop.js'
import './MapPinPicker.css'

const MapPinPicker = lazy(() => import('./MapPinPicker.jsx'))

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

// What this role has to prove before the account counts as verified (farmers: nothing).
function VerifyNote({ role, show, t }) {
  return show ? <p className={role === 'FARMER' ? 'pmx-farmer-open-note' : 'pmx-vet-pending-banner'} data-verify-note={role}>{t(`pmVerify_${role}`)}</p> : null
}

function OptionalFilePicker({ id, label, hint, file, onChange, accept = 'image/*,.pdf', required = false, crop = false, t }) {
  const [sizeError, setSizeError] = useState(false)
  const [cropSource, setCropSource] = useState(null)

  function handleFilePick(event) {
    const picked = event.target.files?.[0] || null
    if (!picked) {
      setSizeError(false)
      onChange(null)
      return
    }
    if (crop && picked.size <= MAX_SOURCE_BYTES) {
      setSizeError(false)
      event.target.value = ''
      setCropSource(picked) // the finished photo is small, so the original may be big
      return
    }
    if (picked.size > MAX_UPLOAD_BYTES) {
      setSizeError(true)
      event.target.value = ''
      return
    }
    setSizeError(false)
    onChange(picked)
  }

  return (
    <div className="pmx-upload-field">
      {cropSource && <AvatarCropper file={cropSource} t={t} onCancel={() => setCropSource(null)} onDone={({ file: done }) => { setCropSource(null); onChange(done) }} />}
      <div className="pmx-upload-head">
        <label className="field-label field-label--spaced" htmlFor={id} style={{ margin: 0 }}>
          {label}
        </label>
        <span className="pmx-optional-tag">{t(required ? 'arRequired' : 'authOptionalBadge')}</span>
      </div>
      {hint && <p className="pmx-field-hint">{hint}</p>}

      {file ? (
        <div className="pmx-upload-preview">
          <span className="pmx-upload-preview-name">
            <FileCheck2 size={15} aria-hidden="true" />
            {file.name}
          </span>
          <button
            type="button"
            className="pmx-upload-clear"
            onClick={() => onChange(null)}
            aria-label={t('authRemoveFile')}
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <label htmlFor={id} className="pmx-upload-drop">
          {accept.includes('pdf') ? <Upload size={15} aria-hidden="true" /> : <ImagePlus size={15} aria-hidden="true" />}
          <span>{t('authChooseFileBtn')}</span>
          <input
            id={id}
            type="file"
            accept={accept}
            onChange={handleFilePick}
            className="sr-only"
          />
        </label>
      )}
      {sizeError && <p className="pmx-upload-err">{t('authFileTooLarge')}</p>}
    </div>
  )
}

export default function AuthRoleFields({
  selectedRole,
  values,
  onFieldChange,
  onFileChange,
  supervisorsList = [],
  supervisorsLoading = false,
  supervisorSearch = '',
  onSupervisorSearchChange,
  showBackupPhone = false,
  showBackupEmail = false,
  showVerifyNote = true,
  hideAvatarPicker = false,
  // Asking for another role: name and area are already known, and the ID photo is needed at once.
  roleOnly = false,
  onPreferredLanguageChange,
  t,
}) {
  const { language } = useLanguage()
  const [geoLoading, setGeoLoading] = useState(false)
  const [geoFeedback, setGeoFeedback] = useState({ type: '', text: '' })
  const [mapPickerOpen, setMapPickerOpen] = useState(false)
  const [pinAutofillLoading, setPinAutofillLoading] = useState(false)
  const [pinFeedback, setPinFeedback] = useState({ type: '', text: '' })
  const hasPin = isFiniteCoordinatePair(values.latitude, values.longitude)

  const districtOptions = useMemo(() => (
    getDistrictOptions().map((dist) => ({
      value: dist.id,
      label: language === 'bn' ? dist.nameBn : dist.nameEn,
      sublabel: language === 'bn' ? dist.nameEn : dist.nameBn,
      searchText: `${dist.nameEn} ${dist.officialNameEn} ${dist.nameBn}`,
    }))
  ), [language])

  const upazilaOptions = useMemo(() => (
    getUpazilaOptions(values.district).map((upz) => ({
      value: upz.nameEn,
      label: language === 'bn' ? upz.nameBn : upz.nameEn,
      sublabel: language === 'bn' ? upz.nameEn : upz.nameBn,
      searchText: upz.searchText,
    }))
  ), [values.district, language])

  const unionOptions = useMemo(() => (
    getUnionOptions(values.district, values.upazila).map((unionItem) => ({
      value: unionItem.nameEn,
      label: language === 'bn' ? unionItem.nameBn : unionItem.nameEn,
      sublabel: language === 'bn' ? unionItem.nameEn : unionItem.nameBn,
      searchText: `${unionItem.nameEn} ${unionItem.nameBn}`,
    }))
  ), [values.district, values.upazila, language])

  const universityOptions = useMemo(() => (
    BD_VET_UNIVERSITIES.map((uni) => ({
      value: uni,
      label: uni,
      searchText: uni,
    }))
  ), [])

  function handleAutoDetectLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoFeedback({ type: 'error', text: t('authGeoUnsupported') })
      return
    }
    setGeoLoading(true)
    setGeoFeedback({ type: '', text: '' })

    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const { latitude, longitude } = coords
        let payload = null
        try {
          payload = await reverseGeocode(latitude, longitude)
        } catch {
          // Offline / reverse-geocode unreachable: matchBangladeshLocationFromGeocode falls back to bundled coordinates
        }

        setGeoLoading(false)
        const result = applyAdminMatchFromCoordinates(latitude, longitude, payload)
        if (!result.ok) {
          setGeoFeedback({ type: 'error', text: result.errorText })
          return
        }

        // Keep the precise GPS point unless the user already placed a manual map pin
        if (!hasPin || values.locationSource !== 'map_pin') {
          setPinFields(latitude, longitude, 'gps')
        }
        setGeoFeedback({
          type: 'success',
          text: t('authGeoDetectedSummary').replace('{location}', result.summary),
        })
      },
      (err) => {
        setGeoLoading(false)
        setGeoFeedback({
          type: 'error',
          text: err?.code === 1 ? t('authGeoPermissionDenied') : t('authGeoUnavailable'),
        })
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    )
  }

  // An empty form starts with the place where the user is now; every field can still be changed.
  const autoTried = useRef(false)
  useEffect(() => {
    if (autoTried.current || values.district || hasPin || !getLiveLocation().on) return undefined
    const timer = window.setTimeout(() => {
      autoTried.current = true
      handleAutoDetectLocation()
    }, 400)
    return () => window.clearTimeout(timer)
    // Only once, when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function setPinFields(lat, lng, source) {
    onFieldChange('latitude', Math.round(Number(lat) * 1e6) / 1e6)
    onFieldChange('longitude', Math.round(Number(lng) * 1e6) / 1e6)
    onFieldChange('locationSource', source)
  }

  function clearPin() {
    onFieldChange('latitude', null)
    onFieldChange('longitude', null)
    onFieldChange('locationSource', '')
    setPinFeedback({ type: '', text: '' })
  }

  /** Fills District / Upazila / Union from coordinates (+ optional Nominatim payload). */
  function applyAdminMatchFromCoordinates(lat, lng, payload) {
    const matched = matchBangladeshLocationFromGeocode({
      address: payload?.address || {},
      displayName: payload?.display_name || '',
      lat,
      lon: lng,
    })
    if (!matched.ok) {
      return {
        ok: false,
        errorText: matched.outsideBangladesh ? t('authGeoOutsideBd') : t('authGeoMatchFailed'),
      }
    }

    onFieldChange('district', matched.district)
    onFieldChange('upazila', matched.upazila || '')
    onFieldChange('unionName', matched.unionName || '')

    const distText = language === 'bn' ? matched.districtLabelBn : matched.districtLabelEn
    const upzMatch = getUpazilaOptions(matched.district).find((u) => u.nameEn === matched.upazila)
    const upzText = upzMatch ? (language === 'bn' ? upzMatch.nameBn : upzMatch.nameEn) : matched.upazila
    const unMatch = matched.unionName
      ? getUnionOptions(matched.district, matched.upazila).find((un) => un.nameEn === matched.unionName)
      : null
    const unText = unMatch ? (language === 'bn' ? unMatch.nameBn : unMatch.nameEn) : matched.unionName
    return { ok: true, summary: [unText, upzText, distText].filter(Boolean).join(', ') }
  }

  function handlePinConfirmed({ lat, lng, source, geocode, autofill }) {
    setMapPickerOpen(false)
    setPinFields(lat, lng, source === 'gps' ? 'gps' : 'map_pin')
    setPinFeedback({ type: '', text: '' })
    if (!autofill) return
    const result = applyAdminMatchFromCoordinates(lat, lng, geocode)
    setPinFeedback(result.ok
      ? { type: 'success', text: t('mapPinAutofillDone').replace('{location}', result.summary) }
      : { type: 'error', text: result.errorText })
  }

  async function autofillFromSavedPin() {
    if (!hasPin) return
    setPinAutofillLoading(true)
    let payload = null
    try {
      payload = await reverseGeocode(values.latitude, values.longitude)
    } catch {
      // bundled centroid matching still works offline
    }
    const result = applyAdminMatchFromCoordinates(Number(values.latitude), Number(values.longitude), payload)
    setPinAutofillLoading(false)
    setPinFeedback(result.ok
      ? { type: 'success', text: t('mapPinAutofillDone').replace('{location}', result.summary) }
      : { type: 'error', text: result.errorText })
  }

  const pickerFallbackCenter = useMemo(
    () => resolveAdminCentroid(values.district, values.upazila),
    [values.district, values.upazila]
  )

  function toggleInterestTag(tag) {
    const current = Array.isArray(values.clinicalInterestTags) ? values.clinicalInterestTags : []
    const next = current.includes(tag)
      ? current.filter((item) => item !== tag)
      : [...current, tag].slice(0, 6)
    onFieldChange('clinicalInterestTags', next)
  }

  return (
    <div className="pmx-role-fields-stack">
      {!roleOnly && <>
      <div className="pmx-auth-field-group">
        <label className="field-label field-label--spaced" htmlFor="signup-fullname">{t('authFullName')}</label>
        <div className="input-wrap">
          <Icon name="user" size={18} />
          <input
            className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
            id="signup-fullname"
            type="text"
            required
            maxLength={120}
            placeholder={t('authFullNamePlaceholder')}
            value={values.fullName}
            onChange={(event) => onFieldChange('fullName', event.target.value)}
          />
        </div>
      </div>

      {showBackupPhone && (
        <div className="pmx-auth-field-group">
          <div className="pmx-upload-head">
            <label className="field-label field-label--spaced" htmlFor="signup-phone" style={{ margin: 0 }}>
              {t('authOptionalPhone')}
            </label>
            <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
          </div>
          <div className="input-wrap">
            <Icon name="phone" size={18} />
            <input
              className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
              id="signup-phone"
              type="tel"
              maxLength={30}
              placeholder={t('phonePlaceholder')}
              value={values.phone}
              onChange={(event) => onFieldChange('phone', event.target.value)}
            />
          </div>
        </div>
      )}

      {showBackupEmail && (
        <div className="pmx-auth-field-group">
          <div className="pmx-upload-head">
            <label className="field-label field-label--spaced" htmlFor="signup-backup-email" style={{ margin: 0 }}>
              {t('authBackupEmailLabel')}
            </label>
            <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
          </div>
          <div className="input-wrap">
            <Icon name="mail" size={18} />
            <input
              className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
              id="signup-backup-email"
              type="email"
              maxLength={160}
              autoComplete="email"
              placeholder={t('emailPlaceholder')}
              value={values.backupEmail || ''}
              onChange={(event) => onFieldChange('backupEmail', event.target.value)}
            />
          </div>
          <p className="pmx-field-hint">{t('authBackupEmailHint')}</p>
        </div>
      )}

      <div className="pmx-location-detect-bar">
        <button
          type="button"
          className="pmx-location-detect-btn"
          onClick={handleAutoDetectLocation}
          disabled={geoLoading}
        >
          {geoLoading
            ? <Loader2 size={15} className="pmx-spin" aria-hidden="true" />
            : <MapPin size={15} aria-hidden="true" />}
          <span>{geoLoading ? t('authGeoDetectingBtn') : t('authAutoDetectLocationBtn')}</span>
        </button>
        {geoFeedback.text && (
          <p
            className={`pmx-location-detect-status ${geoFeedback.type === 'error' ? 'is-error' : 'is-success'}`}
            role={geoFeedback.type === 'error' ? 'alert' : 'status'}
          >
            {geoFeedback.text}
          </p>
        )}
      </div>

      <div className="pmx-precise-loc-card">
        <div className="pmx-precise-loc-row">
          <button
            type="button"
            className="pmx-location-detect-btn"
            onClick={() => setMapPickerOpen(true)}
          >
            <Crosshair size={15} aria-hidden="true" />
            <span>{hasPin ? t('mapPinEditBtn') : t('mapPinOpenBtn')}</span>
          </button>
          {hasPin && (
            <>
              <span className="pmx-precise-loc-coords">{formatCoordinatePair(values.latitude, values.longitude)}</span>
              <span className="pmx-optional-tag">
                {values.locationSource === 'gps' ? t('mapPinSourceGps') : t('mapPinSourceMapPin')}
              </span>
            </>
          )}
        </div>

        {hasPin && (
          <div className="pmx-precise-loc-btns">
            <button
              type="button"
              className="pmx-precise-loc-link"
              onClick={autofillFromSavedPin}
              disabled={pinAutofillLoading}
            >
              {pinAutofillLoading ? t('mapPinResolving') : t('mapPinAutofillBtn')}
            </button>
            <button type="button" className="pmx-precise-loc-link is-danger" onClick={clearPin}>
              {t('mapPinClearBtn')}
            </button>
          </div>
        )}

        {pinFeedback.text && (
          <p
            className={`pmx-location-detect-status ${pinFeedback.type === 'error' ? 'is-error' : 'is-success'}`}
            role={pinFeedback.type === 'error' ? 'alert' : 'status'}
          >
            {pinFeedback.text}
          </p>
        )}

        {hasPin && selectedRole === 'FARMER' && (
          <label className="pmx-precise-loc-consent">
            <input
              type="checkbox"
              checked={Boolean(values.preciseLocationConsent)}
              onChange={(event) => onFieldChange('preciseLocationConsent', event.target.checked)}
            />
            <span>{t('mapPinPreciseConsent')}</span>
          </label>
        )}
        <p className="pmx-precise-loc-note">{t('mapPinPrivacyNote')}</p>
      </div>

      {mapPickerOpen && (
        <Suspense fallback={null}>
          <MapPinPicker
            initialPosition={hasPin ? { lat: values.latitude, lng: values.longitude, source: values.locationSource } : null}
            fallbackCenter={pickerFallbackCenter}
            onConfirm={handlePinConfirmed}
            onClose={() => setMapPickerOpen(false)}
            t={t}
          />
        </Suspense>
      )}

      <div className="pmx-auth-row-2">
        <div className="pmx-auth-field-group">
          <label className="field-label field-label--spaced" htmlFor="signup-district">{t('authDistrictLabel')}</label>
          <SearchableSelect
            id="signup-district"
            value={values.district}
            options={districtOptions}
            placeholder={t('authDistrictPlaceholder')}
            searchPlaceholder={t('authSearchDistrictPlaceholder')}
            emptyText={t('authNoMatchesFound')}
            icon={<Icon name="pin" size={17} />}
            onChange={(nextDistrict) => {
              onFieldChange('district', nextDistrict)
              onFieldChange('upazila', '')
              onFieldChange('unionName', '')
            }}
          />
        </div>

        <div className="pmx-auth-field-group">
          <label className="field-label field-label--spaced" htmlFor="signup-upazila">{t('authUpazilaLabel')}</label>
          <SearchableSelect
            id="signup-upazila"
            value={values.upazila}
            options={upazilaOptions}
            placeholder={t('authUpazilaPlaceholder')}
            searchPlaceholder={t('authSearchUpazilaPlaceholder')}
            useCustomTemplate={t('authUseTypedOption')}
            customTypeHint={t('authCustomUpazilaHint')}
            emptyText={t('authNoMatchesFound')}
            icon={<Icon name="map" size={17} />}
            disabled={!values.district}
            allowCustom={true}
            onChange={(nextUpazila) => {
              onFieldChange('upazila', nextUpazila)
              onFieldChange('unionName', '')
            }}
          />
        </div>
      </div>

      <div className="pmx-auth-field-group">
        <label className="field-label field-label--spaced" htmlFor="signup-union">{t('authUnionLabel')}</label>
        <SearchableSelect
          id="signup-union"
          value={values.unionName || ''}
          options={unionOptions}
          placeholder={t('authUnionPlaceholder')}
          searchPlaceholder={t('authSearchUnionPlaceholder')}
          useCustomTemplate={t('authUseTypedOption')}
          customTypeHint={t('authCustomUnionHint')}
          emptyText={t('authNoMatchesFound')}
          icon={<Icon name="pin" size={17} />}
          disabled={!values.district || !values.upazila}
          allowCustom={true}
          onChange={(nextUnion) => onFieldChange('unionName', nextUnion)}
        />
      </div>

      <div className="pmx-auth-field-group">
        <div className="pmx-upload-head">
          <span className="field-label field-label--spaced" style={{ margin: 0 }}>{t('authPreferredLanguageLabel')}</span>
          <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
        </div>
        <div className="pmx-chip-grid" role="radiogroup" aria-label={t('authPreferredLanguageLabel')}>
          {[
            ['en', 'English (EN)'],
            ['bn', 'বাংলা (BN)'],
          ].map(([langCode, langLabel]) => {
            const active = (values.preferredLanguage || 'en') === langCode
            return (
              <button
                key={langCode}
                type="button"
                aria-pressed={active}
                className={`pmx-select-chip${active ? ' is-selected' : ''}`}
                onClick={() => {
                  onFieldChange('preferredLanguage', langCode)
                  onPreferredLanguageChange?.(langCode)
                }}
              >
                {active && <Check size={13} aria-hidden="true" />}
                {langLabel}
              </button>
            )
          })}
        </div>
      </div>

      </>}

      {!hideAvatarPicker && !roleOnly && (
        <OptionalFilePicker
          id="signup-avatar-photo"
          label={t('authProfilePhotoLabel')}
          file={values.avatarFile}
          onChange={(f) => onFileChange('avatarFile', f)}
          accept="image/png,image/jpeg,image/webp"
          crop
          t={t}
        />
      )}

      {selectedRole === 'FARMER' && (
        <div className="pmx-role-specific-box">
          <div className="pmx-role-specific-title">{t('authFarmerSectionTitle')}</div>
          <VerifyNote role="FARMER" show={showVerifyNote} t={t} />

          <div className="pmx-auth-field-group">
            <label className="field-label field-label--spaced" htmlFor="signup-farm-type">{t('authFarmTypeLabel')}</label>
            <div className="pmx-chip-grid" role="radiogroup" aria-label={t('authFarmTypeLabel')}>
              {FARMER_FARM_TYPES.map((ftype) => {
                const active = values.farmType === ftype
                return (
                  <button
                    key={ftype}
                    type="button"
                    aria-pressed={active}
                    className={`pmx-select-chip${active ? ' is-selected' : ''}`}
                    onClick={() => onFieldChange('farmType', ftype)}
                  >
                    {active && <Check size={13} aria-hidden="true" />}
                    {t(`authFarmTypes.${ftype}`)}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="pmx-auth-field-group">
            <div className="pmx-upload-head">
              <span className="field-label field-label--spaced" style={{ margin: 0 }}>{t('authShedTypeLabel')}</span>
              <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
            </div>
            <div className="pmx-chip-grid" role="radiogroup" aria-label={t('authShedTypeLabel')}>
              {FARMER_SHED_TYPES.map((sType) => {
                const active = values.shedType === sType
                return (
                  <button
                    key={sType}
                    type="button"
                    aria-pressed={active}
                    className={`pmx-select-chip${active ? ' is-selected' : ''}`}
                    onClick={() => onFieldChange('shedType', active ? '' : sType)}
                  >
                    {active && <Check size={13} aria-hidden="true" />}
                    {t(`authShedTypes.${sType}`)}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="pmx-auth-row-2">
            <div className="pmx-auth-field-group">
              <div className="pmx-upload-head">
                <label className="field-label field-label--spaced" htmlFor="signup-farm-name" style={{ margin: 0 }}>
                  {t('authFarmNameLabel')}
                </label>
                <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
              </div>
              <div className="input-wrap">
                <Icon name="home" size={17} />
                <input
                  className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                  id="signup-farm-name"
                  type="text"
                  maxLength={120}
                  placeholder={t('authFarmNamePlaceholder')}
                  value={values.farmName}
                  onChange={(event) => onFieldChange('farmName', event.target.value)}
                />
              </div>
            </div>

            <div className="pmx-auth-field-group">
              <div className="pmx-upload-head">
                <label className="field-label field-label--spaced" htmlFor="signup-flock-size" style={{ margin: 0 }}>
                  {t('authApproxFlockLabel')}
                </label>
                <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
              </div>
              <div className="input-wrap">
                <Icon name="bird" size={17} />
                <input
                  className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                  id="signup-flock-size"
                  type="number"
                  min={0}
                  max={2000000}
                  placeholder={t('exampleValue', { value: language === 'bn' ? '১২০০' : '1200' })}
                  value={values.approxFlockSize}
                  onChange={(event) => onFieldChange('approxFlockSize', event.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedRole === 'VET_STUDENT' && (
        <div className="pmx-role-specific-box">
          <div className="pmx-role-specific-title">{t('authStudentSectionTitle')}</div>
          <VerifyNote role="VET_STUDENT" show={showVerifyNote} t={t} />

          <div className="pmx-auth-field-group">
            <label className="field-label field-label--spaced" htmlFor="signup-university">{t('authUniversityName')}</label>
            <SearchableSelect
              id="signup-university"
              value={values.universityName}
              options={universityOptions}
              placeholder={t('authUniversitySelectPlaceholder')}
              searchPlaceholder={t('authSearchUniversityPlaceholder')}
              useCustomTemplate={t('authUseTypedOption')}
              customTypeHint={t('authUniversityPlaceholder')}
              emptyText={t('authNoMatchesFound')}
              icon={<Icon name="graduationCap" size={18} />}
              allowCustom={true}
              onChange={(nextUni) => onFieldChange('universityName', nextUni)}
            />
          </div>

          <div className="pmx-auth-row-2">
            <div className="pmx-auth-field-group">
              <label className="field-label field-label--spaced" htmlFor="signup-student-id">{t('authStudentId')}</label>
              <div className="input-wrap">
                <Icon name="clipboard" size={17} />
                <input
                  className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                  id="signup-student-id"
                  type="text"
                  required
                  maxLength={60}
                  placeholder={t('authStudentIdPlaceholder')}
                  value={values.studentId}
                  onChange={(event) => onFieldChange('studentId', event.target.value)}
                />
              </div>
            </div>

            <div className="pmx-auth-field-group">
              <label className="field-label field-label--spaced" htmlFor="signup-year-semester">{t('authStudentYearLabel')}</label>
              <div className="input-wrap select-wrap">
                <Icon name="book" size={17} className="pin-icon" />
                <select
                  className="dark:bg-gray-900 dark:text-white dark:border-gray-600"
                  id="signup-year-semester"
                  required
                  value={values.academicYearSemester}
                  onChange={(event) => onFieldChange('academicYearSemester', event.target.value)}
                >
                  <option value="" disabled>{t('authStudentYearPlaceholder')}</option>
                  {VET_STUDENT_YEARS.map((yr) => (
                    <option key={yr} value={yr}>{yr}</option>
                  ))}
                </select>
                <span className="select-chevron" />
              </div>
            </div>
          </div>

          <OptionalFilePicker
            id="signup-student-id-card"
            required={roleOnly}
            label={t('authStudentIdCardLabel')}
            file={values.studentIdCardFile}
            onChange={(f) => onFileChange('studentIdCardFile', f)}
            accept="image/*,.pdf"
            t={t}
          />

          <div className="pmx-auth-field-group">
            <div className="pmx-upload-head">
              <span className="field-label field-label--spaced" style={{ margin: 0 }}>{t('authInterestTagsLabel')}</span>
              <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
            </div>
            <div className="pmx-chip-grid">
              {STUDENT_INTEREST_TAGS.map((tag) => {
                const active = Array.isArray(values.clinicalInterestTags) && values.clinicalInterestTags.includes(tag)
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    className={`pmx-select-chip${active ? ' is-selected' : ''}`}
                    onClick={() => toggleInterestTag(tag)}
                  >
                    {active && <Check size={13} aria-hidden="true" />}
                    {t(`authInterestTags.${tag}`)}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {selectedRole === 'INTERN_VET' && (
        <div className="pmx-role-specific-box">
          <div className="pmx-role-specific-title">{t('authInternSectionTitle')}</div>
          <VerifyNote role="INTERN_VET" show={showVerifyNote} t={t} />

          <div className="pmx-auth-field-group">
            <label className="field-label field-label--spaced" htmlFor="signup-intern-university">{t('authUniversityName')}</label>
            <SearchableSelect
              id="signup-intern-university"
              value={values.universityName}
              options={universityOptions}
              placeholder={t('authUniversitySelectPlaceholder')}
              searchPlaceholder={t('authSearchUniversityPlaceholder')}
              useCustomTemplate={t('authUseTypedOption')}
              customTypeHint={t('authUniversityPlaceholder')}
              emptyText={t('authNoMatchesFound')}
              icon={<Icon name="graduationCap" size={18} />}
              allowCustom={true}
              onChange={(nextUni) => onFieldChange('universityName', nextUni)}
            />
          </div>

          <div className="pmx-auth-field-group">
            <label className="field-label field-label--spaced" htmlFor="signup-intern-id">{t('authInternId')}</label>
            <div className="input-wrap">
              <Icon name="clipboard" size={18} />
              <input
                className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                id="signup-intern-id"
                type="text"
                required
                maxLength={60}
                placeholder={t('authInternIdPlaceholder')}
                value={values.internId}
                onChange={(event) => onFieldChange('internId', event.target.value)}
              />
            </div>
          </div>

          <div className="pmx-hybrid-sup-header">
            <span className="field-label field-label--spaced" style={{ margin: 0 }}>{t('authSupervisorModeTitle')}</span>
            <div className="pmx-hybrid-sup-toggle" role="tablist" aria-label={t('authSupervisorModeTitle')}>
              <button
                type="button"
                role="tab"
                aria-selected={!values.manualSupervisor}
                className={`pmx-hybrid-sup-tab${!values.manualSupervisor ? ' is-selected' : ''}`}
                onClick={() => onFieldChange('manualSupervisor', false)}
              >
                {t('authSupOptionAppVet')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={Boolean(values.manualSupervisor)}
                className={`pmx-hybrid-sup-tab${values.manualSupervisor ? ' is-selected' : ''}`}
                onClick={() => onFieldChange('manualSupervisor', true)}
              >
                {t('authSupOptionManualToggle')}
              </button>
            </div>
          </div>

          {!values.manualSupervisor ? (
            <>
              <div className="pmx-auth-field-group">
                <label className="field-label field-label--spaced" htmlFor="signup-supervisor-search">{t('authSupervisorSearchLabel')}</label>
                <div className="input-wrap">
                  <Icon name="search" size={17} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-supervisor-search"
                    type="text"
                    maxLength={80}
                    placeholder={t('authSupervisorSearchPlaceholder')}
                    value={supervisorSearch}
                    onChange={(event) => onSupervisorSearchChange?.(event.target.value)}
                  />
                </div>
              </div>

              <div className="pmx-auth-field-group">
                <label className="field-label field-label--spaced" htmlFor="signup-supervisor-select">{t('authSupervisorSelectLabel')}</label>
                <div className="input-wrap select-wrap">
                  <Icon name="stethoscope" size={17} className="pin-icon" />
                  <select
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600"
                    id="signup-supervisor-select"
                    required
                    value={values.supervisorId}
                    onChange={(event) => onFieldChange('supervisorId', event.target.value)}
                  >
                    <option value="">
                      {supervisorsLoading ? t('pleaseWait') : t('authSupervisorSelectPlaceholder')}
                    </option>
                    {supervisorsList.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.full_name} ({sup.bvc_reg_no}){sup.clinic_details ? ` · ${sup.clinic_details}` : ''}
                      </option>
                    ))}
                  </select>
                  <span className="select-chevron" />
                </div>
                {!supervisorsLoading && supervisorsList.length === 0 && (
                  <p className="pmx-supervisor-empty-note">
                    {t('authNoSupervisorsFound')}{' '}
                    <button
                      type="button"
                      className="pmx-inline-switch-manual"
                      onClick={() => onFieldChange('manualSupervisor', true)}
                    >
                      {t('authSwitchToManualSupBtn')}
                    </button>
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="pmx-manual-sup-card">
              <p className="pmx-field-hint">{t('authManualSupHelpNote')}</p>

              <div className="pmx-auth-field-group">
                <label className="field-label field-label--spaced" htmlFor="signup-manual-sup-name">{t('authManualSupNameLabel')}</label>
                <div className="input-wrap">
                  <Icon name="userCheck" size={17} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-manual-sup-name"
                    type="text"
                    required
                    maxLength={120}
                    placeholder={t('authManualSupNamePlaceholder')}
                    value={values.manualSupervisorName}
                    onChange={(event) => onFieldChange('manualSupervisorName', event.target.value)}
                  />
                </div>
              </div>

              <div className="pmx-auth-field-group">
                <label className="field-label field-label--spaced" htmlFor="signup-manual-sup-desig">{t('authManualSupDesigLabel')}</label>
                <div className="input-wrap">
                  <Icon name="stethoscope" size={17} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-manual-sup-desig"
                    type="text"
                    required
                    maxLength={180}
                    placeholder={t('authManualSupDesigPlaceholder')}
                    value={values.manualSupervisorDesignationOrg}
                    onChange={(event) => onFieldChange('manualSupervisorDesignationOrg', event.target.value)}
                  />
                </div>
              </div>

              <div className="pmx-auth-row-2">
                <div className="pmx-auth-field-group">
                  <div className="pmx-upload-head">
                    <label className="field-label field-label--spaced" htmlFor="signup-manual-sup-bvc" style={{ margin: 0 }}>
                      {t('authManualSupBvcLabel')}
                    </label>
                    <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
                  </div>
                  <div className="input-wrap">
                    <Icon name="shield" size={17} />
                    <input
                      className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                      id="signup-manual-sup-bvc"
                      type="text"
                      maxLength={60}
                      placeholder={t('authBvcRegPlaceholder')}
                      value={values.manualSupervisorBvcNo}
                      onChange={(event) => onFieldChange('manualSupervisorBvcNo', event.target.value.toUpperCase())}
                    />
                  </div>
                </div>

                <div className="pmx-auth-field-group">
                  <div className="pmx-upload-head">
                    <label className="field-label field-label--spaced" htmlFor="signup-manual-sup-contact" style={{ margin: 0 }}>
                      {t('authManualSupContactLabel')}
                    </label>
                    <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
                  </div>
                  <div className="input-wrap">
                    <Icon name="phone" size={17} />
                    <input
                      className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                      id="signup-manual-sup-contact"
                      type="text"
                      maxLength={80}
                      placeholder={t('authManualSupContactPlaceholder')}
                      value={values.manualSupervisorContact}
                      onChange={(event) => onFieldChange('manualSupervisorContact', event.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="pmx-auth-field-group">
            <div className="pmx-upload-head">
              <label className="field-label field-label--spaced" htmlFor="signup-intern-placement" style={{ margin: 0 }}>
                {t('authInternPlacementLabel')}
              </label>
              <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
            </div>
            <div className="input-wrap">
              <Icon name="pin" size={17} />
              <input
                className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                id="signup-intern-placement"
                type="text"
                maxLength={140}
                placeholder={t('authInternPlacementPlaceholder')}
                value={values.internPlacementLocation}
                onChange={(event) => onFieldChange('internPlacementLocation', event.target.value)}
              />
            </div>
          </div>

          <OptionalFilePicker
            id="signup-intern-id-photo"
            required={roleOnly}
            label={t('pmInternIdPhoto')}
            file={values.studentIdCardFile}
            onChange={(f) => onFileChange('studentIdCardFile', f)}
            t={t}
          />
        </div>
      )}

      {selectedRole === 'REGISTERED_VET' && (
        <div className="pmx-role-specific-box">
          <div className="pmx-role-specific-title">{t('authVetSectionTitle')}</div>
          <VerifyNote role="REGISTERED_VET" show={showVerifyNote} t={t} />

          <div className="pmx-auth-field-group">
            <label className="field-label field-label--spaced" htmlFor="signup-bvc-reg">{t('authBvcRegNo')}</label>
            <div className="input-wrap">
              <Icon name="shield" size={18} />
              <input
                className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                id="signup-bvc-reg"
                type="text"
                required
                maxLength={60}
                placeholder={t('authBvcRegPlaceholder')}
                value={values.bvcRegNo}
                onChange={(event) => onFieldChange('bvcRegNo', event.target.value.toUpperCase())}
              />
            </div>
          </div>

          <div className="pmx-auth-row-2">
            <div className="pmx-auth-field-group">
              <label className="field-label field-label--spaced" htmlFor="signup-degrees">{t('authAcademicDegreesLabel')}</label>
              <div className="input-wrap">
                <Icon name="graduationCap" size={17} />
                <input
                  className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                  id="signup-degrees"
                  type="text"
                  required
                  maxLength={120}
                  placeholder={t('authAcademicDegreesPlaceholder')}
                  value={values.academicDegrees}
                  onChange={(event) => onFieldChange('academicDegrees', event.target.value)}
                />
              </div>
            </div>

            <div className="pmx-auth-field-group">
              <label className="field-label field-label--spaced" htmlFor="signup-designation">{t('authDesignationLabel')}</label>
              <div className="input-wrap">
                <Icon name="userCheck" size={17} />
                <input
                  className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                  id="signup-designation"
                  type="text"
                  required
                  maxLength={120}
                  placeholder={t('authDesignationPlaceholder')}
                  value={values.designation}
                  onChange={(event) => onFieldChange('designation', event.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="pmx-auth-field-group">
            <label className="field-label field-label--spaced" htmlFor="signup-clinic-details">{t('authClinicDetails')}</label>
            <div className="input-wrap">
              <Icon name="stethoscope" size={18} />
              <input
                className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                id="signup-clinic-details"
                type="text"
                required
                maxLength={160}
                placeholder={t('authClinicDetailsPlaceholder')}
                value={values.clinicDetails}
                onChange={(event) => onFieldChange('clinicDetails', event.target.value)}
              />
            </div>
          </div>

          <div className="pmx-auth-row-2">
            <div className="pmx-auth-field-group">
              <div className="pmx-upload-head">
                <label className="field-label field-label--spaced" htmlFor="signup-consult-fee" style={{ margin: 0 }}>
                  {t('authConsultFeeLabel')}
                </label>
                <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
              </div>
              <div className="input-wrap">
                <Icon name="creditCard" size={17} />
                <input
                  className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                  id="signup-consult-fee"
                  type="number"
                  min={0}
                  max={20000}
                  value={values.consultationFeeBdt}
                  onChange={(event) => onFieldChange('consultationFeeBdt', event.target.value)}
                />
              </div>
            </div>

            <div className="pmx-auth-field-group">
              <div className="pmx-upload-head">
                <label className="field-label field-label--spaced" htmlFor="signup-consult-sched" style={{ margin: 0 }}>
                  {t('authConsultScheduleLabel')}
                </label>
                <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
              </div>
              <div className="input-wrap">
                <Icon name="history" size={17} />
                <input
                  className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                  id="signup-consult-sched"
                  type="text"
                  maxLength={160}
                  placeholder={t('authConsultSchedulePlaceholder')}
                  value={values.consultationScheduleNote}
                  onChange={(event) => onFieldChange('consultationScheduleNote', event.target.value)}
                />
              </div>
            </div>
          </div>

          <label className="pmx-precise-loc-consent">
            <input
              type="checkbox"
              checked={Boolean(values.clinicPhonePublic)}
              onChange={(event) => onFieldChange('clinicPhonePublic', event.target.checked)}
            />
            <span>{t('finderVetPhoneOptIn')}</span>
          </label>

          <div className="pmx-auth-row-2">
            <OptionalFilePicker
              id="signup-bvc-cert"
              required={roleOnly}
              label={t('authBvcCertLabel')}
              file={values.bvcCertificateFile}
              onChange={(f) => onFileChange('bvcCertificateFile', f)}
              accept="image/*,.pdf"
              t={t}
            />
            {!roleOnly && <OptionalFilePicker
              id="signup-rx-sig"
              label={t('authDigitalSigLabel')}
              file={values.digitalSignatureFile}
              onChange={(f) => onFileChange('digitalSignatureFile', f)}
              accept="image/png,image/jpeg,image/webp"
              t={t}
            />}
          </div>
        </div>
      )}
    </div>
  )
}
