import { useState } from 'react'
import { BadgeCheck, Briefcase, CalendarCheck, CheckCircle2, CircleSlash, ClipboardCheck } from 'lucide-react'
import { toLocaleDigits } from '../lib/doctorsStore.js'
import { VetRatingLine } from './CareFollowup.jsx'
import { VET_BADGE, normalizeVetGender, vetImageCandidates, vetInitials } from '../lib/vetDirectory.js'

const BADGE_ICONS = { free: CheckCircle2, booked: CalendarCheck, unavailable: CircleSlash }

/**
 * Original default avatar (public/images/doctors/default-doctor-<gender>.svg) for a doctor
 * without a photo: a doctor in a white coat with a stethoscope, female or male. No initials.
 */
export function DefaultVetAvatar({ name, size = 'md', gender }) {
  const kind = normalizeVetGender(gender) === 'female' ? 'female' : 'male'
  const src = `${import.meta.env?.BASE_URL || '/'}images/doctors/default-doctor-${kind}.svg`
  return (
    <img
      className={`pmx-vet-photo is-${size} is-default-avatar`}
      src={src}
      alt={name}
      data-vet-avatar={`${kind}-default`}
      draggable="false"
    />
  )
}

/**
 * Doctor photo from public/images/doctors/<image_key>.<ext>, only when the file is known to exist
 * (VET_PHOTO_FILES), so a doctor without a photo makes no request. Without a photo: the default
 * female or male doctor avatar (by gender), the emerald initials avatar only when the gender is
 * unknown (the Dev Guest test card). A failed load never
 * breaks the page.
 */
export function VetPhoto({ imageKey, name, size = 'md', gender = '' }) {
  const candidates = vetImageCandidates(imageKey, import.meta.env?.BASE_URL || '/')
  const [attempt, setAttempt] = useState(0)
  if (attempt >= candidates.length) {
    if (normalizeVetGender(gender)) return <DefaultVetAvatar name={name} size={size} gender={gender} />
    return (
      <span className={`pmx-vet-photo is-${size} is-initials`} role="img" aria-label={name} data-vet-initials>
        {vetInitials(name)}
      </span>
    )
  }
  return (
    <img
      className={`pmx-vet-photo is-${size}`}
      src={candidates[attempt]}
      alt={name}
      loading="eager"
      decoding="async"
      data-vet-photo
      onError={() => setAttempt((n) => n + 1)}
    />
  )
}

/** Availability pill: icon + text, never colour alone. */
export function VetBadge({ status, t }) {
  const badge = VET_BADGE[status] || VET_BADGE.unavailable
  const BadgeIcon = BADGE_ICONS[badge.id] || CircleSlash
  return (
    <span className={`pmx-vet-badge is-${badge.tone}`} data-vet-badge={badge.id}>
      <BadgeIcon size={12} aria-hidden="true" />
      <span>{t(badge.labelKey)}</span>
    </span>
  )
}

/** The lines every doctor card and the details modal share: BVC, qualification, experience, cases. */
export function VetFacts({ doctor, rating, language, t }) {
  const isBn = language === 'bn'
  const qualification = isBn ? (doctor.degreesBn || doctor.degrees) : doctor.degrees
  const experience = isBn ? (doctor.fieldExperienceBn || doctor.fieldExperience) : doctor.fieldExperience
  return (
    <>
      <VetRatingLine rating={rating} t={t} language={language} />
      <span className="pmx-vet-line is-bvc" data-vet-bvc>
        <BadgeCheck size={12} aria-hidden="true" />
        <span>{t('vetBvcRegLine', { no: toLocaleDigits(doctor.regNo, language) })}</span>
      </span>
      {qualification && <span className="pmx-vet-line is-qualification" data-vet-qualification>{qualification}</span>}
      {experience && (
        <span className="pmx-vet-line is-experience" data-vet-experience>
          <Briefcase size={12} aria-hidden="true" />
          <span>{t('vetFieldExperienceLine', { text: experience })}</span>
        </span>
      )}
      <span className="pmx-vet-line is-cases" data-vet-cases={doctor.completedCasesCount || 0}>
        <ClipboardCheck size={12} aria-hidden="true" />
        <span>{t('vetCasesCompletedLine', { count: toLocaleDigits(doctor.completedCasesCount || 0, language) })}</span>
      </span>
    </>
  )
}

/** One card of the doctor grid. Same design for every doctor. */
export default function VetDirectoryCard({ doctor, rating = null, badgeStatus, isSelected = false, language, t, onOpen }) {
  const displayName = language === 'bn' ? (doctor.nameBn || doctor.name) : doctor.name
  return (
    <button
      type="button"
      className={`pmx-vet-card${isSelected ? ' is-selected' : ''}`}
      data-vet-card={doctor.id}
      data-vet-badge-status={badgeStatus}
      aria-pressed={isSelected}
      onClick={() => onOpen(doctor.id)}
    >
      <span className="pmx-vet-card-photo-wrap">
        <VetPhoto key={doctor.imageKey} imageKey={doctor.imageKey} name={displayName} gender={doctor.gender} />
        {doctor.isMe && <span className="pmx-vet-you-chip" data-vet-you>{t('vetYouChip')}</span>}
      </span>
      <strong className="pmx-vet-card-name" data-vet-name>{displayName}</strong>
      {doctor.isTest && <span className="pmx-vet-test-chip" data-vet-test>{t('vetTestOnlyChip')}</span>}
      <span className="pmx-vet-card-facts">
        <VetFacts doctor={doctor} rating={rating} language={language} t={t} />
      </span>
      <span className="pmx-vet-card-foot">
        <VetBadge status={badgeStatus} t={t} />
      </span>
    </button>
  )
}
