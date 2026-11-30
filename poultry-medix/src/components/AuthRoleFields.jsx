import { useMemo, useState } from 'react'
import { Check, FileCheck2, ImagePlus, Upload, X } from 'lucide-react'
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
  getUnionsForUpazila,
  getUpazilasForDistrict,
} from '../lib/roleAccessControl.js'

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

function OptionalFilePicker({ id, label, hint, file, onChange, accept = 'image/*,.pdf', t }) {
  const [sizeError, setSizeError] = useState(false)

  function handleFilePick(event) {
    const picked = event.target.files?.[0] || null
    if (!picked) {
      setSizeError(false)
      onChange(null)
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
      <div className="pmx-upload-head">
        <label className="field-label field-label--spaced" htmlFor={id} style={{ margin: 0 }}>
          {label}
        </label>
        <span className="pmx-optional-tag">{t('authOptionalBadge')}</span>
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
  hideAvatarPicker = false,
  onPreferredLanguageChange,
  t,
}) {
  const { language } = useLanguage()
  const districtOptions = useMemo(() => (
    getDistrictOptions().map((dist) => ({
      value: dist.id,
      label: language === 'bn' ? `${dist.nameBn} (${dist.nameEn})` : dist.nameEn,
      searchText: `${dist.nameEn} ${dist.nameBn}`,
    }))
  ), [language])

  const upazilaOptions = useMemo(() => (
    getUpazilasForDistrict(values.district).map((upz) => ({
      value: upz,
      label: upz,
      searchText: upz,
    }))
  ), [values.district])

  const unionOptions = useMemo(() => (
    getUnionsForUpazila(values.district, values.upazila).map((unionName) => ({
      value: unionName,
      label: unionName,
      searchText: unionName,
    }))
  ), [values.district, values.upazila])

  const universityOptions = useMemo(() => (
    BD_VET_UNIVERSITIES.map((uni) => ({
      value: uni,
      label: uni,
      searchText: uni,
    }))
  ), [])

  function toggleInterestTag(tag) {
    const current = Array.isArray(values.clinicalInterestTags) ? values.clinicalInterestTags : []
    const next = current.includes(tag)
      ? current.filter((item) => item !== tag)
      : [...current, tag].slice(0, 6)
    onFieldChange('clinicalInterestTags', next)
  }

  return (
    <div className="pmx-role-fields-stack">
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
            required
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
            otherOptionLabel={t('authUpazilaOtherOption')}
            customInputPlaceholder={t('authUpazilaInputPlaceholder')}
            backToListLabel={t('authBackToListBtn')}
            emptyText={t('authNoMatchesFound')}
            icon={<Icon name="map" size={17} />}
            disabled={!values.district}
            allowCustom={true}
            required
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
          otherOptionLabel={t('authUnionOtherOption')}
          customInputPlaceholder={t('authUnionInputPlaceholder')}
          backToListLabel={t('authBackToListBtn')}
          emptyText={t('authNoMatchesFound')}
          icon={<Icon name="pin" size={17} />}
          disabled={!values.district || !values.upazila}
          allowCustom={true}
          required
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

      {!hideAvatarPicker && (
        <OptionalFilePicker
          id="signup-avatar-photo"
          label={t('authProfilePhotoLabel')}
          file={values.avatarFile}
          onChange={(f) => onFileChange('avatarFile', f)}
          accept="image/png,image/jpeg,image/webp"
          t={t}
        />
      )}

      {selectedRole === 'FARMER' && (
        <div className="pmx-role-specific-box">
          <div className="pmx-role-specific-title">{t('authFarmerSectionTitle')}</div>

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
                  placeholder="e.g. 1200"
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

          <div className="pmx-auth-field-group">
            <label className="field-label field-label--spaced" htmlFor="signup-university">{t('authUniversityName')}</label>
            <SearchableSelect
              id="signup-university"
              value={values.universityName}
              options={universityOptions}
              placeholder={t('authUniversitySelectPlaceholder')}
              searchPlaceholder={t('authSearchUniversityPlaceholder')}
              otherOptionLabel={t('authOtherUniversityOption')}
              customInputPlaceholder={t('authUniversityPlaceholder')}
              backToListLabel={t('authBackToListBtn')}
              emptyText={t('authNoMatchesFound')}
              icon={<Icon name="graduationCap" size={18} />}
              allowCustom={true}
              required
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

          <div className="pmx-auth-field-group">
            <label className="field-label field-label--spaced" htmlFor="signup-intern-university">{t('authUniversityName')}</label>
            <SearchableSelect
              id="signup-intern-university"
              value={values.universityName}
              options={universityOptions}
              placeholder={t('authUniversitySelectPlaceholder')}
              searchPlaceholder={t('authSearchUniversityPlaceholder')}
              otherOptionLabel={t('authOtherUniversityOption')}
              customInputPlaceholder={t('authUniversityPlaceholder')}
              backToListLabel={t('authBackToListBtn')}
              emptyText={t('authNoMatchesFound')}
              icon={<Icon name="graduationCap" size={18} />}
              allowCustom={true}
              required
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
        </div>
      )}

      {selectedRole === 'REGISTERED_VET' && (
        <div className="pmx-role-specific-box">
          <div className="pmx-role-specific-title">{t('authVetSectionTitle')}</div>
          <p className="pmx-vet-pending-banner">{t('authVetVerificationPendingNote')}</p>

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

          <div className="pmx-auth-row-2">
            <OptionalFilePicker
              id="signup-bvc-cert"
              label={t('authBvcCertLabel')}
              file={values.bvcCertificateFile}
              onChange={(f) => onFileChange('bvcCertificateFile', f)}
              accept="image/*,.pdf"
              t={t}
            />
            <OptionalFilePicker
              id="signup-rx-sig"
              label={t('authDigitalSigLabel')}
              file={values.digitalSignatureFile}
              onChange={(f) => onFileChange('digitalSignatureFile', f)}
              accept="image/png,image/jpeg,image/webp"
              t={t}
            />
          </div>
        </div>
      )}
    </div>
  )
}
