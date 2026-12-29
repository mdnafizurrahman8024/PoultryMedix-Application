import { useEffect, useState } from 'react'
import { FileLock2, Send } from 'lucide-react'
import citationConfig from '../data/dataCitation.json'
import { citationIsFinal, DATA_PERIODS, DATA_PURPOSES, ELIGIBLE_APP_ROLES } from '../lib/dataAccess.js'
import { getDataAccessMode, listMyDataRequests, submitDataRequest, withdrawDataRequest } from '../lib/dataAccessApi.js'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])
const EMPTY = { organization: '', purpose: 'research', purposeDetails: '', periodDays: 90, districts: '', ethicsApproval: '', citationAcknowledged: false }

/**
 * Request-based research data access. Eligible users ask the PoultryMedix team for the anonymized
 * dataset; the team reviews the request and delivers the data with a citation notice. The final
 * citation text comes from src/data/dataCitation.json (placeholder until the team supplies it).
 */
export default function DataAccessRequest({ t, language, role, embedded = false }) {
  const bn = language === 'bn'
  const num = (value) => (bn ? toBn(value) : String(value))
  const eligible = ELIGIBLE_APP_ROLES.has(String(role || '').toUpperCase())
  const [mode, setMode] = useState(null) // 'signed_in' | 'local_test' (temporary bypass) | 'signed_out'
  const signedIn = mode === null ? null : mode !== 'signed_out'
  const appRole = String(role || '').toUpperCase()
  const [requests, setRequests] = useState([])
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [state, setState] = useState({ status: 'idle', message: '' })
  const finalCitation = citationIsFinal(citationConfig)
  const citation = finalCitation ? (bn && citationConfig.citation_bn) || citationConfig.citation_en : null

  async function refresh(currentMode = mode) {
    try {
      setRequests(await listMyDataRequests(currentMode, appRole))
    } catch {
      setRequests([])
    }
  }

  useEffect(() => {
    if (!eligible) return
    let active = true
    getDataAccessMode().then((value) => {
      if (!active) return
      setMode(value)
      if (value !== 'signed_out') refresh(value)
    })
    return () => {
      active = false
    }
  }, [eligible, appRole]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!eligible) return null

  const update = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value
    setForm((current) => ({ ...current, [field]: field === 'periodDays' ? Number(value) : value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function submit(event) {
    event.preventDefault()
    setState({ status: 'sending', message: '' })
    try {
      await submitDataRequest(form, mode, appRole)
      setForm(EMPTY)
      setOpen(false)
      // TEMPORARY LOCAL-TEST BYPASS: test requests have no account email, so they get their own message.
      setState({ status: 'sent', message: t(mode === 'local_test' ? 'dataReqSentLocalTest' : 'dataReqSent') })
      refresh()
    } catch (error) {
      if (error.fieldErrors) {
        setErrors(error.fieldErrors)
        setState({ status: 'idle', message: '' })
      } else {
        setState({ status: 'error', message: error.message || t('dataReqError') })
      }
    }
  }

  async function withdraw(id) {
    try {
      await withdrawDataRequest(id, mode, appRole)
    } finally {
      refresh()
    }
  }

  const fieldError = (field) => errors[field] && <small className="data-req-error" role="alert">{t(errors[field])}</small>

  return (
    <div className={`research-export data-request${embedded ? ' is-embedded' : ''}`}>
      <div>
        {!embedded && <strong><FileLock2 size={15} aria-hidden="true" /> {t('dataReqTitle')}</strong>}
        <p>{t('dataReqIntro')}</p>
      </div>

      <div className={`data-req-citation${finalCitation ? '' : ' is-pending'}`}>
        <strong>{t('dataReqCitationTitle')}</strong>
        {finalCitation ? <p>{citation}</p> : <p>{t('dataReqCitationPending')}</p>}
      </div>

      {signedIn === false && <p className="rx-alert is-info">{t('dataReqSignIn')}</p>}
      {mode === 'local_test' && <p className="rx-alert is-warning data-req-local-test">{t('dataReqLocalTest')}</p>}

      {signedIn && !open && (
        <button type="button" className="diagnosis-submit" onClick={() => setOpen(true)}>
          <Send size={15} aria-hidden="true" />
          <span>{t('dataReqOpen')}</span>
        </button>
      )}

      {signedIn && open && (
        <form className="data-req-form" onSubmit={submit} noValidate>
          <p className="data-req-role">{t('dataReqRole')}: <strong>{t(`roleOptions.${String(role).toUpperCase()}`, String(role))}</strong></p>
          <label>
            <span>{t('dataReqOrganization')}</span>
            <input type="text" value={form.organization} maxLength={160} onChange={update('organization')} placeholder={t('dataReqOrganizationHint')} />
            {fieldError('organization')}
          </label>
          <label>
            <span>{t('dataReqPurpose')}</span>
            <select value={form.purpose} onChange={update('purpose')}>
              {DATA_PURPOSES.map((purpose) => <option key={purpose} value={purpose}>{t(`dataReqPurpose_${purpose}`)}</option>)}
            </select>
            {fieldError('purpose')}
          </label>
          <label>
            <span>{t('dataReqDetails')}</span>
            <textarea rows={4} value={form.purposeDetails} maxLength={2000} onChange={update('purposeDetails')} placeholder={t('dataReqDetailsHint')} />
            {fieldError('purposeDetails')}
          </label>
          <label>
            <span>{t('dataReqEthics')}</span>
            <input type="text" value={form.ethicsApproval} maxLength={160} onChange={update('ethicsApproval')} placeholder={t('dataReqEthicsHint')} />
            {fieldError('ethicsApproval')}
          </label>
          <div className="data-req-row">
            <label>
              <span>{t('dataReqPeriod')}</span>
              <select value={form.periodDays} onChange={update('periodDays')}>
                {DATA_PERIODS.map((days) => <option key={days} value={days}>{t('communityDays', { count: num(days) })}</option>)}
              </select>
            </label>
            <label>
              <span>{t('dataReqDistricts')}</span>
              <input type="text" value={form.districts} onChange={update('districts')} placeholder={t('dataReqDistrictsHint')} />
            </label>
          </div>
          <label className="data-req-ack">
            <input type="checkbox" checked={form.citationAcknowledged} onChange={update('citationAcknowledged')} />
            <span>{t('dataReqAcknowledge')}</span>
          </label>
          {fieldError('citationAcknowledged')}
          <div className="data-req-actions">
            <button type="submit" className="diagnosis-submit" disabled={state.status === 'sending'}>
              <Send size={15} aria-hidden="true" />
              <span>{t(state.status === 'sending' ? 'dataReqSending' : 'dataReqSubmit')}</span>
            </button>
            <button type="button" className="diagnosis-reset" onClick={() => setOpen(false)}>{t('dataReqCancel')}</button>
          </div>
        </form>
      )}

      {state.message && <p className={`rx-alert is-${state.status === 'error' ? 'warning' : 'info'}`} role="status">{state.message}</p>}

      {signedIn && requests.length > 0 && (
        <div className="data-req-mine">
          <h6>{t('dataReqMine')}</h6>
          <ul>
            {requests.map((request) => (
              <li key={request.id}>
                <span className={`data-req-status is-${request.status}`}>{t(`dataReqStatus_${request.status}`)}</span>
                <span>{t(`dataReqPurpose_${request.purpose}`)} · {t('communityDays', { count: num(request.period_days) })} · {request.organization}</span>
                <small>{num(String(request.created_at).slice(0, 10))}</small>
                {request.team_note && <small className="data-req-note">{t('dataReqTeamNote')}: {request.team_note}</small>}
                {request.status === 'pending' && (
                  <button type="button" className="map-locate-button" onClick={() => withdraw(request.id)}>{t('dataReqWithdraw')}</button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
