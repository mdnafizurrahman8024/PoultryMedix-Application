import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { SlidersHorizontal, X } from 'lucide-react'
import './FilterSheet.css'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

/**
 * One "Filter" button with a count of active filters (UI/UX redesign step 5). Used by the hospital
 * finder, notices, Clinical Log and seminars; the Android app has the same pattern
 * (lib/widgets/filter_sheet.dart).
 */
export function FilterButton({ count = 0, onClick, label, language, expanded }) {
  return (
    <button type="button" className={`pm-filter-btn${count ? ' has-active' : ''}`} onClick={onClick} aria-haspopup="dialog" aria-expanded={Boolean(expanded)}>
      <SlidersHorizontal size={16} aria-hidden="true" />
      <span>{label}</span>
      {count > 0 && <span className="pm-filter-btn__badge">{language === 'bn' ? toBn(count) : count}</span>}
    </button>
  )
}

/** Bottom sheet holding filter groups; changes apply at once, "Done" just closes it. */
export function FilterSheet({ open, onClose, title, onReset, resetLabel, doneLabel, closeLabel, children }) {
  const titleId = useId()
  const panelRef = useRef(null)
  // Latest onClose without re-running the open/close effect, so callers can pass inline arrows.
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })

  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    panelRef.current?.focus()
    const onKey = (event) => { if (event.key === 'Escape') closeRef.current?.() }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div className="pm-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section ref={panelRef} tabIndex={-1} className="pm-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <span className="pm-sheet__grip" aria-hidden="true" />
        <header className="pm-sheet__head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="pm-sheet__close" onClick={onClose} aria-label={closeLabel}><X size={18} /></button>
        </header>
        <div className="pm-sheet__body">{children}</div>
        <footer className="pm-sheet__foot">
          {onReset && <button type="button" className="pm-sheet__reset" onClick={onReset}>{resetLabel}</button>}
          <button type="button" className="pm-sheet__done" onClick={onClose}>{doneLabel}</button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}

/** One question in the sheet, answered by a row of choice chips (optionally with counts). */
export function FilterGroup({ label, options, value, onChange, language, disabled, hint }) {
  const num = (n) => (language === 'bn' ? toBn(n) : n)
  return (
    <fieldset className="pm-filter-group" disabled={disabled}>
      <legend>{label}</legend>
      {hint && <p className="pm-filter-group__hint">{hint}</p>}
      <div className="pm-filter-group__chips">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            className={`pm-filter-chip${value === option.value ? ' is-active' : ''}`}
            onClick={() => onChange(option.value)}
          >
            {option.icon && <option.icon size={15} aria-hidden="true" />}
            {option.label}
            {option.count !== undefined && <span className="pm-filter-chip__count">{num(option.count)}</span>}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
