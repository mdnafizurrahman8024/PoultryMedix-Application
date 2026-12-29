import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CalendarDays, ChartNoAxesColumn, CircleHelp, Clock, ExternalLink, Eye, Frown, HeartPulse, Hospital, Meh, MessageCircle, Phone, Smile, Star, TriangleAlert, Video, X } from 'lucide-react'
import {
  ASK_STATES, CARE_DAYS, CHECKED, DEATHS, FEED, RATING_TICKS, STATE_LABEL,
  canRate, careChanged, carePromptText, deadCount, fetchCareResults, followupsOn, keepCheckAnswer, neverAsk, needsHelp, putAside, setFollowupsOn,
} from '../lib/careFollowup.js'
import { supabase } from '../lib/supabase.js'
import { CALL_POLL_MS, callErrorKey } from '../lib/consultCall.js'
import { openCallRoom } from '../lib/consultCallEvents.js'
import { toLocaleDigits } from '../lib/doctorsStore.js'
import { useCareApi } from './useCare.js'
import './CareFollowup.css'

function Choice({ label, options, value, onPick, required = false, labelInTitle = false }) {
  return (
    <fieldset className="pm-care-choice">
      <legend className={labelInTitle ? 'is-in-title' : undefined}>{label}</legend>
      <div>
        {options.map(([id, text]) => (
          <button key={String(id)} type="button" aria-pressed={value === id} className={value === id ? 'is-on' : ''} onClick={() => onPick(!required && value === id ? null : id)}>{text}</button>
        ))}
      </div>
    </fieldset>
  )
}

/** A small window over the page: Escape, the cross and a tap beside it close it. */
function Window({ title, onClose, t, children }) {
  const box = useRef(null)
  const id = useId()
  useEffect(() => {
    const el = box.current
    if (el && !el.open) el.showModal()
  }, [])
  return (
    <dialog ref={box} className="pm-care-window" aria-labelledby={id} onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current.close() }}>
      <div>
        <header><h2 id={id}>{title}</h2><button type="button" aria-label={t('cfClose')} onClick={() => box.current.close()}><X size={20} aria-hidden="true" /></button></header>
        {children}
      </div>
    </dialog>
  )
}

/** "How it works": four small cards in a window, so the card itself stays short. */
function Rules({ prefix, icons, t }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="pm-care-info" aria-label={t('cvRules')} title={t('cvRules')} data-action="care-rules" onClick={() => setOpen(true)}><CircleHelp size={20} aria-hidden="true" /></button>
      {open && (
        <Window title={t('cvRules')} t={t} onClose={() => setOpen(false)}>
          <ul className="pm-care-rules">
            {icons.map((Icon, i) => <li key={prefix + (i + 1)}><Icon size={22} aria-hidden="true" /><strong>{t(`${prefix}${i + 1}T`)}</strong><p>{t(`${prefix}${i + 1}`)}</p></li>)}
          </ul>
        </Window>
      )}
    </>
  )
}

const errorText = (t, prefix, code, known) => t(`${prefix}Err_${known.includes(code) ? code : 'network'}`)

/** Stars and ticks about the vet; only the stars are required. */
export function RatingForm({ api, consult, t, language, onDone, onSkip }) {
  const old = consult.rating
  const [a, setA] = useState({ stars: old?.stars || 0, onTime: old?.onTime ?? null, listened: old?.listened ?? null, clear: old?.clear ?? null, again: old?.again ?? null, note: old?.note || '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key) => (value) => setA((x) => ({ ...x, [key]: value }))
  const digits = (n) => toLocaleDigits(n, language)

  async function send() {
    if (!a.stars) return setError(t('crNeedStars'))
    setBusy(true)
    const res = await api.rate(consult.ref, a)
    setBusy(false)
    if (!res.ok) return setError(errorText(t, 'cr', res.code, ['not_yet', 'too_late']))
    onDone(a)
  }

  return (
    <div className="pm-care-form" data-care-form="rating">
      <fieldset className="pm-care-choice">
        <legend>{t('crStars')}</legend>
        <div className="pm-care-stars">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-label={t('crStar', { n: digits(n) })} aria-pressed={a.stars === n} className={n <= a.stars ? 'is-on' : ''} onClick={() => { setError(''); set('stars')(n) }}><Star size={26} aria-hidden="true" /></button>
          ))}
        </div>
      </fieldset>
      <Choice label={t('crOnTime')} value={a.onTime} onPick={set('onTime')} options={[['yes', t('crYes')], ['late', t('crLate')], ['no', t('crNo')]]} />
      {RATING_TICKS.map((key) => (
        <Choice key={key} label={t({ listened: 'crListened', clear: 'crClear', again: 'crAgain' }[key])} value={a[key]} onPick={set(key)} options={[[true, t('crYes')], [false, t('crNo')]]} />
      ))}
      <label className="pm-care-note">
        {t('crNote')}
        <textarea rows={2} maxLength={300} value={a.note} onChange={(e) => set('note')(e.target.value)} />
      </label>
      {error && <p className="pm-care-error" role="alert">{error}</p>}
      <div className="pm-care-actions">
        <button type="button" className="is-main" data-action="send-rating" disabled={busy} onClick={send}>{busy ? t('pleaseWait') : t('crSend')}</button>
        <button type="button" onClick={onSkip}>{t('crSkip')}</button>
      </div>
    </div>
  )
}

/** Two or three ticks: how are the birds. `onDone(answer, saved)`. */
function FollowupForm({ api, prompt, t, onDone, onNotReal, onLater, onNever }) {
  const isCheck = prompt.source === 'diagnosis'
  const [a, setA] = useState({ state: null, deaths: null, checked: null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key) => (value) => { setError(''); setA((x) => ({ ...x, [key]: value })) }

  async function send() {
    if (!a.state) return setError(t('cfChoose'))
    if (a.state === 'not_real') return onNotReal()
    setBusy(true)
    const answer = { source: prompt.source, ref: prompt.ref, day: prompt.day, state: a.state, deaths: a.deaths, checked: isCheck ? a.checked : null, disease: isCheck ? prompt.check.data?.slug || null : null }
    const res = api ? await api.answer(answer) : { ok: false, code: 'device' }
    setBusy(false)
    if (!isCheck && !res.ok) return setError(errorText(t, 'cf', res.code, ['too_late']))
    if (isCheck) keepCheckAnswer(prompt.ref, prompt.day, { state: a.state, deaths: a.deaths, checked: a.checked, at: new Date().toISOString(), ...(['network', 'not_ready'].includes(res.code) ? { sent: false } : {}) })
    onDone(answer, res.ok)
  }

  const known = a.state && a.state !== 'not_real'
  return (
    <div className="pm-care-form" data-care-form="followup">
      <Choice required labelInTitle label={t('cfTitle')} value={a.state} onPick={set('state')} options={[...ASK_STATES.map((s) => [s, t(STATE_LABEL[s])]), ...(isCheck ? [['not_real', t('cfNotReal')]] : [])]} />
      {known && <Choice label={t('cfDeaths')} value={a.deaths} onPick={set('deaths')} options={DEATHS.map((s) => [s, t(`cfDeaths_${s}`)])} />}
      {known && isCheck && <Choice label={t('cfChecked')} value={a.checked} onPick={set('checked')} options={CHECKED.map((s) => [s, t(`cfChecked_${s}`)])} />}
      {error && <p className="pm-care-error" role="alert">{error}</p>}
      <div className="pm-care-actions">
        <button type="button" className="is-main" data-action="send-followup" disabled={busy} onClick={send}>{busy ? t('pleaseWait') : t('cfSend')}</button>
        <button type="button" onClick={onLater}>{t('cfLater')}</button>
        <button type="button" className="is-quiet" onClick={onNever}>{t('cfNever')}</button>
      </div>
    </div>
  )
}

/** What to do after the answer. Never names a medicine. */
function FollowupResult({ answer, savedOnServer, t, onBookVet, onClose }) {
  const help = needsHelp(answer)
  const fromConsult = answer.source === 'consult'
  const lines = []
  if (['recovered', 'better'].includes(answer.state)) lines.push(t(`cfGood_${answer.state}`))
  if (help) lines.push(t(fromConsult ? 'cfHelpConsult' : 'cfHelpDiagnosis'))
  if (answer.deaths === 'many') lines.push(t('cfHelpMany'))
  if (!savedOnServer) lines.push(t('cfSavedDevice'))
  return (
    <div className="pm-care-form" role="status" data-care-result={help ? 'help' : 'good'}>
      {lines.map((line) => <p key={line}>{line}</p>)}
      <div className="pm-care-actions">
        {help && fromConsult && <button type="button" className="is-main" onClick={() => { openCallRoom(answer.ref); onClose() }}>{t('cfMessageVet')}</button>}
        {help && !fromConsult && <button type="button" className="is-main" onClick={() => { onBookVet(); onClose() }}>{t('cfBookVet')}</button>}
        <button type="button" onClick={onClose}>{t('cfClose')}</button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- three days of care

const FACES = { recovered: Smile, better: Smile, same: Meh, worse: Frown }
const tone = (state) => (state === 'recovered' ? 'better' : state)

/** Day 1, 2, 3 with the colour of the answer. */
function DaySteps({ day, answers, t, language }) {
  return (
    <ol className="pm-care-days">
      {CARE_DAYS.map((d) => {
        const state = answers?.[d]?.state
        const Face = FACES[state]
        return (
          <li key={d} className={`${state ? `is-${tone(state)}` : ''}${d === day ? ' is-today' : ''}`} aria-current={d === day ? 'step' : undefined}>
            <span>{d === day ? t('cvToday') : t('cvDay', { n: toLocaleDigits(d, language) })}</span>
            {Face ? <Face size={18} role="img" aria-label={t(STATE_LABEL[state])} /> : <i aria-hidden="true" />}
          </li>
        )
      })}
    </ol>
  )
}

/** Only when somebody wants to say it: how many died. */
function DeadNumber({ value, busy, onSave, t, language }) {
  const id = useId()
  const [text, setText] = useState(value ? toLocaleDigits(value, language) : '')
  const n = deadCount(text), ready = n !== (value ?? null) && (n || !text.trim()) // empty takes the number back
  return (
    <form className="pm-care-number" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(n) }}>
      <label htmlFor={id}>{t('cvHowMany')}</label>
      <input id={id} inputMode="numeric" maxLength={6} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="submit" disabled={busy || !ready}>{t('cvSaveNumber')}</button>
    </form>
  )
}

/** The birds get worse, or many died: go to a vet in person. */
function Urgent({ many, onHospitals, t }) {
  return (
    <div className="pm-care-urgent" data-care-urgent>
      <p><TriangleAlert size={18} aria-hidden="true" /><span>{t('cvUrgent')}{many && ` ${t('cvUrgentMany')}`}</span></p>
      <div className="pm-care-actions">
        <a href="tel:16358"><Phone size={16} aria-hidden="true" />{t('cvUrgentCall')}</a>
        {onHospitals && <button type="button" onClick={onHospitals}><Hospital size={16} aria-hidden="true" />{t('cvUrgentPlaces')}</button>}
      </div>
    </div>
  )
}

/** Home, for three days after a consultation: one tap a day, and the way to the vet. */
function CareDaysCard({ api, card, asking, t, language, onHospitals }) {
  const { consult, day } = card
  const [sent, setSent] = useState(null)
  const answer = sent || card.answer
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = (language === 'bn' ? consult.nameBn : consult.name) || consult.name
  const asks = asking && day >= 1

  async function send(next) {
    if (busy) return
    const before = sent
    setSent(next)
    setBusy(true)
    setError('')
    const res = await api.answer({ source: 'consult', ref: consult.ref, day, ...next })
    setBusy(false)
    if (!res.ok) {
      setSent(before)
      setError(errorText(t, 'cf', res.code, ['too_late']))
      return
    }
    careChanged()
  }

  let line = ''
  if (answer) line = needsHelp(answer) ? t('cvTold') : t(day < 3 ? 'cvSaved' : 'cvSavedLast')
  else if (day === 0) line = t('cvStart')
  // Between same and worse the details stay; good clears them.
  const pick = (state) => send(state === 'better' || !['same', 'worse'].includes(answer?.state) ? { state, deaths: null } : { state, deaths: answer.deaths, dead: answer.dead, feed: answer.feed })
  const more = (part) => { if (!busy) send({ state: answer.state, deaths: answer.deaths, dead: answer.dead, feed: answer.feed, ...part }) }
  return (
    <section className="pm-care-card" data-care-days={consult.ref} aria-label={`${t('cvTitle')} · ${name}`}>
      <header><HeartPulse size={20} aria-hidden="true" /><div><h2>{t('cvTitle')}</h2><p>{name}</p></div><Rules prefix="cvRule" icons={[Smile, MessageCircle, Video, TriangleAlert]} t={t} /></header>
      <DaySteps day={day} answers={{ ...consult.answers, ...(answer ? { [day]: answer } : {}) }} t={t} language={language} />
      {asks && (
        <fieldset className="pm-care-choice pm-care-faces">
          <legend>{t('cvAsk')}</legend>
          <div>
            {ASK_STATES.map((s) => {
              const Face = FACES[s]
              const on = tone(answer?.state) === s
              return (
                <button key={s} type="button" className={`is-${s}${on ? ' is-on' : ''}`} aria-pressed={on} disabled={busy} data-care-answer={s} onClick={() => { if (!on) pick(s) }}>
                  <Face size={30} aria-hidden="true" />{t(STATE_LABEL[s])}
                </button>
              )
            })}
          </div>
        </fieldset>
      )}
      {asks && ['same', 'worse'].includes(answer?.state) && (
        <div className="pm-care-details">
          <Choice required label={t('cvDeaths')} value={answer.deaths} onPick={(deaths) => more({ deaths, dead: null })} options={DEATHS.map((d) => [d, t(`cfDeaths_${d}`)])} />
          {['few', 'many'].includes(answer.deaths) && <DeadNumber key={answer.deaths} value={answer.dead} busy={busy} onSave={(dead) => more({ dead })} t={t} language={language} />}
          <Choice label={t('cvFeed')} value={answer.feed} onPick={(feed) => more({ feed })} options={FEED.map((f) => [f, t(`cvFeed_${f}`)])} />
        </div>
      )}
      {error && <p className="pm-care-error" role="alert">{error}</p>}
      {line && <p role="status">{line}</p>}
      {(answer?.state === 'worse' || answer?.deaths === 'many') && <Urgent many={answer.deaths === 'many'} onHospitals={onHospitals} t={t} />}
      <div className="pm-care-actions">
        <button type="button" data-action="write-vet" onClick={() => openCallRoom(consult.ref)}><MessageCircle size={16} aria-hidden="true" />{t('cvWrite')}</button>
      </div>
    </section>
  )
}

export function CareDays({ api, cards, asking, t, language, onHospitals }) {
  return cards.map((card) => <CareDaysCard key={`${card.consult.ref}:${card.day}`} api={api} card={card} asking={asking} t={t} language={language} onHospitals={onHospitals} />)
}

/** The vet: everybody they look after now, who needs them most first. */
export function MyPatients({ callApi, t, language }) {
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState('')
  const [errors, setErrors] = useState({})
  const load = useCallback(async () => {
    const res = await callApi.myCarePatients()
    if (res.ok) setRows(res.rows)
  }, [callApi])
  useEffect(() => {
    const run = () => { if (document.visibilityState !== 'hidden') load().catch(() => {}) }
    run()
    const stops = [callApi.subscribe(run), callApi.subscribeMessages(run)]
    const timer = window.setInterval(run, CALL_POLL_MS)
    window.addEventListener('focus', run)
    return () => {
      stops.forEach((stop) => stop())
      window.clearInterval(timer)
      window.removeEventListener('focus', run)
    }
  }, [callApi, load])
  if (!rows) return null

  async function call(ref) {
    if (busy) return
    setBusy(ref)
    setErrors((e) => ({ ...e, [ref]: '' }))
    const res = await callApi.vetFollowupCall(ref, 'video')
    setBusy('')
    if (res.ok && res.view) openCallRoom(res.view.bookingRef, { join: true })
    else setErrors((e) => ({ ...e, [ref]: res.code || 'network' }))
    load().catch(() => {})
  }

  const num = (n) => toLocaleDigits(n, language)
  return (
    <section className="pm-care-card" data-my-patients aria-labelledby="pm-my-patients">
      <header><HeartPulse size={20} aria-hidden="true" /><div><h2 id="pm-my-patients">{t('cpTitle')}{rows.length > 0 && ` (${num(rows.length)})`}</h2>{rows.length === 0 && <p>{t('cpEmpty')}</p>}</div><Rules prefix="cpRule" icons={[Eye, Video, CalendarDays, Clock]} t={t} /></header>
      {rows.length > 0 && (
        <ul className="pm-care-patients">
          {rows.map((r) => {
            const today = r.answers[r.day] || (r.day > 3 ? r.last : null)
            const need = [
              r.waiting && t('cpWaiting'),
              ['few', 'many'].includes(today?.deaths) && t('cpDeaths', { value: today.dead ? num(today.dead) : t(`cfDeaths_${today.deaths}`) }),
              ['less', 'none'].includes(today?.feed) && t('cpFeed', { value: t(`cvFeed_${today.feed}`) }),
            ].filter(Boolean)
            const [tag, text] = today ? [tone(today.state), t(STATE_LABEL[today.state])] : r.day === 0 ? ['none', t('cpJustNow')] : ['none', t('cpNoAnswer')]
            return (
              <li key={r.ref} data-patient={r.ref} className={r.waiting ? 'is-waiting' : ''}>
                <div className="pm-care-patient-top">
                  <div>
                    <strong>{r.name || t('farmer')}</strong>
                    <small>{[r.species && t(`birdTypes.${r.species}`, r.species), r.birds > 0 && t('cpBirds', { count: num(r.birds) })].filter(Boolean).join(' · ')}</small>
                  </div>
                  <span className={`pm-care-tag is-${tag}`}>{text}</span>
                </div>
                <DaySteps day={r.day} answers={r.answers} t={t} language={language} />
                {need.length > 0 && <p className="pm-care-need">{need.map((x, i) => <span key={x}>{i > 0 && '· '}{x} </span>)}</p>}
                <div className="pm-care-actions">
                  <button type="button" data-action="patient-write" onClick={() => openCallRoom(r.ref)}><MessageCircle size={16} aria-hidden="true" />{t('cpWrite')}{r.unread > 0 && <b>{t('cpUnread', { count: num(r.unread) })}</b>}</button>
                  <button type="button" className="is-main" data-action="patient-call" disabled={busy === r.ref} onClick={() => call(r.ref)}><Video size={16} aria-hidden="true" />{t('cpCall')}</button>
                </div>
                {errors[r.ref] && <p className="pm-care-error" role="alert">{t(callErrorKey(errors[r.ref]))}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Totals for everybody, also for visitors: small tiles; what a number means stands in a window. */
export function CareResults({ t, language }) {
  const [res, setRes] = useState(null)
  const [open, setOpen] = useState(null)
  useEffect(() => {
    let active = true
    fetchCareResults(supabase).then((r) => { if (active) setRes(r) })
    return () => { active = false }
  }, [])
  if (!res || res.notReady) return null
  const num = (n) => toLocaleDigits(n, language)
  const d = res.data
  const tiles = !d ? [] : [
    ...d.shares.map(({ key, value, count }) => ({ key, count, from: d.from, big: value === null ? null : t('rsPercent', { n: num(value) }), bar: value })),
    { key: 'rsStars', count: d.ratings, from: 5, big: d.stars === null ? null : t('rsStarsOf', { stars: num(d.stars.toFixed(1)) }), bar: d.stars === null ? null : d.stars * 20 },
  ]
  return (
    <section className="pm-care-card pm-care-results" data-care-results aria-labelledby="pm-care-results">
      <header><ChartNoAxesColumn size={20} aria-hidden="true" /><div><h2 id="pm-care-results">{t('rsTitle')}</h2><p>{t('rsIntro')}</p></div></header>
      {!d ? <p role="status">{t('rsError')}</p> : (
        <>
          <ul className="pm-care-tiles">
            {tiles.map((x) => (
              <li key={x.key}>
                <button type="button" data-result={x.key} aria-haspopup="dialog" onClick={() => setOpen(x)}>
                  {x.big ? <b>{x.big}</b> : <em>{t('rsFewShort', { count: num(x.count), from: num(x.from) })}</em>}
                  <span>{t(x.key)}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="pm-care-counts">{t('rsConsults')}: <b>{num(d.consults)}</b> · {t('rsFreeCalls')}: <b>{num(d.freeCalls)}</b></p>
          <div className="pm-care-actions"><a href={`https://pranimedix.app${language === 'bn' ? '' : '/en'}/results/`} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true" />{t('rsWebsite')}</a></div>
        </>
      )}
      {open && (
        <Window title={t(open.key)} t={t} onClose={() => setOpen(null)}>
          <div className="pm-care-result">
            {open.big && <b>{open.big}</b>}
            {open.bar !== null && <span className="pm-care-bar" aria-hidden="true"><i style={{ width: `${open.bar}%` }} /></span>}
            <small>{open.big ? t('rsFrom', { count: num(open.count) }) : t('rsFew', { count: num(open.count), from: num(open.from) })}</small>
            <p>{t(`${open.key}Hint`)}</p>
            {open.key !== 'rsReplied' && <p className="is-note">{t('rsNotProof')}</p>}
          </div>
        </Window>
      )}
    </section>
  )
}

/** Home: one question at a time, folded until the person opens it. */
export function CareCard({ api, prompt, nowMs, t, language, onBookVet }) {
  // The question stays on the screen while it is answered, also when a newer one comes up.
  const [open, setOpen] = useState(null)
  const [result, setResult] = useState(null)
  const shown = open || prompt
  if (!shown && !result) return null
  const close = () => { setOpen(null); setResult(null) }
  const text = result?.text || carePromptText(shown, { t, isBn: language === 'bn', digits: (n) => toLocaleDigits(n, language), nowMs })
  const Mark = (result?.type || shown?.type) === 'rate' ? Star : HeartPulse
  return (
    <section className="pm-care-card" data-care-card={result ? 'done' : shown.key} aria-label={text.title}>
      <header>
        <Mark size={20} aria-hidden="true" />
        <div><h2>{text.title}</h2>{!result && <p>{text.body}</p>}</div>
      </header>
      {result?.type === 'rate' && <div className="pm-care-form" role="status"><p>{t('crThanks')}</p><div className="pm-care-actions"><button type="button" onClick={close}>{t('cfClose')}</button></div></div>}
      {result?.type === 'followup' && <FollowupResult {...result} t={t} onBookVet={onBookVet} onClose={close} />}
      {!result && !open && (
        <div className="pm-care-actions">
          <button type="button" className="is-main" data-action="open-care" onClick={() => setOpen(prompt)}>{t('cfAnswer')}</button>
          <button type="button" onClick={() => putAside(shown.key)}>{t('cfLater')}</button>
          {shown.type === 'rate' && <button type="button" className="is-quiet" onClick={() => neverAsk(shown)}>{t('crSkip')}</button>}
        </div>
      )}
      {!result && open?.type === 'rate' && (
        <RatingForm api={api} consult={open.consult} t={t} language={language} onSkip={() => { neverAsk(open); close() }} onDone={() => { setResult({ type: 'rate', text }); setOpen(null); putAside(open.key, { never: true }) }} />
      )}
      {!result && open?.type === 'followup' && (
        <FollowupForm
          api={api}
          prompt={open}
          t={t}
          onLater={() => { putAside(open.key); close() }}
          onNever={() => { neverAsk(open); close() }}
          onNotReal={() => { neverAsk(open); close() }}
          onDone={(answer, savedOnServer) => { setResult({ type: 'followup', text, answer, savedOnServer }); setOpen(null); putAside(open.key, { never: true }) }}
        />
      )}
    </section>
  )
}

/** In the call room, for the person who booked, once the consultation is over. */
export function RateInRoom({ bookingRef, isDevGuest, userId, t, language }) {
  const api = useCareApi({ userId, isDevGuest })
  const [consult, setConsult] = useState(null)
  const [mode, setMode] = useState('closed') // closed | open | thanks
  const load = useCallback(async () => {
    const res = await api?.mine()
    return res?.ok ? res.rows.find((r) => r.ref === bookingRef) || null : null
  }, [api, bookingRef])
  useEffect(() => {
    let active = true
    load().then((row) => { if (active) setConsult(row) }).catch(() => {})
    return () => { active = false }
  }, [load])
  if (!consult) return null
  const rated = consult.rating
  const can = canRate(consult)
  if (!rated && !can) return null
  const name = (language === 'bn' ? consult.nameBn : consult.name) || consult.name
  const showForm = mode === 'open'
  return (
    <section className="pm-care-card is-in-room" data-care-card={`rate:${bookingRef}`}>
      <header><Star size={20} aria-hidden="true" /><div><h2>{t('crTitle', { name })}</h2>{showForm && <p>{t('crIntro')}</p>}</div></header>
      {mode === 'thanks' && <p role="status">{t('crThanks')}</p>}
      {rated && !showForm && <p>{t('crMine', { n: toLocaleDigits(rated.stars, language) })}</p>}
      {showForm && (
        <RatingForm api={api} consult={consult} t={t} language={language} onSkip={() => setMode('closed')} onDone={() => {
          setMode('thanks')
          putAside(`rate:${bookingRef}`, { never: true })
          load().then(setConsult).catch(() => {})
        }} />
      )}
      {!showForm && can && <div className="pm-care-actions"><button type="button" data-action="change-rating" onClick={() => setMode('open')}>{t(rated ? 'crChange' : 'cfAnswer')}</button></div>}
    </section>
  )
}

export function VetRatingLine({ rating, t, language }) {
  return (
    <span className="pmx-vet-line is-rating" data-vet-rating={rating?.stars ?? 'few'}>
      <Star size={12} aria-hidden="true" />
      <span>{rating?.stars ? t('vrStars', { stars: toLocaleDigits(rating.stars.toFixed(1), language), count: toLocaleDigits(rating.count, language) }) : t('vrFew')}</span>
    </span>
  )
}

export function VetRatingShares({ rating, t, language }) {
  const rows = [['onTime', 'vrOnTime'], ['listened', 'vrListened'], ['clear', 'vrClear'], ['again', 'vrAgain']].filter(([key]) => rating?.[key] !== null && rating?.[key] !== undefined)
  if (!rows.length) return null
  return <ul className="pm-care-shares">{rows.map(([key, text]) => <li key={key}>{t(text, { n: toLocaleDigits(rating[key], language) })}</li>)}</ul>
}

/** The vet's own totals; never who gave which. */
export function MyVetRatings({ rating, t, language }) {
  return (
    <section className="pm-care-card" data-my-ratings>
      <header><Star size={20} aria-hidden="true" /><div><h2>{t('vrMyTitle')}</h2><p>{t('vrMyIntro')}</p></div></header>
      <p>{rating?.stars ? t('vrStars', { stars: toLocaleDigits(rating.stars.toFixed(1), language), count: toLocaleDigits(rating.count, language) }) : t('vrMyCount', { count: toLocaleDigits(rating?.count || 0, language) })}</p>
      <VetRatingShares rating={rating} t={t} language={language} />
    </section>
  )
}

/** Settings: one switch for the questions about the birds of this device. */
export function FollowupSwitch({ t }) {
  const [on, setOn] = useState(() => followupsOn())
  const change = () => { setFollowupsOn(!on); setOn(!on) }
  return (
    <div className="settings-row" data-settings="care-followup">
      <HeartPulse size={18} aria-hidden="true" />
      <span>{t('cfSetting')}<small>{t('cfSettingHint')}</small></span>
      <button type="button" role="switch" aria-checked={on} aria-label={t('cfSetting')} className={`toggle-switch${on ? ' is-on' : ''}`} onClick={change}><span /></button>
    </div>
  )
}
