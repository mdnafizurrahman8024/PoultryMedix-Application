import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, CalendarPlus, CircleSlash, Clock, Link2, Lock, Pencil, Trash2, UserCheck } from 'lucide-react'
import { formatSlotTimeDisplay, toLocaleDigits } from '../lib/doctorsStore.js'
import {
  VET_DAYS_AHEAD,
  VET_DAY_LIST_DAYS,
  VET_SLOT_INTERVALS,
  addDaysToDateStr,
  dhakaDateStr,
  dhakaDayList,
  dhakaLocalToIso,
  dhakaTimeHHMM,
  dhakaWeekday,
  generateRepeatDates,
  groupVetSlotsByDay,
  previewSlotCount,
  toggleDateSelection,
  vetBookableDates,
  vetDayToggleState,
  vetSlotErrorKey,
  vetSlotLocks,
  vetSlotState,
} from '../lib/consultBooking.js'
import { useSlotActivityRefresh } from './useSlotActivityRefresh.js'

const WEEKDAY_KEYS = [0, 1, 2, 3, 4, 5, 6]

function dayLabel(day, today, t, language) {
  const wd = t(`vaWeekday_${dhakaWeekday(day)}`)
  const date = toLocaleDigits(day, language)
  return day === today ? `${t('today')} · ${wd} ${date}` : `${wd} ${date}`
}

/** The doctor's consultation brief for a booked slot (vet_list_my_slots intake columns). */
function SlotBrief({ slot, t, language }) {
  const flock = [
    slot.species,
    slot.flock_size != null ? t('vaBriefBirds', { count: toLocaleDigits(slot.flock_size, language) }) : '',
    slot.flock_age_days != null ? t('vaBriefAgeDays', { count: toLocaleDigits(slot.flock_age_days, language) }) : '',
    slot.avg_weight_g != null ? t('vaBriefWeight', { grams: toLocaleDigits(slot.avg_weight_g, language) }) : '',
  ].filter(Boolean).join(' · ')
  const place = [slot.union_name, slot.upazila, slot.district, slot.division].filter(Boolean).join(', ')
  const point = slot.latitude != null && slot.longitude != null
    ? `${Number(slot.latitude).toFixed(4)}, ${Number(slot.longitude).toFixed(4)}`
    : ''
  const rows = [
    ['vaBriefName', slot.caller_name],
    ['vaBriefOwner', slot.owner_name],
    ['vaBriefShed', slot.shed_name],
    ['vaBriefFlock', flock],
    ['vaBriefLocation', [place, point].filter(Boolean).join(' · ')],
    ['vaBriefProblem', slot.concern],
    ['vaBriefAttachments', slot.attachment_count ? toLocaleDigits(slot.attachment_count, language) : ''],
    ['vaBriefRef', [slot.booking_ref, slot.booking_status ? t(`bkStatus_${slot.booking_status}`) : ''].filter(Boolean).join(' · ')],
  ].filter(([, value]) => value)
  return (
    <dl className="pmx-va-brief" data-vet-slot-brief={slot.slot_id}>
      {rows.map(([key, value]) => (
        <div key={key}>
          <dt>{t(key)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Registered Vet "My Availability / Time Slots": master switch, add slots (specific dates or repeat
 * daily), and the day list with per-day / per-slot switches, edit, delete and the booked brief.
 * Server: vet_* RPCs of 202612250001 through the api from consultSlotsApi.js (Dev Guest: local).
 */
export default function VetAvailabilityManager({
  api,
  linked = false,
  isVerified = false,
  isDevGuest = false,
  isAvailable = true,
  availabilityBusy = false,
  availabilityError = '',
  onToggleAvailable,
  onLinkCard,
  onSlotsChanged,
  t,
  language,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const today = dhakaDateStr(nowMs)
  const [rows, setRows] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [loadErrorKey, setLoadErrorKey] = useState('')
  const [visibleDays, setVisibleDays] = useState(VET_DAY_LIST_DAYS)
  const [mode, setMode] = useState('dates')
  const [pickedDates, setPickedDates] = useState([])
  const [repeatStart, setRepeatStart] = useState(today)
  const [repeatDays, setRepeatDays] = useState('7')
  const [weekdays, setWeekdays] = useState([])
  const [startTime, setStartTime] = useState('10:00')
  const [endTime, setEndTime] = useState('13:00')
  const [interval, setIntervalMins] = useState('15')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ tone: '', text: '' })
  const [editing, setEditing] = useState(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState('')
  const [openBriefId, setOpenBriefId] = useState('')
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkMessage, setLinkMessage] = useState('')

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const loadSlots = useCallback(async () => {
    if (!api) return
    const res = await api.vetListMySlots({ from: dhakaDateStr(Date.now()), days: VET_DAYS_AHEAD + 1 })
    if (res.ok) {
      setRows(res.rows)
      setLoadErrorKey('')
    } else {
      setLoadErrorKey(vetSlotErrorKey(res.code))
    }
    setLoaded(true)
  }, [api])

  useSlotActivityRefresh(api, loadSlots, { enabled: Boolean(api && linked), key: linked ? 'linked' : 'unlinked' })

  const calendarDates = useMemo(() => vetBookableDates(nowMs), [nowMs])
  const chosenDates = useMemo(() => (
    mode === 'dates'
      ? pickedDates
      : generateRepeatDates({ startDate: repeatStart, days: repeatDays, weekdays, now: nowMs })
  ), [mode, pickedDates, repeatStart, repeatDays, weekdays, nowMs])
  const preview = useMemo(() => (
    chosenDates.length === 0
      ? { count: 0, skippedPast: 0, skippedOverlap: 0, error: 'invalid_dates' }
      : previewSlotCount({ dates: chosenDates, start: startTime, end: endTime, interval: Number(interval), now: nowMs, existing: rows })
  ), [chosenDates, startTime, endTime, interval, nowMs, rows])
  const byDay = useMemo(() => groupVetSlotsByDay(rows), [rows])
  const listDays = useMemo(() => dhakaDayList(Math.min(visibleDays, VET_DAYS_AHEAD + 1), nowMs), [visibleDays, nowMs])

  function report(tone, text) {
    setMessage({ tone, text })
  }

  async function afterChange() {
    await loadSlots()
    if (onSlotsChanged) onSlotsChanged()
  }

  async function handleAdd() {
    if (busy) return
    if (preview.error) {
      report('error', t(vetSlotErrorKey(preview.error)))
      return
    }
    setBusy(true)
    const candidates = preview.count + preview.skippedPast + preview.skippedOverlap
    const res = await api.vetAddSlots({ dates: chosenDates, start: startTime, end: endTime, duration: Number(interval) })
    setBusy(false)
    if (!res.ok) {
      report('error', t(vetSlotErrorKey(res.code)))
      return
    }
    report('ok', t('vaAddedResult', {
      count: toLocaleDigits(res.created, language),
      skipped: toLocaleDigits(Math.max(0, candidates - res.created), language),
    }))
    if (mode === 'dates') setPickedDates([])
    await afterChange()
  }

  async function runSlotAction(promise, okText = '') {
    setBusy(true)
    const res = await promise
    setBusy(false)
    if (!res.ok) report('error', t(vetSlotErrorKey(res.code)))
    else if (okText) report('ok', okText)
    else setMessage({ tone: '', text: '' })
    await afterChange()
    return res.ok
  }

  async function handleDayToggle(day, next) {
    const res = await api.vetSetDayAvailable(day, next)
    if (!res.ok) report('error', t(vetSlotErrorKey(res.code)))
    else report('ok', t('vaDayChanged', { count: toLocaleDigits(res.changed, language) }))
    await afterChange()
  }

  async function handleSaveEdit() {
    if (!editing) return
    const startsAt = dhakaLocalToIso(editing.date, editing.time)
    if (!startsAt) {
      report('error', t('vaErr_date_out_of_range'))
      return
    }
    const ok = await runSlotAction(api.vetUpdateSlot({ slotId: editing.slotId, startsAt, duration: Number(editing.duration) }), t('vaSlotSaved'))
    if (ok) setEditing(null)
  }

  async function handleDelete(slotId) {
    const ok = await runSlotAction(api.vetDeleteSlot(slotId), t('vaSlotDeleted'))
    if (ok) setConfirmDeleteId('')
  }

  async function handleLink() {
    if (!onLinkCard || linkBusy) return
    setLinkBusy(true)
    setLinkMessage('')
    const ok = await onLinkCard()
    setLinkBusy(false)
    setLinkMessage(ok ? t('vaLinked') : t('vaLinkFailed'))
  }

  if (!linked) {
    return (
      <section className="pmx-va" data-vet-availability data-vet-availability-linked="false" aria-labelledby="pmx-va-title">
        <header className="pmx-va-head">
          <CalendarClock size={18} aria-hidden="true" />
          <div>
            <h3 id="pmx-va-title">{t('vaTitle')}</h3>
            <p>{t('vaNotLinkedTitle')}</p>
          </div>
        </header>
        <p className="pmx-va-note">{isVerified ? t('vaNotLinkedBody') : t('vaNotVerifiedBody')}</p>
        <button
          type="button"
          className="pmx-primary-submit-btn pmx-bk-touch"
          data-action="link-card"
          disabled={!isVerified || linkBusy || !onLinkCard}
          onClick={handleLink}
        >
          <Link2 size={15} aria-hidden="true" />
          <span>{linkBusy ? t('vaLinking') : t('vaLinkCard')}</span>
        </button>
        {linkMessage && <p className="pmx-va-note" role="status">{linkMessage}</p>}
      </section>
    )
  }

  return (
    <section className="pmx-va" data-vet-availability data-vet-availability-linked="true" aria-labelledby="pmx-va-title">
      <header className="pmx-va-head">
        <CalendarClock size={18} aria-hidden="true" />
        <div>
          <h3 id="pmx-va-title">{t('vaTitle')}</h3>
          <p>{t('vaSubtitle')}</p>
        </div>
      </header>
      {isDevGuest && <p className="pmx-va-note">{t('vaDevGuestNote')}</p>}

      <div className="pmx-va-master">
        <label className="pmx-vet-availability-switch pmx-bk-touch" data-vet-availability-switch>
          <input
            type="checkbox"
            role="switch"
            checked={isAvailable}
            aria-checked={isAvailable}
            disabled={availabilityBusy}
            onChange={(event) => onToggleAvailable && onToggleAvailable(event.target.checked)}
          />
          <span>{t('vetTakingBookingsLabel')}: <strong>{isAvailable ? t('vaOn') : t('vaOff')}</strong></span>
        </label>
        <small className="pmx-bk-hint">{t('vaMasterHint')}</small>
        {availabilityError && <small className="pmx-bk-field-error" role="alert">{availabilityError}</small>}
      </div>

      <fieldset className="pmx-va-add" data-vet-add-slots>
        <legend><CalendarPlus size={15} aria-hidden="true" /> {t('vaAddTitle')}</legend>
        <div className="telemedicine-field">
          <label htmlFor="va-slot-mode">{t('vaModeLabel')}</label>
          <select id="va-slot-mode" data-field="slot-mode" value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="dates">{t('vaModeDates')}</option>
            <option value="repeat">{t('vaModeRepeat')}</option>
          </select>
        </div>

        {mode === 'dates' ? (
          <div className="pmx-va-calendar-wrap">
            <span className="pmx-va-sublabel" id="va-dates-label">{t('vaDatesLabel')}</span>
            <div className="pmx-va-calendar" role="group" aria-labelledby="va-dates-label">
              {calendarDates.map((day) => {
                const on = pickedDates.includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    className={`pmx-va-date${on ? ' is-on' : ''}`}
                    data-date-option={day}
                    aria-pressed={on}
                    onClick={() => setPickedDates((prev) => toggleDateSelection(prev, day, Date.now()))}
                  >
                    <small>{t(`vaWeekday_${dhakaWeekday(day)}`)}</small>
                    <span>{toLocaleDigits(String(Number(day.slice(8, 10))), language)}</span>
                    <small>{toLocaleDigits(day.slice(5, 7), language)}</small>
                  </button>
                )
              })}
            </div>
            <small className="pmx-bk-hint">{t('vaDatesCount', { count: toLocaleDigits(pickedDates.length, language) })}</small>
          </div>
        ) : (
          <div className="pmx-va-repeat">
            <div className="telemedicine-field">
              <label htmlFor="va-repeat-start">{t('vaRepeatStart')}</label>
              <input
                id="va-repeat-start"
                data-field="repeat-start"
                type="date"
                min={today}
                max={addDaysToDateStr(today, VET_DAYS_AHEAD)}
                value={repeatStart}
                onChange={(event) => setRepeatStart(event.target.value)}
              />
            </div>
            <div className="telemedicine-field">
              <label htmlFor="va-repeat-days">{t('vaRepeatDays')}</label>
              <input
                id="va-repeat-days"
                data-field="repeat-days"
                type="number"
                min={1}
                max={60}
                step={1}
                inputMode="numeric"
                value={repeatDays}
                onChange={(event) => setRepeatDays(event.target.value)}
              />
            </div>
            <fieldset className="pmx-va-weekdays">
              <legend>{t('vaWeekdaysLabel')}</legend>
              {WEEKDAY_KEYS.map((wd) => (
                <label key={wd} className="pmx-va-weekday pmx-bk-touch">
                  <input
                    type="checkbox"
                    data-weekday={wd}
                    checked={weekdays.includes(wd)}
                    onChange={() => setWeekdays((prev) => (prev.includes(wd) ? prev.filter((d) => d !== wd) : [...prev, wd]))}
                  />
                  <span>{t(`vaWeekday_${wd}`)}</span>
                </label>
              ))}
            </fieldset>
            <small className="pmx-bk-hint">{t('vaDatesCount', { count: toLocaleDigits(chosenDates.length, language) })}</small>
          </div>
        )}

        <div className="pmx-va-times">
          <div className="telemedicine-field">
            <label htmlFor="va-slot-start">{t('vaStartTime')}</label>
            <input id="va-slot-start" data-field="slot-start" type="time" step={300} value={startTime} onChange={(event) => setStartTime(event.target.value)} />
          </div>
          <div className="telemedicine-field">
            <label htmlFor="va-slot-end">{t('vaEndTime')}</label>
            <input id="va-slot-end" data-field="slot-end" type="time" step={300} value={endTime} onChange={(event) => setEndTime(event.target.value)} />
          </div>
          <div className="telemedicine-field">
            <label htmlFor="va-slot-interval">{t('vaInterval')}</label>
            <select id="va-slot-interval" data-field="slot-interval" value={interval} onChange={(event) => setIntervalMins(event.target.value)}>
              {VET_SLOT_INTERVALS.map((mins) => (
                <option key={mins} value={String(mins)}>{t('bkMinutes', { count: toLocaleDigits(mins, language) })}</option>
              ))}
            </select>
          </div>
        </div>

        <p className="pmx-va-preview" data-slot-preview={preview.count} role="status">
          {preview.error && preview.error !== 'invalid_dates'
            ? t(vetSlotErrorKey(preview.error))
            : t('vaPreview', { count: toLocaleDigits(preview.count, language) })}
          {preview.skippedPast + preview.skippedOverlap > 0 && (
            <> · {t('vaPreviewSkipped', { count: toLocaleDigits(preview.skippedPast + preview.skippedOverlap, language) })}</>
          )}
        </p>
        <button
          type="button"
          className="pmx-primary-submit-btn pmx-bk-touch"
          data-action="add-slots"
          disabled={busy || Boolean(preview.error) || preview.count === 0}
          onClick={handleAdd}
        >
          <CalendarPlus size={15} aria-hidden="true" />
          <span>{busy ? t('vaAdding') : t('vaAddBtn')}</span>
        </button>
      </fieldset>

      {message.text && (
        <p className={`pmx-va-message is-${message.tone || 'info'}`} role={message.tone === 'error' ? 'alert' : 'status'} data-vet-availability-message>
          {message.text}
        </p>
      )}

      <div className="pmx-va-days" data-vet-day-list>
        <h4>{t('vaDayListTitle')}</h4>
        {loadErrorKey && <p className="pmx-bk-field-error" role="alert">{t(loadErrorKey)}</p>}
        {loaded && rows.length === 0 && !loadErrorKey && <p className="pmx-bk-hint">{t('vaNoSlotsAtAll')}</p>}
        {listDays.map((day) => {
          const daySlots = byDay[day] || []
          const dayState = vetDayToggleState(daySlots, nowMs)
          return (
            <section key={day} className="pmx-va-day" data-vet-day={day} aria-label={dayLabel(day, today, t, language)}>
              <header className="pmx-va-day-head">
                <strong>{dayLabel(day, today, t, language)}</strong>
                <small>{daySlots.length ? t('vaSlotCount', { count: toLocaleDigits(daySlots.length, language) }) : t('vaNoSlotsDay')}</small>
                <label className="pmx-va-switch pmx-bk-touch">
                  <input
                    type="checkbox"
                    role="switch"
                    data-action="day-toggle"
                    checked={dayState.checked}
                    aria-checked={dayState.checked}
                    disabled={dayState.disabled || busy}
                    onChange={(event) => handleDayToggle(day, event.target.checked)}
                  />
                  <span>{t('vaDayAvailable')}</span>
                </label>
              </header>
              {daySlots.length > 0 && (
                <ul className="pmx-va-slot-list">
                  {daySlots.map((slot) => {
                    const state = vetSlotState(slot)
                    const locks = vetSlotLocks(slot, nowMs)
                    const time = dhakaTimeHHMM(slot.starts_at)
                    const reasonId = `va-reason-${slot.slot_id}`
                    const isEditing = editing?.slotId === slot.slot_id
                    const StateIcon = state === 'booked' ? UserCheck : (state === 'off' ? CircleSlash : Clock)
                    return (
                      <li key={slot.slot_id} className={`pmx-va-slot is-${state}`} data-vet-slot={slot.slot_id} data-vet-slot-state={state}>
                        <div className="pmx-va-slot-main">
                          <strong>{formatSlotTimeDisplay(time, language)}</strong>
                          <small>{t('bkMinutes', { count: toLocaleDigits(slot.duration_mins, language) })}</small>
                          <span className={`pmx-va-state is-${state}`}>
                            <StateIcon size={12} aria-hidden="true" />
                            {state === 'booked'
                              ? t('vaStateBooked', { name: slot.caller_name || t('farmer') })
                              : t(state === 'off' ? 'vaStateOff' : 'vaStateFree')}
                            {state === 'booked' && slot.booking_ref ? ` · ${slot.booking_ref}` : ''}
                          </span>
                        </div>
                        <div className="pmx-va-slot-actions">
                          <label className="pmx-va-switch pmx-bk-touch">
                            <input
                              type="checkbox"
                              role="switch"
                              data-action="slot-toggle"
                              checked={state !== 'off'}
                              aria-checked={state !== 'off'}
                              disabled={!locks.canToggle || busy}
                              aria-describedby={locks.reasonKey ? reasonId : undefined}
                              onChange={(event) => runSlotAction(api.vetSetSlotAvailable(slot.slot_id, event.target.checked))}
                            />
                            <span>{t('vaSlotAvailable')}</span>
                          </label>
                          <button
                            type="button"
                            className="pmx-secondary-btn pmx-bk-touch"
                            data-action="slot-edit"
                            disabled={!locks.canEdit || busy}
                            aria-describedby={locks.reasonKey ? reasonId : undefined}
                            onClick={() => setEditing({ slotId: slot.slot_id, date: dhakaDateStr(slot.starts_at), time, duration: String(slot.duration_mins) })}
                          >
                            <Pencil size={13} aria-hidden="true" /> {t('vaEdit')}
                          </button>
                          <button
                            type="button"
                            className="pmx-secondary-btn pmx-bk-touch is-danger"
                            data-action="slot-delete"
                            disabled={!locks.canDelete || busy}
                            aria-describedby={locks.reasonKey ? reasonId : undefined}
                            onClick={() => setConfirmDeleteId(slot.slot_id)}
                          >
                            <Trash2 size={13} aria-hidden="true" /> {t('vaDelete')}
                          </button>
                          {state === 'booked' && (
                            <button
                              type="button"
                              className="pmx-secondary-btn pmx-bk-touch"
                              data-action="slot-brief"
                              aria-expanded={openBriefId === slot.slot_id}
                              onClick={() => setOpenBriefId((prev) => (prev === slot.slot_id ? '' : slot.slot_id))}
                            >
                              {openBriefId === slot.slot_id ? t('vaBriefHide') : t('vaBriefShow')}
                            </button>
                          )}
                        </div>
                        {locks.reasonKey && (
                          <small id={reasonId} className="pmx-va-reason">
                            <Lock size={11} aria-hidden="true" /> {t(locks.reasonKey)}
                          </small>
                        )}
                        {confirmDeleteId === slot.slot_id && (
                          <div className="pmx-va-confirm" role="alertdialog" aria-label={t('vaDeleteConfirm')}>
                            <span>{t('vaDeleteConfirm')}</span>
                            <button type="button" className="pmx-secondary-btn pmx-bk-touch is-danger" data-action="slot-delete-confirm" onClick={() => handleDelete(slot.slot_id)}>
                              {t('vaDeleteYes')}
                            </button>
                            <button type="button" className="pmx-secondary-btn pmx-bk-touch" onClick={() => setConfirmDeleteId('')}>{t('cancel')}</button>
                          </div>
                        )}
                        {isEditing && (
                          <div className="pmx-va-edit" data-vet-slot-edit={slot.slot_id}>
                            <div className="telemedicine-field">
                              <label htmlFor={`va-edit-date-${slot.slot_id}`}>{t('vaEditDate')}</label>
                              <input
                                id={`va-edit-date-${slot.slot_id}`}
                                type="date"
                                min={today}
                                max={addDaysToDateStr(today, VET_DAYS_AHEAD)}
                                value={editing.date}
                                onChange={(event) => setEditing((prev) => ({ ...prev, date: event.target.value }))}
                              />
                            </div>
                            <div className="telemedicine-field">
                              <label htmlFor={`va-edit-time-${slot.slot_id}`}>{t('vaEditTime')}</label>
                              <input
                                id={`va-edit-time-${slot.slot_id}`}
                                type="time"
                                step={300}
                                value={editing.time}
                                onChange={(event) => setEditing((prev) => ({ ...prev, time: event.target.value }))}
                              />
                            </div>
                            <div className="telemedicine-field">
                              <label htmlFor={`va-edit-duration-${slot.slot_id}`}>{t('vaInterval')}</label>
                              <select
                                id={`va-edit-duration-${slot.slot_id}`}
                                value={editing.duration}
                                onChange={(event) => setEditing((prev) => ({ ...prev, duration: event.target.value }))}
                              >
                                {VET_SLOT_INTERVALS.map((mins) => (
                                  <option key={mins} value={String(mins)}>{t('bkMinutes', { count: toLocaleDigits(mins, language) })}</option>
                                ))}
                              </select>
                            </div>
                            <div className="pmx-va-edit-actions">
                              <button type="button" className="pmx-primary-submit-btn pmx-bk-touch" data-action="slot-save" disabled={busy} onClick={handleSaveEdit}>
                                {t('vaSave')}
                              </button>
                              <button type="button" className="pmx-secondary-btn pmx-bk-touch" onClick={() => setEditing(null)}>{t('cancel')}</button>
                            </div>
                          </div>
                        )}
                        {state === 'booked' && openBriefId === slot.slot_id && <SlotBrief slot={slot} t={t} language={language} />}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )
        })}
        {visibleDays < VET_DAYS_AHEAD + 1 && (
          <button
            type="button"
            className="pmx-secondary-btn pmx-bk-touch"
            data-action="more-days"
            onClick={() => setVisibleDays((n) => Math.min(VET_DAYS_AHEAD + 1, n + VET_DAY_LIST_DAYS))}
          >
            {t('vaShowMore')}
          </button>
        )}
      </div>
    </section>
  )
}
