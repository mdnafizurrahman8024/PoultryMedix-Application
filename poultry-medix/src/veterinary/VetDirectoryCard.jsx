import { useState } from 'react'
import { BadgeCheck, Briefcase, CalendarCheck, CheckCircle2, CircleSlash, ClipboardCheck } from 'lucide-react'
import { toLocaleDigits } from '../lib/doctorsStore.js'
import { VET_BADGE, normalizeVetGender, vetImageCandidates, vetInitials } from '../lib/vetDirectory.js'

const BADGE_ICONS = { free: CheckCircle2, booked: CalendarCheck, unavailable: CircleSlash }

/**
 * Original default avatar for a female doctor without a photo: a simple head-and-shoulders
 * silhouette with shoulder-length hair (no initials, no cartoon).
 */
export function FemaleVetAvatar({ name, size = 'md' }) {
  return (
    <span className={`pmx-vet-photo is-${size} is-default-avatar`} role="img" aria-label={name} data-vet-avatar="female-default">
      <svg viewBox="0 0 64 64" width="70%" height="70%" aria-hidden="true" focusable="false">
        <path d="M32 9c-10.2 0-16.6 7.6-16.6 17.6 0 5.9 1.4 11.4 0.2 16.1 3.2 1.1 6.4 1.4 9.4 0.9C21.6 40 20.6 35.4 20.6 30.4 20.6 22 25.3 16.6 32 16.6S43.4 22 43.4 30.4c0 5-1 9.6-4.4 13.2 3 0.5 6.2 0.2 9.4-0.9-1.2-4.7 0.2-10.2 0.2-16.1C48.6 16.6 42.2 9 32 9Z" fill="currentColor" opacity="0.9" />
        <circle cx="32" cy="29.5" r="10.2" fill="currentColor" opacity="0.55" />
        <path d="M12.5 58c1.6-9.6 9.6-15.4 19.5-15.4S49.9 48.4 51.5 58Z" fill="currentColor" opacity="0.55" />
      </svg>
    </span>
  )
}

/**
 * Doctor photo from public/images/doctors/<image_key>.<ext>, only when the file is known to exist
 * (VET_PHOTO_FILES), so a doctor without a photo makes no request. Without a photo: the default
 * female avatar for a female doctor, the emerald initials avatar otherwise. A failed load never
 * breaks the page.
 */
export function VetPhoto({ imageKey, name, size = 'md', gender = '' }) {
  const candidates = vetImageCandidates(imageKey, import.meta.env?.BASE_URL || '/')
  const [attempt, setAttempt] = useState(0)
  if (attempt >= candidates.length) {
    if (normalizeVetGender(gender) === 'female') return <FemaleVetAvatar name={name} size={size} />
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
export function VetFacts({ doctor, language, t }) {
  const isBn = language === 'bn'
  const qualification = isBn ? (doctor.degreesBn || doctor.degrees) : doctor.degrees
  const experience = isBn ? (doctor.fieldExperienceBn || doctor.fieldExperience) : doctor.fieldExperience
  return (
    <>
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
export default function VetDirectoryCard({ doctor, badgeStatus, isSelected = false, language, t, onOpen }) {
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
        <VetFacts doctor={doctor} language={language} t={t} />
      </span>
      <span className="pmx-vet-card-foot">
        <VetBadge status={badgeStatus} t={t} />
      </span>
    </button>
  )
}
