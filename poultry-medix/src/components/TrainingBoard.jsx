import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, CheckCircle2, ClipboardCheck, ExternalLink, MapPin, Phone, Plus, Users, Video, X } from 'lucide-react'
import { DistrictSelect, UpazilaSelect } from './BdPlaceSelects.jsx'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import { requestSignIn } from '../lib/devAccess.js'
import { useTrainings } from '../lib/useTrainings.js'
import { resolveDistrictRecord, resolveUpazilaRecord } from '../data/bangladeshLocations.js'
import {
  TRAINING_AUDIENCES,
  TRAINING_KINDS,
  boardEvents,
  dhakaParts,
  readRegistrationForm,
  readTrainingForm,
  registrationState,
  trainingPhase,
  trainingRecord,
  trainingText,
  trainingWhen,
} from '../lib/trainingEvents.js'
import './TrainingBoard.css'

const digits = (value, bn) => (bn ? String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : String(value))
const placeName = (row, saved, bn) => (row ? (bn ? row.nameBn : row.nameEn) : saved || '')
const districtText = (district, bn) => placeName(resolveDistrictRecord(district), district, bn)
const upazilaText = (district, upazila, bn) => placeName(resolveUpazilaRecord(district, upazila), upazila, bn)
/** The site behind an outside link, so the reader sees where it goes. */
function siteOf(url) {
  try {
    return ` (${new URL(url).hostname})`
  } catch {
    return ''
  }
}
const ANSWERS = {
  sign_in: 'trCode_sign_in', not_allowed: 'trCode_not_allowed', closed: 'trCode_closed', audience: 'trCode_audience',
  cancelled: 'trCode_cancelled', past: 'trErrDate', too_many: 'trCode_too_many',
  network: 'trCode_network', not_ready: 'trCode_not_ready', name: 'trErrName', phone: 'trErrPhone', invalid: 'trCode_invalid',
}
const answerText = (t, code) => t(ANSWERS[code] || 'trCode_failed')

/** The event's own picture. Without internet, or when it cannot be read, nothing is shown in its place. */
function Picture({ url }) {
  const [failed, setFailed] = useState(false)
  return url && !failed ? <img className="tr-picture" src={url} alt="" loading="lazy" onError={() => setFailed(true)} /> : null
}

function durationText(minutes, bn, t) {
  if (minutes < 60) return t('trMinutes', { count: digits(minutes, bn) })
  const hours = Math.round(minutes / 6) / 10
  return hours >= 48 ? t('trDays', { count: digits(Math.round(hours / 24), bn) }) : t('trHours', { count: digits(hours, bn) })
}

function placeText(event, bn, t) {
  if (event.mode === 'online') return t('trOnline')
  return [event.venue, upazilaText(event.district, event.upazila, bn), districtText(event.district, bn)].filter(Boolean).join(', ')
}

/** [label key, number] of what was written down after the event. */
const recordCounts = (record) => [['trRecRegistered', record?.registered], ['trRecAttended', record?.attended], ['trRecCertificates', record?.certificates]].filter(([, n]) => Number.isInteger(n))

function Dialog({ title, onClose, closeLabel, children }) {
  useEffect(() => {
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = before
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])
  return createPortal(
    <div className="ulo-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="ulo-modal-panel" role="dialog" aria-modal="true" aria-label={title}>
        <header className="ulo-modal-header">
          <h2>{title}</h2>
          <button type="button" className="ulo-modal-close" aria-label={closeLabel} onClick={onClose}><X size={16} aria-hidden="true" /></button>
        </header>
        <div className="ulo-modal-body tr-dialog">{children}</div>
      </section>
    </div>,
    document.body
  )
}

function Field({ label, error, wide, children }) {
  return (
    <div className={`surveillance-field${wide ? ' tr-wide' : ''}`}>
      <span>{label}</span>
      {children}
      {error && <small className="tr-error" role="alert">{error}</small>}
    </div>
  )
}

function RegisterForm({ onSubmit }) {
  const { t, language } = useLanguage()
  const { profile } = useUser()
  const [form, setForm] = useState({ name: profile?.full_name || '', phone: '', district: profile?.district || '', upazila: profile?.upazila || '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))

  async function submit(event) {
    event.preventDefault()
    const read = readRegistrationForm(form)
    setErrors(read.errors || {})
    if (read.errors) return
    setBusy(true)
    await onSubmit(read.values)
    setBusy(false)
  }

  return (
    <form className="tr-box" onSubmit={submit} noValidate>
      <strong>{t('trRegisterHeading')}</strong>
      <div className="surveillance-form-grid">
        <Field label={t('trName')} error={errors.name && t(errors.name)}>
          <input aria-label={t('trName')} value={form.name} maxLength={120} autoComplete="name" onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label={t('trPhone')} error={errors.phone && t(errors.phone)}>
          <input aria-label={t('trPhone')} value={form.phone} maxLength={20} inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" onChange={(e) => set({ phone: e.target.value })} />
        </Field>
        <Field label={t('trDistrict')} error={errors.place && t(errors.place)}>
          <DistrictSelect id="tr-reg-district" value={form.district} language={language} t={t} onChange={(district) => set({ district, upazila: '' })} />
        </Field>
        <Field label={t('trUpazila')}>
          <UpazilaSelect id="tr-reg-upazila" district={form.district} value={form.upazila} language={language} t={t} onChange={(upazila) => set({ upazila })} />
        </Field>
      </div>
      <p className="tr-note">{t('trPrivacy')}</p>
      <button type="submit" className="pmx-primary-submit-btn" disabled={busy}>
        <CheckCircle2 size={15} aria-hidden="true" />
        <span>{busy ? t('trSending') : t('trConfirmBtn')}</span>
      </button>
    </form>
  )
}

function Attendees({ api, eventId }) {
  const { t, language } = useLanguage()
  const bn = language === 'bn'
  const [result, setResult] = useState(null)
  useEffect(() => {
    let live = true
    api.attendees(eventId).then((res) => { if (live) setResult(res) })
    return () => { live = false }
  }, [api, eventId])
  if (!result) return <p className="tr-note">{t('trLoading')}</p>
  if (!result.ok) return <p className="tr-error" role="alert">{answerText(t, result.code)}</p>
  if (!result.rows.length) return <p className="tr-note">{t('trNoAttendees')}</p>
  return (
    <ul className="tr-attendees">
      {result.rows.map((row) => (
        <li key={row.code}>
          <span>
            <strong>{row.name}</strong>
            <small>{[t(`trRole_${row.role}`), upazilaText(row.district, row.upazila, bn), districtText(row.district, bn)].filter(Boolean).join(' · ')}</small>
          </span>
          <span>
            <a href={`tel:${row.phone}`}>{digits(row.phone, bn)}</a>
            <small>{row.code}</small>
          </span>
        </li>
      ))}
    </ul>
  )
}

function Details({ event, trainings, now, onEdit, onClose }) {
  const { t, language } = useLanguage()
  const bn = language === 'bn'
  const { api, role, signedIn, refresh } = trainings
  const [message, setMessage] = useState('')
  const [asking, setAsking] = useState(false)
  const [showPeople, setShowPeople] = useState(false)
  const state = registrationState(event, role, now)
  const phase = trainingPhase(event, now)
  const record = trainingRecord(event, bn, now)
  const outside = event.registration_url // registration on the organiser's own page takes the place of the form here
  const reason = { closed: 'trClosed', not_for_you: 'trNotForYou' }[state]

  async function run(call) {
    setMessage('')
    const res = await call
    if (!res.ok) setMessage(answerText(t, res.code))
    setAsking(false)
    await refresh()
  }

  return (
    <Dialog title={trainingText(event, 'title', bn)} onClose={onClose} closeLabel={t('close')}>
      {phase === 'cancelled' && <p className="tr-error" role="status">{t('trCancelledInfo')}</p>}
      <Picture url={event.image_url} />
      {record && (
        <section className="tr-box" aria-label={t('trRecord')}>
          <strong>{t('trRecord')}</strong>
          <dl className="tr-counts">
            {recordCounts(record).map(([key, n]) => <div key={key}><dt>{t(key)}</dt><dd>{digits(n, bn)}</dd></div>)}
          </dl>
          {record.note && <p>{record.note}</p>}
        </section>
      )}
      <dl className="tr-facts">
        <dt>{t('trWhen')}</dt><dd>{trainingWhen(event.starts_at, bn)} · {durationText(event.duration_minutes, bn, t)}</dd>
        <dt>{t('trWhere')}</dt><dd>{placeText(event, bn, t)}</dd>
        <dt>{t('trFor')}</dt><dd>{event.audience.map((r) => t(`trRole_${r}`)).join(', ')}</dd>
        <dt>{t('trOrganizer')}</dt><dd>{event.organizer}</dd>
        <dt>{t('trFee')}</dt><dd>{event.fee_bdt ? `৳ ${digits(event.fee_bdt, bn)} · ${t('trFeeNote')}` : t('trFree')}</dd>
        {!outside && <><dt>{t('trSeats')}</dt><dd>{t('trSeatsOpen', { taken: digits(event.registered, bn) })}</dd></>}
        {event.register_by && <><dt>{t('trDeadline')}</dt><dd>{trainingWhen(event.register_by, bn)}</dd></>}
        {event.contact_phone && <><dt>{t('trContact')}</dt><dd><a href={`tel:${event.contact_phone}`}><Phone size={12} aria-hidden="true" /> {digits(event.contact_phone, bn)}</a></dd></>}
      </dl>
      {outside && state === 'open' && (
        <a className="pmx-primary-submit-btn" href={outside} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={15} aria-hidden="true" />
          <span>{t('trOutsideRegister')}{siteOf(outside)}</span>
        </a>
      )}
      <p className="tr-details">{trainingText(event, 'details', bn)}</p>

      {state === 'confirmed' && (
        <div className="tr-box is-confirmed" role="status">
          <strong>{t('trConfirmedTitle')}</strong>
          <p>{t(event.mode === 'online' ? 'trConfirmedOnline' : 'trConfirmedOffline')}</p>
          <p>{t('trYourCode')}: <b className="tr-code">{event.my_code}</b></p>
          {event.mode === 'online' && (event.join_url
            ? <a className="pmx-primary-submit-btn" href={event.join_url} target="_blank" rel="noopener noreferrer"><Video size={15} aria-hidden="true" /><span>{t('trJoin')}</span></a>
            : <p className="tr-note">{t('trNoJoinYet')}</p>)}
          {phase === 'upcoming' && (asking ? (
            <div className="tr-row">
              <span>{t('trWithdrawAsk')}</span>
              <button type="button" className="pmx-secondary-btn" onClick={() => run(api.cancel(event.id))}>{t('trWithdrawYes')}</button>
              <button type="button" className="pmx-secondary-btn" onClick={() => setAsking(false)}>{t('trKeep')}</button>
            </div>
          ) : <button type="button" className="tr-link-btn" onClick={() => setAsking(true)}>{t('trWithdraw')}</button>)}
        </div>
      )}
      {state === 'open' && !outside && (signedIn
        ? <RegisterForm onSubmit={(values) => run(api.register(event.id, values))} />
        : <button type="button" className="pmx-primary-submit-btn" onClick={() => { onClose(); requestSignIn('training') }}>{t('trSignIn')}</button>)}
      {reason && phase !== 'cancelled' && <p className="tr-note">{t(reason)}</p>}
      {message && <p className="tr-error" role="alert">{message}</p>}

      {event.can_manage && (
        <div className="tr-box">
          <strong>{t('trManage')}</strong>
          <div className="tr-row">
            <button type="button" className="pmx-secondary-btn" onClick={() => setShowPeople((v) => !v)}><Users size={14} aria-hidden="true" /><span>{t('trPeople')}</span></button>
            {phase !== 'ended' && <button type="button" className="pmx-secondary-btn" onClick={onEdit}>{t('trEdit')}</button>}
            {phase !== 'ended' && (
              <button type="button" className="pmx-secondary-btn" onClick={() => run(api.setStatus(event.id, phase === 'cancelled' ? 'published' : 'cancelled'))}>
                {t(phase === 'cancelled' ? 'trRepublish' : 'trCancelEvent')}
              </button>
            )}
          </div>
          {showPeople && <Attendees api={api} eventId={event.id} />}
        </div>
      )}
    </Dialog>
  )
}

const EMPTY_FORM = {
  kind: 'training', audience: ['farmer'], title_bn: '', title_en: '', details_bn: '', details_en: '', organizer: '', contact_phone: '', mode: 'online', venue: '',
  district: '', upazila: '', join_url: '', registration_url: '', date: '', time: '19:00', hours: '1.5', register_date: '', fee_bdt: '',
}

function formOf(event) {
  const start = dhakaParts(event.starts_at)
  return {
    ...EMPTY_FORM,
    ...Object.fromEntries(Object.keys(EMPTY_FORM).filter((key) => event[key] !== undefined && event[key] !== null).map((key) => [key, event[key]])),
    ...start,
    hours: String(Math.round(event.duration_minutes / 0.6) / 100),
    register_date: dhakaParts(event.register_by).date,
    fee_bdt: event.fee_bdt ? String(event.fee_bdt) : '',
  }
}

function PostForm({ event, trainings, onSaved, onClose }) {
  const { t, language } = useLanguage()
  const { profile } = useUser()
  const [form, setForm] = useState(() => (event ? formOf(event) : { ...EMPTY_FORM, organizer: profile?.full_name || '' }))
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))
  const err = (field) => errors[field] && t(errors[field])
  const input = (field, label, props = {}) => (
    <Field label={t(label)} error={err(field)}>
      <input aria-label={t(label)} value={form[field]} onChange={(e) => set({ [field]: e.target.value })} {...props} />
    </Field>
  )
  const area = (field, label) => (
    <Field label={t(label)} error={err(field)} wide>
      <textarea aria-label={t(label)} rows={4} maxLength={4000} value={form[field]} onChange={(e) => set({ [field]: e.target.value })} />
    </Field>
  )

  async function submit(e) {
    e.preventDefault()
    const read = readTrainingForm(form)
    setErrors(read.errors || {})
    setMessage(read.errors ? t('trFixErrors') : '')
    if (read.errors) return
    setBusy(true)
    const res = await trainings.api.save(event?.id || '', read.event)
    setBusy(false)
    if (res.ok) onSaved(res.id)
    else setMessage(answerText(t, res.code))
  }

  return (
    <Dialog title={t(event ? 'trEditTitle' : 'trPostTitle')} onClose={onClose} closeLabel={t('close')}>
      <form className="tr-dialog" onSubmit={submit} noValidate>
        <Field label={t('trKind')}>
          <div className="tr-row" role="group" aria-label={t('trKind')}>
            {TRAINING_KINDS.map((kind) => <button key={kind} type="button" className="tr-chip" aria-pressed={form.kind === kind} onClick={() => set({ kind })}>{t(`trKind_${kind}`)}</button>)}
          </div>
        </Field>
        <Field label={t('trForWhom')} error={err('audience')}>
          <div className="tr-row" role="group" aria-label={t('trForWhom')}>
            {TRAINING_AUDIENCES.map((r) => (
              <button key={r} type="button" className="tr-chip" aria-pressed={form.audience.includes(r)} onClick={() => set({ audience: form.audience.includes(r) ? form.audience.filter((x) => x !== r) : [...form.audience, r] })}>{t(`trRole_${r}`)}</button>
            ))}
          </div>
        </Field>
        <div className="surveillance-form-grid">
          {input('title_bn', 'trTitleBn', { maxLength: 160 })}
          {input('title_en', 'trTitleEn', { maxLength: 160 })}
          {area('details_bn', 'trDetailsBn')}
          {area('details_en', 'trDetailsEn')}
          {input('organizer', 'trOrganizer', { maxLength: 120 })}
          {input('contact_phone', 'trContactOptional', { inputMode: 'tel', maxLength: 20 })}
          {input('date', 'trDate', { type: 'date' })}
          {input('time', 'trTime', { type: 'time' })}
          {input('hours', 'trHoursField', { inputMode: 'decimal', maxLength: 6 })}
          {input('register_date', 'trRegisterDate', { type: 'date' })}
          {input('fee_bdt', 'trFeeField', { inputMode: 'numeric', maxLength: 7 })}
        </div>
        <Field label={t('trWhere')}>
          <div className="tr-row" role="group" aria-label={t('trWhere')}>
            {[['online', 'trOnline'], ['offline', 'trOffline']].map(([mode, label]) => <button key={mode} type="button" className="tr-chip" aria-pressed={form.mode === mode} onClick={() => set({ mode })}>{t(label)}</button>)}
          </div>
        </Field>
        <div className="surveillance-form-grid">
          {form.mode === 'online' ? input('join_url', 'trJoinUrl', { inputMode: 'url', maxLength: 500, placeholder: 'https://' }) : (
            <>
              {input('venue', 'trVenue', { maxLength: 200 })}
              <Field label={t('trDistrict')} error={err('place')}>
                <DistrictSelect id="tr-post-district" value={form.district} language={language} t={t} onChange={(district) => set({ district, upazila: '' })} />
              </Field>
              <Field label={t('trUpazila')}>
                <UpazilaSelect id="tr-post-upazila" district={form.district} value={form.upazila} language={language} t={t} onChange={(upazila) => set({ upazila })} />
              </Field>
            </>
          )}
          {input('registration_url', 'trOutsideLinkField', { inputMode: 'url', maxLength: 500, placeholder: 'https://' })}
        </div>
        {message && <p className="tr-error" role="alert">{message}</p>}
        <button type="submit" className="pmx-primary-submit-btn" disabled={busy}>{busy ? t('trSending') : t(event ? 'trSaveBtn' : 'trPublishBtn')}</button>
      </form>
    </Dialog>
  )
}

/** Trainings, workshops, seminars and courses: news, details and registration. Free Seminar and Vet Circle show the same one. */
export default function TrainingBoard({ openId = '', onOpened }) {
  const { t, language } = useLanguage()
  const bn = language === 'bn'
  const trainings = useTrainings()
  const { rows, status, code, canPost, role, refresh } = trainings
  const [show, setShow] = useState('all')
  const [openedId, setOpenedId] = useState('')
  const [posting, setPosting] = useState(null) // null | 'new' | event
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const board = useMemo(() => boardEvents(rows, role, now), [rows, role, now])
  const listed = show === 'mine' ? board.filter((e) => e.my_status === 'confirmed') : board
  const opened = rows.find((e) => e.id === (openedId || openId))
  const closeDetails = () => { setOpenedId(''); onOpened?.() }

  return (
    <section className="tr-board" aria-labelledby="training-board-title">
      <header className="tr-head">
        <div>
          <h2 id="training-board-title">{t('trBoardTitle')}</h2>
          <p>{t('trBoardSub')}</p>
        </div>
        {canPost && <button type="button" className="pmx-primary-submit-btn" onClick={() => setPosting('new')}><Plus size={15} aria-hidden="true" /><span>{t('trPostBtn')}</span></button>}
      </header>
      <div className="tr-row" role="group" aria-label={t('trBoardTitle')}>
        {[['all', 'trShowAll'], ['mine', 'trShowMine']].map(([value, label]) => <button key={value} type="button" className="tr-chip" aria-pressed={show === value} onClick={() => setShow(value)}>{t(label)}</button>)}
      </div>
      {status === 'error' && <p className="tr-note" role="status">{answerText(t, code)}{rows.length > 0 && ` ${t('trKeptList')}`}</p>}
      {status === 'loading' && !rows.length && <p className="tr-note">{t('trLoading')}</p>}
      {status === 'ready' && !listed.length && <p className="pm-empty-state">{t(show === 'mine' ? 'trEmptyMine' : 'trEmpty')}</p>}
      <div className="tr-grid">
        {listed.map((event) => {
          const phase = trainingPhase(event, now)
          const state = registrationState(event, role, now)
          const counts = recordCounts(trainingRecord(event, bn, now))
          return (
            <article key={event.id} className={`tr-card${phase === 'ended' || phase === 'cancelled' ? ' is-over' : ''}`}>
              <div className="tr-row">
                <span className="tr-badge">{t(`trKind_${event.kind}`)}</span>
                {phase !== 'upcoming' && <span className={`tr-badge is-${phase}`}>{t(`trPhase_${phase}`)}</span>}
                {state === 'confirmed' && <span className="tr-badge is-confirmed">{t('trSeatConfirmed')}</span>}
              </div>
              <Picture url={event.image_url} />
              <h3>{trainingText(event, 'title', bn)}</h3>
              <p><CalendarDays size={13} aria-hidden="true" /> {trainingWhen(event.starts_at, bn)}</p>
              <p><MapPin size={13} aria-hidden="true" /> {placeText(event, bn, t)}</p>
              <p><Users size={13} aria-hidden="true" /> {event.audience.map((r) => t(`trRole_${r}`)).join(', ')} · {event.fee_bdt ? `৳ ${digits(event.fee_bdt, bn)}` : t('trFree')}</p>
              {counts.length > 0 && <p><ClipboardCheck size={13} aria-hidden="true" /> {counts.map(([key, n]) => `${t(key)} ${digits(n, bn)}`).join(' · ')}</p>}
              <button type="button" className={state === 'open' ? 'pmx-primary-submit-btn' : 'pmx-secondary-btn'} onClick={() => setOpenedId(event.id)}>
                {t(state === 'open' ? 'trDetailsRegister' : 'trDetailsBtn')}
              </button>
            </article>
          )
        })}
      </div>
      {opened && !posting && <Details key={opened.id} event={opened} trainings={trainings} now={now} onEdit={() => setPosting(opened)} onClose={closeDetails} />}
      {posting && (
        <PostForm
          event={posting === 'new' ? null : posting}
          trainings={trainings}
          onClose={() => setPosting(null)}
          onSaved={(id) => { setPosting(null); setOpenedId(id); refresh() }}
        />
      )}
    </section>
  )
}
