/**
 * Trainings, workshops, seminars and courses: the rules both apps share. No network, no React.
 * Android twin: lib/features/training/training_events.dart. Both run tests/fixtures/trainingCases.json.
 * The database (202701030001_training_events.sql and later) checks everything again.
 */
export const TRAINING_KINDS = ['training', 'workshop', 'seminar', 'course']
export const TRAINING_AUDIENCES = ['farmer', 'vet_student', 'intern_vet', 'reg_vet']
const HOUR = 3_600_000
const DAY = 24 * HOUR
const DHAKA = 6 * HOUR
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর']

const ms = (value) => Date.parse(String(value || ''))
const bnDigits = (value) => String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])
const latinDigits = (value) => String(value ?? '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d))
const clean = (value) => String(value ?? '').trim()

/** "+880 1712-345678" or "০১৭১২৩৪৫৬৭৮" → "01712345678"; '' when it is not a mobile number. */
export function bdMobile(value) {
  const digits = latinDigits(value).replace(/[\s()+-]/g, '').replace(/^(00)?88(?=01)/, '')
  return /^01[3-9]\d{8}$/.test(digits) ? digits : ''
}

/** A safe web address, or ''. "example.com/form" gets https://; http and other schemes are refused. */
export function httpsLink(value) {
  const text = clean(value)
  if (!text) return ''
  const link = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`
  return /^https:\/\/[^\s/.]+\.[^\s]+$/i.test(link) && link.length <= 500 ? link.replace(/^https/i, 'https') : ''
}

/** Date and time typed in Bangladesh time → ISO, or ''. */
export function dhakaIso(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^\d{2}:\d{2}$/.test(time || '')) return ''
  const value = ms(`${date}T${time}:00+06:00`)
  return Number.isFinite(value) ? new Date(value).toISOString() : ''
}

/** ISO → { date, time } in Bangladesh time, for the form. */
export function dhakaParts(iso) {
  const value = ms(iso)
  if (!Number.isFinite(value)) return { date: '', time: '' }
  const text = new Date(value + DHAKA).toISOString()
  return { date: text.slice(0, 10), time: text.slice(11, 16) }
}

/** "৫ জানুয়ারি ২০২৭, সন্ধ্যা ৭:০০" / "5 January 2027, 7:00 PM", Bangladesh time. */
export function trainingWhen(iso, bn) {
  const value = ms(iso)
  if (!Number.isFinite(value)) return ''
  const d = new Date(value + DHAKA)
  const h = d.getUTCHours()
  const clock = `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}`
  if (!bn) return `${d.getUTCDate()} ${MONTHS_EN[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${clock} ${h < 12 ? 'AM' : 'PM'}`
  const part = h < 4 ? 'রাত' : h < 6 ? 'ভোর' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকাল' : h < 20 ? 'সন্ধ্যা' : 'রাত'
  return bnDigits(`${d.getUTCDate()} ${MONTHS_BN[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${part} ${clock}`)
}

/** Text in the reader's language; the other language when that one is empty. */
export function trainingText(event, field, bn) {
  const mine = clean(event?.[`${field}_${bn ? 'bn' : 'en'}`])
  return mine || clean(event?.[`${field}_${bn ? 'en' : 'bn'}`])
}

export const trainingEnd = (event) => ms(event?.starts_at) + (Number(event?.duration_minutes) || 0) * 60_000

/** 'cancelled' | 'ended' | 'running' | 'upcoming' */
export function trainingPhase(event, now = Date.now()) {
  if (event?.status === 'cancelled') return 'cancelled'
  if (now >= trainingEnd(event)) return 'ended'
  return now >= ms(event?.starts_at) ? 'running' : 'upcoming'
}

/**
 * What was written down after the event (the admin panel on pranimedix.app), or null while there is nothing to show.
 * A number nobody wrote stays null: it is never shown as 0. People who registered in the app are counted by themselves.
 */
export function trainingRecord(event, bn, now = Date.now()) {
  if (trainingPhase(event, now) !== 'ended') return null
  const count = (value) => (Number.isInteger(value) && value >= 0 ? value : null)
  const registered = count(event.record_registered) ?? (event.registration_url ? null : count(event.registered) || null)
  const record = { registered, attended: count(event.record_attended), certificates: count(event.record_certificates), note: trainingText(event, 'record_note', bn) }
  return Object.values(record).some((value) => value !== null && value !== '') ? record : null
}

/**
 * What the reader can do: 'confirmed' (own registration), 'not_for_you', 'open' or 'closed'.
 */
export function registrationState(event, role, now = Date.now()) {
  const phase = trainingPhase(event, now)
  if (phase === 'ended' || phase === 'cancelled') return 'closed'
  if (event.my_status === 'confirmed') return 'confirmed'
  if (phase === 'running' || (event.register_by && now > ms(event.register_by))) return 'closed'
  if (!(event.audience || []).includes(role)) return 'not_for_you'
  return 'open'
}

/** The board of one role: coming first (soonest first), then past ones (newest first). */
export function boardEvents(events, role, now = Date.now()) {
  const over = (event) => ['ended', 'cancelled'].includes(trainingPhase(event, now))
  return (events || [])
    .filter((event) => (event.audience || []).includes(role) || event.can_manage || event.my_status === 'confirmed')
    .sort((a, b) => over(a) - over(b) || (over(a) ? ms(b.starts_at) - ms(a.starts_at) : ms(a.starts_at) - ms(b.starts_at)))
}

const ALERT_ORDER = ['cancelled', 'soon', 'confirmed', 'new']

/** Notifications. The id carries the start time, so a new date is news again. */
export function trainingAlerts(events, role, now = Date.now()) {
  return (events || []).flatMap((event) => {
    if (now >= trainingEnd(event)) return []
    const mine = event.my_status === 'confirmed'
    let kind = ''
    if (event.status === 'cancelled') kind = mine ? 'cancelled' : ''
    else if (event.my_status === 'confirmed') kind = ms(event.starts_at) - now <= DAY ? 'soon' : 'confirmed'
    else if (!event.can_manage && registrationState(event, role, now) === 'open') kind = 'new'
    return kind ? [{ id: `training-${event.id}-${kind}-${ms(event.starts_at) / 60_000}`, kind, event }] : []
  }).sort((a, b) => ALERT_ORDER.indexOf(a.kind) - ALERT_ORDER.indexOf(b.kind) || ms(a.event.starts_at) - ms(b.event.starts_at)).slice(0, 8)
}

const number = (value) => {
  const text = latinDigits(value).trim()
  return /^\d+$/.test(text) ? Number(text) : text === '' ? null : NaN
}

/** The organiser's form → { event } for the database, or { errors: { field: translationKey } }. */
export function readTrainingForm(form, now = Date.now()) {
  const errors = {}
  const need = (field, ok, key) => { if (!ok) errors[field] = key }
  const title = clean(form.title_bn)
  const audience = TRAINING_AUDIENCES.filter((role) => (form.audience || []).includes(role))
  const startsAt = dhakaIso(form.date, form.time)
  const hours = Number(latinDigits(form.hours).trim())
  const registerBy = form.register_date ? dhakaIso(form.register_date, '23:59') : ''
  const fee = number(form.fee_bdt) ?? 0
  const phone = clean(form.contact_phone) ? bdMobile(form.contact_phone) : ''
  const offline = form.mode === 'offline'
  need('kind', TRAINING_KINDS.includes(form.kind), 'trErrKind')
  need('audience', audience.length > 0, 'trErrAudience')
  need('title_bn', title.length >= 3 && title.length <= 160, 'trErrTitle')
  need('details_bn', clean(form.details_bn).length >= 10 && clean(form.details_bn).length <= 4000, 'trErrDetails')
  need('organizer', clean(form.organizer).length >= 2, 'trErrOrganizer')
  need('contact_phone', !clean(form.contact_phone) || phone, 'trErrPhone')
  need('venue', !offline || clean(form.venue).length >= 3, 'trErrVenue')
  need('place', !offline || (form.district && form.upazila), 'placeRequired')
  need('join_url', offline || !clean(form.join_url) || httpsLink(form.join_url), 'trErrLink')
  need('registration_url', !clean(form.registration_url) || httpsLink(form.registration_url), 'trErrLink')
  need('date', startsAt && ms(startsAt) > now, 'trErrDate')
  need('hours', hours >= 0.25 && hours <= 2160, 'trErrHours')
  need('register_date', !form.register_date || (registerBy && startsAt && form.register_date <= form.date && ms(registerBy) > now), 'trErrDeadline')
  need('fee_bdt', fee >= 0 && fee <= 100_000, 'trErrFee')
  if (Object.keys(errors).length) return { errors }
  return {
    event: {
      kind: form.kind,
      audience,
      title_bn: title,
      title_en: clean(form.title_en).slice(0, 160),
      details_bn: clean(form.details_bn),
      details_en: clean(form.details_en).slice(0, 4000),
      organizer: clean(form.organizer).slice(0, 120),
      contact_phone: phone,
      mode: offline ? 'offline' : 'online',
      venue: offline ? clean(form.venue).slice(0, 200) : '',
      district: offline ? form.district : '',
      upazila: offline ? form.upazila : '',
      join_url: offline ? '' : httpsLink(form.join_url),
      registration_url: httpsLink(form.registration_url),
      fee_bdt: fee,
      starts_at: startsAt,
      duration_minutes: Math.round(hours * 60),
      // The last day counts in full, but registration never outlives the start.
      register_by: registerBy ? new Date(Math.min(ms(registerBy), ms(startsAt))).toISOString() : null,
    },
  }
}

/** { name, phone, district, upazila } → { values } or { errors }. */
export function readRegistrationForm(form) {
  const errors = {}
  const name = clean(form.name)
  const phone = bdMobile(form.phone)
  if (name.length < 2 || name.length > 120) errors.name = 'trErrName'
  if (!phone) errors.phone = 'trErrPhone'
  if (!form.district || !form.upazila) errors.place = 'placeRequired'
  return Object.keys(errors).length ? { errors } : { values: { name, phone, district: form.district, upazila: form.upazila } }
}
