import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, DoorOpen, FilePen, MessageSquareWarning, NotebookPen, Video } from 'lucide-react'
import { CALL_POLL_MS, callWindowStatus, internCallActions, slotCountdown } from '../lib/consultCall.js'
import { CONSULT_RX_SENT_EVENT, openCallRoom } from '../lib/consultCallEvents.js'
import {
  CASE_NOTES_MAX,
  caseErrorKey,
  internCaseState,
  internCaseToRxBooking,
  returnedFieldDrafts,
  sortInternCases,
  withQueueDrafts,
} from '../lib/internCases.js'
import { toLocaleDigits } from '../lib/doctorsStore.js'
import { slotLabel } from './callRoomHelpers.js'
import './CallRoom.css'

/**
 * "My Cases" of an Intern Doctor: the paid consultations their supervising doctor gave them. The
 * intern writes the history, joins the call when the doctor allowed it, and drafts the prescription
 * for that booking. Drafts the doctor sent back (also field cases) are corrected from here.
 */
export default function InternCases({ callApi, queue, hasSupervisor, t, language, onWriteDraft, onOpenReturned }) {
  const [state, setState] = useState({ loaded: false, ok: true, code: '', rows: [] })
  const [nowMs, setNowMs] = useState(() => Date.now())

  const load = useCallback(async () => {
    if (!callApi) return
    const res = await callApi.internListMyCases()
    setNowMs(Date.now())
    // A failed refresh keeps the cases that are already on the screen.
    setState((prev) => ({ loaded: true, ok: res.ok, code: res.code, rows: res.ok ? res.rows : prev.rows }))
  }, [callApi])

  useEffect(() => {
    if (!callApi) return undefined
    const run = () => { load().catch(() => {}) }
    run()
    const unsubscribe = callApi.subscribe(run)
    const timer = window.setInterval(() => {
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

  const cases = useMemo(() => sortInternCases(withQueueDrafts(state.rows, queue)), [state.rows, queue])
  const fieldDrafts = useMemo(() => returnedFieldDrafts(queue), [queue])

  if (!callApi) return null

  return (
    <section id="pmx-intern-cases" className="pmx-vet-consults" aria-labelledby="pmx-intern-cases-title" data-intern-cases>
      <div className="pmx-vet-consults-head">
        <h3 id="pmx-intern-cases-title">{t('casesTitle')}</h3>
        <small>{t('casesSubtitle')}</small>
      </div>

      {fieldDrafts.map((item) => (
        <article key={item.rxCode} className="pmx-vet-consult-card" data-returned-draft={item.rxCode}>
          <div className="pmx-vet-consult-top">
            <strong>{item.prescription?.farmerName || item.prescription?.diagnosis || t('rxNotEntered')}</strong>
            <span className="pmx-room-code-pill">{item.rxCode}</span>
          </div>
          <ReturnedNote t={t} note={item.reviewNote} />
          <div className="pmx-call-actions is-compact">
            <button type="button" className="pmx-call-btn is-primary" data-action="correct-draft" onClick={() => onOpenReturned(item.rxCode)}>
              <FilePen size={15} aria-hidden="true" />{t('caseCorrectBtn')}
            </button>
          </div>
        </article>
      ))}

      {!state.loaded ? (
        <p className="pmx-call-note" role="status">{t('callLoading')}</p>
      ) : !state.ok && cases.length === 0 ? (
        <p className="pmx-call-note" role="status" data-cases-error={state.code}>{t(caseErrorKey(state.code))}</p>
      ) : cases.length === 0 ? (
        <p className="pmx-call-note" data-cases-empty>{t(hasSupervisor ? 'casesEmpty' : 'casesNoSupervisor')}</p>
      ) : (
        <ul className="pmx-vet-consults-list">
          {cases.map((item) => (
            <CaseCard
              key={item.bookingRef}
              item={item}
              callApi={callApi}
              nowMs={nowMs}
              t={t}
              language={language}
              onChanged={load}
              onWriteDraft={onWriteDraft}
              onOpenReturned={onOpenReturned}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function ReturnedNote({ t, note }) {
  if (!note) return null
  return (
    <p className="pmx-case-returned" data-review-note>
      <MessageSquareWarning size={15} aria-hidden="true" />
      <span><strong>{t('caseReturnedLabel')}</strong> {note}</span>
    </p>
  )
}

function CaseCard({ item, callApi, nowMs, t, language, onChanged, onWriteDraft, onOpenReturned }) {
  const caseState = internCaseState(item)
  const finished = caseState === 'approved'
  const doctorName = language === 'bn' ? (item.doctorNameBn || item.doctorName) : item.doctorName
  const countdown = slotCountdown(item.startsAt, nowMs)
  const canJoin = internCallActions({ ...item, role: 'intern' }, nowMs).includes('join')
  const windowOpen = callWindowStatus({ startsAt: item.startsAt, durationMins: item.durationMins, now: nowMs }) === 'open'
  const facts = [
    item.shedName || item.ownerName,
    item.species,
    item.flockSize ? t('caseBirds', { count: toLocaleDigits(item.flockSize, language) }) : '',
    item.flockAgeDays !== null ? t('callAgeDays', { count: toLocaleDigits(item.flockAgeDays, language) }) : '',
    [item.upazila, item.district].filter(Boolean).join(', '),
  ].filter(Boolean)

  return (
    <li className="pmx-vet-consult-card" data-intern-case={item.bookingRef} data-case-state={caseState}>
      <div className="pmx-vet-consult-top">
        <strong>{item.callerName || item.ownerName || t('farmer')}</strong>
        <span className={`pmx-call-chip is-case-${caseState}`}>{t(`caseState_${caseState}`)}</span>
      </div>
      <p className="pmx-call-slot">
        <CalendarClock size={13} aria-hidden="true" />
        <span>{slotLabel(item.startsAt, language)}</span>
        {countdown.phase === 'before' && !finished && countdown.ms < 3_600_000 && (
          <span className="pmx-call-chip">{t('caseStartsIn', { count: toLocaleDigits(Math.max(1, Math.ceil(countdown.ms / 60_000)), language) })}</span>
        )}
      </p>
      <p className="pmx-vet-consult-meta">{facts.join(' · ')}</p>
      {item.concern && <p className="pmx-vet-consult-concern">{item.concern}</p>}
      <p className="pmx-vet-consult-meta">{t('caseDoctorLine', { doctor: doctorName || '—', ref: item.bookingRef })}</p>
      {caseState === 'returned' && <ReturnedNote t={t} note={item.reviewNote} />}
      {!finished && <CaseNotes key={item.notesAt} item={item} callApi={callApi} t={t} language={language} onChanged={onChanged} />}
      {finished && item.notes && <p className="pmx-case-notes-text">{item.notes}</p>}
      <div className="pmx-call-actions is-compact">
        {caseState === 'returned' && (
          <button type="button" className="pmx-call-btn is-primary" data-action="correct-draft" onClick={() => onOpenReturned(item.rxCode)}>
            <FilePen size={15} aria-hidden="true" />{t('caseCorrectBtn')}
          </button>
        )}
        {['new', 'notes'].includes(caseState) && (
          <button type="button" className="pmx-call-btn is-primary" data-action="write-draft" onClick={() => onWriteDraft(internCaseToRxBooking(item))}>
            <FilePen size={15} aria-hidden="true" />{t('caseWriteDraftBtn')}
          </button>
        )}
        {canJoin && (
          <button type="button" className="pmx-call-btn is-answer" data-action="intern-join-call" onClick={() => openCallRoom(item.bookingRef, { join: true })}>
            <Video size={15} aria-hidden="true" />{t('callJoinBtn')}
          </button>
        )}
        {!canJoin && item.canJoinCall && !finished && (
          <button type="button" className="pmx-call-btn is-ghost" data-action="open-call-room" onClick={() => openCallRoom(item.bookingRef)}>
            <DoorOpen size={15} aria-hidden="true" />{t('callRoomOpenBtn')}
          </button>
        )}
      </div>
      {!finished && !canJoin && (
        <small className="pmx-call-note">{t(!item.canJoinCall ? 'caseCallNotAllowed' : windowOpen ? 'caseCallWaitDoctor' : 'caseCallAllowed')}</small>
      )}
    </li>
  )
}

function CaseNotes({ item, callApi, t, language, onChanged }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(item.notes)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!open) {
    return (
      <div className="pmx-case-notes">
        {item.notes && <p className="pmx-case-notes-text">{item.notes}</p>}
        <button type="button" className="pmx-call-link" data-action="edit-case-notes" onClick={() => setOpen(true)}>
          <NotebookPen size={14} aria-hidden="true" /> {t(item.notes ? 'caseNotesEditBtn' : 'caseNotesAddBtn')}
        </button>
      </div>
    )
  }

  async function save() {
    setBusy(true)
    setError('')
    const res = await callApi.internSaveCaseNotes(item.bookingRef, value)
    setBusy(false)
    if (!res.ok) {
      setError(res.code)
      return
    }
    setOpen(false)
    await onChanged()
  }

  return (
    <div className="pmx-case-notes">
      <label>
        <span>{t('caseNotesLabel')}</span>
        <textarea
          rows={5}
          maxLength={CASE_NOTES_MAX}
          value={value}
          placeholder={t('caseNotesPlaceholder')}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <small className="pmx-call-note">{t('caseNotesHint', { count: toLocaleDigits(CASE_NOTES_MAX - value.length, language) })}</small>
      {error && <small className="pmx-call-note is-error" role="alert">{t(caseErrorKey(error))}</small>}
      <div className="pmx-call-actions is-compact">
        <button type="button" className="pmx-call-btn is-primary" data-action="save-case-notes" disabled={busy || !value.trim()} onClick={save}>{t('caseNotesSaveBtn')}</button>
        <button type="button" className="pmx-call-btn is-ghost" disabled={busy} onClick={() => { setValue(item.notes); setOpen(false) }}>{t('cancel')}</button>
      </div>
    </div>
  )
}
