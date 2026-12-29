import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  CalendarClock,
  FileSignature,
  Maximize2,
  Minimize2,
  Phone,
  PhoneIncoming,
  PhoneOff,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react'
import BookingChange, { RefundLine } from './BookingChange.jsx'
import { RateInRoom } from './CareFollowup.jsx'
import ConsultChat from './ConsultChat.jsx'
import LiveMediaStage from './LiveMediaStage.jsx'
import PeerCallStage from './PeerCallStage.jsx'
import { VetPhoto } from './VetDirectoryCard.jsx'
import {
  CALL_POLL_MS,
  callBanner,
  callBannerKey,
  callErrorKey,
  consultToRxBooking,
  internCallActions,
  reminderTimesFor,
  slotCountdown,
  userCallActions,
  vetCallActions,
  vetCallBlockReason,
  viewAt,
} from '../lib/consultCall.js'
import { CONSULT_RX_SENT_EVENT, openCallRoom } from '../lib/consultCallEvents.js'
import { internCaseState, internCaseToRxBooking } from '../lib/internCases.js'
import { dhakaTimeHHMM } from '../lib/consultBooking.js'
import { formatSlotTimeDisplay, toLocaleDigits } from '../lib/doctorsStore.js'
import { doctorForCall, notificationPermission as notificationSupport, slotLabel } from './callRoomHelpers.js'
import './CallRoom.css'

/** "Turn on call reminders": asks for the Notification permission, only on this click. */
export function EnableRemindersButton({ t, compact = false }) {
  const [permission, setPermission] = useState(() => notificationSupport())
  if (permission === 'granted') {
    return <p className="pmx-call-note is-ok" data-reminders-on>{t('callRemindersOn')}</p>
  }
  if (permission === 'denied') return <p className="pmx-call-note">{t('callRemindersBlocked')}</p>
  if (permission === 'unsupported') return compact ? null : <p className="pmx-call-note">{t('callRemindersUnsupported')}</p>
  return (
    <button
      type="button"
      className="pmx-call-btn is-ghost"
      data-action="enable-reminders"
      onClick={() => {
        try {
          Promise.resolve(window.Notification.requestPermission())
            .then((next) => setPermission(next || notificationSupport()))
            .catch(() => setPermission(notificationSupport()))
        } catch {
          setPermission(notificationSupport())
        }
      }}
    >
      <Bell size={15} aria-hidden="true" />
      {t('callEnableRemindersBtn')}
    </button>
  )
}

/**
 * The consultation call room / waiting room of one booking, for the user and for the booked doctor.
 * Live countdown to the slot, one status banner, and only the actions the role may take: the user
 * answers, declines or joins a room the doctor opened (never starts a call); the doctor opens the
 * room, calls (audio / video), ends, and sends the prescription. The Intern Doctor of the case only
 * joins a room the doctor opened (when the doctor allowed it) and writes the draft.
 */
export default function CallRoomPanel({
  callApi,
  slotsApi = null,
  bookingRef,
  t,
  language,
  displayName = '',
  autoJoin = false,
  minimized = false,
  onToggleMinimize,
  onClose,
  onSendPrescription,
  userId = '',
}) {
  const [view, setView] = useState(null)
  const [loadCode, setLoadCode] = useState('')
  const [actionCode, setActionCode] = useState('')
  const [busy, setBusy] = useState('')
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [media, setMedia] = useState({ on: false, type: 'video', backup: false })
  const [brief, setBrief] = useState(null)
  const [changed, setChanged] = useState('')
  const [refund, setRefund] = useState(null)
  const [cared, setCared] = useState(false)
  const [pendingAutoJoin, setPendingAutoJoin] = useState(autoJoin)
  const mountedRef = useRef(true)

  const load = useCallback(async () => {
    if (!callApi || !bookingRef) return
    const res = await callApi.getCall(bookingRef)
    if (!mountedRef.current) return
    if (res.view) {
      setView(res.view)
      setLoadCode('')
    } else {
      setLoadCode(res.code || 'network')
    }
  }, [callApi, bookingRef])

  const role = view?.role || 'user'
  const loadBrief = useCallback(async () => {
    if (!callApi) return
    const res = role === 'intern' ? await callApi.internListMyCases() : await callApi.vetListMyConsults({ days: 62 })
    if (!mountedRef.current || !res.ok) return
    setBrief(res.rows.find((r) => r.bookingRef === bookingRef) || null)
  }, [callApi, bookingRef, role])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Live: realtime signal / local change, every 15 s while open, on focus, and after a prescription.
  useEffect(() => {
    if (!callApi) return undefined
    const run = () => { load().catch(() => {}) }
    run()
    const unsubscribe = callApi.subscribe((ref) => {
      if (!ref || ref === bookingRef) run()
    })
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') run()
    }, CALL_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') run()
    }
    const onRx = (event) => {
      if (!event?.detail?.ref || event.detail.ref === bookingRef) {
        run()
        window.setTimeout(run, 2500)
      }
    }
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener(CONSULT_RX_SENT_EVENT, onRx)
    return () => {
      unsubscribe()
      window.clearInterval(timer)
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener(CONSULT_RX_SENT_EVENT, onRx)
    }
  }, [callApi, bookingRef, load])

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const isVet = role === 'vet'
  const isIntern = role === 'intern'
  useEffect(() => {
    if (isVet || isIntern) loadBrief().catch(() => {})
  }, [isVet, isIntern, loadBrief])

  // The paid time is over but the vet still looks after the birds: they may call again without a fee.
  const paidOver = isVet && ['completed', 'too_late'].includes(vetCallBlockReason(view, nowMs))
  useEffect(() => {
    if (!paidOver) return
    const own = view.followupOf || bookingRef
    callApi.myCarePatients().then((res) => { if (mountedRef.current) setCared(res.rows.some((r) => r.ref === own)) }).catch(() => {})
  }, [paidOver, view?.followupOf, callApi, bookingRef])
  const canCallFree = paidOver && cared

  const cancelled = view?.status === 'cancelled'
  useEffect(() => {
    if (!cancelled || role !== 'user' || !slotsApi) return
    slotsApi.listMyRefunds().then((all) => { if (mountedRef.current) setRefund(all[bookingRef] || null) }).catch(() => {})
  }, [cancelled, role, slotsApi, bookingRef])

  const live = useMemo(() => viewAt(view, nowMs), [view, nowMs])
  const room = live?.room || ''
  const line = useMemo(() => (room ? callApi.callLine(bookingRef, room) : null), [callApi, bookingRef, room])

  // Auto join once (the user answered on the ringing screen, or the doctor just called).
  if (pendingAutoJoin && live && room && live.callState === 'in_call' && !media.on) {
    setPendingAutoJoin(false)
    setMedia({ on: true, type: live.callType || 'video' })
  }
  // The call is over (ended, declined, not answered, prescription sent) → leave the media.
  if (media.on && live && !busy && (!room || !['room_open', 'ringing', 'in_call'].includes(live.callState))) setMedia({ on: false, type: media.type, backup: false })

  async function act(name, run, { join = false, type = '' } = {}) {
    if (busy) return
    setBusy(name)
    setActionCode('')
    const res = await run()
    if (!mountedRef.current) return
    setBusy('')
    if (res?.view) setView(res.view)
    if (!res?.ok) {
      setActionCode(res?.code || 'network')
      return
    }
    if (join && res.view?.room) setMedia({ on: true, type: type || res.view.callType || 'video' })
    if (name === 'end' || name === 'decline') setMedia((m) => ({ ...m, on: false }))
  }

  async function freeCall() {
    setBusy('free')
    setActionCode('')
    const res = await callApi.vetFollowupCall(bookingRef, 'video')
    if (!mountedRef.current) return
    setBusy('')
    if (!res.ok) setActionCode(res.code || 'network')
    else if (res.view.bookingRef === bookingRef) setView(res.view)
    else openCallRoom(res.view.bookingRef, { join: true })
  }

  const doctor = useMemo(() => doctorForCall(live), [live])
  const doctorName = language === 'bn' ? (doctor.nameBn || doctor.name) : doctor.name
  const otherName = isVet || isIntern ? (live?.callerName || t('farmer')) : doctorName

  if (!live) {
    return (
      <section className="pmx-call-room" data-call-room={bookingRef} aria-busy={!loadCode}>
        <header className="pmx-call-room-head">
          <div>
            <span className="telemedicine-eyebrow">{t('callRoomTitle')}</span>
            <h2>{bookingRef}</h2>
          </div>
          {onClose && (
            <button type="button" className="pmx-call-icon-btn" aria-label={t('close')} onClick={onClose}><X size={18} /></button>
          )}
        </header>
        <p className="pmx-call-note" role="status">
          {loadCode ? t(callErrorKey(loadCode)) : t('callLoading')}
        </p>
      </section>
    )
  }

  const banner = callBanner({
    status: live.status,
    callState: live.callState,
    rxSentAt: live.rxSentAt,
    startsAt: live.startsAt,
    durationMins: live.durationMins,
    ringExpiresAt: live.ringExpiresAt,
    now: nowMs,
  })
  const countdown = slotCountdown(live.startsAt, nowMs)
  // A finished consultation (Rx sent, call completed, closed) shows the slot time, not a countdown.
  const finished = banner === 'prescription_sent' || banner === 'closed' || banner === 'call_completed'
  const userActions = isVet || isIntern ? [] : userCallActions(live, nowMs)
  const internCanJoin = isIntern && internCallActions(live, nowMs).includes('join')
  const vetActions = isVet ? vetCallActions(live, nowMs) : []
  const blockReason = isVet ? vetCallBlockReason(live, nowMs) : ''
  const reminders = reminderTimesFor(live.startsAt)
  const showReminders = live.status === 'confirmed' && countdown.phase === 'before'

  return (
    <section
      className={`pmx-call-room${minimized ? ' is-minimized' : ''}`}
      data-call-room={live.bookingRef}
      data-call-role={role}
      aria-labelledby={`pmx-call-room-title-${live.bookingRef}`}
    >
      <header className="pmx-call-room-head">
        <div>
          <span className="telemedicine-eyebrow">{live.followupOf ? t('cvFreeCall') : `${t('callRoomTitle')} · ${live.bookingRef}`}</span>
          <h2 id={`pmx-call-room-title-${live.bookingRef}`}>
            {isVet || isIntern ? t('callWithUser', { name: otherName }) : t('callWithDoctor', { doctor: otherName })}
          </h2>
          {!live.followupOf && (
            <p className="pmx-call-slot">
              <CalendarClock size={14} aria-hidden="true" />
              <span>{t('callRoomSlotLine', { slot: slotLabel(live.startsAt, language) })}</span>
            </p>
          )}
        </div>
        <div className="pmx-call-head-actions">
          {onToggleMinimize && (media.on || minimized) && (
            <button
              type="button"
              className="pmx-call-icon-btn"
              aria-label={minimized ? t('callExpandBtn') : t('callMinimizeBtn')}
              title={minimized ? t('callExpandBtn') : t('callMinimizeBtn')}
              onClick={onToggleMinimize}
            >
              {minimized ? <Maximize2 size={17} /> : <Minimize2 size={17} />}
            </button>
          )}
          {onClose && (
            <button type="button" className="pmx-call-icon-btn" aria-label={t('close')} onClick={onClose}><X size={18} /></button>
          )}
        </div>
      </header>

      <div className="pmx-call-room-grid">
        <div className="pmx-call-room-main">
          {/* A free call has no booked time to count to. */}
          {!live.followupOf && (
            <div className={`pmx-call-countdown is-${countdown.phase}`} data-call-countdown={countdown.text}>
              <span>{finished ? t('callSlotWasAt') : (countdown.phase === 'before' ? t('callCountdownLabel') : t('callCountdownStartedLabel'))}</span>
              <strong aria-live="off">
                {!finished
                  ? toLocaleDigits(countdown.text, language)
                  : formatSlotTimeDisplay(dhakaTimeHHMM(live.startsAt), language)}
              </strong>
              {countdown.phase === 'started' && !finished && <small>{t('callCountdownStarted', { time: toLocaleDigits(countdown.text, language) })}</small>}
            </div>
          )}

          <div className={`pmx-call-banner is-${banner}`} data-call-banner={banner} role="status">
            {banner === 'ringing' ? <PhoneIncoming size={17} aria-hidden="true" /> : <ShieldCheck size={17} aria-hidden="true" />}
            <strong>{t(callBannerKey(banner, role))}</strong>
          </div>

          {isIntern && (
            <div className="pmx-call-actions" data-call-actions="intern">
              {internCanJoin && !media.on && (
                <button type="button" className="pmx-call-btn is-answer" data-action="intern-join-call" disabled={Boolean(busy)} onClick={() => act('join', () => callApi.internJoinCall(live.bookingRef), { join: true })}>
                  <Video size={16} aria-hidden="true" />{t('callJoinBtn')}
                </button>
              )}
              {brief && ['new', 'notes'].includes(internCaseState(brief)) && !live.rxSentAt && onSendPrescription && (
                <button type="button" className="pmx-call-btn is-primary" data-action="write-draft" onClick={() => onSendPrescription(internCaseToRxBooking(brief))}>
                  <FileSignature size={16} aria-hidden="true" />{t('caseWriteDraftBtn')}
                </button>
              )}
              {!finished && !internCanJoin && (
                <p className="pmx-call-note">{t(live.canJoinCall ? 'caseCallWaitDoctor' : 'caseCallNotAllowed')}</p>
              )}
            </div>
          )}

          {!isVet && !isIntern && (
            <div className="pmx-call-actions" data-call-actions="user">
              {userActions.includes('answer') && (
                <button type="button" className="pmx-call-btn is-answer" data-action="answer-call" disabled={Boolean(busy)} onClick={() => act('answer', () => callApi.answer(live.bookingRef), { join: true })}>
                  <Phone size={16} aria-hidden="true" />{t('callAnswerBtn')}
                </button>
              )}
              {userActions.includes('decline') && (
                <button type="button" className="pmx-call-btn is-decline" data-action="decline-call" disabled={Boolean(busy)} onClick={() => act('decline', () => callApi.decline(live.bookingRef))}>
                  <PhoneOff size={16} aria-hidden="true" />{t('callDeclineBtn')}
                </button>
              )}
              {userActions.includes('join') && (
                <button type="button" className="pmx-call-btn is-answer" data-action="join-call" disabled={Boolean(busy)} onClick={() => act('join', () => callApi.answer(live.bookingRef), { join: true })}>
                  <Video size={16} aria-hidden="true" />{t('callJoinBtn')}
                </button>
              )}
              {userActions.includes('rejoin') && !media.on && room && (
                <button type="button" className="pmx-call-btn is-answer" data-action="rejoin-call" onClick={() => setMedia({ on: true, type: live.callType || 'video' })}>
                  <Video size={16} aria-hidden="true" />{t('callRejoinBtn')}
                </button>
              )}
              {userActions.includes('end') && (
                <button type="button" className="pmx-call-btn is-decline" data-action="end-call" disabled={Boolean(busy)} onClick={() => act('end', () => callApi.end(live.bookingRef))}>
                  <PhoneOff size={16} aria-hidden="true" />{t('callEndBtn')}
                </button>
              )}
              {userActions.length === 0 && !finished && banner !== 'unpaid' && banner !== 'call_completed' && (
                <p className="pmx-call-note">{t('callUserNoStartNote')}</p>
              )}
            </div>
          )}

          {isVet && (
            <div className="pmx-call-actions" data-call-actions="vet">
              {vetActions.includes('open_room') && (
                <button type="button" className="pmx-call-btn is-ghost" data-action="vet-open-room" disabled={Boolean(busy) || Boolean(blockReason)} onClick={() => act('open', () => callApi.vetOpenRoom(live.bookingRef), { join: true })}>
                  <ShieldCheck size={16} aria-hidden="true" />{t('vetOpenRoomBtn')}
                </button>
              )}
              {vetActions.includes('call_audio') && (
                <button type="button" className="pmx-call-btn is-answer" data-action="vet-call-audio" disabled={Boolean(busy) || Boolean(blockReason)} onClick={() => act('call_audio', () => callApi.vetCallUser(live.bookingRef, 'audio'), { join: true, type: 'audio' })}>
                  <Phone size={16} aria-hidden="true" />{t('vetCallAudioBtn')}
                </button>
              )}
              {vetActions.includes('call_video') && (
                <button type="button" className="pmx-call-btn is-answer" data-action="vet-call-video" disabled={Boolean(busy) || Boolean(blockReason)} onClick={() => act('call_video', () => callApi.vetCallUser(live.bookingRef, 'video'), { join: true, type: 'video' })}>
                  <Video size={16} aria-hidden="true" />{t('vetCallVideoBtn')}
                </button>
              )}
              {vetActions.includes('cancel_ring') && (
                <button type="button" className="pmx-call-btn is-decline" data-action="end-call" disabled={Boolean(busy)} onClick={() => act('end', () => callApi.end(live.bookingRef))}>
                  <PhoneOff size={16} aria-hidden="true" />{t('vetCancelRingBtn')}
                </button>
              )}
              {vetActions.includes('rejoin') && !media.on && room && (
                <button type="button" className="pmx-call-btn is-answer" data-action="rejoin-call" onClick={() => setMedia({ on: true, type: live.callType || 'video' })}>
                  <Video size={16} aria-hidden="true" />{t('callRejoinBtn')}
                </button>
              )}
              {vetActions.includes('end') && (
                <button type="button" className="pmx-call-btn is-decline" data-action="end-call" disabled={Boolean(busy)} onClick={() => act('end', () => callApi.end(live.bookingRef))}>
                  <PhoneOff size={16} aria-hidden="true" />{t('callEndBtn')}
                </button>
              )}
              {vetActions.includes('send_prescription') && !live.rxSentAt && live.status !== 'completed' && onSendPrescription && (
                <button
                  type="button"
                  className="pmx-call-btn is-primary"
                  data-action="send-prescription"
                  onClick={() => onSendPrescription(consultToRxBooking(brief) || { id: live.bookingRef, trxId: live.bookingRef, farmerName: live.callerName })}
                >
                  <FileSignature size={16} aria-hidden="true" />{t('vetSendRxBtn')}
                </button>
              )}
              {canCallFree && (
                <button type="button" className="pmx-call-btn is-answer" data-action="vet-free-call" disabled={Boolean(busy)} onClick={freeCall}>
                  <Video size={16} aria-hidden="true" />{t('cpCall')}
                </button>
              )}
              {blockReason && !finished && <p className="pmx-call-note" data-call-block={blockReason}>{t(callErrorKey(blockReason))}</p>}
            </div>
          )}

          {actionCode && <p className="pmx-call-note is-error" role="alert" data-call-error={actionCode}>{t(callErrorKey(actionCode))}</p>}
          {live.rxSentAt && <p className="pmx-call-note is-ok">{t('callRxSentNote')}</p>}

          {changed && <p className="pmx-call-note is-ok" role="status">{changed}</p>}
          <RefundLine refund={refund} t={t} language={language} />
          {role === 'user' && !media.on && !minimized && (live.callState === 'ended' || live.rxSentAt) && !live.followupOf && <RateInRoom bookingRef={live.bookingRef} isDevGuest={callApi.isLocal} userId={userId} t={t} language={language} />}
          {role === 'user' && slotsApi && (
            <BookingChange booking={live} vetId={live.vetDirectoryId} slotsApi={slotsApi} t={t} language={language} nowMs={nowMs} onDone={(text) => { setChanged(text); load().catch(() => {}) }} />
          )}

          {showReminders && (
            <div className="pmx-call-reminders">
              <ul data-call-reminders>
                {reminders.map((r) => (
                  <li key={r.minutesBefore} data-reminder={`${live.bookingRef}:${r.minutesBefore}`}>
                    <Bell size={13} aria-hidden="true" />
                    <span>{t('callReminderAt', { minutes: toLocaleDigits(r.minutesBefore, language), time: formatSlotTimeDisplay(dhakaTimeHHMM(r.fireAt), language) })}</span>
                  </li>
                ))}
              </ul>
              <EnableRemindersButton t={t} compact />
            </div>
          )}
        </div>

        <aside className="pmx-call-room-side">
          {isVet || isIntern ? (
            <dl className="pmx-call-brief" data-call-brief>
              <dt className="pmx-call-brief-title">{t('callBriefTitle')}</dt>
              <BriefRow label={t('callBriefCaller')} value={brief?.callerName || live.callerName} />
              <BriefRow label={t('callBriefShed')} value={brief?.shedName || brief?.ownerName} />
              <BriefRow label={t('callBriefSpecies')} value={brief?.species} />
              <BriefRow label={t('callBriefBirds')} value={brief?.flockSize ? toLocaleDigits(brief.flockSize, language) : ''} />
              <BriefRow label={t('callBriefAge')} value={brief?.flockAgeDays !== null && brief?.flockAgeDays !== undefined ? t('callAgeDays', { count: toLocaleDigits(brief.flockAgeDays, language) }) : ''} />
              <BriefRow label={t('callBriefWeight')} value={brief?.avgWeightG ? t('callWeightG', { count: toLocaleDigits(brief.avgWeightG, language) }) : ''} />
              <BriefRow label={t('callBriefLocation')} value={[brief?.unionName, brief?.upazila, brief?.district, brief?.division].filter(Boolean).join(', ')} />
              <BriefRow label={t('callBriefProblem')} value={brief?.concern} />
              {isIntern && <BriefRow label={t('caseNotesLabel')} value={brief?.notes} />}
              {brief?.attachmentCount > 0 && <BriefRow label={t('callBriefAttachments')} value={toLocaleDigits(brief.attachmentCount, language)} />}
            </dl>
          ) : (
            <div className="pmx-call-doctor">
              <VetPhoto key={doctor.imageKey || doctor.id} imageKey={doctor.imageKey} name={doctorName} gender={doctor.gender} size="lg" />
              <div>
                <strong>{doctorName}</strong>
                {doctor.regNo && <small>{t('vetBvcRegLine', { no: toLocaleDigits(doctor.regNo, language) })}</small>}
              </div>
            </div>
          )}
        </aside>
      </div>

      {!isIntern && !minimized && <ConsultChat callApi={callApi} bookingRef={live.followupOf || live.bookingRef} otherName={otherName} t={t} language={language} onNews={load} />}

      {media.on && room && (
        <div className="pmx-call-media">
          {media.backup ? (
            <LiveMediaStage
              key={`${room}-${media.type}`}
              roomId={room}
              exactJitsiRoom
              peerCall
              userRole={isVet ? 'REGISTERED_VET' : isIntern ? 'INTERN_VET' : 'FARMER'}
              displayName={isIntern
                ? [displayName, t('roleInternVet')].filter(Boolean).join(' · ')
                : (displayName || (isVet ? doctorName : live.callerName) || 'PoultryMedix')}
              remoteTitle={otherName}
              remoteSubtitle={live.bookingRef}
              initialAudioOnly={media.type === 'audio'}
              heightPx={360}
              onLeaveOrEnd={() => setMedia((m) => ({ ...m, on: false }))}
            />
          ) : (
            <PeerCallStage
              key={`${room}-${media.type}`}
              line={line}
              role={role}
              name={(isIntern || role === 'user' ? displayName : '') || (isVet ? doctorName : live.callerName) || 'PoultryMedix'}
              otherName={otherName}
              peopleNames={{ vet: doctorName, user: live.callerName || t('farmer') }}
              audioOnly={media.type === 'audio'}
              ringing={isVet && live.callState === 'ringing'}
              t={t}
              language={language}
              hangUpKey={isIntern ? 'pcLeave' : 'pcHangUp'}
              onHangUp={() => (isIntern ? setMedia((m) => ({ ...m, on: false })) : act('end', () => callApi.end(live.bookingRef)))}
              onLeave={() => setMedia((m) => ({ ...m, on: false }))}
              onBackup={() => setMedia((m) => ({ ...m, backup: true }))}
            />
          )}
        </div>
      )}
    </section>
  )
}

function BriefRow({ label, value }) {
  if (value === null || value === undefined || value === '') return null
  return (
    <div className="pmx-call-brief-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
