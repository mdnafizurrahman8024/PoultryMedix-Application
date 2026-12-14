import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import './FoldSection.css'

/**
 * A page section folded to one line: icon, title, a one-line summary of what is inside and an
 * optional badge; the body opens on click (UI/UX redesign, used on Outbreak Map and Farm Blueprint).
 * The body stays in the page while folded, so forms keep what was typed and map layers keep drawing.
 */
export default function FoldSection({ id, icon: IconComponent, title, summary, badge, tone, defaultOpen = false, className = '', children }) {
  const [open, setOpen] = useState(defaultOpen)
  const headingId = `fold-${id}-title`

  return (
    <details
      className={`pm-fold${tone ? ` is-${tone}` : ''}${className ? ` ${className}` : ''}`}
      data-fold={id}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary aria-labelledby={headingId}>
        {IconComponent && (
          <span className="pm-fold__icon" aria-hidden="true">
            <IconComponent size={19} strokeWidth={2} />
          </span>
        )}
        <span className="pm-fold__text">
          <strong id={headingId}>{title}</strong>
          {summary && <span className="pm-fold__summary">{summary}</span>}
        </span>
        {badge != null && badge !== '' && <span className="pm-fold__badge">{badge}</span>}
        <ChevronDown className="pm-fold__chevron" size={19} aria-hidden="true" />
      </summary>
      <div className="pm-fold__body">{children}</div>
    </details>
  )
}
