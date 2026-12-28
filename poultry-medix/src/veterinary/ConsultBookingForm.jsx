import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { birdCount, consultFeeRange, consultFeeTier } from '../lib/consultFees.js'
import { CalendarCheck, CircleSlash, Clock, Lock, MapPin, Mic, Navigation, Trash2, Upload, UserCheck } from 'lucide-react'
import SearchableSelect from '../components/SearchableSelect.jsx'
import VoiceRecorder from '../components/VoiceRecorder.jsx'
import {
  getUnionOptions,
  getUpazilaOptions,
  matchBangladeshLocationFromGeocode,
} from '../data/bangladeshLocations.js'
import { getCurrentGpsPosition, resolveAdminCentroid, reverseGeocode } from '../lib/geoLocation.js'
import { formatSlotTimeDisplay, toLocaleDigits } from '../lib/doctorsStore.js'
import {
  BOOKING_AUDIO_ACCEPT,
  BOOKING_AUDIO_LIMITS,
  BOOKING_SPECIES,
  INTAKE_LIMITS,
  SHED_OTHER,
  applyGeoPoint,
  applyLocationChange,
  dhakaDateStr,
  dhakaWeekday,
  getDistrictsForDivision,
  getDivisionList,
  setUnionManual,
  slotsForDay,
} from '../lib/consultBooking.js'
import { VetPhoto } from './VetDirectoryCard.jsx'
import '../components/MapPinPicker.css'

const MapPinPicker = lazy(() => import('../components/MapPinPicker.jsx'))

function formatMb(bytes, language) {
  return toLocaleDigits((Math.max(0, Number(bytes) || 0) / (1024 * 1024)).toFixed(1), language)
}

function formatClipSeconds(seconds, language) {
  const total = Math.round(Number(seconds) || 0)
  if (!total) return ''
  return toLocaleDigits(`${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`, language)
}

const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEKDAY_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি']

/** Short day label for a Dhaka date: "Today" / "Mon 21". */
function formatDayChip(day, { t, language, today }) {
  if (day === today) return t('today')
  const wd = dhakaWeekday(day)
  const names = language === 'bn' ? WEEKDAY_BN : WEEKDAY_EN
  return `${names[wd] || ''} ${toLocaleDigits(String(Number(day.slice(8, 10))), language)}`
}

function FieldError({ id, messageKey, t }) {
  if (!messageKey) return null
  return <small id={id} className="pmx-bk-field-error" role="alert">{t(messageKey)}</small>
}

/**
 * Sound clips (cough, breathing): record in the app or pick a file (webm, ogg, mp3, m4a, wav). Each
 * clip has a play control and Remove. Clips stay in this browser like the photos; photos + clips
 * together are the attachment_count (at most 10).
 */
export function BookingAudioClips({ clips = [], photoCount = 0, error = '', language, t, onAddFiles, onRecorded, onRemove }) {
  const fileInput = useRef(null)
  const atClipCap = clips.length >= BOOKING_AUDIO_LIMITS.maxClips
  const atTotalCap = clips.length + photoCount >= INTAKE_LIMITS.attachmentCount.max
  const full = atClipCap || atTotalCap
  const num = (n) => toLocaleDigits(String(n), language)
  return (
    <div className="pmx-bk-audio" data-booking-audio>
      <span className="pmx-history-sublabel">{t('bkAudioLabel')}</span>
      <small className="pmx-upload-hint">
        {t('bkAudioHint', { max: num(BOOKING_AUDIO_LIMITS.maxClips), mb: num(BOOKING_AUDIO_LIMITS.maxClipBytes / (1024 * 1024)), total: num(INTAKE_LIMITS.attachmentCount.max) })}
      </small>
      <div className="pmx-bk-chip-row">
        <VoiceRecorder
          compact
          showPreview
          hideSendNow
          disabled={full}
          actionName="record-audio"
          buttonLabel={t('bkAudioRecord')}
          buttonAriaLabel={t('bkAudioRecord')}
          confirmLabel={t('bkAudioUseRecording')}
          onAudioReady={(blob, info) => onRecorded(blob, info)}
        />
        <button type="button" className="pmx-secondary-btn pmx-bk-touch" data-action="pick-audio" disabled={full} onClick={() => fileInput.current?.click()}>
          <Upload size={15} aria-hidden="true" />
          <span>{t('bkAudioPickFile')}</span>
        </button>
        <input
          ref={fileInput}
          className="visually-hidden-input"
          type="file"
          accept={BOOKING_AUDIO_ACCEPT}
          multiple
          aria-label={t('bkAudioPickFile')}
          onChange={(event) => {
            onAddFiles(Array.from(event.target.files || []))
            event.target.value = ''
          }}
        />
      </div>
      {full && <small className="pmx-upload-hint" data-audio-full>{t(atClipCap ? 'bkAudioErr_maxClips' : 'bkAudioErr_maxAttachments', { max: num(BOOKING_AUDIO_LIMITS.maxClips), total: num(INTAKE_LIMITS.attachmentCount.max) })}</small>}
      {error && <small className="pmx-bk-field-error" role="alert">{error}</small>}
      {clips.length > 0 && (
        <ul className="pmx-bk-clip-list">
          {clips.map((clip, index) => {
            const label = t('bkAudioClipLabel', { n: num(index + 1) })
            const length = formatClipSeconds(clip.seconds, language)
            return (
              <li key={clip.id} className="pmx-bk-clip" data-attachment-kind="audio" data-attachment-id={clip.id}>
                <Mic size={15} aria-hidden="true" />
                <span className="pmx-bk-clip-meta">
                  <strong>{label}</strong>
                  <small>{[length, `${formatMb(clip.sizeBytes, language)} MB`].filter(Boolean).join(' · ')}</small>
                </span>
                <audio className="pmx-bk-clip-player" controls preload="metadata" src={clip.url} aria-label={t('bkAudioPlay', { name: label })} />
                <button type="button" className="pmx-secondary-btn pmx-bk-touch is-danger" data-action="remove-attachment" aria-label={t('removeFile', { name: label })} onClick={() => onRemove(clip.id)}>
                  <Trash2 size={15} aria-hidden="true" />
                  <span>{t('bkAudioRemove')}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** 1. The doctor being booked: photo, name, BVC. */
export function BookingDoctorSummary({ doctor, language, t, onOpenDetails }) {
  if (!doctor) return null
  const displayName = language === 'bn' ? (doctor.nameBn || doctor.name) : doctor.name
  return (
    <div className="pmx-bk-doctor" data-booking-doctor={doctor.id}>
      <VetPhoto key={doctor.imageKey} imageKey={doctor.imageKey} name={displayName} size="sm" gender={doctor.gender} />
      <div className="pmx-bk-doctor-copy">
        <small>{t('bkDoctorSummaryLabel')}</small>
        <strong>{displayName}</strong>
        <span>{t('vetBvcRegLine', { no: toLocaleDigits(doctor.regNo, language) })}</span>
      </div>
      <button type="button" className="pmx-secondary-btn pmx-bk-touch" onClick={onOpenDetails}>
        {t('bkDoctorDetails')}
      </button>
    </div>
  )
}

/** What a consultation costs by the number of birds; the row of this flock is marked. */
export function ConsultFeeTable({ birds, fees, language, t }) {
  const digits = (n) => toLocaleDigits(Number(n).toLocaleString('en-IN'), language)
  const mine = birdCount(birds) ? consultFeeTier(birds, fees) : -1
  return (
    <div className="pmx-fee-table">
      <strong>{t('bkFeeTitle')}</strong>
      <ul>
        {fees.map((tier, i) => {
          const [from, to] = consultFeeRange(i, fees)
          return (
            <li key={tier.upTo ?? 'more'} className={i === mine ? 'is-mine' : undefined} aria-current={i === mine ? 'true' : undefined}>
              <span>{to === null ? t('bkFeeMore', { from: digits(from - 1) }) : t('bkFeeRange', { from: digits(from), to: digits(to) })}</span>
              <b>৳ {digits(tier.fee)}</b>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** 2–4. Saved shed, caller, owner, species, flock size, age, weight. */
export function BookingFlockFields({ intake, sheds, errors = {}, language, t, onShedChange, onFieldChange }) {
  const isBn = language === 'bn'
  const input = (field, dataField, extra = {}) => ({
    id: `bk-${dataField}`,
    'data-field': dataField,
    value: intake[field] ?? '',
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `bk-${dataField}-error` : undefined,
    onChange: (event) => onFieldChange(field, event.target.value),
    ...extra,
  })
  return (
    <div className="pmx-bk-group" data-booking-flock>
      <div className="telemedicine-field pmx-bk-full">
        <label htmlFor="bk-shed-select">{t('bkShedSelectLabel')}</label>
        <select
          id="bk-shed-select"
          data-field="shed-select"
          value={intake.shedId || ''}
          onChange={(event) => onShedChange(event.target.value)}
        >
          <option value="" disabled>{t('bkShedChoose')}</option>
          {sheds.map((shed) => (
            <option key={shed.id} value={shed.id} data-shed-option={shed.id}>
              {shed.name} · {t(`birdTypes.${shed.species}`, shed.species)} · {toLocaleDigits(shed.birdCount, language)} {t('birdsUnit')}
            </option>
          ))}
          <option value={SHED_OTHER} data-shed-option={SHED_OTHER}>{t('bkShedOther')}</option>
        </select>
        <small className="pmx-bk-hint">{sheds.length > 0 ? t('bkShedHint') : t('bkShedNoneHint')}</small>
      </div>

      <div className="telemedicine-field pmx-bk-full">
        <label htmlFor="bk-caller-name">{t('bkCallerNameLabel')} <span aria-hidden="true">*</span></label>
        <input {...input('callerName', 'caller-name', { required: true, maxLength: INTAKE_LIMITS.callerName.max, autoComplete: 'name' })} />
        <small className="pmx-bk-hint">{t('bkCallerNameHint')}</small>
        <FieldError id="bk-caller-name-error" messageKey={errors.callerName} t={t} />
      </div>

      <div className="telemedicine-field">
        <label htmlFor="bk-owner-name">{t('bkOwnerNameLabel')}</label>
        <input {...input('ownerName', 'owner-name', { maxLength: INTAKE_LIMITS.ownerName.max })} />
        <FieldError id="bk-owner-name-error" messageKey={errors.ownerName} t={t} />
      </div>

      <div className="telemedicine-field">
        <label htmlFor="bk-species">{t('bkSpeciesLabel')} <span aria-hidden="true">*</span></label>
        <input
          {...input('species', 'species', { required: true, maxLength: INTAKE_LIMITS.species.max, list: 'bk-species-options' })}
          placeholder={t('bkSpeciesPlaceholder')}
        />
        <datalist id="bk-species-options">
          {BOOKING_SPECIES.map((s) => (
            <option key={s.id} value={s.id}>{isBn ? s.labelBn : s.labelEn}</option>
          ))}
        </datalist>
        <FieldError id="bk-species-error" messageKey={errors.species} t={t} />
      </div>

      <div className="telemedicine-field">
        <label htmlFor="bk-flock-size">{t('bkFlockSizeLabel')} <span aria-hidden="true">*</span></label>
        <input {...input('flockSize', 'flock-size', { required: true, type: 'number', min: 1, max: 1000000, step: 1, inputMode: 'numeric' })} />
        <FieldError id="bk-flock-size-error" messageKey={errors.flockSize} t={t} />
      </div>

      <div className="telemedicine-field">
        <label htmlFor="bk-flock-age">{t('bkFlockAgeLabel')}</label>
        <input {...input('flockAgeDays', 'flock-age', { type: 'number', min: 0, max: 1500, step: 1, inputMode: 'numeric' })} />
        <FieldError id="bk-flock-age-error" messageKey={errors.flockAgeDays} t={t} />
      </div>

      <div className="telemedicine-field">
        <label htmlFor="bk-avg-weight">{t('bkAvgWeightLabel')} <small>({t('bkOptional')})</small></label>
        <input {...input('avgWeightG', 'avg-weight', { type: 'number', min: 1, max: 20000, step: 1, inputMode: 'numeric' })} />
        <FieldError id="bk-avg-weight-error" messageKey={errors.avgWeightG} t={t} />
      </div>
    </div>
  )
}

/** 5. Location: GPS / map pin, and the Division → District → Upazila → Union cascade. */
export function BdLocationCascade({ intake, onChange, error = '', language, t }) {
  const isBn = language === 'bn'
  const [pickerOpen, setPickerOpen] = useState(false)
  const [locating, setLocating] = useState(false)
  const [message, setMessage] = useState('')

  const divisionOptions = useMemo(() => getDivisionList().map((d) => ({
    value: d.nameEn,
    label: isBn ? d.nameBn : d.nameEn,
    sublabel: isBn ? d.nameEn : d.nameBn,
    searchText: `${d.nameEn} ${d.nameBn}`,
  })), [isBn])
  const districtOptions = useMemo(() => getDistrictsForDivision(intake.division).map((d) => ({
    value: d.id,
    label: isBn ? d.nameBn : d.nameEn,
    sublabel: isBn ? d.nameEn : d.nameBn,
    searchText: `${d.nameEn} ${d.officialNameEn} ${d.nameBn}`,
  })), [isBn, intake.division])
  const upazilaOptions = useMemo(() => getUpazilaOptions(intake.district).map((u) => ({
    value: u.nameEn,
    label: isBn ? u.nameBn : u.nameEn,
    sublabel: isBn ? u.nameEn : u.nameBn,
    searchText: `${u.nameEn} ${u.nameBn}`,
  })), [isBn, intake.district])
  const unionOptions = useMemo(() => getUnionOptions(intake.district, intake.upazila).map((u) => ({
    value: u.nameEn,
    label: isBn ? u.nameBn : u.nameEn,
    sublabel: isBn ? u.nameEn : u.nameBn,
    searchText: `${u.nameEn} ${u.nameBn}`,
  })), [isBn, intake.district, intake.upazila])

  async function applyPoint(lat, lng, source, geocode) {
    let payload = geocode
    if (payload === undefined) {
      try { payload = await reverseGeocode(lat, lng) } catch { payload = null }
    }
    const match = matchBangladeshLocationFromGeocode({ address: payload?.address || {}, displayName: payload?.display_name || '', lat, lon: lng })
    if (!match.ok && match.outsideBangladesh) {
      setMessage(t('ctbOutsideBd'))
      return
    }
    const result = applyGeoPoint(intake, { lat, lng, source, match })
    setMessage(result.matched ? '' : t('bkGpsNoMatch'))
    onChange(result.intake)
  }

  async function useGps() {
    setLocating(true)
    setMessage('')
    try {
      const position = await getCurrentGpsPosition()
      await applyPoint(position.lat, position.lng, 'gps')
    } catch {
      setMessage(t('ctbGpsFailed'))
    } finally {
      setLocating(false)
    }
  }

  const hasPoint = String(intake.latitude ?? '') !== '' && String(intake.longitude ?? '') !== ''
  const sourceKey = { gps: 'bkLocationFromGps', map_pin: 'bkLocationFromMap', profile: 'bkLocationFromProfile' }[intake.locationSource]
  const select = (field, dataField, options, placeholderKey, disabled = false, after = null) => (
    <div className="telemedicine-field">
      <label htmlFor={`bk-${dataField}`}>{t(`bk${dataField[0].toUpperCase()}${dataField.slice(1)}Label`)}</label>
      <div data-field={dataField}>
        <SearchableSelect
          id={`bk-${dataField}`}
          value={intake[field] || ''}
          options={options}
          disabled={disabled}
          placeholder={t(placeholderKey)}
          searchPlaceholder={t('bkSearchPlaceholder')}
          emptyText={t('authNoMatchesFound')}
          onChange={(value) => onChange(applyLocationChange(intake, field, value))}
        />
      </div>
      {after}
    </div>
  )

  return (
    <fieldset className={`pmx-bk-location${error ? ' has-error' : ''}`} data-booking-location aria-describedby={error ? 'bk-location-error' : undefined}>
      <legend><MapPin size={15} aria-hidden="true" /> {t('bkLocationHeading')} <span aria-hidden="true">*</span></legend>
      <p className="pmx-bk-hint">{t('bkLocationHint')}</p>
      <div className="pmx-bk-chip-row">
        <button type="button" className="pm-ctb-chip pmx-bk-touch" data-action="use-gps" onClick={useGps} disabled={locating}>
          <Navigation size={14} aria-hidden="true" /> {locating ? t('ctbLocating') : t('bkUseGps')}
        </button>
        <button type="button" className="pm-ctb-chip pmx-bk-touch" data-action="pin-map" onClick={() => setPickerOpen(true)}>
          <MapPin size={14} aria-hidden="true" /> {t('bkPinMap')}
        </button>
      </div>
      {(hasPoint || sourceKey) && (
        <p className="pmx-bk-hint" data-location-source={intake.locationSource || ''}>
          {sourceKey ? `${t(sourceKey)}` : ''}
          {hasPoint ? ` · ${t('bkLocationPoint', { point: `${toLocaleDigits(Number(intake.latitude).toFixed(4), language)}, ${toLocaleDigits(Number(intake.longitude).toFixed(4), language)}` })}` : ''}
        </p>
      )}
      {message && <p className="pm-ctb-warning" role="alert">{message}</p>}
      <div className="pmx-bk-location-grid">
        {select('division', 'division', divisionOptions, 'bkDivisionPlaceholder')}
        {select('district', 'district', districtOptions, 'bkDistrictPlaceholder')}
        {select('upazila', 'upazila', upazilaOptions, 'bkUpazilaPlaceholder', !intake.district)}
        {intake.unionManual ? (
          <div className="telemedicine-field">
            <label htmlFor="bk-union-manual">{t('bkUnionManualLabel')}</label>
            <input
              id="bk-union-manual"
              data-field="union-manual"
              maxLength={INTAKE_LIMITS.unionName.max}
              value={intake.unionName || ''}
              onChange={(event) => onChange({ ...setUnionManual(intake, true, event.target.value), unionName: event.target.value })}
            />
            <button type="button" className="pmx-bk-link pmx-bk-touch" onClick={() => onChange(setUnionManual(intake, false))}>
              {t('bkUnionBackToList')}
            </button>
          </div>
        ) : (
          select('unionName', 'union', unionOptions, 'bkUnionPlaceholder', !intake.upazila, (
            <button
              type="button"
              className="pmx-bk-link pmx-bk-touch"
              data-action="union-manual"
              onClick={() => onChange(setUnionManual(intake, true, ''))}
            >
              {t('bkUnionNotListed')}
            </button>
          ))
        )}
      </div>
      {error && <small id="bk-location-error" className="pmx-bk-field-error" role="alert">{t(error)}</small>}
      {pickerOpen && (
        <Suspense fallback={null}>
          <MapPinPicker
            initialPosition={hasPoint ? { lat: Number(intake.latitude), lng: Number(intake.longitude) } : null}
            fallbackCenter={resolveAdminCentroid(intake.district, intake.upazila)}
            onConfirm={({ lat, lng, source, geocode }) => {
              setPickerOpen(false)
              applyPoint(lat, lng, source === 'gps' ? 'gps' : 'map_pin', geocode ?? undefined)
            }}
            onClose={() => setPickerOpen(false)}
            t={t}
          />
        </Suspense>
      )}
    </fieldset>
  )
}

/** 6. Problem description with a counter. */
export function BookingConcernField({ value, error = '', language, t, onChange }) {
  const length = String(value || '').trim().length
  return (
    <div className="telemedicine-field pmx-bk-full">
      <label htmlFor="bk-concern">{t('bkConcernLabel')} <span aria-hidden="true">*</span></label>
      <textarea
        id="bk-concern"
        data-field="concern"
        required
        rows={4}
        maxLength={INTAKE_LIMITS.concern.max}
        value={value || ''}
        placeholder={t('bkConcernPlaceholder')}
        aria-invalid={error ? true : undefined}
        aria-describedby={`bk-concern-counter${error ? ' bk-concern-error' : ''}`}
        onChange={(event) => onChange(event.target.value)}
      />
      <small id="bk-concern-counter" className={`pmx-bk-counter${length < INTAKE_LIMITS.concern.min ? ' is-short' : ''}`} aria-live="polite">
        {t('bkConcernCounter', { count: toLocaleDigits(length, language), max: toLocaleDigits(INTAKE_LIMITS.concern.max, language) })}
        {length < INTAKE_LIMITS.concern.min ? ` · ${t('bkConcernMin')}` : ''}
      </small>
      <FieldError id="bk-concern-error" messageKey={error} t={t} />
    </div>
  )
}

const CHIP_LABEL = { free: 'bkSlotFree', booked: 'bkSlotBooked', mine: 'bkSlotMine', unavailable: 'bkSlotUnavailable' }
const CHIP_ICON = { free: Clock, booked: Lock, mine: UserCheck, unavailable: CircleSlash }

/** 7. Day chips (next 7 Dhaka days) and the doctor's real slots from list_vet_slots. */
export function SlotPicker({ slots, days, selectedDay, selectedSlotId, loading = false, loadError = false, language, t, onSelectDay, onSelectSlot }) {
  const today = dhakaDateStr()
  const daySlots = slotsForDay(slots, selectedDay)
  const anyFree = slots.some((s) => s.chipState === 'free')
  return (
    <fieldset className="pmx-bk-slots" data-booking-slots>
      <legend><CalendarCheck size={15} aria-hidden="true" /> {t('bkSlotHeading')} <span aria-hidden="true">*</span></legend>
      <p className="pmx-bk-hint">{t('bkSlotHint')}</p>
      <div className="pmx-bk-day-row" role="group" aria-label={t('docModalSelectDate')}>
        {days.map((day) => {
          const free = slotsForDay(slots, day).filter((s) => s.chipState === 'free').length
          return (
            <button
              key={day}
              type="button"
              className={`pmx-bk-day${day === selectedDay ? ' is-active' : ''}`}
              data-slot-day={day}
              aria-pressed={day === selectedDay}
              onClick={() => onSelectDay(day)}
            >
              <span>{formatDayChip(day, { t, language, today })}</span>
              <small>{free > 0 ? t('bkDayFreeCount', { count: toLocaleDigits(free, language) }) : t('bkDayNoFree')}</small>
            </button>
          )
        })}
      </div>
      {loading && slots.length === 0 && <p className="pmx-bk-hint" role="status">{t('bkSlotsLoading')}</p>}
      {loadError && <p className="pm-ctb-warning" role="alert">{t('bkSlotsLoadError')}</p>}
      {!loading && !anyFree && (
        <div className="pmx-bk-empty" data-slot-empty role="status">
          <CircleSlash size={16} aria-hidden="true" />
          <span><strong>{t('bkSlotsEmpty')}</strong> {t('bkSlotsEmptyHint')}</span>
        </div>
      )}
      {daySlots.length > 0 ? (
        <div className="pmx-bk-slot-grid" role="radiogroup" aria-label={t('bkSlotHeading')}>
          {daySlots.map((slot) => {
            const selectable = slot.chipState === 'free'
            const chosen = selectable && slot.slotId === selectedSlotId
            const ChipIcon = CHIP_ICON[slot.chipState] || CircleSlash
            return (
              <button
                key={slot.slotId}
                type="button"
                role="radio"
                aria-checked={chosen}
                disabled={!selectable}
                className={`pmx-bk-slot is-${slot.chipState}${chosen ? ' is-chosen' : ''}`}
                data-slot={slot.slotId}
                data-slot-state={slot.chipState}
                onClick={() => selectable && onSelectSlot(slot)}
              >
                <span className="pmx-bk-slot-time">{formatSlotTimeDisplay(slot.time, language)}</span>
                <small>
                  <ChipIcon size={11} aria-hidden="true" />
                  {t(CHIP_LABEL[slot.chipState])} · {t('bkMinutes', { count: toLocaleDigits(slot.durationMins, language) })}
                </small>
              </button>
            )
          })}
        </div>
      ) : (
        !loading && anyFree && <p className="pmx-bk-hint">{t('bkSlotsDayEmpty')}</p>
      )}
    </fieldset>
  )
}
