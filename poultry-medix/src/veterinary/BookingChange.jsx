import { useEffect, useMemo, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { SlotPicker } from './ConsultBookingForm.jsx'
import { slotLabel } from './callRoomHelpers.js'
import { BOOKING_DAYS_AHEAD, dhakaDateStr, dhakaDayList, normalizeSlotRows, pickInitialSlotDay } from '../lib/consultBooking.js'
import { canCancelWithRefund, canMoveBooking, messageErrorKey } from '../lib/consultMessages.js'
import { toLocaleDigits } from '../lib/doctorsStore.js'

/** What happened to the money of a cancelled booking. */
export function RefundLine({ refund, t, language }) {
  if (!refund) return null
  const day = refund.dueOn ? toLocaleDigits(refund.dueOn, language) : ''
  const amount = toLocaleDigits(refund.amount, language)
  return (
    <p className={`pmx-call-note${refund.state === 'sent' ? ' is-ok' : ''}`} data-refund={refund.state}>
      {refund.state === 'sent' ? t('rfSent', { amount, trx: refund.trx }) : refund.state === 'due' ? t(refund.to ? 'rfDue' : 'rfDueBack', { amount, day, to: refund.to }) : t('rfChecking', { amount })}
    </p>
  )
}

/**
 * "Another time" and "Cancel" of my own booking. Moving is free and keeps the payment; cancelling asks
 * where the money should go and says when it comes back.
 */
export default function BookingChange({ booking, vetId, slotsApi, t, language, nowMs, onDone }) {
  const [mode, setMode] = useState('')
  const [slots, setSlots] = useState({ rows: [], code: '', loaded: false })
  const [day, setDay] = useState('')
  const [slotId, setSlotId] = useState('')
  const [reason, setReason] = useState('')
  const [refundTo, setRefundTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [nonce, setNonce] = useState(0)
  const today = dhakaDateStr(nowMs)
  const days = useMemo(() => dhakaDayList(BOOKING_DAYS_AHEAD, Date.parse(`${today}T06:00:00Z`)), [today])
  const paid = booking.status === 'confirmed'
  const movable = canMoveBooking(booking, nowMs)
  const cancellable = canCancelWithRefund(booking, nowMs)

  useEffect(() => {
    if (mode !== 'move') return undefined
    let live = true
    slotsApi.listVetSlots(vetId, { from: today, days: BOOKING_DAYS_AHEAD }).then((res) => {
      if (!live) return
      const rows = normalizeSlotRows(res.rows)
      setSlots({ rows, code: res.ok ? '' : res.code, loaded: true })
      setDay((d) => pickInitialSlotDay(rows, days, d))
    })
    return () => { live = false }
  }, [mode, slotsApi, vetId, today, days, nonce])

  if (!movable && !cancellable) return null
  const chosen = slots.rows.find((s) => s.slotId === slotId && s.chipState === 'free')
  const open = (next) => { setMode((m) => (m === next ? '' : next)); setError('') }

  async function run(action, done) {
    setBusy(true)
    setError('')
    const res = await action()
    setBusy(false)
    if (!res.ok) {
      setError(res.code)
      setSlotId('')
      setNonce((n) => n + 1)
      return
    }
    setMode('')
    onDone?.(done(res))
  }

  return (
    <div className="pmx-bk-change" data-booking-change={booking.bookingRef}>
      <div className="pmx-call-actions">
        {movable && <button type="button" className="pmx-call-btn is-ghost" data-action="move-booking" aria-expanded={mode === 'move'} onClick={() => open('move')}><CalendarClock size={15} aria-hidden="true" />{t('mvBtn')}</button>}
        {cancellable && <button type="button" className="pmx-cancel-booking-btn pmx-bk-touch" data-action="cancel-booking" aria-expanded={mode === 'cancel'} onClick={() => open('cancel')}>{t('cancelBookingReleaseBtn')}</button>}
      </div>
      {mode === 'move' && (
        <div className="pmx-bk-change-box">
          <p className="pmx-call-note">{t('mvHint')}</p>
          <SlotPicker slots={slots.rows} days={days} selectedDay={day} selectedSlotId={slotId} loading={!slots.loaded} loadError={Boolean(slots.code)} language={language} t={t} onSelectDay={setDay} onSelectSlot={(s) => setSlotId(s.slotId)} />
          <button type="button" className="pmx-call-btn is-primary" data-action="move-confirm" disabled={!chosen || busy} onClick={() => run(() => slotsApi.moveMyBooking(booking.bookingRef, chosen.slotId), () => t('mvDone', { slot: slotLabel(chosen.startsAt, language) }))}>
            {chosen ? t('mvConfirm', { slot: slotLabel(chosen.startsAt, language) }) : t('mvPick')}
          </button>
        </div>
      )}
      {mode === 'cancel' && (
        <form className="pmx-bk-change-box" onSubmit={(e) => { e.preventDefault(); run(() => slotsApi.cancelWithRefund(booking.bookingRef, reason, refundTo), (res) => t(res.refund === 'due' ? 'cxDoneDue' : res.refund === 'checking' ? 'cxDoneChecking' : 'cxDone', { day: toLocaleDigits(res.dueOn, language) })) }}>
          <p className="pmx-call-note">{t(paid ? 'cxHintPaid' : 'cxHint')}</p>
          <label>{t('cxReason')}<input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></label>
          <label>{t('cxRefundTo')}<input value={refundTo} maxLength={120} onChange={(e) => setRefundTo(e.target.value)} placeholder={t('cxRefundToHint')} /></label>
          <button type="submit" className="pmx-call-btn is-decline" data-action="cancel-confirm" disabled={busy}>{t('cxConfirm')}</button>
        </form>
      )}
      {error && <p className="pmx-call-note is-error" role="alert">{t(messageErrorKey(error))}</p>}
    </div>
  )
}
