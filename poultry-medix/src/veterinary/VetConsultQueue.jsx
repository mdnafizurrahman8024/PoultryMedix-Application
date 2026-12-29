import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, DoorOpen, FileSignature, Phone, Video } from 'lucide-react'
import {
  CALL_POLL_MS,
  callBanner,
  callBannerKey,
  callErrorKey,
  consultToRxBooking,
  consultToView,
  slotCountdown,
  vetCallActions,
  vetCallBlockReason,
} from '../lib/consultCall.js'
import { CONSULT_RX_SENT_EVENT, openCallRoom } from '../lib/consultCallEvents.js'
import { withQueueDrafts } from '../lib/internCases.js'
import { toLocaleDigits } from '../lib/doctorsStore.js'
import { CaseInternPanel } from './CaseInternPanel.jsx'
import { slotLabel } from './callRoomHelpers.js'
import './CallRoom.css'

/**
 * The doctor's paid consultations (vet_list_my_consults; Dev Guest: its test card's local bookings).
 * Only here and in the call room can a call start: Open room, Call user (audio / video), and
 * Send prescription (opens the prescription builder with the booking id). The doctor can also give a
 * consultation to one of their interns (202612290001); without that migration the option is hidden.
 */
export default function VetConsultQueue({ callApi, internDrafts, t, language, onSendPrescription, onReviewDraft }) {
  const [state, setState] = useState({ loaded: false, ok: true, code: '', rows: [] })
  const [interns, setInterns] = useState({ ok: false, rows: [] })
  const [assignments, setAssignments] = useState(() => new Map())
  const [busy, setBusy] = useState('')
  const [errors, setErrors] = useState({})
  const [nowMs, setNowMs] = useState(() => Date.now())

  const load = useCallback(async () => {
    if (!callApi) return
    const [res, assigned] = await Promise.all([callApi.vetListMyConsults({ days: 14 }), callApi.vetListCaseAssignments()])
    setState({ loaded: true, ok: res.ok, code: res.code, rows: res.rows })
    if (assigned.ok) setAssignments(assigned.byRef)
  }, [callApi])

  useEffect(() => {
    if (!callApi) return undefined
    const run = () => { load().catch(() => {}) }
    run()
    const unsubscribe = callApi.subscribe(() => run())
    const timer = window.setInterval(() => {
      setNowMs(Date.now())
      if (document.visibilityState !== 'hidden') run()
    }, CALL_POLL_MS)
    window.addEventListener('focus', run)
    window.addEventListener(CONSULT_RX_SENT_EVENT, run)
    return () => {
      unsubscribe()
      window.clearInterval(timer)
      window.removeEventListener('focus', run)
      window.removeEventListener(CONSULT_RX_SENT_EVENT, run)
    }
  }, [callApi, load])

  useEffect(() => {
    if (!callApi) return undefined
    let active = true
    callApi.vetListMyInterns().then((res) => { if (active) setInterns({ ok: res.ok, rows: res.rows }) }).catch(() => {})
    return () => { active = false }
  }, [callApi])
  const internByRef = useMemo(() => withQueueDrafts(assignments, internDrafts), [assignments, internDrafts])

  // The countdown chips tick every second while a slot is within the next hour.
  const soon = state.rows.some((r) => {
    const ms = Date.parse(r.startsAt) - nowMs
    return ms > -3_600_000 && ms < 3_600_000
  })
  useEffect(() => {
    if (!soon) return undefined
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [soon])

  async function run(ref, name, fn, join) {
    if (busy) return
    setBusy(`${ref}:${name}`)
    setErrors((e) => ({ ...e, [ref]: '' }))
    const res = await fn()
    setBusy('')
    if (!res.ok) {
      setErrors((e) => ({ ...e, [ref]: res.code || 'network' }))
      load().catch(() => {})
      return
    }
    load().catch(() => {})
    if (join) openCallRoom(ref, { join: true })
  }

  if (!callApi) return null

  return (
    <section className="pmx-vet-consults" aria-labelledby="pmx-vet-consults-title" data-vet-consults>
      <div className="pmx-vet-consults-head">
        <h3 id="pmx-vet-consults-title">{t('vetQueueTitle')}</h3>
        <small>{t('vetQueueSubtitle')}</small>
      </div>
      {!state.loaded ? (
        <p className="pmx-call-note" role="status">{t('callLoading')}</p>
      ) : !state.ok ? (
        <p className="pmx-call-note" role="status">
          {state.code === 'not_linked_vet' ? t('vetQueueNotLinked') : state.code === 'server_not_ready' ? t('vetQueueServerNotReady') : t(callErrorKey(state.code))}
        </p>
      ) : state.rows.length === 0 ? (
        <p className="pmx-call-note">{t('vetQueueEmpty')}</p>
      ) : (
        <ul className="pmx-vet-consults-list">
          {state.rows.map((row) => {
            const view = consultToView(row)
            const banner = callBanner({ ...view, now: nowMs })
            const countdown = slotCountdown(row.startsAt, nowMs)
            const actions = vetCallActions(view, nowMs)
            const block = vetCallBlockReason(view, nowMs)
            const isBusy = busy.startsWith(`${row.bookingRef}:`)
            return (
              <li key={row.bookingRef} className="pmx-vet-consult-card" data-vet-consult={row.bookingRef} data-call-banner={banner}>
                <div className="pmx-vet-consult-top">
                  <strong>{row.callerName || row.ownerName || t('farmer')}</strong>
                  <span className="pmx-room-code-pill">{row.bookingRef}</span>
                </div>
                <p className="pmx-call-slot">
                  <CalendarClock size={13} aria-hidden="true" />
                  <span>{slotLabel(row.startsAt, language)}</span>
                  {countdown.phase === 'before' && banner !== 'prescription_sent' && (
                    <span className="pmx-call-chip" data-call-countdown={countdown.text}>{toLocaleDigits(countdown.text, language)}</span>
                  )}
                </p>
                <p className="pmx-vet-consult-meta">
                  {[row.shedName, row.species, row.flockSize ? toLocaleDigits(row.flockSize, language) : '', [row.upazila, row.district].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
                </p>
                {row.concern && <p className="pmx-vet-consult-concern">{row.concern}</p>}
                {row.followupOf && <span className="pmx-call-chip">{t('cvFreeCall')}</span>}
                <span className={`pmx-call-chip is-${banner}`}>{t(callBannerKey(banner, 'vet'))}</span>
                <div className="pmx-call-actions is-compact">
                  <button type="button" className="pmx-call-btn is-ghost" data-action="open-call-room" onClick={() => openCallRoom(row.bookingRef)}>
                    <DoorOpen size={15} aria-hidden="true" />{t('callRoomOpenBtn')}
                  </button>
                  {actions.includes('open_room') && (
                    <button type="button" className="pmx-call-btn is-ghost" data-action="vet-open-room" disabled={isBusy || Boolean(block)} onClick={() => run(row.bookingRef, 'open', () => callApi.vetOpenRoom(row.bookingRef), true)}>
                      {t('vetOpenRoomBtn')}
                    </button>
                  )}
                  {actions.includes('call_audio') && (
                    <button type="button" className="pmx-call-btn is-answer" data-action="vet-call-audio" disabled={isBusy || Boolean(block)} onClick={() => run(row.bookingRef, 'audio', () => callApi.vetCallUser(row.bookingRef, 'audio'), true)}>
                      <Phone size={15} aria-hidden="true" />{t('vetCallAudioBtn')}
                    </button>
                  )}
                  {actions.includes('call_video') && (
                    <button type="button" className="pmx-call-btn is-answer" data-action="vet-call-video" disabled={isBusy || Boolean(block)} onClick={() => run(row.bookingRef, 'video', () => callApi.vetCallUser(row.bookingRef, 'video'), true)}>
                      <Video size={15} aria-hidden="true" />{t('vetCallVideoBtn')}
                    </button>
                  )}
                  {actions.includes('send_prescription') && !row.rxSentAt && row.status !== 'completed' && (
                    <button type="button" className="pmx-call-btn is-primary" data-action="send-prescription" onClick={() => onSendPrescription?.(consultToRxBooking(row))}>
                      <FileSignature size={15} aria-hidden="true" />{t('vetSendRxBtn')}
                    </button>
                  )}
                </div>
                {interns.ok && (
                  <CaseInternPanel
                    callApi={callApi}
                    bookingRef={row.bookingRef}
                    assignment={internByRef.get(row.bookingRef)}
                    interns={interns.rows}
                    canAssign={row.status === 'confirmed' && !row.rxSentAt}
                    t={t}
                    onChanged={load}
                    onReviewDraft={onReviewDraft}
                  />
                )}
                {block && block !== 'completed' && <small className="pmx-call-note" data-call-block={block}>{t(callErrorKey(block))}</small>}
                {errors[row.bookingRef] && <small className="pmx-call-note is-error" role="alert">{t(callErrorKey(errors[row.bookingRef]))}</small>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
