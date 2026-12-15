import { useState } from 'react'
import Icon from './Icon.jsx'
import { markDiagnosisEscalated } from '../lib/outbreakApi.js'
import { buildEscalationReport, DLS_HELPLINE, helplineHref, smsHref } from '../lib/outbreakReport.js'
import { requestUloDirectoryModal } from '../lib/uloDirectory.js'
import DiseaseReferenceCard from './DiseaseReferenceCard.jsx'

const pct = (value) => `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`
const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

/** Polite EN/BN rejection of a photo that is not a usable poultry photo, with photo tips. No scores. */
export function DxImageRejection({ reason, t, onRemovePhoto }) {
  return (
    <section className="dx-rejection" role="alert" aria-labelledby="dx-rejection-title">
      <div className="dx-rejection-head">
        <Icon name="image" size={18} />
        <h4 id="dx-rejection-title">{t('dxRejectTitle')}</h4>
      </div>
      <p>{t(`dxReject_${reason}`)}</p>
      <p className="dx-rejection-next">{t('dxRejectNext')}</p>
      <details className="dx-photo-tips" open>
        <summary>{t('dxPhotoTipsTitle')}</summary>
        <ul>
          {['1', '2', '3', '4'].map((n) => <li key={n}>{t(`dxPhotoTip${n}`)}</li>)}
        </ul>
      </details>
      {onRemovePhoto && (
        <button type="button" className="diagnosis-reset" onClick={onRemovePhoto}>{t('dxRemovePhoto')}</button>
      )}
    </section>
  )
}

/**
 * Phase 5 result: photo check, differentials from the reference table (match level + which signals
 * support it), biosecurity alerts, AI notes, the vet disclaimer and one-tap escalation. Phase 6 adds a
 * grounded reference with numbered sources under each differential.
 */
export default function DxResultPanel({ result, t, language, onEscalate, symptoms = '', userRole = 'farmer', hideConsult = false }) {
  const [reported, setReported] = useState('')
  // One-tap escalation is recorded against the owner's de-identified log (feeds the outbreak map).
  // The note only shows once the server has really recorded it (signed-in users with a saved log).
  function record(channel) {
    if (reported || !result.logId) return
    markDiagnosisEscalated(result.logId, channel).then((ok) => ok && setReported(channel))
  }
  const bn = language === 'bn'
  const num = (value) => (bn ? toBn(value) : value)
  const differentials = result.differentials || []
  const alerts = result.alerts || []
  // The most likely disease is shown in full with its reference open; the rest fold under
  // "Other possibilities" (UI/UX redesign step 4).
  const renderDifferential = (item, top) => (
          <li key={item.slug} className={`dx-differential is-${item.level}`}>
            <div className="dx-differential-head">
              <strong>{bn ? item.name_bn : item.name_en}</strong>
              <span className={`dx-level is-${item.level}`}>{t(`dxLevel_${item.level}`)}</span>
            </div>
            {bn && item.name_bn !== item.name_en && <span className="dx-name-en">{item.name_en}</span>}
            <div className="dx-signals">
              {item.signals.clinical != null && <span>{t('dxSignalClinical', { value: num(pct(item.signals.clinical)) })}</span>}
              {item.signals.image != null && <span>{t('dxSignalImage', { value: num(pct(item.signals.image)) })}</span>}
              {item.signals.ai && <span>{t('dxSignalAi', { value: t(`dxAiSupport_${item.signals.ai}`) })}</span>}
            </div>
            {item.matchedSigns?.length > 0 && <small>{t('dxMatchedSigns', { signs: item.matchedSigns.join(', ') })}</small>}
            {item.reasoning && <small className="dx-reasoning">{item.reasoning}</small>}
            <DiseaseReferenceCard slug={item.slug} t={t} language={language} symptoms={symptoms} userRole={userRole} defaultOpen={top} />
          </li>
  )
  return (
    <section className="dx-result" aria-labelledby="dx-result-title">
      {result.imageCheck && (
        <p className={`dx-image-check${result.imageCheck.source === 'ai' ? ' is-ai' : ''}`}>
          <Icon name="check" size={14} />
          <span>
            {result.imageCheck.source === 'ai'
              ? t('dxImageChecked', { subject: t(`dxSubject_${result.imageCheck.subject}`) })
              : t('dxImageCheckedDevice')}
          </span>
        </p>
      )}
      {result.imageModel?.status === 'healthy' && <p className="rx-alert is-info">{t('dxImageHealthy')}</p>}
      {result.needsAiButUnavailable && <p className="rx-alert is-warning">{t('dxAiUnavailable')}</p>}

      <h4 id="dx-result-title">{t('dxResultTitle')}</h4>
      {differentials.length === 0 && <p className="rx-context-hint">{t('dxNoDifferentials')}</p>}
      <ol className="dx-differentials">
        {differentials.slice(0, 1).map((item) => renderDifferential(item, true))}
      </ol>
      {differentials.length > 1 && (
        <details className="dx-more-differentials">
          <summary>{t('dxOtherDifferentials', { count: num(differentials.length - 1) })}</summary>
          <ol className="dx-differentials" start={2}>
            {differentials.slice(1).map((item) => renderDifferential(item, false))}
          </ol>
        </details>
      )}

      {(result.observations?.length > 0 || result.summary) && (
        <details className="dx-notes-fold">
          <summary>{t('dxAiNotesFold')}</summary>
      {result.observations?.length > 0 && (
        <div className="dx-notes">
          <h5>{t('dxObservationsTitle')}</h5>
          <ul>{result.observations.map((line, index) => <li key={index}>{line}</li>)}</ul>
        </div>
      )}
      {result.summary && (
        <div className="dx-notes">
          <h5>{t('dxSummaryTitle')}</h5>
          <p>{result.summary}</p>
        </div>
      )}
        </details>
      )}

      {alerts.length > 0 && (
        <div className="dx-alerts">
          <h5>{t('dxAlertsTitle')}</h5>
          {alerts.map((item) => (
            <p key={item.code} className={`rx-alert is-${item.severity}`}>{bn ? item.message_bn : item.message_en}</p>
          ))}
        </div>
      )}

      <p className="dx-disclaimer"><Icon name="stethoscope" size={15} /> <span>{t('dxDisclaimer')}</span></p>
      {/* A registered vet is the one being consulted: no "Consult a vet" button for them. */}
      {!hideConsult && <div className={`dx-escalate${result.escalate ? ' is-urgent' : ''}`}>
        <span>{t(result.escalate ? 'dxEscalateUrgent' : 'dxEscalateHint')}</span>
        <button type="button" className="diagnosis-submit" onClick={() => { record('telemedicine'); onEscalate?.() }}>
          <Icon name="video" size={16} />
          <span>{t('dxEscalateBtn')}</span>
        </button>
      </div>}
      <DxReportBar result={result} t={t} language={language} record={record} reported={reported} />
      {result.sources?.length > 0 && <p className="dx-sources">{result.sources.join(' • ')}</p>}
    </section>
  )
}

/** Phase 7: one-tap report to the DLS helpline 16358 or the Upazila Livestock Office, with an anonymized summary. */
function DxReportBar({ result, t, language, record, reported }) {
  const [copied, setCopied] = useState(false)
  const bn = language === 'bn'
  const report = buildEscalationReport({ result, context: result.context, language })
  const urgent = (result.alerts || []).some((item) => item.severity === 'critical')

  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: 'PoultryMedix', text: report })
      else {
        await navigator.clipboard.writeText(report)
        setCopied(true)
      }
    } catch {
      // Share sheet closed: nothing to do.
    }
  }

  return (
    <div className={`dx-report${urgent ? ' is-urgent' : ''}`}>
      <h5>{t('dxReportTitle')}</h5>
      <p className="dx-report-hint">{t(urgent ? 'dxReportUrgent' : 'dxReportHint')}</p>
      <div className="dx-report-actions">
        <a className="dx-report-call" href={helplineHref()} onClick={() => record('dls_16358')}>
          <Icon name="phone" size={16} />
          <span>{t('dxReportCall', { number: bn ? '১৬৩৫৮' : DLS_HELPLINE })}</span>
        </a>
        <button type="button" className="diagnosis-reset" onClick={() => { record('ulo'); requestUloDirectoryModal({ district: result.context?.district || '' }) }}>
          <Icon name="map" size={16} />
          <span>{t('dxReportUlo')}</span>
        </button>
        <a className="diagnosis-reset" href={smsHref(report)}>
          <Icon name="message" size={16} />
          <span>{t('dxReportSms')}</span>
        </a>
        <button type="button" className="diagnosis-reset" onClick={share}>
          <Icon name="share" size={16} />
          <span>{t(copied ? 'dxReportCopied' : 'dxReportShare')}</span>
        </button>
      </div>
      <details className="dx-report-preview">
        <summary>{t('dxReportPreview')}</summary>
        <pre>{report}</pre>
      </details>
      {reported && <p className="rx-alert is-info" role="status">{t('dxReportRecorded')}</p>}
      <small className="dx-report-privacy">{t('dxReportPrivacy')}</small>
    </div>
  )
}
