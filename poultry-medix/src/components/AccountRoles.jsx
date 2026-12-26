import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import AuthRoleFields from './AuthRoleFields.jsx'
import { useLanguage } from '../context/useLanguage.js'
import { ACCOUNT_ROLES, formFromDetails } from '../lib/accountRoles.js'
import { praniMail } from '../lib/praniMedix.js'
import { fetchVerifiedSupervisors } from '../lib/roleAccessControl.js'
import './AccountRoles.css'

const ROLE_ICON = { FARMER: 'bird', VET_STUDENT: 'graduationCap', INTERN_VET: 'userCheck', REGISTERED_VET: 'stethoscope' }

// Label of each detail an administrator reads; anything not listed here is not shown.
const DETAIL_LABELS = [
  ['university_name', 'authUniversityName'], ['student_id', 'authStudentId'], ['academic_year_semester', 'authStudentYearLabel'],
  ['intern_id', 'authInternId'], ['supervisor_name', 'arSupervisor'],
  ['manual_supervisor_name', 'authManualSupNameLabel'], ['manual_supervisor_designation_org', 'authManualSupDesigLabel'],
  ['manual_supervisor_bvc_no', 'authManualSupBvcLabel'], ['manual_supervisor_contact', 'authManualSupContactLabel'],
  ['intern_placement_location', 'authInternPlacementLabel'],
  ['bvc_reg_no', 'authBvcRegNo'], ['academic_degrees', 'authAcademicDegreesLabel'], ['designation', 'authDesignationLabel'], ['clinic_details', 'authClinicDetails'],
]

/** Loads through the service and forgets answers that arrive after the panel changed or closed. */
function useRows(load) {
  const [state, setState] = useState({ loading: true, rows: [], code: '' })
  const turn = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++turn.current
    const res = await load()
    if (mine === turn.current) setState({ loading: false, rows: res.ok ? res.rows : [], code: res.ok ? '' : res.code })
  }, [load])
  useEffect(() => {
    reload()
    return () => { turn.current += 1 }
  }, [reload])
  return { ...state, reload }
}

/** Every role of this account: use it, add it, or send a refused one again. */
export function AccountRolesPanel({ service, role, supabase, initialForm, onSwitched }) {
  const { t, setLanguage } = useLanguage()
  const { loading, rows, code, reload } = useRows(service.mine)
  const [asking, setAsking] = useState('')
  const [confirming, setConfirming] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ text: '', error: false })

  const current = rows.find((r) => r.isCurrent)
  const warning = service.testMode ? '' : role === 'REGISTERED_VET' && current?.status === 'approved' ? 'arLeaveVet' : current && current.status !== 'approved' ? 'arLeavePending' : ''

  async function go(next) {
    setBusy(true)
    const res = await service.switchTo(next)
    const applied = res.ok ? await onSwitched(next) : false
    setBusy(false)
    setConfirming('')
    setMessage(res.ok && applied !== false
      ? { text: t('arSwitched', { role: t(`pmRole_${next}`) }), error: false }
      : { text: t(`arErr_${res.ok ? 'failed' : res.code}`), error: true })
    // After a switch the service itself changes with the role and the list loads again by itself.
    if (!res.ok || applied === false) reload()
  }

  if (asking) {
    return (
      <RoleRequestForm
        service={service}
        role={asking}
        supabase={supabase}
        initialForm={{ ...initialForm, ...formFromDetails(rows.find((r) => r.role === asking)?.details) }}
        onLanguage={setLanguage}
        onCancel={() => setAsking('')}
        onSent={(sentCode) => {
          setAsking('')
          setMessage({ text: t(sentCode === 'approved' ? 'arSentFarmer' : 'arSentCheck'), error: false })
          reload()
          if (asking === role) onSwitched(asking)
        }}
      />
    )
  }

  return (
    <section className="settings-group" data-settings="roles">
      <h3>{t('arTitle')}</h3>
      <p className="ar-intro">{t('arIntro')}</p>
      {message.text && <p className={`ar-message${message.error ? ' is-error' : ''}`} role="status">{message.text}</p>}
      {loading ? <p className="ar-intro">{t('arLoading')}</p> : code ? (
        <div className="ar-message is-error" role="status">
          <span>{t(code === 'unavailable' ? 'arUnavailable' : 'arErr_failed')}</span>
          {code === 'unavailable'
            ? <a className="ar-button" href={praniMail(t('pmRoleMail'), t('pmRoleMailBody', { role: t(`pmRole_${role}`) }))}>{t('arEmail')}</a>
            : <button className="ar-button" type="button" onClick={reload}>{t('arRetry')}</button>}
        </div>
      ) : (
        <div className="settings-list">
          {ACCOUNT_ROLES.map((key) => {
            const row = rows.find((r) => r.role === key)
            const status = row?.status || 'none'
            return (
              <div className="settings-row ar-role" key={key} data-role={key} data-status={status}>
                <Icon name={ROLE_ICON[key]} size={20} />
                <span>
                  {t(`pmRole_${key}`)}
                  <small>{t(status === 'approved' ? 'arApproved' : status === 'pending' ? 'pmPending' : status === 'rejected' ? 'pmRejected' : 'arNone')}</small>
                  {status === 'rejected' && row.note && <small className="ar-reason">{t('arNote', { note: row.note })}</small>}
                </span>
                <div className="ar-actions">
                  {row?.isCurrent && <span className="prani-verify is-verified">{t('arCurrent')}</span>}
                  {status === 'approved' && !row.isCurrent && confirming !== key && (
                    <button className="ar-button is-primary" type="button" disabled={busy} onClick={() => (warning ? setConfirming(key) : go(key))}>{t('arUse')}</button>
                  )}
                  {status === 'none' && <button className="ar-button" type="button" onClick={() => { setMessage({ text: '', error: false }); setAsking(key) }}>{t('arAdd')}</button>}
                  {status === 'rejected' && <button className="ar-button" type="button" onClick={() => { setMessage({ text: '', error: false }); setAsking(key) }}>{t('arResend')}</button>}
                </div>
                {confirming === key && (
                  <div className="ar-confirm">
                    <p>{t(warning)}</p>
                    <button className="ar-button is-primary" type="button" disabled={busy} onClick={() => go(key)}>{t('arGoAnyway')}</button>
                    <button className="ar-button" type="button" disabled={busy} onClick={() => setConfirming('')}>{t('cancel')}</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function RoleRequestForm({ service, role, supabase, initialForm, onLanguage, onCancel, onSent }) {
  const { t } = useLanguage()
  const [form, setForm] = useState(() => ({ ...initialForm, studentIdCardFile: null, bvcCertificateFile: null, digitalSignatureFile: null }))
  const [search, setSearch] = useState('')
  const [supervisors, setSupervisors] = useState({ key: null, rows: [] })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (role !== 'INTERN_VET' || !supabase) return undefined
    let live = true
    fetchVerifiedSupervisors(supabase, search).then((res) => { if (live) setSupervisors({ key: search, rows: res.ok ? res.supervisors : [] }) })
    return () => { live = false }
  }, [role, search, supabase])

  async function send() {
    setBusy(true)
    setError('')
    const res = await service.request(role, form)
    setBusy(false)
    if (res.ok) onSent(res.code)
    else setError(t(res.errorKey || `arErr_${res.code}`))
  }

  return (
    <section className="settings-group" data-settings="role-request">
      <h3>{t('arReqTitle', { role: t(`pmRole_${role}`) })}</h3>
      <p className="ar-intro">{t(role === 'FARMER' ? 'arReqFarmer' : 'arReqCheck')}</p>
      <div className="pmx-settings-role-fields">
        <AuthRoleFields
          selectedRole={role}
          values={form}
          onFieldChange={(field, value) => setForm((prev) => ({ ...prev, [field]: value }))}
          onFileChange={(field, file) => setForm((prev) => ({ ...prev, [field]: file }))}
          supervisorsList={supervisors.rows}
          supervisorsLoading={Boolean(supabase) && role === 'INTERN_VET' && supervisors.key !== search}
          supervisorSearch={search}
          onSupervisorSearchChange={setSearch}
          showVerifyNote={false}
          roleOnly
          onPreferredLanguageChange={onLanguage}
          t={t}
        />
      </div>
      {error && <p className="ar-message is-error" role="alert">{error}</p>}
      <div className="ar-actions ar-form-actions">
        <button className="ar-button is-primary" type="button" disabled={busy} onClick={send}>{t(busy ? 'arSending' : 'arSend')}</button>
        <button className="ar-button" type="button" disabled={busy} onClick={onCancel}>{t('cancel')}</button>
      </div>
    </section>
  )
}

/** The administrator's queue: read the details, look at the photo, approve or refuse with a reason. */
export function AccountReviewsPanel({ service, onChanged }) {
  const { t } = useLanguage()
  const [tab, setTab] = useState('pending')
  const load = useCallback(() => service.reviews(tab), [service, tab])
  const { loading, rows, code, reload } = useRows(load)
  const [message, setMessage] = useState({ text: '', error: false })

  async function decide(row, approve, note) {
    const res = await service.decide(row, approve, note)
    setMessage(res.ok ? { text: t(`arDone_${res.code}`, { name: row.name }), error: false } : { text: t(`arErr_${res.code}`), error: true })
    if (res.ok || ['changed', 'not_found'].includes(res.code)) {
      await reload()
      onChanged?.()
    }
    return res.ok
  }

  return (
    <section className="settings-group" data-settings="reviews">
      <h3>{t('arReviewTitle')}</h3>
      <div className="ar-tabs" role="tablist">
        {['pending', 'approved', 'rejected'].map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => { setTab(key); setMessage({ text: '', error: false }) }}>{t(`arTab_${key}`)}</button>
        ))}
      </div>
      {message.text && <p className={`ar-message${message.error ? ' is-error' : ''}`} role="status">{message.text}</p>}
      {loading ? <p className="ar-intro">{t('arLoading')}</p> : code ? (
        <div className="ar-message is-error" role="status">
          <span>{t(code === 'unavailable' ? 'arErr_unavailable' : 'arErr_failed')}</span>
          <button className="ar-button" type="button" onClick={reload}>{t('arRetry')}</button>
        </div>
      ) : rows.length === 0 ? <p className="ar-intro">{t(`arEmpty_${tab}`)}</p> : (
        rows.map((row) => <ReviewCard key={`${row.userId}-${row.role}-${row.seen}`} row={row} service={service} onDecide={decide} />)
      )}
    </section>
  )
}

function ReviewCard({ row, service, onDecide }) {
  const { t, language } = useLanguage()
  const [photo, setPhoto] = useState({ state: 'idle', url: '' })
  const [refusing, setRefusing] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const date = row.requestedAt ? new Date(row.requestedAt).toLocaleDateString(language === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
  const details = DETAIL_LABELS.filter(([key]) => String(row.details[key] ?? '').trim())

  async function openPhoto() {
    setPhoto({ state: 'loading', url: '' })
    const url = await service.proofUrl(row)
    setPhoto(url ? { state: 'open', url } : { state: 'failed', url: '' })
  }

  async function decide(approve) {
    setBusy(true)
    const done = await onDecide(row, approve, note)
    if (!done) setBusy(false)
  }

  return (
    <article className="ar-review" data-review={row.role}>
      <header>
        <strong>{row.name}</strong>
        <span className="prani-verify is-verified">{t(`pmRole_${row.role}`)}</span>
      </header>
      <p className="ar-meta">{[row.area, row.phone, row.email].filter(Boolean).join(' · ')}</p>
      {date && <p className="ar-meta">{t('arSentOn', { date })}</p>}
      <dl>
        {details.map(([key, label]) => <div key={key}><dt>{t(label)}</dt><dd>{String(row.details[key])}</dd></div>)}
      </dl>
      {row.otherRoles.length > 0 && <p className="ar-meta">{t('arOtherRoles', { roles: row.otherRoles.map((r) => t(`pmRole_${r}`)).join(', ') })}</p>}
      {row.note && <p className="ar-meta ar-reason">{t('arNote', { note: row.note })}</p>}
      {row.bvcTaken && row.status !== 'approved' && <p className="ar-message is-error">{t('arBvcTaken')}</p>}

      {!row.proofPath ? <p className="ar-meta ar-reason">{t('arNoPhoto')}</p>
        : photo.state === 'open' ? (/\.pdf$/i.test(row.proofPath)
          ? <a className="ar-button" href={photo.url} target="_blank" rel="noopener noreferrer">{t('arOpenFile')}</a>
          : <a href={photo.url} target="_blank" rel="noopener noreferrer"><img className="ar-photo" src={photo.url} alt={t('arPhotoAlt')} /></a>)
          : <button className="ar-button" type="button" disabled={photo.state === 'loading'} onClick={openPhoto}><Icon name="image" size={16} />{t(photo.state === 'loading' ? 'arLoading' : 'arSeePhoto')}</button>}
      {photo.state === 'failed' && <p className="ar-message is-error">{t('arErr_failed')}</p>}

      {refusing ? (
        <div className="ar-confirm">
          <label>{t('arReason')}<textarea rows={2} maxLength={500} value={note} placeholder={t('arReasonHint')} onChange={(event) => setNote(event.target.value)} /></label>
          <button className="ar-button is-danger" type="button" disabled={busy || note.trim().length < 3} onClick={() => decide(false)}>{t('arSendReason')}</button>
          <button className="ar-button" type="button" disabled={busy} onClick={() => setRefusing(false)}>{t('cancel')}</button>
        </div>
      ) : (
        <div className="ar-actions ar-form-actions">
          {row.status !== 'approved' && <button className="ar-button is-primary" type="button" disabled={busy || row.bvcTaken} onClick={() => decide(true)}>{t('arApprove')}</button>}
          {row.status !== 'rejected' && <button className="ar-button is-danger" type="button" disabled={busy} onClick={() => setRefusing(true)}>{t(row.status === 'approved' ? 'arWithdraw' : 'arRefuse')}</button>}
        </div>
      )}
    </article>
  )
}
