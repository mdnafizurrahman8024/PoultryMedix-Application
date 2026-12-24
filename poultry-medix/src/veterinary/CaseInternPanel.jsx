import { useState } from 'react'
import { FileSearch, UserRoundPlus } from 'lucide-react'
import { RETURN_NOTE_MAX, caseErrorKey, returnNoteError } from '../lib/internCases.js'

/**
 * On a paid consultation of the doctor: give the case to one of their own interns, choose whether
 * the intern may join the call, change it or take it back, and read the intern's notes and draft.
 */
export function CaseInternPanel({ callApi, bookingRef, assignment, interns, canAssign, t, onChanged, onReviewDraft }) {
  const [open, setOpen] = useState(false)
  const [internId, setInternId] = useState('')
  const [canJoin, setCanJoin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const assigned = Boolean(assignment?.internId)
  const pendingDraft = assignment?.rxStatus === 'pending_approval' ? assignment.rxCode : ''
  if (!canAssign && !assigned && !assignment?.notes) return null

  function openForm() {
    setInternId(assignment?.internId || (interns.length === 1 ? interns[0].id : ''))
    setCanJoin(assignment?.canJoinCall === true)
    setError('')
    setOpen(true)
  }

  async function send(nextId) {
    setBusy(true)
    setError('')
    const res = await callApi.vetAssignIntern(bookingRef, nextId, canJoin)
    setBusy(false)
    if (!res.ok) {
      setError(res.code)
      return
    }
    setOpen(false)
    await onChanged()
  }

  return (
    <div className="pmx-case-intern" data-case-intern={assignment?.internId || ''}>
      {assigned && (
        <p className="pmx-vet-consult-meta">
          <strong>{t('caseInternLine', { name: assignment.internName || t('roleInternVet') })}</strong>
          {' · '}
          {t(assignment.canJoinCall ? 'caseInternCanJoin' : 'caseInternNoCall')}
          {assignment.rxStatus === 'draft' && ` · ${t('caseState_returned')}`}
        </p>
      )}
      {assignment?.notes && (
        <details className="pmx-case-notes-details">
          <summary>{t('caseInternNotesTitle')}</summary>
          <p className="pmx-case-notes-text">{assignment.notes}</p>
        </details>
      )}
      {!open && (
        <div className="pmx-call-actions is-compact">
          {pendingDraft && (
            <button type="button" className="pmx-call-btn is-primary" data-action="review-intern-draft" onClick={() => onReviewDraft?.(pendingDraft)}>
              <FileSearch size={15} aria-hidden="true" />{t('caseReviewDraftBtn')}
            </button>
          )}
          {canAssign && (
            <button type="button" className="pmx-call-btn is-ghost" data-action="give-to-intern" onClick={openForm}>
              <UserRoundPlus size={15} aria-hidden="true" />{t(assigned ? 'caseInternChangeBtn' : 'caseGiveBtn')}
            </button>
          )}
        </div>
      )}
      {open && interns.length === 0 && (
        <>
          <small className="pmx-call-note">{t('caseNoInterns')}</small>
          <div className="pmx-call-actions is-compact">
            <button type="button" className="pmx-call-btn is-ghost" onClick={() => setOpen(false)}>{t('close')}</button>
          </div>
        </>
      )}
      {open && interns.length > 0 && (
        <div className="pmx-case-intern-form">
          <label>
            <span>{t('caseChooseIntern')}</span>
            <select value={internId} onChange={(event) => setInternId(event.target.value)}>
              <option value="" disabled>{t('caseChooseIntern')}</option>
              {interns.map((intern) => (
                <option key={intern.id} value={intern.id}>{[intern.name || t('roleInternVet'), intern.university].filter(Boolean).join(' · ')}</option>
              ))}
            </select>
          </label>
          <label className="pmx-case-check">
            <input type="checkbox" checked={canJoin} onChange={(event) => setCanJoin(event.target.checked)} />
            <span>{t('caseAllowCall')}</span>
          </label>
          <small className="pmx-call-note">{t('caseGiveHint')}</small>
          <div className="pmx-call-actions is-compact">
            <button type="button" className="pmx-call-btn is-primary" data-action="save-case-intern" disabled={busy || !internId} onClick={() => send(internId)}>
              {t(assigned ? 'caseSaveBtn' : 'caseGiveBtn')}
            </button>
            {assigned && (
              <button type="button" className="pmx-call-btn is-ghost" data-action="take-back-case" disabled={busy} onClick={() => send('')}>{t('caseTakeBackBtn')}</button>
            )}
            <button type="button" className="pmx-call-btn is-ghost" disabled={busy} onClick={() => setOpen(false)}>{t('cancel')}</button>
          </div>
        </div>
      )}
      {error && <small className="pmx-call-note is-error" role="alert">{t(caseErrorKey(error))}</small>}
    </div>
  )
}

/** While the doctor checks an intern's draft: send it back with a note instead of co-signing it. */
export function ReturnDraftForm({ t, onReturn }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!open) {
    return (
      <button type="button" className="pmx-call-btn is-ghost pmx-return-draft-btn" data-action="return-draft" onClick={() => setOpen(true)}>
        {t('caseReturnBtn')}
      </button>
    )
  }

  async function send() {
    const invalid = returnNoteError(note)
    if (invalid) {
      setError(invalid)
      return
    }
    setBusy(true)
    setError('')
    try {
      await onReturn(note)
    } catch (err) {
      setError(err.message || 'network')
      setBusy(false)
    }
  }

  return (
    <div className="pmx-case-intern-form" data-return-form>
      <label>
        <span>{t('caseReturnLabel')}</span>
        <textarea rows={3} maxLength={RETURN_NOTE_MAX} value={note} placeholder={t('caseReturnPlaceholder')} onChange={(event) => setNote(event.target.value)} />
      </label>
      {error && <small className="pmx-call-note is-error" role="alert">{t(caseErrorKey(error))}</small>}
      <div className="pmx-call-actions is-compact">
        <button type="button" className="pmx-call-btn is-primary" data-action="send-return" disabled={busy} onClick={send}>{t('caseReturnSendBtn')}</button>
        <button type="button" className="pmx-call-btn is-ghost" disabled={busy} onClick={() => setOpen(false)}>{t('cancel')}</button>
      </div>
    </div>
  )
}
