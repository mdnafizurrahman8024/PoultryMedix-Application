import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Award, BookOpen, Camera, FilePenLine, Plus, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { requestSignIn } from '../lib/devAccess.js'
import { submitSuggestEditBatch } from '../lib/bookContributionsStore.js'
import { refreshPointsFromServer } from '../lib/pointsStore.js'
import { requestOpenPublicCredit } from '../lib/contributorCreditStore.js'
import { pluralKey } from '../lib/plural.js'
import {
  appendItem,
  checkProofPhoto,
  isSharedReferenceOn,
  manualItem,
  removeItem,
  setSharedReference,
  updateItem,
  updateSharedReference,
  validateDraft,
} from '../lib/suggestEditDraft.js'

const toBn = (value) => String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])

/** Reader sections a passage can belong to (keys as in the reader); clinical ones only for vet roles. */
const HANDBOOK_SECTIONS = [
  { key: 'overview', labelKey: 'handbookTabOverview' },
  { key: 'pathogenesis', labelKey: 'handbookPathogenesisHeading', clinical: true },
  { key: 'clinical_signs', labelKey: 'handbookTabSigns' },
  { key: 'pm_lesions', labelKey: 'handbookPmLesionsHeading', clinical: true },
  { key: 'farmer_guidelines', labelKey: 'handbookTabFarmerBiosecurity' },
  { key: 'example_rx', labelKey: 'handbookExampleRxLabel', clinical: true },
]

const FIELD_LABEL_KEYS = {
  chapter: 'suggestEditChapter',
  passage: 'suggestEditPassage',
  suggested: 'suggestEditSuggested',
  refTitle: 'suggestEditRefTitle',
  page: 'suggestEditPage',
}

/**
 * PoultryMedix Handbook "Suggest Edit" form (modal on desktop, bottom sheet on phones): a batch draft
 * of passages, each with its own correction, citation and optional proof photo. The draft lives in the
 * reader (persisted per user), so this form can be closed and reopened without losing anything.
 */
export default function SuggestEditForm({
  t,
  language,
  draft,
  onDraftChange,
  proofFiles,
  onProofFilesChange,
  chapters,
  clinicalUnlocked,
  currentChapter,
  focusItemId,
  profile,
  isDevGuest,
  onClose,
  onSubmitted,
}) {
  const isBn = language === 'bn'
  const num = (value) => (isBn ? toBn(value) : String(value))
  const listRef = useRef(null)
  const [showErrors, setShowErrors] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [proofErrors, setProofErrors] = useState({})

  const items = draft.items
  const sharedOn = isSharedReferenceOn(draft)
  const errors = useMemo(() => (showErrors ? validateDraft(draft) : []), [draft, showErrors])
  const errorsById = useMemo(() => new Map(errors.map((entry) => [entry.itemId, entry.missing])), [errors])
  const sections = HANDBOOK_SECTIONS.filter((section) => clinicalUnlocked || !section.clinical)
  const chapterTitle = (chapter) => (isBn ? (chapter?.title_bn || chapter?.title_en) : chapter?.title_en) || ''

  // Proof photo thumbnails (object URLs released when the photos change or the form closes).
  const proofUrls = useMemo(() => Object.fromEntries(Object.entries(proofFiles).map(([id, file]) => [id, URL.createObjectURL(file)])), [proofFiles])
  useEffect(() => () => Object.values(proofUrls).forEach((url) => URL.revokeObjectURL(url)), [proofUrls])

  // Opened from a selection: scroll to the passage that was just added.
  useEffect(() => {
    if (!focusItemId) return undefined
    const timer = window.setTimeout(() => {
      const card = listRef.current?.querySelector(`[data-se-item="${focusItemId}"]`)
      card?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      card?.querySelector('textarea[data-se-field="suggested"]')?.focus({ preventScroll: true })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [focusItemId])

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const patchItem = (id, patch) => onDraftChange(updateItem(draft, id, patch))

  function addPassage() {
    const item = manualItem({ chapterId: currentChapter?.id || '', chapterTitle: chapterTitle(currentChapter), lang: language })
    onDraftChange(appendItem(draft, item))
    window.setTimeout(() => {
      listRef.current?.querySelector(`[data-se-item="${item.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  function dropPassage(id) {
    onDraftChange(removeItem(draft, id))
    if (proofFiles[id]) {
      const next = { ...proofFiles }
      delete next[id]
      onProofFilesChange(next)
    }
  }

  function pickProof(id, file) {
    const problem = checkProofPhoto(file)
    setProofErrors((current) => ({ ...current, [id]: problem ? t(problem === 'size' ? 'suggestEditProofSizeError' : 'suggestEditProofTypeError') : '' }))
    if (!file || problem) return
    onProofFilesChange({ ...proofFiles, [id]: file })
  }

  function clearProof(id) {
    const next = { ...proofFiles }
    delete next[id]
    onProofFilesChange(next)
  }

  function missingMessage(entry) {
    const fields = entry.missing.map((key) => t(FIELD_LABEL_KEYS[key] || key)).join(', ')
    return t('suggestEditMissing', { n: num(entry.index + 1), fields })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    setFormError('')
    const problems = validateDraft(draft)
    if (problems.length) {
      setShowErrors(true)
      const first = problems[0]
      if (first.itemId) listRef.current?.querySelector(`[data-se-item="${first.itemId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
    // A real submission needs an account; the Dev Guest (local-test bypass) saves on this device.
    if (!isDevGuest && !profile?.id) {
      requestSignIn('handbook')
      setFormError(t('suggestEditSignIn'))
      return
    }
    setSubmitting(true)
    const result = await submitSuggestEditBatch({
      supabaseClient: supabase,
      userId: profile?.id || '',
      isDevGuest,
      draft,
      proofFiles,
      language,
    })
    setSubmitting(false)
    if (result.ok) {
      if (!result.local && profile?.id) refreshPointsFromServer(supabase, { userId: profile.id, language })
      onSubmitted(result)
      return
    }
    if (result.code === 'invalid') {
      setShowErrors(true)
      return
    }
    if (result.code === 'signin') {
      requestSignIn('handbook')
      setFormError(t('suggestEditSignIn'))
      return
    }
    setFormError(t(result.code === 'schema' ? 'suggestEditServerNotReady' : 'suggestEditSubmitError'))
  }

  const fieldInvalid = (id, key) => Boolean(errorsById.get(id)?.includes(key))

  return createPortal(
    <div
      className="pmx-modal-backdrop pmx-se-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section className="pmx-hb-contrib-modal pmx-se-modal" role="dialog" aria-modal="true" aria-labelledby="pmx-se-title" data-hb="suggest-edit-form">
        <header className="pmx-modal-header pmx-se-header">
          <div>
            <span className="pmx-hb-contrib-modal-pill">
              <Award size={12} aria-hidden="true" />
              <span>{t('suggestEditPointsNote')}</span>
            </span>
            <button type="button" className="pmx-se-credit-link" data-se="credit-link" onClick={requestOpenPublicCredit}>
              {t('creditHowAppearsLink')}
            </button>
            <h3 id="pmx-se-title"><FilePenLine size={17} aria-hidden="true" /> {t('suggestEditTitle')}</h3>
            <p className="pmx-se-intro">{t('suggestEditIntro')}</p>
          </div>
          <button type="button" className="pmx-modal-close" onClick={onClose} aria-label={t('close')} title={t('close')}>
            <X size={18} />
          </button>
        </header>

        <form className="pmx-hb-contrib-form pmx-se-form" onSubmit={handleSubmit} noValidate>
          {items.length >= 2 && (
            <div className="pmx-se-shared" data-se="shared-ref">
              <label className="pmx-se-toggle">
                <input
                  type="checkbox"
                  role="switch"
                  data-se="shared-ref-toggle"
                  checked={sharedOn}
                  onChange={(event) => onDraftChange(setSharedReference(draft, event.target.checked))}
                />
                <span>{t('suggestEditSharedToggle')}</span>
              </label>
              {sharedOn && (
                <div className="pmx-se-shared-fields">
                  <label className="pmx-hb-field-label">
                    <span>{t('suggestEditRefTitle')} *</span>
                    <input
                      type="text"
                      data-se-field="shared-ref-title"
                      maxLength={300}
                      value={draft.shared.refTitle}
                      aria-invalid={errors.some((entry) => entry.missing.includes('refTitle')) || undefined}
                      onChange={(event) => onDraftChange(updateSharedReference(draft, { refTitle: event.target.value }))}
                    />
                  </label>
                  <label className="pmx-hb-field-label">
                    <span>{t('suggestEditRefAuthor')} <em className="pmx-se-muted">{t('suggestEditRecommended')}</em></span>
                    <input
                      type="text"
                      data-se-field="shared-ref-author"
                      maxLength={300}
                      value={draft.shared.refAuthor}
                      onChange={(event) => onDraftChange(updateSharedReference(draft, { refAuthor: event.target.value }))}
                    />
                  </label>
                  <small className="pmx-se-muted">{t('suggestEditSharedHint')}</small>
                </div>
              )}
            </div>
          )}

          {items.length === 0 && <p className="pmx-se-empty">{t('suggestEditEmpty')}</p>}

          <ol className="pmx-se-list" ref={listRef}>
            {items.map((item, index) => {
              const missing = errorsById.get(item.id) || []
              const sectionLabel = item.sectionLabel || (item.sectionKey ? t(HANDBOOK_SECTIONS.find((s) => s.key === item.sectionKey)?.labelKey || '') : '')
              return (
                <li key={item.id} className={`pmx-se-item${missing.length ? ' has-error' : ''}`} data-se-item={item.id} data-se-source={item.source}>
                  <div className="pmx-se-item-head">
                    <strong>{t('suggestEditPassageN', { n: num(index + 1) })}</strong>
                    <button type="button" className="pmx-hb-drawer-del" data-se="remove-passage" onClick={() => dropPassage(item.id)} aria-label={`${t('suggestEditRemovePassage')} ${num(index + 1)}`} title={t('suggestEditRemovePassage')}>
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <div className="pmx-se-location">
                    <span className="pmx-se-label"><BookOpen size={13} aria-hidden="true" /> {t('suggestEditLocation')}</span>
                    {item.source === 'selection' ? (
                      <p className="pmx-se-location-line" data-se="location-line">
                        {t('suggestEditLocationLine', {
                          chapter: item.chapterTitle,
                          section: sectionLabel || '—',
                          start: num(item.startOffset ?? 0),
                          end: num(item.endOffset ?? 0),
                        })}
                      </p>
                    ) : (
                      <div className="pmx-se-row">
                        <label className="pmx-hb-field-label">
                          <span>{t('suggestEditChapter')} *</span>
                          <select
                            data-se-field="chapter"
                            value={item.chapterId}
                            aria-invalid={fieldInvalid(item.id, 'chapter') || undefined}
                            onChange={(event) => {
                              const chapter = chapters.find((ch) => ch.id === event.target.value)
                              patchItem(item.id, { chapterId: event.target.value, chapterTitle: chapterTitle(chapter) })
                            }}
                          >
                            <option value="">{t('suggestEditChooseChapter')}</option>
                            {chapters.map((ch) => <option key={ch.id} value={ch.id}>{chapterTitle(ch)}</option>)}
                          </select>
                        </label>
                        <label className="pmx-hb-field-label">
                          <span>{t('suggestEditSection')}</span>
                          <select
                            data-se-field="section"
                            value={item.sectionKey}
                            onChange={(event) => {
                              const section = sections.find((s) => s.key === event.target.value)
                              patchItem(item.id, { sectionKey: event.target.value, sectionLabel: section ? t(section.labelKey) : '' })
                            }}
                          >
                            <option value="">{t('suggestEditAnySection')}</option>
                            {sections.map((s) => <option key={s.key} value={s.key}>{t(s.labelKey)}</option>)}
                          </select>
                        </label>
                      </div>
                    )}
                  </div>

                  <label className="pmx-hb-field-label">
                    <span>{t('suggestEditPassage')} *</span>
                    <textarea
                      rows={3}
                      maxLength={4000}
                      data-se-field="passage"
                      value={item.passageText}
                      aria-invalid={fieldInvalid(item.id, 'passage') || undefined}
                      onChange={(event) => patchItem(item.id, { passageText: event.target.value })}
                    />
                  </label>
                  <label className="pmx-hb-field-label">
                    <span>{t('suggestEditSuggested')} *</span>
                    <textarea
                      rows={3}
                      maxLength={4000}
                      data-se-field="suggested"
                      placeholder={t('suggestEditSuggestedHint')}
                      value={item.suggestedText}
                      aria-invalid={fieldInvalid(item.id, 'suggested') || undefined}
                      onChange={(event) => patchItem(item.id, { suggestedText: event.target.value })}
                    />
                  </label>

                  {!sharedOn && (
                    <>
                      <label className="pmx-hb-field-label">
                        <span>{t('suggestEditRefTitle')} *</span>
                        <input
                          type="text"
                          maxLength={300}
                          data-se-field="ref-title"
                          value={item.refTitle}
                          aria-invalid={fieldInvalid(item.id, 'refTitle') || undefined}
                          onChange={(event) => patchItem(item.id, { refTitle: event.target.value })}
                        />
                      </label>
                      <label className="pmx-hb-field-label">
                        <span>{t('suggestEditRefAuthor')} <em className="pmx-se-muted">{t('suggestEditRecommended')}</em></span>
                        <input
                          type="text"
                          maxLength={300}
                          data-se-field="ref-author"
                          value={item.refAuthor}
                          onChange={(event) => patchItem(item.id, { refAuthor: event.target.value })}
                        />
                      </label>
                    </>
                  )}

                  <div className="pmx-se-row is-short">
                    {[
                      ['refPage', 'suggestEditPage', 'page', true],
                      ['refPara', 'suggestEditPara', 'para', false],
                      ['refLine', 'suggestEditLine', 'line', false],
                    ].map(([field, labelKey, dataKey, required]) => (
                      <label className="pmx-hb-field-label" key={field}>
                        <span>{t(labelKey)}{required ? ' *' : ''}</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={20}
                          data-se-field={dataKey}
                          value={item[field]}
                          aria-invalid={(required && fieldInvalid(item.id, 'page')) || undefined}
                          onChange={(event) => patchItem(item.id, { [field]: event.target.value })}
                        />
                      </label>
                    ))}
                  </div>

                  <label className="pmx-hb-field-label">
                    <span>{t('suggestEditNotes')}</span>
                    <textarea
                      rows={2}
                      maxLength={2000}
                      data-se-field="notes"
                      value={item.notes}
                      onChange={(event) => patchItem(item.id, { notes: event.target.value })}
                    />
                  </label>

                  <div className="pmx-hb-field-label">
                    <span>{t('suggestEditProof')}</span>
                    {proofFiles[item.id] ? (
                      <div className="pmx-hb-upload-preview" data-se="proof-preview">
                        <img src={proofUrls[item.id]} alt="" />
                        <small>{proofFiles[item.id].name}</small>
                        <button type="button" className="pmx-hb-tool-btn" onClick={() => clearProof(item.id)}>
                          <X size={13} aria-hidden="true" />
                          <span>{t('suggestEditProofRemove')}</span>
                        </button>
                      </div>
                    ) : (
                      <label className="pmx-hb-upload-drop">
                        <Camera size={16} aria-hidden="true" />
                        <span>{t('suggestEditProofHint')}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          data-se-field="proof"
                          onChange={(event) => {
                            pickProof(item.id, event.target.files?.[0] || null)
                            event.target.value = ''
                          }}
                        />
                      </label>
                    )}
                    {proofErrors[item.id] && <small className="pmx-hb-form-error" role="alert">{proofErrors[item.id]}</small>}
                  </div>

                  {missing.length > 0 && <p className="pmx-hb-form-error" role="alert">{missingMessage({ index, missing })}</p>}
                </li>
              )
            })}
          </ol>

          <div className="pmx-se-add">
            <button type="button" className="pmx-hb-tool-btn" data-se="add-passage" onClick={addPassage}>
              <Plus size={14} aria-hidden="true" />
              <span>{t('suggestEditAddPassage')}</span>
            </button>
            <small className="pmx-se-muted">{t('suggestEditAddHelper')}</small>
          </div>

          {formError && <p className="pmx-hb-form-error" role="alert" data-se="form-error">{formError}</p>}

          {confirmDiscard ? (
            <div className="pmx-se-confirm" role="alertdialog" aria-label={t('suggestEditDiscard')}>
              <p>{t('suggestEditDiscardConfirm')}</p>
              <div className="pmx-hb-modal-footer">
                <button type="button" className="pmx-hb-tool-btn" onClick={() => setConfirmDiscard(false)}>{t('cancel')}</button>
                <button
                  type="button"
                  className="pmx-hb-tool-btn is-danger"
                  data-se="discard-confirm"
                  onClick={() => {
                    setConfirmDiscard(false)
                    setShowErrors(false)
                    onProofFilesChange({})
                    onDraftChange({ items: [], sharedRef: null, shared: { refTitle: '', refAuthor: '' } })
                  }}
                >
                  {t('suggestEditDiscardYes')}
                </button>
              </div>
            </div>
          ) : (
            <div className="pmx-hb-modal-footer pmx-se-footer">
              <button type="button" className="pmx-hb-tool-btn" data-se="discard" disabled={items.length === 0} onClick={() => setConfirmDiscard(true)}>
                <Trash2 size={14} aria-hidden="true" />
                <span>{t('suggestEditDiscard')}</span>
              </button>
              <button type="submit" className="pmx-primary-submit-btn" data-se="submit" disabled={submitting || items.length === 0}>
                {submitting ? t('pleaseWait') : t(pluralKey('suggestEditSubmit', items.length, language), { n: num(items.length) })}
              </button>
            </div>
          )}
        </form>
      </section>
    </div>,
    document.body
  )
}
