import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, Phone, PhoneOff, Video, X } from 'lucide-react'
import { useUser } from '../context/user-context.js'
import { useLanguage } from '../context/useLanguage.js'
import CallRoomPanel from './CallRoomPanel.jsx'
import { VetPhoto } from './VetDirectoryCard.jsx'
import { useConsultCallApi } from './useConsultCallApi.js'
import { doctorForCall, messageText, showSystemNotification, slotLabel } from './callRoomHelpers.js'
import {
  CALL_POLL_MS,
  POLL_BY_PACE,
  callPace,
  dueReminders,
  remindersForNotifications,
  ringSecondsLeft,
  viewAt,
} from '../lib/consultCall.js'
import {
  CONSULT_RX_SENT_EVENT,
  MY_BOOKINGS_CHANGED_EVENT,
  OPEN_CALL_ROOM_EVENT,
  RX_FOR_BOOKING_EVENT,
  addFiredReminderKeys,
  getFiredReminderKeys,
  openCallRoom,
  requestRxForBooking,
  saveInternCaseSummaries,
  saveNotifiableReminders,
  saveUnreadMessages,
} from '../lib/consultCallEvents.js'
import { caseSummaries, withQueueDrafts } from '../lib/internCases.js'
import { POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT, getSupervisedRxQueue } from '../lib/supervisedRxStore.js'
import { startRingtone } from '../lib/ringtone.js'
import { toLocaleDigits, formatSlotTimeDisplay } from '../lib/doctorsStore.js'
import { dhakaTimeHHMM } from '../lib/consultBooking.js'
import './CallRoom.css'

/**
 * App-wide consultation calls, mounted once by the app shell while someone is signed in (or the Dev
 * Guest is testing):
 *  - rings on this device when the booked doctor calls one of my bookings (full-screen incoming call
 *    with Answer / Decline, an original WebAudio ring and vibration; stops after 60 s → missed);
 *  - opens the call room of any booking (booking cards, History, Notifications, the vet's queue);
 *  - shows the 15- and 5-minute consultation reminders once (toast + system notification when the
 *    permission was already given) and keeps them for the Notifications list.
 * Works while the app is open (also in a background tab). Ringing when the app is closed needs push
 * (FCM / APNs VoIP) — see docs/CALLS_AND_REMINDERS.md.
 */
export default function CallCenter() {
  const { role, profile, isDevGuest, isGuestPreview } = useUser()
  const { t, language } = useLanguage()
  const { callApi, slotsApi, enabled, userId } = useConsultCallApi({
    role,
    profileId: profile?.id || '',
    isDevGuest,
    isGuestPreview,
  })
  const canBeCalled = role !== 'REGISTERED_VET'
  // Doctors and interns always listen; everybody else only while a booking can bring a call or a message.
  const [pace, setPace] = useState('idle')
  const listens = isDevGuest || !canBeCalled || role === 'INTERN_VET' || pace !== 'idle'
  const every = listens ? POLL_BY_PACE.live : POLL_BY_PACE.idle
  const scope = isDevGuest ? 'dev-guest' : userId

  const [incoming, setIncoming] = useState(null)
  const [missedNote, setMissedNote] = useState(null)
  const [room, setRoom] = useState(null) // { ref, join }
  const [minimized, setMinimized] = useState(false)
  const [toast, setToast] = useState(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const incomingRef = useRef(null)
  const declinedRef = useRef(new Set())
  const bookingsRef = useRef(null) // null until the server answered once: ask again in a minute
  const roomRef = useRef('')
  const toldRef = useRef('')

  useEffect(() => {
    incomingRef.current = incoming
  }, [incoming])

  /** My bookings → is one of them ringing? (list_my_bookings carries the call state.) */
  const checkRinging = useCallback(async () => {
    if (!callApi || !slotsApi || !canBeCalled) return
    const res = await slotsApi.listMyBookings()
    if (!res.ok) return
    bookingsRef.current = res.rows
    setPace(callPace(res.rows))
    const ringing = res.rows.find((b) => b.callState === 'ringing' && b.status === 'confirmed')
    const current = incomingRef.current
    if (!ringing) {
      if (current) {
        const was = res.rows.find((b) => b.bookingRef === current.bookingRef)
        if (was?.callState === 'missed') setMissedNote(current)
        setIncoming(null)
      }
      return
    }
    if (current?.bookingRef === ringing.bookingRef && current.ringExpiresAt) return
    const detail = await callApi.getCall(ringing.bookingRef)
    const view = viewAt(detail.view)
    if (!view || view.role !== 'user' || view.callState !== 'ringing') return
    const key = `${view.bookingRef}:${view.ringExpiresAt}`
    if (declinedRef.current.has(key)) return
    setIncoming(view)
  }, [callApi, slotsApi, canBeCalled])

  // Ring listener: realtime / local signal, poll (15 s near a slot, 60 s with a booking, else 5 minutes), focus, tab return.
  useEffect(() => {
    if (!enabled || !callApi || !canBeCalled) return undefined
    const run = () => { checkRinging().catch(() => {}) }
    run()
    const unsubscribe = listens ? callApi.subscribe(() => run()) : () => {}
    let last = Date.now()
    // Keeps listening in a background tab too (a hidden tab's timers may be slowed by the browser).
    const timer = window.setInterval(() => {
      if (Date.now() - last >= POLL_BY_PACE[bookingsRef.current ? callPace(bookingsRef.current) : 'live'] - 500) {
        last = Date.now()
        run()
      }
    }, CALL_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') run()
    }
    window.addEventListener('focus', run)
    window.addEventListener(MY_BOOKINGS_CHANGED_EVENT, run)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      unsubscribe()
      window.clearInterval(timer)
      window.removeEventListener('focus', run)
      window.removeEventListener(MY_BOOKINGS_CHANGED_EVENT, run)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled, callApi, canBeCalled, checkRinging, listens])

  // While ringing: 1 s tick (seconds left, expiry → missed), ring + vibrate, background notification.
  useEffect(() => {
    if (!incoming) return undefined
    const stop = startRingtone()
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      const doc = doctorForCall(incoming)
      showSystemNotification(
        t('incomingCallTitle', { doctor: language === 'bn' ? (doc.nameBn || doc.name) : doc.name }),
        t(incoming.callType === 'audio' ? 'callAudio' : 'callVideo'),
        { tag: `pmx-call-${incoming.bookingRef}` },
      )
    }
    const timer = window.setInterval(() => {
      const now = Date.now()
      setNowMs(now)
      if (ringSecondsLeft(incomingRef.current?.ringExpiresAt, now) <= 0) {
        setMissedNote(incomingRef.current)
        setIncoming(null)
      }
    }, 1000)
    return () => {
      stop()
      window.clearInterval(timer)
    }
  }, [incoming, t, language])

  useEffect(() => {
    if (!missedNote) return undefined
    const timer = window.setTimeout(() => setMissedNote(null), 6000)
    return () => window.clearTimeout(timer)
  }, [missedNote])

  // Open the call room from anywhere; the doctor's "Send prescription" minimizes it.
  useEffect(() => {
    function onOpen(event) {
      const ref = event?.detail?.ref
      if (!ref) return
      setRoom({ ref, join: Boolean(event.detail.join) })
      setMinimized(false)
    }
    function onRx() {
      setMinimized(true)
    }
    window.addEventListener(OPEN_CALL_ROOM_EVENT, onOpen)
    window.addEventListener(RX_FOR_BOOKING_EVENT, onRx)
    return () => {
      window.removeEventListener(OPEN_CALL_ROOM_EVENT, onOpen)
      window.removeEventListener(RX_FOR_BOOKING_EVENT, onRx)
    }
  }, [])

  // Reminders 15 and 5 minutes before (both roles): on start, every 60 s with a booking, on focus and after a change.
  const checkReminders = useCallback(async () => {
    if (!callApi) return
    const res = await callApi.listReminders()
    if (!res.ok) return
    const now = Date.now()
    saveNotifiableReminders(remindersForNotifications(res.rows, now), scope)
    const { show, mark } = dueReminders(res.rows, { now, firedKeys: getFiredReminderKeys() })
    if (mark.length === 0) return
    addFiredReminderKeys(mark)
    for (const r of mark) callApi.markReminderFired(r.bookingRef, r.minutesBefore).catch(() => {})
    const first = show[0]
    if (!first) return
    const name = language === 'bn' ? (first.otherNameBn || first.otherName) : first.otherName
    const title = t('callReminderTitle', { minutes: toLocaleDigits(first.minutesBefore, language) })
    const body = t('callReminderBody', {
      name: name || '—',
      time: formatSlotTimeDisplay(dhakaTimeHHMM(first.startsAt), language),
      ref: first.bookingRef,
    })
    setToast({ key: first.key, ref: first.bookingRef, title, body })
    showSystemNotification(title, body, { tag: `pmx-reminder-${first.key}`, onClick: () => openCallRoom(first.bookingRef) })
  }, [callApi, scope, t, language])

  useEffect(() => {
    if (!enabled || !callApi) return undefined
    const run = () => { checkReminders().catch(() => {}) }
    run()
    const unsubscribe = listens ? callApi.subscribe(() => run()) : () => {}
    const timer = window.setInterval(run, every)
    window.addEventListener('focus', run)
    return () => {
      unsubscribe()
      window.clearInterval(timer)
      window.removeEventListener('focus', run)
    }
  }, [enabled, callApi, checkReminders, listens, every])

  useEffect(() => { roomRef.current = room && !minimized ? room.ref : '' }, [room, minimized])

  // Messages from the other side of a booking: a note on this device once, and the Notifications list.
  useEffect(() => {
    if (!enabled || !callApi) return undefined
    let active = true
    const run = async () => {
      const res = await callApi.unreadMessages()
      if (!active || !res.ok) return
      const rows = res.rows.filter((r) => r.bookingRef !== roomRef.current)
      saveUnreadMessages(rows, scope)
      const newest = rows[0]
      const key = newest ? `${newest.bookingRef}:${newest.at}` : ''
      if (!key || Date.parse(newest.at) <= Date.parse(toldRef.current || 0)) return
      toldRef.current = newest.at
      const title = t('cmFrom', { name: (language === 'bn' ? newest.nameBn : newest.name) || '—' })
      const body = messageText(newest, t, language)
      setToast({ key, ref: newest.bookingRef, title, body })
      showSystemNotification(title, body, { tag: `pmx-message-${newest.bookingRef}`, onClick: () => openCallRoom(newest.bookingRef) })
    }
    const quietly = () => { run().catch(() => {}) }
    quietly()
    const stop = listens ? callApi.subscribeMessages(quietly) : () => {}
    const timer = window.setInterval(quietly, every)
    window.addEventListener('focus', quietly)
    return () => {
      active = false
      stop()
      window.clearInterval(timer)
      window.removeEventListener('focus', quietly)
    }
  }, [enabled, callApi, scope, t, language, room, listens, every])

  // Intern Doctor: the cases the supervising doctor gave them, for Notifications and the Home card.
  const isIntern = role === 'INTERN_VET'
  useEffect(() => {
    if (!enabled || !callApi || !isIntern) return undefined
    let active = true
    const run = () => {
      if (document.visibilityState === 'hidden') return
      callApi.internListMyCases().then((res) => {
        if (active && res.ok) saveInternCaseSummaries(caseSummaries(withQueueDrafts(res.rows, getSupervisedRxQueue())), scope)
      }).catch(() => {})
    }
    run()
    const unsubscribe = callApi.subscribe(run)
    const timer = window.setInterval(run, POLL_BY_PACE.live)
    window.addEventListener('focus', run)
    window.addEventListener(POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT, run)
    return () => {
      active = false
      unsubscribe()
      window.clearInterval(timer)
      window.removeEventListener('focus', run)
      window.removeEventListener(POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT, run)
    }
  }, [enabled, callApi, isIntern, scope])

  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(null), 15000)
    return () => window.clearTimeout(timer)
  }, [toast])

  // A prescription was sent: re-check (the booking is completed now).
  useEffect(() => {
    const onRx = () => { checkRinging().catch(() => {}) }
    window.addEventListener(CONSULT_RX_SENT_EVENT, onRx)
    return () => window.removeEventListener(CONSULT_RX_SENT_EVENT, onRx)
  }, [checkRinging])

  if (!enabled || !callApi) return null

  async function handleAnswer() {
    const view = incoming
    if (!view) return
    setIncoming(null)
    const res = await callApi.answer(view.bookingRef)
    setRoom({ ref: view.bookingRef, join: res.ok })
    setMinimized(false)
  }

  async function handleDecline() {
    const view = incoming
    if (!view) return
    declinedRef.current.add(`${view.bookingRef}:${view.ringExpiresAt}`)
    setIncoming(null)
    await callApi.decline(view.bookingRef)
  }

  const incomingDoctor = incoming ? doctorForCall(incoming) : null
  const incomingName = incomingDoctor ? (language === 'bn' ? (incomingDoctor.nameBn || incomingDoctor.name) : incomingDoctor.name) : ''
  const displayName = profile?.full_name || ''

  return createPortal(
    <>
      {incoming && (
        <div className="pmx-incoming-call" role="alertdialog" aria-modal="true" aria-labelledby="pmx-incoming-title" data-incoming-call={incoming.bookingRef}>
          <div className="pmx-incoming-card">
            <span className="pmx-incoming-pulse" aria-hidden="true">
              <VetPhoto key={incomingDoctor.imageKey || incomingDoctor.id} imageKey={incomingDoctor.imageKey} name={incomingName} gender={incomingDoctor.gender} size="lg" />
            </span>
            <span className="telemedicine-eyebrow">{t(incoming.callType === 'audio' ? 'callAudio' : 'callVideo')}</span>
            <h2 id="pmx-incoming-title">{t('incomingCallTitle', { doctor: incomingName })}</h2>
            <p>{incoming.followupOf ? t('cvFreeCall') : t('incomingCallBooking', { ref: incoming.bookingRef, slot: slotLabel(incoming.startsAt, language) })}</p>
            <small>{t('incomingCallSecondsLeft', { count: toLocaleDigits(ringSecondsLeft(incoming.ringExpiresAt, nowMs), language) })}</small>
            <div className="pmx-incoming-actions">
              <button type="button" className="pmx-call-btn is-decline is-round" data-action="decline-call" onClick={handleDecline}>
                <PhoneOff size={22} aria-hidden="true" />
                <span>{t('callDeclineBtn')}</span>
              </button>
              <button type="button" className="pmx-call-btn is-answer is-round" data-action="answer-call" onClick={handleAnswer}>
                {incoming.callType === 'audio' ? <Phone size={22} aria-hidden="true" /> : <Video size={22} aria-hidden="true" />}
                <span>{t('callAnswerBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {missedNote && !incoming && (
        <div className="pmx-call-toast is-missed" role="status" data-call-missed={missedNote.bookingRef}>
          <PhoneOff size={16} aria-hidden="true" />
          <span>{t('callBanner_missed')}</span>
          <button type="button" className="pmx-call-link" onClick={() => { setMissedNote(null); openCallRoom(missedNote.bookingRef) }}>{t('callRoomOpenBtn')}</button>
        </div>
      )}

      {toast && (
        <div className="pmx-call-toast" role="status" data-reminder={toast.key}>
          <Bell size={16} aria-hidden="true" />
          <span><strong>{toast.title}</strong> {toast.body}</span>
          <button type="button" className="pmx-call-link" data-action="open-call-room" onClick={() => { setToast(null); openCallRoom(toast.ref) }}>{t('callRoomOpenBtn')}</button>
          <button type="button" className="pmx-call-icon-btn" aria-label={t('close')} onClick={() => setToast(null)}><X size={15} /></button>
        </div>
      )}

      {room && (
        <div
          className={`pmx-call-room-layer${minimized ? ' is-minimized' : ''}`}
          role={minimized ? undefined : 'dialog'}
          aria-modal={minimized ? undefined : 'true'}
          onMouseDown={(event) => {
            if (!minimized && event.target === event.currentTarget) setRoom(null)
          }}
        >
          <CallRoomPanel
            key={room.ref}
            callApi={callApi}
            slotsApi={slotsApi}
            bookingRef={room.ref}
            t={t}
            language={language}
            displayName={displayName}
            userId={userId}
            autoJoin={room.join}
            minimized={minimized}
            onToggleMinimize={() => setMinimized((m) => !m)}
            onClose={() => { setRoom(null); setMinimized(false) }}
            onSendPrescription={(booking) => {
              if (requestRxForBooking(booking)) setMinimized(true)
            }}
          />
        </div>
      )}
    </>,
    document.body,
  )
}
