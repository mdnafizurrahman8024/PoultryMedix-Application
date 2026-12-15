import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Award,
  CheckCircle2,
  Clock,
  Coins,
  GraduationCap,
  HeartHandshake,
  Lock,
  Printer,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import { findDoctorProfile, getDoctorsDirectory, resolveSelfDoctor } from '../lib/doctorsStore.js'
import { getPointsWalletState, POULTRYMEDIX_POINTS_UPDATED_EVENT } from '../lib/pointsStore.js'
import { toDbUserRole } from '../lib/roleAccessControl.js'
import {
  POULTRY_WORKSHOPS,
  VET_CIRCLE_MODULES_CHANNEL,
  VET_CIRCLE_MODULES_UPDATED_EVENT,
  applyForDoctorSponsorship,
  buildWorkshopCertificateHtml,
  createDoctorSponsorshipOffer,
  enrollInWorkshopFreeOrPoints,
  getActiveSponsorshipOffers,
  getSponsorshipApplicationsForDoctor,
  getStudentPendingSponsorshipApplication,
  loadVetCircleModulesState,
  reviewSponsorshipApplication,
  getCoursePayments,
  isPaidCourseWorkshop,
  recordPaidWorkshopEnrollment,
  saveCoursePayment,
} from '../lib/vetCircleModulesStore.js'
import { getMfsPayment, recheckMfsPayment } from '../lib/mfsPaymentsApp.js'
import { toLocaleDigits } from '../lib/doctorsStore.js'
import MfsCheckoutModal from './MfsCheckoutModal.jsx'

/** Paid courses listed in the database (access_mode 'paid'); readable by signed-in academic roles. */
async function loadServerPaidWorkshops() {
  try {
    const { data: sessionRes } = await supabase.auth.getSession()
    if (!sessionRes?.session) return { workshops: [], enrolledIds: [] }
    const [{ data: rows }, { data: enrolments }] = await Promise.all([
      supabase.from('poultry_workshops').select('id, title, description, category, access_mode, fee_bdt, duration_label').eq('access_mode', 'paid'),
      supabase.from('workshop_enrollments').select('workshop_id').eq('enrollment_type', 'paid'),
    ])
    const workshops = (rows || []).filter(isPaidCourseWorkshop).map((row) => ({
      id: row.id,
      accessMode: 'paid',
      feeBdt: Number(row.fee_bdt) || 0,
      pointsCost: 0,
      categoryEn: row.category || '',
      categoryBn: row.category || '',
      titleEn: row.title,
      titleBn: row.title,
      descEn: row.description || '',
      descBn: row.description || '',
      durationEn: row.duration_label || '',
      durationBn: row.duration_label || '',
      hostName: '',
      hostRegNo: '',
    }))
    return { workshops, enrolledIds: (enrolments || []).map((e) => String(e.workshop_id)) }
  } catch {
    return { workshops: [], enrolledIds: [] }
  }
}

export default function VetCircleWorkshops({ flashToast }) {
  const { t, language } = useLanguage()
  const { role, profile, isDevGuest } = useUser()
  const isBn = language === 'bn'
  const dbRole = toDbUserRole(role)
  const isRegVet = dbRole === 'reg_vet'
  const isStudentOrIntern = dbRole === 'vet_student' || dbRole === 'intern_vet'
  const userId = profile?.id || `local-${dbRole}`

  const [rev, setRev] = useState(0)
  const [sponsorModalWorkshop, setSponsorModalWorkshop] = useState(null)
  const [motivationNote, setMotivationNote] = useState('')
  const [offerModalOpen, setOfferModalOpen] = useState(false)
  const [offerSlots, setOfferSlots] = useState('2')
  const [offerPerSlot, setOfferPerSlot] = useState('100')
  const [offerWorkshopId, setOfferWorkshopId] = useState('')
  const [offerNote, setOfferNote] = useState('')
  const [modalError, setModalError] = useState('')
  const [busyKey, setBusyKey] = useState('')
  const [serverPaidWorkshops, setServerPaidWorkshops] = useState([])
  const [payWorkshop, setPayWorkshop] = useState(null)
  const [recheckingCourseId, setRecheckingCourseId] = useState('')

  useEffect(() => {
    const sync = () => setRev((r) => r + 1)
    window.addEventListener(VET_CIRCLE_MODULES_UPDATED_EVENT, sync)
    window.addEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, sync)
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
      window.removeEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, sync)
      if (bc) bc.close()
    }
  }, [])

  const modulesState = useMemo(() => {
    void rev
    return loadVetCircleModulesState()
  }, [rev])

  const coursePayments = useMemo(() => {
    void rev
    return getCoursePayments()
  }, [rev])

  const workshopsList = useMemo(() => {
    const seen = new Set(POULTRY_WORKSHOPS.map((w) => w.id))
    return [...POULTRY_WORKSHOPS, ...serverPaidWorkshops.filter((w) => !seen.has(w.id))]
  }, [serverPaidWorkshops])

  // Paid courses from the database, the enrolments the server already made, and any course payment
  // still waiting for its SMS.
  useEffect(() => {
    let cancelled = false
    loadServerPaidWorkshops().then(({ workshops, enrolledIds }) => {
      if (cancelled) return
      setServerPaidWorkshops(workshops)
      enrolledIds.forEach((workshopId) => recordPaidWorkshopEnrollment({
        workshopId,
        userId,
        userName: profile?.full_name || '',
      }))
    })
    const pending = Object.entries(getCoursePayments()).filter(([, entry]) => entry?.status === 'pending' && entry.paymentId && entry.userId === userId)
    Promise.all(pending.map(async ([workshopId, entry]) => {
      const outcome = await getMfsPayment(entry.paymentId)
      if (cancelled) return
      if (outcome.state === 'verified') markCourseVerified(workshopId, outcome.payment || entry)
      else if (outcome.state === 'failed') saveCoursePayment(workshopId, { status: 'failed' })
    }))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  function markCourseVerified(workshopId, payment) {
    saveCoursePayment(workshopId, { status: 'verified', paymentId: payment?.id || '', transactionId: payment?.transactionId || '', userId })
    recordPaidWorkshopEnrollment({
      workshopId,
      userId,
      userName: profile?.full_name || '',
      paymentId: payment?.id || '',
      transactionId: payment?.transactionId || '',
    })
    setRev((r) => r + 1)
  }

  function handleCoursePending(payment) {
    if (!payWorkshop) return
    saveCoursePayment(payWorkshop.id, { status: 'pending', paymentId: payment?.id || '', transactionId: payment?.transactionId || '', userId })
    setRev((r) => r + 1)
  }

  function handleCourseVerified(payment) {
    if (!payWorkshop) return
    const ws = payWorkshop
    markCourseVerified(ws.id, payment)
    setPayWorkshop(null)
    flashToast?.(t('vcWorkshopEnrolledToast', { title: isBn ? ws.titleBn : ws.titleEn }))
  }

  async function handleRecheckCourse(ws, entry) {
    if (!entry?.paymentId || recheckingCourseId) return
    setRecheckingCourseId(ws.id)
    try {
      const outcome = await recheckMfsPayment(entry.paymentId)
      if (outcome.state === 'verified') {
        markCourseVerified(ws.id, outcome.payment || { id: entry.paymentId, transactionId: entry.transactionId })
        flashToast?.(t('vcWorkshopEnrolledToast', { title: isBn ? ws.titleBn : ws.titleEn }))
      } else if (outcome.state === 'failed') {
        saveCoursePayment(ws.id, { status: 'failed' })
        setRev((r) => r + 1)
        flashToast?.(t('mfsCoursePaymentFailed'))
      } else {
        flashToast?.(t('mfsStillPending', { ref: entry.transactionId || '' }))
      }
    } finally {
      setRecheckingCourseId('')
    }
  }

  const wallet = useMemo(() => {
    void rev
    return getPointsWalletState({ userId: profile?.id || '', role: dbRole })
  }, [dbRole, profile?.id, rev])

  const matchedDoctor = useMemo(() => {
    if (!isRegVet) return null
    return findDoctorProfile(
      { name: profile?.full_name, regNo: profile?.bvc_reg_no },
      getDoctorsDirectory()
    ) || resolveSelfDoctor(profile, { isDevGuest })
  }, [isRegVet, profile, isDevGuest])

  const pendingStudentApp = useMemo(() => {
    void rev
    return isStudentOrIntern ? getStudentPendingSponsorshipApplication(userId) : null
  }, [isStudentOrIntern, rev, userId])

  const incomingDoctorApps = useMemo(() => {
    void rev
    if (!isRegVet || !matchedDoctor) return []
    return getSponsorshipApplicationsForDoctor({
      doctorId: matchedDoctor.id,
      doctorRegNo: matchedDoctor.regNo,
    })
  }, [isRegVet, matchedDoctor, rev])

  async function handleEnrollFreeOrPoints(workshop, usePoints) {
    if (busyKey) return
    setBusyKey(workshop.id)
    try {
      const res = await enrollInWorkshopFreeOrPoints({
        supabaseClient: supabase,
        role: dbRole,
        userId,
        userName: profile?.full_name || t('vetCircleStudentBadge'),
        workshopId: workshop.id,
        usePoints,
        language,
      })
      if (res.ok) {
        setRev((r) => r + 1)
        flashToast?.(t('vcWorkshopEnrolledToast', { title: isBn ? workshop.titleBn : workshop.titleEn }))
      }
    } catch (err) {
      flashToast?.(err?.message || t('pleaseWait'))
    } finally {
      setBusyKey('')
    }
  }

  async function handleApplySponsorship(offer) {
    if (!sponsorModalWorkshop || busyKey) return
    setModalError('')
    setBusyKey(offer.id)
    try {
      const res = await applyForDoctorSponsorship({
        supabaseClient: supabase,
        role: dbRole,
        offerId: offer.id,
        studentId: userId,
        studentName: profile?.full_name || 'DVM Student',
        studentMeta: profile?.university_name || 'Veterinary Faculty',
        workshopId: sponsorModalWorkshop.id,
        motivationNote,
        language,
      })
      if (res.ok) {
        setRev((r) => r + 1)
        setSponsorModalWorkshop(null)
        setMotivationNote('')
        flashToast?.(t('vcSponsorAppliedToast', { doctor: offer.doctorName }))
      }
    } catch (err) {
      setModalError(err?.message || t('pleaseWait'))
    } finally {
      setBusyKey('')
    }
  }

  async function handleCreateOffer(event) {
    event.preventDefault()
    if (busyKey || !matchedDoctor) return
    setModalError('')
    setBusyKey('create-offer')
    try {
      const res = await createDoctorSponsorshipOffer({
        supabaseClient: supabase,
        role: dbRole,
        userId: profile?.id || '',
        doctorId: matchedDoctor.id,
        doctorName: profile?.full_name || matchedDoctor.name,
        doctorRegNo: profile?.bvc_reg_no || matchedDoctor.regNo,
        doctorClinic: profile?.clinic_details || matchedDoctor.clinic,
        totalSlots: Number(offerSlots),
        pointsPerSlot: Number(offerPerSlot),
        workshopId: offerWorkshopId || null,
        doctorNote: offerNote,
        language,
      })
      if (res.ok) {
        setRev((r) => r + 1)
        setOfferModalOpen(false)
        setOfferNote('')
        flashToast?.(t('vcOfferCreatedToast', { slots: res.offer.totalSlots }))
      }
    } catch (err) {
      setModalError(err?.message || t('pleaseWait'))
    } finally {
      setBusyKey('')
    }
  }

  async function handleDoctorReview(appId, decision) {
    if (!matchedDoctor || busyKey) return
    setBusyKey(appId)
    try {
      await reviewSponsorshipApplication({
        supabaseClient: supabase,
        role: dbRole,
        doctorId: matchedDoctor.id,
        doctorRegNo: matchedDoctor.regNo,
        applicationId: appId,
        decision,
      })
      setRev((r) => r + 1)
      flashToast?.(decision === 'approved' ? t('vcSponsorAcceptedToast') : t('vcSponsorDeclinedToast'))
    } catch (err) {
      flashToast?.(err?.message || t('pleaseWait'))
    } finally {
      setBusyKey('')
    }
  }

  function openWorkshopCertificate(workshop, enrollment) {
    const html = buildWorkshopCertificateHtml({
      holderName: enrollment.userName || profile?.full_name || 'DVM Student',
      roleLabel: dbRole === 'intern_vet' ? 'Intern Doctor' : 'Veterinary Student',
      workshopTitle: isBn ? workshop.titleBn : workshop.titleEn,
      sponsoredByName: enrollment.sponsoredByName || '',
      certificateCode: enrollment.certificateCode,
      issuedAt: enrollment.completedAt || enrollment.enrolledAt,
    })
    const popup = window.open('', '_blank')
    if (!popup) return
    popup.opener = null
    popup.document.open()
    popup.document.write(html)
    popup.document.close()
  }

  return (
    <div className="pmx-vc-module-stack">
      <div className="pmx-vc-module-banner dark:bg-gray-800 dark:border-gray-700">
        <div>
          <span className="veterinary-kicker">{t('vcWorkshopsKicker')}</span>
          <h2>{t('vcWorkshopsTitle')}</h2>
          <p>{t('vcWorkshopsSubtitle')}</p>
        </div>

        <div className="pmx-vc-banner-actions">
          <span className="pmx-vc-wallet-chip">
            <Coins size={14} aria-hidden="true" />
            <span>{wallet.total} {t('points')}</span>
          </span>
          {isRegVet && (
            <button
              type="button"
              className="pmx-primary-submit-btn"
              onClick={() => {
                setModalError('')
                setOfferModalOpen(true)
              }}
            >
              <HeartHandshake size={15} aria-hidden="true" />
              <span>{t('vcOfferSponsorBtn')}</span>
            </button>
          )}
        </div>
      </div>

      {isStudentOrIntern && pendingStudentApp && (
        <div className="pmx-vc-lock-banner" role="status">
          <Lock size={15} aria-hidden="true" />
          <span>
            {t('vcActiveSponsorLockMsg', { doctor: pendingStudentApp.doctorName })}
          </span>
        </div>
      )}

      {isRegVet && incomingDoctorApps.length > 0 && (
        <section className="pmx-vc-review-panel dark:bg-gray-800 dark:border-gray-700" aria-label={t('vcIncomingSponsorRequestsTitle')}>
          <h3>{t('vcIncomingSponsorRequestsTitle')}</h3>
          <div className="pmx-vc-review-list">
            {incomingDoctorApps.map((app) => (
              <div key={app.id} className="pmx-vc-review-item dark:bg-gray-900 dark:border-gray-700">
                <div>
                  <strong>{app.studentName}</strong>
                  <small>
                    {app.studentMeta} · {isBn ? app.workshopTitleBn : app.workshopTitleEn}
                  </small>
                  {app.motivationNote && <p>{app.motivationNote}</p>}
                </div>
                {app.status === 'pending' ? (
                  <div className="pmx-vc-review-btns">
                    <button
                      type="button"
                      className="pmx-primary-submit-btn"
                      disabled={busyKey === app.id}
                      onClick={() => handleDoctorReview(app.id, 'approved')}
                    >
                      {t('vcAcceptSponsorBtn')}
                    </button>
                    <button
                      type="button"
                      className="pmx-secondary-btn"
                      disabled={busyKey === app.id}
                      onClick={() => handleDoctorReview(app.id, 'rejected')}
                    >
                      {t('vcDeclineSponsorBtn')}
                    </button>
                  </div>
                ) : (
                  <span className={`pmx-vc-status-pill is-${app.status}`}>
                    {app.status === 'approved' ? t('vcStatusApproved') : t('vcStatusDeclined')}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="pmx-vc-workshops-grid">
        {workshopsList.map((ws) => {
          const enrollment = modulesState.enrollments.find(
            (e) => e.workshopId === ws.id && e.userId === userId
          )
          const activeOffers = getActiveSponsorshipOffers({ workshopId: ws.id })
          const isPaidCourse = isPaidCourseWorkshop(ws)
          const coursePayment = coursePayments[ws.id]?.userId === userId ? coursePayments[ws.id] : null
          const isCoursePending = isPaidCourse && coursePayment?.status === 'pending'
          return (
            <article key={ws.id} className="pmx-vc-workshop-card dark:bg-gray-800 dark:border-gray-700">
              <div className="pmx-vc-workshop-top">
                <span className="pmx-vc-topic-chip">{isBn ? ws.categoryBn : ws.categoryEn}</span>
                <span className={`pmx-vc-access-pill is-${ws.accessMode}`}>
                  {ws.accessMode === 'free'
                    ? t('vcWorkshopFreeBadge')
                    : isPaidCourse
                      ? `৳ ${toLocaleDigits(ws.feeBdt, language)}`
                      : `${ws.pointsCost} pts · ৳ ${ws.feeBdt}`}
                </span>
              </div>

              <h3>{isBn ? ws.titleBn : ws.titleEn}</h3>
              <p>{isBn ? ws.descBn : ws.descEn}</p>

              <div className="pmx-vc-workshop-meta">
                {ws.hostName && <span><UserCheck size={13} aria-hidden="true" /> {ws.hostName}{ws.hostRegNo ? ` (${ws.hostRegNo})` : ''}</span>}
                {(isBn ? ws.durationBn : ws.durationEn) && (
                  <span><GraduationCap size={13} aria-hidden="true" /> {isBn ? ws.durationBn : ws.durationEn}</span>
                )}
              </div>

              {enrollment ? (
                <div className="pmx-vc-enrolled-box">
                  <div className="pmx-vc-enrolled-status">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>
                      {enrollment.sponsoredByName
                        ? `${t('vcEnrolledSponsoredPrefix')} ${enrollment.sponsoredByName}`
                        : t('vcEnrolledVerifiedLabel')}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="pmx-primary-submit-btn"
                    onClick={() => openWorkshopCertificate(ws, enrollment)}
                  >
                    <Printer size={14} aria-hidden="true" />
                    <span>{t('walletPrintCertBtn')}</span>
                  </button>
                </div>
              ) : (
                <div className="pmx-vc-workshop-actions">
                  {isPaidCourse ? (
                    isCoursePending ? (
                      <>
                        <span className="pmx-mfs-status-pill is-pending">
                          <Clock size={12} aria-hidden="true" /> {t('mfsStatusPending')}
                        </span>
                        <button
                          type="button"
                          className="pmx-secondary-btn"
                          disabled={recheckingCourseId === ws.id}
                          onClick={() => handleRecheckCourse(ws, coursePayment)}
                        >
                          <RefreshCw size={14} aria-hidden="true" />
                          <span>{recheckingCourseId === ws.id ? t('mfsVerifying') : t('mfsRecheckBtn')}</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="pmx-primary-submit-btn"
                        onClick={() => setPayWorkshop(ws)}
                      >
                        <ShieldCheck size={14} aria-hidden="true" />
                        <span>{t('mfsPayEnrolBtn', { amount: toLocaleDigits(ws.feeBdt, language) })}</span>
                      </button>
                    )
                  ) : ws.accessMode === 'free' ? (
                    <button
                      type="button"
                      className="pmx-primary-submit-btn"
                      disabled={busyKey === ws.id}
                      onClick={() => handleEnrollFreeOrPoints(ws, false)}
                    >
                      <span>{t('vcEnrollFreeBtn')}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="pmx-primary-submit-btn"
                        disabled={wallet.total < ws.pointsCost || busyKey === ws.id}
                        onClick={() => handleEnrollFreeOrPoints(ws, true)}
                      >
                        <Coins size={14} aria-hidden="true" />
                        <span>{t('vcRedeemPointsEnrollBtn', { pts: ws.pointsCost })}</span>
                      </button>
                      {isStudentOrIntern && (
                        <button
                          type="button"
                          className="pmx-secondary-btn"
                          onClick={() => {
                            setModalError('')
                            setSponsorModalWorkshop(ws)
                          }}
                        >
                          <HeartHandshake size={14} aria-hidden="true" />
                          <span>{t('vcGetSponsoredBtn')} ({activeOffers.length})</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </div>

      {payWorkshop && (
        <MfsCheckoutModal
          title={t('mfsCourseCheckoutTitle')}
          purpose="course"
          bookingId={payWorkshop.id}
          amountBdt={payWorkshop.feeBdt}
          summaryRows={[
            { label: t('mfsCourseLabel'), value: isBn ? payWorkshop.titleBn : payWorkshop.titleEn },
            { label: t('mfsCourseDurationLabel'), value: isBn ? payWorkshop.durationBn : payWorkshop.durationEn },
          ]}
          onClose={() => {
            setPayWorkshop(null)
            setRev((r) => r + 1)
          }}
          onPending={handleCoursePending}
          onVerified={handleCourseVerified}
        />
      )}

      {sponsorModalWorkshop && createPortal(
        <div
          className="pmx-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSponsorModalWorkshop(null)
          }}
        >
          <section className="pmx-vc-composer-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700" role="dialog" aria-modal="true">
            <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
              <div>
                <span className="veterinary-kicker">{t('vcGetSponsoredBtn')}</span>
                <h2>{isBn ? sponsorModalWorkshop.titleBn : sponsorModalWorkshop.titleEn}</h2>
              </div>
              <button type="button" className="pmx-modal-close" aria-label={t('close')} onClick={() => setSponsorModalWorkshop(null)}>
                <X size={18} />
              </button>
            </header>

            <div className="pmx-vc-composer-form">
              {pendingStudentApp && (
                <div className="pmx-vc-lock-banner" role="alert">
                  <Lock size={15} aria-hidden="true" />
                  <span>{t('vcActiveSponsorLockMsg', { doctor: pendingStudentApp.doctorName })}</span>
                </div>
              )}

              <label className="pmx-field-stack">
                <span>{t('vcMotivationLabel')}</span>
                <textarea
                  rows={2}
                  value={motivationNote}
                  onChange={(e) => setMotivationNote(e.target.value)}
                  placeholder={t('vcMotivationPlaceholder')}
                />
              </label>

              <div className="pmx-vc-sponsor-offers-list">
                {getActiveSponsorshipOffers({ workshopId: sponsorModalWorkshop.id }).length === 0 && (
                  <p className="pm-empty-state">{t('emptySponsorshipOffers')}</p>
                )}
                {getActiveSponsorshipOffers({ workshopId: sponsorModalWorkshop.id }).map((offer) => (
                  <div key={offer.id} className="pmx-vc-sponsor-offer-card dark:bg-gray-800 dark:border-gray-700">
                    <div>
                      <strong>
                        <ShieldCheck size={14} style={{ display: 'inline', marginRight: 5 }} aria-hidden="true" />
                        {offer.doctorName} ({offer.doctorRegNo})
                      </strong>
                      <small>{offer.doctorClinic} · {offer.remainingSlots}/{offer.totalSlots} {t('vcSlotsOpenLabel')}</small>
                      {offer.doctorNote && <p>{offer.doctorNote}</p>}
                    </div>
                    <button
                      type="button"
                      className="pmx-primary-submit-btn"
                      disabled={Boolean(pendingStudentApp) || Boolean(busyKey)}
                      onClick={() => handleApplySponsorship(offer)}
                    >
                      <Award size={14} aria-hidden="true" />
                      <span>
                        {pendingStudentApp
                          ? (pendingStudentApp.offerId === offer.id ? t('vcPendingLabel') : t('vcLockedLabel'))
                          : t('vcApplySponsorBtn')}
                      </span>
                    </button>
                  </div>
                ))}
              </div>

              {modalError && <p className="pmx-hb-form-error" role="alert">{modalError}</p>}
            </div>
          </section>
        </div>,
        document.body
      )}

      {offerModalOpen && createPortal(
        <div
          className="pmx-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOfferModalOpen(false)
          }}
        >
          <section className="pmx-vc-composer-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700" role="dialog" aria-modal="true">
            <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
              <div>
                <span className="veterinary-kicker">{t('vcOfferSponsorBtn')}</span>
                <h2>{t('vcOfferSponsorModalTitle')}</h2>
              </div>
              <button type="button" className="pmx-modal-close" aria-label={t('close')} onClick={() => setOfferModalOpen(false)}>
                <X size={18} />
              </button>
            </header>

            <form className="pmx-vc-composer-form" onSubmit={handleCreateOffer}>
              <label className="pmx-field-stack">
                <span>{t('vcOfferSlotsCountLabel')}</span>
                <input type="number" min={1} max={20} value={offerSlots} onChange={(e) => setOfferSlots(e.target.value)} required />
              </label>
              <label className="pmx-field-stack">
                <span>{t('vcOfferPointsPerSlotLabel')}</span>
                <input type="number" min={50} step={50} value={offerPerSlot} onChange={(e) => setOfferPerSlot(e.target.value)} required />
              </label>
              <label className="pmx-field-stack">
                <span>{t('vcOfferTargetWorkshopLabel')}</span>
                <select value={offerWorkshopId} onChange={(e) => setOfferWorkshopId(e.target.value)}>
                  <option value="">{t('vcAnyPaidWorkshopOption')}</option>
                  {POULTRY_WORKSHOPS.filter((w) => w.accessMode !== 'free').map((w) => (
                    <option key={w.id} value={w.id}>{isBn ? w.titleBn : w.titleEn}</option>
                  ))}
                </select>
              </label>
              <label className="pmx-field-stack">
                <span>{t('vcOfferNoteLabel')}</span>
                <textarea rows={2} value={offerNote} onChange={(e) => setOfferNote(e.target.value)} placeholder={t('vcOfferNotePlaceholder')} />
              </label>
              <p className="pmx-vc-escrow-summary">
                {t('vcEscrowTotalNote', {
                  total: (Number(offerSlots) || 1) * (Number(offerPerSlot) || 100),
                  balance: wallet.total,
                })}
              </p>
              {modalError && <p className="pmx-hb-form-error" role="alert">{modalError}</p>}
              <div className="pmx-hb-modal-footer">
                <button type="button" className="pmx-secondary-btn" onClick={() => setOfferModalOpen(false)}>
                  {t('cancel')}
                </button>
                <button type="submit" className="pmx-primary-submit-btn" disabled={Boolean(busyKey)}>
                  {t('vcPublishOfferBtn')}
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
