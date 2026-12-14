import { Check } from 'lucide-react'
import './StepFlow.css'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

/**
 * Numbered step header for long forms (UI/UX redesign step 5: Contribute, Rx Builder). Finished
 * steps can be revisited with a tap; later steps open through the form's Next button, which checks
 * the current step first. The Android app has the same header (lib/widgets/step_flow.dart).
 * steps: [{ id, label }]
 */
export function StepHeader({ steps, current, onSelect, language, ariaLabel }) {
  const num = (value) => (language === 'bn' ? toBn(value) : String(value))
  return (
    <ol className="pm-steps" aria-label={ariaLabel}>
      {steps.map((step, index) => {
        const state = index < current ? 'is-done' : index === current ? 'is-current' : 'is-next'
        const reachable = index < current
        return (
          <li key={step.id} className={`pm-steps__item ${state}`}>
            <button
              type="button"
              disabled={!reachable}
              aria-current={index === current ? 'step' : undefined}
              onClick={() => reachable && onSelect(index)}
            >
              <span className="pm-steps__dot" aria-hidden="true">{index < current ? <Check size={14} strokeWidth={3} /> : num(index + 1)}</span>
              <span className="pm-steps__label">{step.label}</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

/** Back / Next (or the form's submit) under the current step. */
export function StepNav({ current, total, onBack, onNext, backLabel, nextLabel, submit }) {
  return (
    <div className="pm-step-nav">
      {current > 0 ? (
        <button type="button" className="pm-step-nav__back" onClick={onBack}>{backLabel}</button>
      ) : <span />}
      {current < total - 1 ? (
        <button type="button" className="pm-step-nav__next" onClick={onNext}>{nextLabel}</button>
      ) : submit}
    </div>
  )
}

/** "More details (optional)" fold inside a step. */
export function OptionalFold({ title, hint, children, open }) {
  return (
    <details className="pm-optional" open={open || undefined}>
      <summary>
        <span>{title}</span>
        {hint && <small>{hint}</small>}
      </summary>
      <div className="pm-optional__body">{children}</div>
    </details>
  )
}
