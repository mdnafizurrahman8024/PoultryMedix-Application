import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Award,
  Calendar,
  CheckCircle2,
  ExternalLink,
  PlusCircle,
  Send,
  ShieldCheck,
  Trophy,
  Video,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import { findDoctorProfile, getDoctorsDirectory, resolveSelfDoctor } from '../lib/doctorsStore.js'
import { toDbUserRole } from '../lib/roleAccessControl.js'
import {
  VET_CIRCLE_MODULES_CHANNEL,
  VET_CIRCLE_MODULES_UPDATED_EVENT,
  createWeeklyGrandRound,
  loadVetCircleModulesState,
  selectChallengeWinnerAndPublishSolution,
  submitWeeklyChallengeEntry,
  toggleGrandRoundRsvp,
} from '../lib/vetCircleModulesStore.js'

export default function VetCircleGrandRounds({ flashToast }) {
  const { t, language } = useLanguage()
  const { role, profile, isDevGuest } = useUser()
  const isBn = language === 'bn'
  const dbRole = toDbUserRole(role)
  const isRegVet = dbRole === 'reg_vet'
  const userId = profile?.id || `local-${dbRole}`

  const [rev, setRev] = useState(0)
  const [roundModalOpen, setRoundModalOpen] = useState(false)
  const [grTitle, setGrTitle] = useState('')
  const [grTopic, setGrTopic] = useState('')
  const [grDate, setGrDate] = useState('2026-12-05T20:00')
  const [grUrl, setGrUrl] = useState('')
  const [modalError, setModalError] = useState('')

  const [diffDrafts, setDiffDrafts] = useState({})
  const [txDrafts, setTxDrafts] = useState({})
  const [solutionDrafts, setSolutionDrafts] = useState({})

  useEffect(() => {
    const sync = () => setRev((r) => r + 1)
    window.addEventListener(VET_CIRCLE_MODULES_UPDATED_EVENT, sync)
    let bc = null
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(VET_CIRCLE_MODULES_CHANNEL)
        bc.onmessage = sync
      } catch {
        bc = null
      }
    }
    return () => {
      window.removeEventListener(VET_CIRCLE_MODULES_UPDATED_EVENT, sync)
      if (bc) bc.close()
    }
  }, [])

  const state = useMemo(() => {
    void rev
    return loadVetCircleModulesState()
  }, [rev])

  function handleScheduleRound(event) {
    event.preventDefault()
    setModalError('')
    const doc = findDoctorProfile(
      { name: profile?.full_name, regNo: profile?.bvc_reg_no },
      getDoctorsDirectory()
    ) || resolveSelfDoctor(profile, { isDevGuest }) || { id: '', name: '', regNo: '' }
    try {
      const res = createWeeklyGrandRound({
        role: dbRole,
        hostDoctorId: doc.id,
        hostDoctorName: profile?.full_name || doc.name,
        hostRegNo: profile?.bvc_reg_no || doc.regNo,
        title: grTitle,
        topic: grTopic,
        scheduledAt: grDate,
        meetingUrl: grUrl,
      })
      if (res.ok) {
        setRev((r) => r + 1)
        setRoundModalOpen(false)
        setGrTitle('')
        setGrTopic('')
        setGrUrl('')
        flashToast?.(t('vcGrandRoundScheduledToast'))
      }
    } catch (err) {
      setModalError(err?.message || t('pleaseWait'))
    }
  }

  function handleChallengeSubmit(event, challengeId) {
    event.preventDefault()
    try {
      const res = submitWeeklyChallengeEntry({
        challengeId,
        role: dbRole,
        authorId: userId,
        authorName: profile?.full_name || (dbRole === 'intern_vet' ? 'Intern Doctor' : 'DVM Student'),
        authorMeta: profile?.university_name || 'Veterinary Member',
        differentialDiagnosis: diffDrafts[challengeId] || '',
        treatmentPlan: txDrafts[challengeId] || '',
      })
      if (res.ok) {
        setRev((r) => r + 1)
        setDiffDrafts((p) => ({ ...p, [challengeId]: '' }))
        setTxDrafts((p) => ({ ...p, [challengeId]: '' }))
        flashToast?.(t('vcChallengeSubmittedToast'))
      }
    } catch (err) {
      flashToast?.(err?.message || t('pleaseWait'))
    }
  }

  async function handleSelectWinner(challengeId, submissionId) {
    try {
      const res = await selectChallengeWinnerAndPublishSolution({
        supabaseClient: supabase,
        challengeId,
        submissionId,
        actorRole: dbRole,
        officialSolution: solutionDrafts[challengeId] || '',
      })
      if (res.ok) {
        setRev((r) => r + 1)
        flashToast?.(t('vcWinnerSelectedToast'))
      }
    } catch (err) {
      flashToast?.(err?.message || t('pleaseWait'))
    }
  }

  return (
    <div className="pmx-vc-module-stack">
      <div className="pmx-vc-module-banner dark:bg-gray-800 dark:border-gray-700">
        <div>
          <span className="veterinary-kicker">{t('vcGrandRoundsKicker')}</span>
          <h2>{t('vcGrandRoundsTitle')}</h2>
          <p>{t('vcGrandRoundsSubtitle')}</p>
        </div>
        {isRegVet && (
          <button type="button" className="pmx-primary-submit-btn" onClick={() => setRoundModalOpen(true)}>
            <PlusCircle size={15} aria-hidden="true" />
            <span>{t('vcScheduleGrandRoundBtn')}</span>
          </button>
        )}
      </div>

      {/* Weekly Grand Rounds List */}
      {state.grandRounds.length === 0 && <p className="pm-empty-state">{t('emptyGrandRounds')}</p>}
      <div className="pmx-vc-rounds-grid">
        {state.grandRounds.map((gr) => {
          const rsvpJoined = Array.isArray(gr.rsvpUserIds) && gr.rsvpUserIds.includes(userId)
          return (
            <article key={gr.id} className="pmx-vc-workshop-card dark:bg-gray-800 dark:border-gray-700">
              <div className="pmx-vc-workshop-top">
                <span className={`pmx-vc-status-pill is-${gr.status}`}>
                  {gr.status === 'archived' ? t('vcRoundArchivedBadge') : t('vcRoundScheduledBadge')}
                </span>
                <span className="pmx-vc-topic-chip">
                  <Calendar size={12} aria-hidden="true" />
                  {new Date(gr.scheduledAt).toLocaleString()}
                </span>
              </div>
              <h3>{isBn ? gr.titleBn : gr.titleEn}</h3>
              <p>{isBn ? gr.topicBn : gr.topicEn}</p>
              <div className="pmx-vc-workshop-meta">
                <span><ShieldCheck size={13} aria-hidden="true" /> {gr.hostDoctorName}{gr.hostRegNo ? ` (${gr.hostRegNo})` : ''}</span>
              </div>
              {gr.notes && <small className="pmx-vc-round-notes">{gr.notes}</small>}
              <div className="pmx-vc-workshop-actions">
                <button
                  type="button"
                  className={rsvpJoined ? 'pmx-secondary-btn' : 'pmx-primary-submit-btn'}
                  onClick={() => {
                    toggleGrandRoundRsvp({ roundId: gr.id, userId })
                    setRev((r) => r + 1)
                  }}
                >
                  <Video size={14} aria-hidden="true" />
                  <span>{rsvpJoined ? t('vcRsvpSavedBtn') : t('vcRsvpJoinBtn')} ({(gr.rsvpUserIds || []).length})</span>
                </button>
                {gr.meetingUrl && (
                  <a className="pmx-secondary-btn" href={gr.meetingUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={13} aria-hidden="true" />
                    <span>{t('vcOpenSessionLinkBtn')}</span>
                  </a>
                )}
              </div>
            </article>
          )
        })}
      </div>

      {/* Weekly Diagnostic Case Challenge of the Week */}
      <section className="pmx-vc-challenge-section">
        {state.weeklyChallenges.length === 0 && <p className="pm-empty-state">{t('emptyWeeklyChallenges')}</p>}
        {state.weeklyChallenges.map((ch) => (
          <article key={ch.id} className="pmx-vc-post-card dark:bg-gray-800 dark:border-gray-700">
            <div className="pmx-vc-workshop-top">
              <span className="pmx-vc-case-solver-kicker">
                <Trophy size={13} aria-hidden="true" />
                <span>{ch.weekLabel} · +5 pts Winner Bonus</span>
              </span>
              <span className={`pmx-vc-status-pill is-${ch.status}`}>
                {ch.status === 'solved' ? t('vcChallengeSolvedStatus') : t('vcChallengeOpenStatus')}
              </span>
            </div>

            <h2 className="pmx-vc-post-title">{isBn ? ch.titleBn : ch.titleEn}</h2>
            <p className="pmx-vc-post-content">{isBn ? ch.clinicalSignsBn : ch.clinicalSignsEn}</p>

            {Array.isArray(ch.pmLesionUrls) && ch.pmLesionUrls.length > 0 && (
              <div className="pmx-vc-image-strip">
                {ch.pmLesionUrls.map((url, idx) => (
                  <div key={`${ch.id}-pm-${idx}`} className="pmx-vc-image-thumb">
                    <img src={url} alt={ch.titleEn} />
                  </div>
                ))}
              </div>
            )}

            {ch.officialSolution && (
              <div className="pmx-vc-expert-pin-box dark:bg-emerald-950/35 dark:border-emerald-700">
                <div className="pmx-vc-expert-pin-head">
                  <span className="pmx-vc-expert-solution-tag">
                    <CheckCircle2 size={13} aria-hidden="true" />
                    <span>{t('vcOfficialSolutionLabel')}</span>
                  </span>
                  <strong>{ch.hostDoctorName}{ch.hostRegNo ? ` (${ch.hostRegNo})` : ''}</strong>
                </div>
                <p>{ch.officialSolution}</p>
              </div>
            )}

            {isRegVet && ch.status !== 'solved' && (
              <div className="pmx-field-stack">
                <span>{t('vcHostOfficialSolutionInputLabel')}</span>
                <textarea
                  rows={2}
                  value={solutionDrafts[ch.id] || ''}
                  onChange={(e) => setSolutionDrafts((p) => ({ ...p, [ch.id]: e.target.value }))}
                  placeholder={t('vcHostOfficialSolutionPlaceholder')}
                />
              </div>
            )}

            <div className="pmx-vc-comments-section">
              <ul className="pmx-vc-comments-list">
                {(ch.submissions || []).map((sub) => (
                  <li key={sub.id} className="pmx-vc-comment-item dark:bg-gray-900 dark:border-gray-700">
                    <div className="pmx-vc-comment-head">
                      <div className="pmx-vc-author-name-row">
                        <strong>{sub.authorName}</strong>
                        <span className="pmx-vc-peer-badge">{sub.authorMeta || sub.authorRole}</span>
                        {sub.isWinner && (
                          <span className="pmx-vc-case-solver-badge">
                            <Award size={12} aria-hidden="true" />
                            <span>Case Solver (+5 pts)</span>
                          </span>
                        )}
                      </div>
                      {isRegVet && !sub.isWinner && (
                        <button
                          type="button"
                          className="pmx-vc-pin-action-btn"
                          onClick={() => handleSelectWinner(ch.id, sub.id)}
                        >
                          <Trophy size={12} aria-hidden="true" />
                          <span>{t('vcMarkBestWinnerBtn')}</span>
                        </button>
                      )}
                    </div>
                    <p><strong>Dx:</strong> {sub.differentialDiagnosis}</p>
                    <p><strong>Tx/Rx Plan:</strong> {sub.treatmentPlan}</p>
                  </li>
                ))}
              </ul>

              {ch.status === 'open' && !isRegVet && (
                <form className="pmx-vc-challenge-form" onSubmit={(e) => handleChallengeSubmit(e, ch.id)}>
                  <input
                    type="text"
                    required
                    placeholder={t('vcChallengeDxPlaceholder')}
                    value={diffDrafts[ch.id] || ''}
                    onChange={(e) => setDiffDrafts((p) => ({ ...p, [ch.id]: e.target.value }))}
                  />
                  <input
                    type="text"
                    required
                    placeholder={t('vcChallengeTxPlaceholder')}
                    value={txDrafts[ch.id] || ''}
                    onChange={(e) => setTxDrafts((p) => ({ ...p, [ch.id]: e.target.value }))}
                  />
                  <button type="submit" className="pmx-primary-submit-btn">
                    <Send size={14} aria-hidden="true" />
                    <span>{t('vcChallengeSubmitEntryBtn')}</span>
                  </button>
                </form>
              )}
            </div>
          </article>
        ))}
      </section>

      {roundModalOpen && createPortal(
        <div
          className="pmx-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRoundModalOpen(false)
          }}
        >
          <section className="pmx-vc-composer-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700" role="dialog" aria-modal="true">
            <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
              <h2>{t('vcScheduleGrandRoundBtn')}</h2>
              <button type="button" className="pmx-modal-close" aria-label={t('close')} onClick={() => setRoundModalOpen(false)}>
                <X size={18} />
              </button>
            </header>
            <form className="pmx-vc-composer-form" onSubmit={handleScheduleRound}>
              <label className="pmx-field-stack">
                <span>{t('vetCirclePostTitleLabel')}</span>
                <input type="text" required value={grTitle} onChange={(e) => setGrTitle(e.target.value)} />
              </label>
              <label className="pmx-field-stack">
                <span>{t('vetCirclePostContentLabel')}</span>
                <textarea rows={3} required value={grTopic} onChange={(e) => setGrTopic(e.target.value)} />
              </label>
              <label className="pmx-field-stack">
                <span>{t('preferredDate')}</span>
                <input type="datetime-local" required value={grDate} onChange={(e) => setGrDate(e.target.value)} />
              </label>
              <label className="pmx-field-stack">
                <span>{t('vcMeetingUrlLabel')}</span>
                <input type="url" value={grUrl} onChange={(e) => setGrUrl(e.target.value)} placeholder="https://..." />
              </label>
              {modalError && <p className="pmx-hb-form-error" role="alert">{modalError}</p>}
              <div className="pmx-hb-modal-footer">
                <button type="button" className="pmx-secondary-btn" onClick={() => setRoundModalOpen(false)}>
                  {t('cancel')}
                </button>
                <button type="submit" className="pmx-primary-submit-btn">
                  {t('vcScheduleGrandRoundBtn')}
                </button>
              </div>
            </form>
          </section>
        </div>,
        document.body
      )}
    </div>
  )
}
