import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { CalendarCheck, X } from 'lucide-react'
import { formatSlotTimeDisplay, toLocaleDigits } from '../lib/doctorsStore.js'
import { dhakaDateStr, dhakaTimeHHMM } from '../lib/consultBooking.js'
import { useLanguage } from '../context/useLanguage.js'
import { VetRatingShares } from './CareFollowup.jsx'
import { VetBadge, VetFacts, VetPhoto } from './VetDirectoryCard.jsx'

/**
 * Doctor details: photo, qualification, BVC, cases, the live badge and the next free slot from the
 * directory (list_vet_directory). Slots are picked in the booking form itself (real slots only).
 */
export default function DoctorDetailsModal({
  doctor,
  rating = null,
  badgeStatus = 'unavailable',
  onBookWithDoctor,
  onClose,
}) {
  const { t, language } = useLanguage()
  const isBn = language === 'bn'
  const displayName = isBn ? (doctor.nameBn || doctor.name) : doctor.name
  const bookingClosed = doctor.isAvailable === false
  const openSlots = Number(doctor.openSlots) || 0
  const nextFree = doctor.nextFreeAt
    ? `${toLocaleDigits(dhakaDateStr(doctor.nextFreeAt), language)} · ${formatSlotTimeDisplay(dhakaTimeHHMM(doctor.nextFreeAt), language)}`
    : ''

  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKeyDown(e) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  return createPortal(
    <div
      className="pmx-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="pmx-modal-card pmx-doctor-details-modal dark:bg-gray-900 dark:text-white dark:border-gray-700"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pmx-doc-modal-title"
      >
        <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
          <div className="pmx-modal-doc-head" data-vet-modal={doctor.id}>
            <VetPhoto key={doctor.imageKey} imageKey={doctor.imageKey} name={displayName} size="lg" gender={doctor.gender} />
            <div className="pmx-modal-doc-copy">
              <h2 id="pmx-doc-modal-title">{displayName}</h2>
              <div className="pmx-vet-card-facts">
                <VetFacts doctor={doctor} rating={rating} language={language} t={t} />
              </div>
            </div>
          </div>
          <button
            type="button"
            className="pmx-modal-close dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
            onClick={onClose}
            aria-label={t('close')}
          >
            <X size={18} />
          </button>
        </header>

        <div className="pmx-modal-body">
          <div className="pmx-doc-modal-status-row">
            <VetBadge status={badgeStatus} t={t} />
            {!bookingClosed && openSlots > 0 && (
              <small className="pmx-next-available-note is-open">
                {t('bkOpenSlotsCount', { count: toLocaleDigits(openSlots, language) })}
              </small>
            )}
            {!bookingClosed && nextFree && (
              <small className="pmx-next-available-note">{t('bkNextFreeLabel', { when: nextFree })}</small>
            )}
          </div>
          {bookingClosed && <p className="pmx-empty-slots-note" role="status">{t('vetNotTakingBookingsNote')}</p>}
          {!bookingClosed && openSlots === 0 && <p className="pmx-empty-slots-note" role="status">{t('bkSlotsEmpty')}</p>}
          <VetRatingShares rating={rating} t={t} language={language} />
          <p className="pmx-bk-hint">{t('bkModalPickInForm')}</p>

          <div className="pmx-checkout-actions">
            <button
              type="button"
              className="pmx-secondary-btn dark:bg-gray-800 dark:border-gray-700 dark:text-gray-200"
              onClick={onClose}
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              className="pmx-primary-submit-btn"
              data-action="book-with-doctor"
              onClick={() => onBookWithDoctor && onBookWithDoctor(doctor.id)}
            >
              <CalendarCheck size={15} aria-hidden="true" />
              <span>{t('bkBookWithDoctor')}</span>
            </button>
          </div>
        </div>
      </section>
    </div>,
    document.body
  )
}
