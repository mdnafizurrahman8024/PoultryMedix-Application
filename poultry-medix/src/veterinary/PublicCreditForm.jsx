import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Award, Eye, ShieldCheck, UserRoundPen, X } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import SearchableSelect from '../components/SearchableSelect.jsx'
import { getDistrictOptions, getUpazilaOptions } from '../data/bangladeshLocations.js'
import {
  CREDIT_FIELDS,
  CREDIT_SWITCHES,
  buildPublicCredit,
  emptyCreditProfile,
  fillCreditFromProfile,
  normalizeCreditProfile,
} from '../lib/contributorCredit.js'
import { loadMyCreditProfile, saveMyCreditProfile } from '../lib/contributorCreditStore.js'
import { CreditPersonCard } from './ContributorCredit.jsx'
import './ContributorCredit.css'

/**
 * "Public credit & Leaderboard name": what other people see when the person's Handbook edit is
 * accepted and on the Leaderboard. Every field is optional; nothing is published until Save.
 * Signed in: Supabase contributor_public_profiles (owner-only). Dev Guest: this device only.
 */
export default function PublicCreditForm({ onClose }) {
  const { t, language } = useLanguage()
  const { role, profile, isDevGuest } = useUser()
  const identity = useMemo(() => ({ userId: profile?.id || '', isDevGuest: Boolean(isDevGuest) }), [profile?.id, isDevGuest])

  const [form, setForm] = useState(emptyCreditProfile)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState({ tone: '', key: '' })

  useEffect(() => {
    let active = true
    loadMyCreditProfile(supabase, identity).then((res) => {
      if (!active) return
      setForm(res.profile)
      setLoading(false)
      if (res.notReady) setMessage({ tone: 'warn', key: 'creditServerNotReady' })
    })
    return () => {
      active = false
    }
  }, [identity])

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const districtOptions = useMemo(() => getDistrictOptions().map((dist) => ({
    value: language === 'bn' ? dist.nameBn : dist.nameEn,
    label: language === 'bn' ? dist.nameBn : dist.nameEn,
    sublabel: language === 'bn' ? dist.nameEn : dist.nameBn,
    searchText: `${dist.nameEn} ${dist.officialNameEn || ''} ${dist.nameBn}`,
  })), [language])
  const upazilaOptions = useMemo(() => getUpazilaOptions(form.district).map((upz) => ({
    value: language === 'bn' ? upz.nameBn : upz.nameEn,
    label: language === 'bn' ? upz.nameBn : upz.nameEn,
    sublabel: language === 'bn' ? upz.nameEn : upz.nameBn,
    searchText: `${upz.nameEn} ${upz.nameBn}`,
  })), [language, form.district])

  const preview = buildPublicCredit(form, role)

  function patch(next) {
    setForm((current) => normalizeCreditProfile({ ...current, ...next }))
    setMessage({ tone: '', key: '' })
  }

  function fillFromProfile() {
    const { form: next, filled } = fillCreditFromProfile(form, profile || {})
    setForm(next)
    setMessage({ tone: 'info', key: filled.length ? 'creditFillDone' : 'creditFillNothing' })
  }

  async function save(nextForm = form, { cleared = false } = {}) {
    if (saving) return
    setSaving(true)
    const res = await saveMyCreditProfile(supabase, identity, nextForm)
    setSaving(false)
    if (res.ok) {
      setMessage({ tone: 'ok', key: cleared || res.cleared ? 'creditCleared' : 'creditSaved' })
    } else if (res.code === 'not_ready') {
      setMessage({ tone: 'warn', key: 'creditServerNotReady' })
    } else if (res.code === 'signin') {
      setMessage({ tone: 'error', key: 'creditSignIn' })
    } else {
      setMessage({ tone: 'error', key: 'creditSaveError' })
    }
  }

  function clearAll() {
    const next = emptyCreditProfile()
    setForm(next)
    save(next, { cleared: true })
  }

  const renderField = (field) => {
    const label = (
      <span className="pmx-credit-field-label">
        {t(field.labelKey)} <em>{t('creditOptional')}</em>
      </span>
    )
    if (field.key === 'district' || field.key === 'upazila') {
      const isDistrict = field.key === 'district'
      return (
        <div key={field.key} className="pmx-credit-field" data-credit-field={field.key}>
          {label}
          <SearchableSelect
            id={`credit-${field.key}`}
            value={form[field.key]}
            options={isDistrict ? districtOptions : upazilaOptions}
            allowCustom
            useCustomTemplate={t('authUseTypedOption')}
            customTypeHint=""
            placeholder={t(field.labelKey)}
            searchPlaceholder={isDistrict ? t('authSearchDistrictPlaceholder') : t('authSearchUpazilaPlaceholder')}
            emptyText={t('authNoMatchesFound')}
            onChange={(value) => patch(isDistrict
              ? { district: String(value || '').slice(0, field.max), upazila: '' }
              : { upazila: String(value || '').slice(0, field.max) })}
          />
        </div>
      )
    }
    const common = {
      id: `credit-${field.key}`,
      'data-credit-field': field.key,
      value: form[field.key],
      maxLength: field.max,
      onChange: (event) => patch({ [field.key]: event.target.value }),
    }
    return (
      <label key={field.key} className={`pmx-credit-field${field.multiline || field.key === 'display_name' ? ' is-wide' : ''}`} htmlFor={common.id}>
        {label}
        {field.multiline ? <textarea rows={3} {...common} /> : <input type="text" autoComplete="off" {...common} />}
        {field.multiline && <small className="pmx-credit-count">{form[field.key].length}/{field.max}</small>}
      </label>
    )
  }

  return createPortal(
    <div
      className="pmx-modal-backdrop pmx-credit-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section className="pmx-credit-form-modal" role="dialog" aria-modal="true" aria-labelledby="pmx-credit-form-title" data-credit="form">
        <header className="pmx-credit-sheet-head">
          <div>
            <h3 id="pmx-credit-form-title"><UserRoundPen size={17} aria-hidden="true" /> {t('creditTitle')}</h3>
            <p className="pmx-credit-intro">{t('creditIntro')}</p>
          </div>
          <button type="button" className="pmx-modal-close" onClick={onClose} aria-label={t('close')} title={t('close')}>
            <X size={18} />
          </button>
        </header>

        <form
          className="pmx-credit-form"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          {isDevGuest && <p className="pmx-credit-dev-note" role="note">{t('creditDevNote')}</p>}

          <button type="button" className="pmx-credit-btn pmx-credit-fill" data-credit="fill" onClick={fillFromProfile} disabled={loading}>
            <Award size={14} aria-hidden="true" />
            <span>{t('creditFill')}</span>
          </button>

          <div className="pmx-credit-fields">
            {CREDIT_FIELDS.map(renderField)}
          </div>

          <div className="pmx-credit-switches">
            {CREDIT_SWITCHES.map((sw) => (
              <label key={sw.key} className="pmx-credit-switch">
                <input
                  type="checkbox"
                  role="switch"
                  data-credit={sw.dataKey}
                  checked={Boolean(form[sw.key])}
                  aria-checked={Boolean(form[sw.key])}
                  onChange={(event) => patch({ [sw.key]: event.target.checked })}
                />
                <span>{t(sw.labelKey)}</span>
              </label>
            ))}
          </div>

          <section className="pmx-credit-preview" data-credit="preview" aria-label={t('creditPreviewHeading')}>
            <p className="pmx-credit-subhead" role="heading" aria-level={4}><Eye size={14} aria-hidden="true" /> {t('creditPreviewHeading')}</p>
            <div className="pmx-credit-preview-sheet">
              <strong className="pmx-credit-preview-title"><Award size={14} aria-hidden="true" /> {t('creditSheetTitle')}</strong>
              <CreditPersonCard t={t} credit={preview} />
            </div>
            {!form.credit_enabled && <small className="pmx-credit-muted">{t('creditPreviewOff')}</small>}
          </section>

          <p className="pmx-credit-privacy" role="note">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{t('creditPrivacyNote')}</span>
          </p>

          {message.key && (
            <p className={`pmx-credit-message is-${message.tone || 'info'}`} role={message.tone === 'error' ? 'alert' : 'status'}>
              {t(message.key)}
            </p>
          )}

          <div className="pmx-credit-actions">
            <button type="button" className="pmx-credit-btn" data-credit="clear" onClick={clearAll} disabled={loading || saving}>
              {t('creditClearAll')}
            </button>
            <button type="submit" className="pmx-credit-btn is-primary" data-credit="save" disabled={loading || saving}>
              {saving ? t('pleaseWait') : t('creditSave')}
            </button>
          </div>
        </form>
      </section>
    </div>,
    document.body
  )
}
