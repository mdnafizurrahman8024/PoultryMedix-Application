import { useState } from 'react'
import Icon from './Icon.jsx'
import { markDiagnosisEscalated } from '../lib/outbreakApi.js'
import { buildEscalationReport, DLS_HELPLINE, helplineHref, smsHref } from '../lib/outbreakReport.js'
import { requestUloDirectoryModal } from '../lib/uloDirectory.js'
import DiseaseReferenceCard from './DiseaseReferenceCard.jsx'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])
// Citation markers use the same digits as the numbered source list.
const cite = (text, bn) => (bn ? String(text || '').replace(/\[[\d,\s]+\]/g, (marker) => toBn(marker)) : text || '')

/** Polite EN/BN refusal of a photo (with photo tips) or of text that is not about birds. No scores. */
export function DxImageRejection({ reason, t, onRemovePhoto }) {
  const aboutText = reason === 'off_topic'
  return (
    <section className="dx-rejection" role="alert" aria-labelledby="dx-rejection-title">
      <div className="dx-rejection-head">
        <Icon name={aboutText ? 'message' : 'image'} size={18} />
        <h4 id="dx-rejection-title">{t(aboutText ? 'dxRejectTextTitle' : 'dxRejectTitle')}</h4>
      </div>
      <p>{t(`dxReject_${reason}`)}{!aboutText && ` ${t('dxRejectNoResult')}`}</p>
      <p className="dx-rejection-next">{t(aboutText ? 'dxRejectTextNext' : 'dxRejectNext')}</p>
      {!aboutText && reason !== 'unverified' && (
        <details className="dx-photo-tips" open>
          <summary>{t('dxPhotoTipsTitle')}</summary>
          <ul>
            {['1', '2', '3', '4'].map((n) => <li key={n}>{t(`dxPhotoTip${n}`)}</li>)}
          </ul>
        </details>
      )}
      {!aboutText && onRemovePhoto && (
        <button type="button" className="diagnosis-reset" onClick={onRemovePhoto}>{t('dxRemovePhoto')}</button>
      )}
    </section>
  )
}

/** The photo model's own view in percent: how alike the photo is, not the chance of the disease. */
export function DxPhotoScores({ scores, t, language }) {
  if (!scores?.length) return null
  const bn = language === 'bn'
  return (
    <div className="dx-photo-scores">
      <h5>{t('dxPhotoScoresTitle')}</h5>
      <ul>
        {scores.map((item) => (
          <li key={item.slug} className={`is-${item.slug === 'healthy' || item.slug === 'other' ? item.slug : 'disease'}`}>
            <span>{item.slug === 'other' ? t('dxPhotoScoreOther') : bn ? item.name_bn : item.name_en}</span>
            <strong>{bn ? toBn(item.percent) : item.percent}%</strong>
            <i style={{ width: `${item.percent}%` }} aria-hidden="true" />
          </li>
        ))}
      </ul>
      <small>{t('dxPhotoScoresNote')}</small>
    </div>
  )
}

/** What really ran for this result: AI check → photo model → database → AI reasoning → studies. */
export function DxStages({ stages = [], t }) {
  if (!stages.length) return null
  return (
    <details className="dx-notes-fold dx-stages">
      <summary>{t('dxStagesTitle')}</summary>
      <ol>
        {stages.map((stage) => (
          <li key={stage.code} className={`is-${stage.status}`}>
            <span>{t(`dxStage_${stage.code}`)}</span>
            <strong>{t(`dxStageStatus_${stage.status}`)}</strong>
          </li>
        ))}
      </ol>
    </details>
  )
}

function DxEvidenceList({ evidence, t, bn }) {
  if (!evidence?.length) return null
  return (
    <details className="dx-notes-fold">
      <summary>{t('dxEvidenceTitle', { count: bn ? toBn(evidence.length) : evidence.length })}</summary>
      <ol className="dx-evidence">
        {evidence.map((item) => {
          const title = item.kind === 'reference' ? t('dxEvidenceBook') : item.title
          const place = item.kind === 'pubmed' ? [item.publisher, item.locator] : [item.locator]
          return (
            <li key={item.id} value={item.id}>
              {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer">{title}</a> : title}
              {place.filter(Boolean).length > 0 && <span> · {place.filter(Boolean).join(' · ')}</span>}
            </li>
          )
        })}
      </ol>
    </details>
  )
}

/**
 * Smart Diagnosis result: what was understood, possible diseases (match level only; the one percentage
 * is the photo model's own, marked as a photo match), or "can't tell yet" with questions; a disease outside the book only with published
 * studies; alerts, sources, the vet disclaimer and one-tap escalation.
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
  const pick = (item, field) => (bn ? item?.[`${field}_bn`] : item?.[`${field}_en`]) || ''
  const names = (list) => (list || []).map((sign) => (bn ? sign.bn : sign.en)).join(', ')
  const differentials = result.differentials || []
  const alerts = result.alerts || []
  const understood = result.understood || { signs: [], absent: [], other: [] }
  const observations = pick(result, 'observations') || []
  const summary = pick(result, 'summary')
  // The best match is shown in full with its reference open; the rest fold under "Other possibilities".
  const main = result.determined ? differentials.slice(0, 1) : []
  const rest = differentials.slice(main.length)
  const renderDifferential = (item, top) => (
    <li key={item.slug} className={`dx-differential is-${item.level}`}>
      <div className="dx-differential-head">
        <strong>{bn ? item.name_bn : item.name_en}</strong>
        <span className={`dx-level is-${item.level}`}>{t(`dxLevel_${item.level}`)}</span>
      </div>
      {bn && item.name_bn !== item.name_en && <span className="dx-name-en">{item.name_en}</span>}
      <div className="dx-signals">
        {item.signs?.length > 0 && <span>{t('dxSignalClinical', { value: num(item.signs.length) })}</span>}
        {item.signals.image != null && <span>{t('dxSignalImage')}</span>}
        {item.signals.ai && <span>{t('dxSignalAi', { value: t(`dxAiSupport_${item.signals.ai}`) })}</span>}
      </div>
      {item.matched?.length > 0 && <small>{t('dxMatchedSigns', { signs: names(item.matched) })}</small>}
      {pick(item, 'reasoning') && <small className="dx-reasoning">{cite(pick(item, 'reasoning'), bn)}</small>}
      <DiseaseReferenceCard slug={item.slug} t={t} language={language} symptoms={symptoms} userRole={userRole} defaultOpen={top} />
    </li>
  )
  return (
    <section className="dx-result" aria-labelledby="dx-result-title">
      {result.photoIgnored && (
        <p className="rx-alert is-warning">
          {t('dxPhotoIgnored', { reason: t(result.photoIgnored === 'unverified' ? 'dxPhotoCheckOff' : `dxReject_${result.photoIgnored}`) })}
        </p>
      )}
      {result.imageCheck && (
        <p className="dx-image-check is-ai">
          <Icon name="check" size={14} />
          <span>{t('dxImageChecked', { subject: t(`dxSubject_${result.imageCheck.subject}`) })}</span>
        </p>
      )}
      <DxPhotoScores scores={result.photoScores} t={t} language={language} />
      {result.imageModel?.status === 'healthy' && !understood.signs.length && <p className="rx-alert is-info">{t('dxImageHealthy')}</p>}
      {result.needsAiButUnavailable && <p className="rx-alert is-warning">{t('dxAiUnavailable')}</p>}

      <div className="dx-understood">
        <h5>{t('dxUnderstoodTitle')}</h5>
        {understood.signs.length > 0
          ? <div className="dx-signals">{understood.signs.map((sign) => <span key={sign.code}>{bn ? sign.bn : sign.en}</span>)}</div>
          : <p>{t('dxUnderstoodNone')}</p>}
        {understood.absent.length > 0 && <p>{t('dxUnderstoodAbsent', { signs: names(understood.absent) })}</p>}
        {understood.other.length > 0 && <p>{t('dxUnderstoodOther', { signs: understood.other.join(', ') })}</p>}
        <small>{t('dxUnderstoodFix')}</small>
      </div>

      <h4 id="dx-result-title">{t(result.determined ? 'dxResultTitle' : 'dxUndeterminedTitle')}</h4>
      {!result.determined && !result.external && <p className="rx-context-hint">{t('dxUndeterminedText')}</p>}
      {main.length > 0 && <ol className="dx-differentials">{main.map((item) => renderDifferential(item, true))}</ol>}

      {result.external && (
        <div className="dx-external">
          <h5>{t('dxExternalTitle')}</h5>
          <strong>{bn ? result.external.name_bn : result.external.name_en}</strong>
          <p>{cite(pick(result.external, 'summary'), bn)}</p>
          <p className="rx-context-hint">{t('dxExternalNote')}</p>
          <DxEvidenceList evidence={result.external.evidence} t={t} bn={bn} />
        </div>
      )}

      {result.questions?.length > 0 && (
        <div className="dx-questions">
          <h5>{t('dxQuestionsTitle')}</h5>
          <ul>{result.questions.map((question) => <li key={question.en}>{bn ? question.bn : question.en}</li>)}</ul>
        </div>
      )}

      {rest.length > 0 && (
        <details className="dx-more-differentials">
          <summary>{t('dxOtherDifferentials', { count: num(rest.length) })}</summary>
          <ol className="dx-differentials" start={main.length + 1}>
            {rest.map((item) => renderDifferential(item, false))}
          </ol>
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

      {(observations.length > 0 || summary) && (
        <details className="dx-notes-fold">
          <summary>{t('dxAiNotesFold')}</summary>
          {observations.length > 0 && (
            <div className="dx-notes">
              <h5>{t('dxObservationsTitle')}</h5>
              <ul>{observations.map((line) => <li key={line}>{line}</li>)}</ul>
            </div>
          )}
          {summary && (
            <div className="dx-notes">
              <h5>{t('dxSummaryTitle')}</h5>
              <p>{cite(summary, bn)}</p>
            </div>
          )}
        </details>
      )}
      <DxEvidenceList evidence={result.evidence} t={t} bn={bn} />
      <DxStages stages={result.stages} t={t} />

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
