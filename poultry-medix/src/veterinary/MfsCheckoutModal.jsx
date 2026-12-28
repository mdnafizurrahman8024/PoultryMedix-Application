import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ShieldCheck, X } from 'lucide-react'
import { useLanguage } from '../context/useLanguage.js'
import MfsCheckout from './MfsCheckout.jsx'
import './Telemedicine.css'

/**
 * Modal shell for the personal MFS / bank checkout (telemedicine fee or paid course).
 * summaryRows: [{ label, value }] shown above the payment panel.
 */
export default function MfsCheckoutModal({
  title,
  summaryRows = [],
  purpose = 'telemedicine',
  bookingId,
  doctorId,
  amountBdt,
  birds,
  preferredMethod,
  onClose,
  onPending,
  onVerified,
}) {
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !busyRef.current) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  return createPortal(
    <div
      className="pmx-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <section
        className="pmx-modal-card dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pmx-mfs-checkout-title"
      >
        <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
          <div>
            <div className="pmx-security-badges">
              <span className="pmx-ssl-badge">
                <ShieldCheck size={12} aria-hidden="true" />
                {t('mfsAutoVerifyBadge')}
              </span>
            </div>
            <h2 id="pmx-mfs-checkout-title">{title || t('mfsCheckoutTitle')}</h2>
          </div>
          <button
            type="button"
            className="pmx-modal-close dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
            onClick={() => !busy && onClose()}
            disabled={busy}
            aria-label={t('close')}
          >
            <X size={18} />
          </button>
        </header>

        <div className="pmx-modal-body">
          {summaryRows.length > 0 && (
            <div className="pmx-booking-summary dark:bg-gray-800 dark:border-gray-700">
              {summaryRows.filter((row) => row && row.value).map((row) => (
                <div className="pmx-summary-row" key={row.label}>
                  <span>{row.label}</span>
                  <strong>{row.value}</strong>
                </div>
              ))}
            </div>
          )}

          <MfsCheckout
            purpose={purpose}
            bookingId={bookingId}
            doctorId={doctorId}
            amountBdt={amountBdt}
            birds={birds}
            preferredMethod={preferredMethod}
            onBusyChange={setBusy}
            onPending={onPending}
            onVerified={onVerified}
            onClose={onClose}
          />
        </div>
      </section>
    </div>,
    document.body
  )
}
