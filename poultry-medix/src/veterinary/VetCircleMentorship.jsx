import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BookOpen,
  Calendar,
  MapPin,
  PlusCircle,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import { DistrictSelect, UpazilaSelect } from '../components/BdPlaceSelects.jsx'
import { resolveDistrictRecord, resolveUpazilaRecord } from '../data/bangladeshLocations.js'
import { findDoctorProfile, getDoctorsDirectory, resolveSelfDoctor } from '../lib/doctorsStore.js'
import { toDbUserRole } from '../lib/roleAccessControl.js'
import {
  INTERNSHIP_RESEARCH_MENTOR_CARDS,
  VET_CIRCLE_MODULES_CHANNEL,
  VET_CIRCLE_MODULES_UPDATED_EVENT,
  createFieldShadowingVisit,
  loadVetCircleModulesState,
  requestFieldShadowingSlot,
  reviewFieldShadowingRequest,
} from '../lib/vetCircleModulesStore.js'

export default function VetCircleMentorship({ flashToast }) {
  const { t, language } = useLanguage()
  const { role, profile, isDevGuest } = useUser()
  const isBn = language === 'bn'
  const dbRole = toDbUserRole(role)
  const isRegVet = dbRole === 'reg_vet'
  const isStudentOrIntern = dbRole === 'vet_student' || dbRole === 'intern_vet'
  const userId = profile?.id || `local-${dbRole}`

  const [rev, setRev] = useState(0)
  const [districtFilter, setDistrictFilter] = useState('')
  const [visitModalOpen, setVisitModalOpen] = useState(false)
  // The vet's own place until another is picked; never a guess.
  const ownDistrict = resolveDistrictRecord(profile?.district)?.id || ''
  const [place, setPlace] = useState(null)
  const district = place?.district ?? ownDistrict
  const upazila = place?.upazila ?? (resolveUpazilaRecord(ownDistrict, profile?.upazila)?.nameEn || '')
  const [farmType, setFarmType] = useState('Commercial Layer Farm')
  const [visitDate, setVisitDate] = useState('2026-12-03')
  const [slots, setSlots] = useState('2')
  const [notes, setNotes] = useState('')
  const [modalError, setModalError] = useState('')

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

  const filteredVisits = useMemo(() => {
    const q = districtFilter.trim().toLowerCase()
    if (!q) return state.shadowingVisits
    return state.shadowingVisits.filter((v) =>
      `${v.district} ${v.upazila} ${v.farmType} ${v.doctorName}`.toLowerCase().includes(q)
    )
  }, [districtFilter, state.shadowingVisits])

  function handlePostVisit(event) {
    event.preventDefault()
    setModalError('')
    if (!district || !upazila) {
      setModalError(t('placeRequired'))
      return
    }
    const doc = findDoctorProfile(
      { name: profile?.full_name, regNo: profile?.bvc_reg_no },
      getDoctorsDirectory()
    ) || resolveSelfDoctor(profile, { isDevGuest }) || { id: '', name: '', regNo: '' }
    try {
      const res = createFieldShadowingVisit({
        role: dbRole,
        doctorId: doc.id,
        doctorName: profile?.full_name || doc.name,
        doctorRegNo: profile?.bvc_reg_no || doc.regNo,
        district,
        upazila,
        farmType,
        visitDate,
        totalSlots: Number(slots),
        notes,
      })
      if (res.ok) {
        setRev((r) => r + 1)
        setVisitModalOpen(false)
        setPlace(null)
        setNotes('')
        flashToast?.(t('vcVisitPostedToast'))
      }
    } catch (err) {
      setModalError(err?.message || t('pleaseWait'))
    }
  }

  function handleRequestSlot(visitId) {
    try {
      const res = requestFieldShadowingSlot({
        visitId,
        role: dbRole,
        studentId: userId,
        studentName: profile?.full_name || 'DVM Observer',
        studentMeta: profile?.university_name || 'DVM Clinical Cohort',
      })
      if (res.ok) {
        setRev((r) => r + 1)
        flashToast?.(t('vcSlotRequestedToast'))
      }
    } catch (err) {
      flashToast?.(err?.message || t('pleaseWait'))
    }
  }

  function handleReviewSlot(visitId, requestId, decision) {
    try {
      reviewFieldShadowingRequest({ visitId, requestId, role: dbRole, decision })
      setRev((r) => r + 1)
      flashToast?.(decision === 'approved' ? t('vcSlotApprovedToast') : t('vcSlotRejectedToast'))
    } catch (err) {
      flashToast?.(err?.message || t('pleaseWait'))
    }
  }

  return (
    <div className="pmx-vc-module-stack">
      <div className="pmx-vc-module-banner dark:bg-gray-800 dark:border-gray-700">
        <div>
          <span className="veterinary-kicker">{t('vcMentorshipKicker')}</span>
          <h2>{t('vcMentorshipTitle')}</h2>
          <p>{t('vcMentorshipSubtitle')}</p>
        </div>
        {isRegVet && (
          <button type="button" className="pmx-primary-submit-btn" onClick={() => setVisitModalOpen(true)}>
            <PlusCircle size={15} aria-hidden="true" />
            <span>{t('vcPostFieldVisitBtn')}</span>
          </button>
        )}
      </div>

      <div className="pmx-vc-search-bar dark:bg-gray-900 dark:border-gray-700">
        <MapPin size={15} aria-hidden="true" />
        <input
          type="search"
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          placeholder={t('vcShadowSearchPlaceholder')}
          aria-label={t('vcShadowSearchPlaceholder')}
        />
      </div>

      <div className="pmx-vc-workshops-grid">
        {filteredVisits.length === 0 && <p className="pm-empty-state">{t('emptyShadowingVisits')}</p>}
        {filteredVisits.map((visit) => {
          const myReq = (visit.requests || []).find((r) => r.studentId === userId)
          return (
            <article key={visit.id} className="pmx-vc-workshop-card dark:bg-gray-800 dark:border-gray-700">
              <div className="pmx-vc-workshop-top">
                <span className="pmx-vc-topic-chip">
                  <MapPin size={12} aria-hidden="true" />
                  {visit.upazila}, {visit.district}
                </span>
                <span className={`pmx-vc-status-pill is-${visit.remainingSlots > 0 ? 'open' : 'closed'}`}>
                  {visit.remainingSlots}/{visit.totalSlots} {t('vcSlotsOpenLabel')}
                </span>
              </div>

              <h3>{visit.farmType}</h3>
              <p>{isBn ? visit.notesBn : visit.notesEn}</p>

              <div className="pmx-vc-workshop-meta">
                <span><ShieldCheck size={13} aria-hidden="true" /> {visit.doctorName} ({visit.doctorRegNo})</span>
                <span><Calendar size={13} aria-hidden="true" /> {visit.visitDate}</span>
              </div>

              {isStudentOrIntern && (
                <div className="pmx-vc-workshop-actions">
                  {myReq ? (
                    <span className={`pmx-vc-status-pill is-${myReq.status}`}>
                      {myReq.status === 'approved'
                        ? t('vcStatusApproved')
                        : myReq.status === 'rejected'
                          ? t('vcStatusDeclined')
                          : t('vcPendingLabel')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="pmx-primary-submit-btn"
                      disabled={visit.remainingSlots < 1}
                      onClick={() => handleRequestSlot(visit.id)}
                    >
                      <UserPlus size={14} aria-hidden="true" />
                      <span>{t('vcRequestShadowSlotBtn')}</span>
                    </button>
                  )}
                </div>
              )}

              {isRegVet && Array.isArray(visit.requests) && visit.requests.length > 0 && (
                <div className="pmx-vc-shadow-requests">
                  {visit.requests.map((req) => (
                    <div key={req.id} className="pmx-vc-review-item dark:bg-gray-900 dark:border-gray-700">
                      <div>
                        <strong>{req.studentName}</strong>
                        <small>{req.studentMeta}</small>
                      </div>
                      {req.status === 'pending' ? (
                        <div className="pmx-vc-review-btns">
                          <button type="button" className="pmx-primary-submit-btn" onClick={() => handleReviewSlot(visit.id, req.id, 'approved')}>
                            {t('vcAcceptSponsorBtn')}
                          </button>
                          <button type="button" className="pmx-secondary-btn" onClick={() => handleReviewSlot(visit.id, req.id, 'rejected')}>
                            {t('vcDeclineSponsorBtn')}
                          </button>
                        </div>
                      ) : (
                        <span className={`pmx-vc-status-pill is-${req.status}`}>{req.status}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </article>
          )
        })}
      </div>

      {/* Internship & Research Prep Mentorship Board */}
      <section className="pmx-vc-prep-section">
        <h3>
          <BookOpen size={16} aria-hidden="true" />
          <span>{t('vcInternshipResearchBoardTitle')}</span>
        </h3>
        <div className="pmx-vc-workshops-grid">
          {INTERNSHIP_RESEARCH_MENTOR_CARDS.map((card) => (
            <article key={card.id} className="pmx-vc-workshop-card dark:bg-gray-800 dark:border-gray-700">
              <span className="pmx-vc-topic-chip">{isBn ? card.badgeBn : card.badgeEn}</span>
              <h3>{isBn ? card.titleBn : card.titleEn}</h3>
              <p>{isBn ? card.bodyBn : card.bodyEn}</p>
              <div className="pmx-vc-workshop-meta">
                <span><ShieldCheck size={13} aria-hidden="true" /> {card.mentorName}{card.mentorRegNo ? ` (${card.mentorRegNo})` : ''}</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {visitModalOpen && createPortal(
        <div
          className="pmx-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setVisitModalOpen(false)
          }}
        >
          <section className="pmx-vc-composer-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700" role="dialog" aria-modal="true">
            <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
              <h2>{t('vcPostFieldVisitBtn')}</h2>
              <button type="button" className="pmx-modal-close" aria-label={t('close')} onClick={() => setVisitModalOpen(false)}>
                <X size={18} />
              </button>
            </header>
            <form className="pmx-vc-composer-form" onSubmit={handlePostVisit}>
              <div className="pmx-field-stack">
                <span>{t('rxDistrict')}</span>
                <DistrictSelect id="vc-visit-district" value={district} language={language} t={t} onChange={(value) => setPlace({ district: value, upazila: '' })} />
              </div>
              <div className="pmx-field-stack">
                <span>{t('upazilaLabel')}</span>
                <UpazilaSelect id="vc-visit-upazila" district={district} value={upazila} language={language} t={t} onChange={(value) => setPlace({ district, upazila: value })} />
              </div>
              <label className="pmx-field-stack">
                <span>{t('vcFarmTypeLabel')}</span>
                <input type="text" required value={farmType} onChange={(e) => setFarmType(e.target.value)} />
              </label>
              <label className="pmx-field-stack">
                <span>{t('preferredDate')}</span>
                <input type="date" required value={visitDate} onChange={(e) => setVisitDate(e.target.value)} />
              </label>
              <label className="pmx-field-stack">
                <span>{t('vcOfferSlotsCountLabel')}</span>
                <input type="number" min={1} max={10} required value={slots} onChange={(e) => setSlots(e.target.value)} />
              </label>
              <label className="pmx-field-stack">
                <span>{t('vetCirclePostContentLabel')}</span>
                <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
              {modalError && <p className="pmx-hb-form-error" role="alert">{modalError}</p>}
              <div className="pmx-hb-modal-footer">
                <button type="button" className="pmx-secondary-btn" onClick={() => setVisitModalOpen(false)}>
                  {t('cancel')}
                </button>
                <button type="submit" className="pmx-primary-submit-btn">
                  {t('vcPostFieldVisitBtn')}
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
