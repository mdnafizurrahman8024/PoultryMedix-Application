import { useId, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import {
  formatPlannerNumber,
  plannerBlurUpdate,
  plannerTypingUpdate,
  presetPlannerNumber,
  stepPlannerNumber,
} from '../../lib/plannerNumber.js'
import './planner.css'

/**
 * Exact numeric planner input: type 80, 85, 123 … (no snapping). The box text is never rewritten
 * while typing — only junk is filtered — and is normalised on blur / Enter or by −/+ / presets.
 */
export default function PlannerNumberField({
  id,
  label,
  value,
  onChange,
  spec,
  unit,
  presets,
  formatPreset,
  steppers = true,
  hint,
  wide = false,
}) {
  const { t, language } = useLanguage()
  const autoId = useId()
  const inputId = id || `fp-num-${autoId}`
  const hintId = `${inputId}-hint`
  const [draft, setDraft] = useState(() => formatPlannerNumber(value, spec))
  const [synced, setSynced] = useState(value)
  const [clampHint, setClampHint] = useState(null)

  // A value changed from outside (farm type reset, another field) refreshes the box; a value this
  // field just committed while typing does not, so the cursor stays where the user left it.
  if (!Object.is(value, synced)) {
    setSynced(value)
    setDraft(formatPlannerNumber(value, spec))
    setClampHint(null)
  }

  function commit(next) {
    setSynced(next)
    onChange(next)
  }

  function handleChange(event) {
    const update = plannerTypingUpdate(event.target.value, spec)
    setDraft(update.text)
    setClampHint(update.hint)
    if (update.commit !== null && !Object.is(update.commit, value)) commit(update.commit)
  }

  function handleBlur() {
    const update = plannerBlurUpdate(draft, spec, value)
    setDraft(update.text)
    setClampHint(update.hint)
    if (!Object.is(update.value, value)) commit(update.value)
  }

  function setExact(next) {
    setDraft(formatPlannerNumber(next, spec))
    setClampHint(null)
    if (!Object.is(next, value)) commit(next)
  }

  const locale = language === 'bn' ? 'bn-BD' : 'en-US'
  const fmt = (n) => Number(n).toLocaleString(locale)
  const hintText = clampHint === 'max'
    ? t('fpHintMax', { max: fmt(spec.max) })
    : clampHint === 'min'
      ? t('fpHintMin', { min: fmt(spec.min) })
      : hint
  const decimal = (spec?.decimals || 0) > 0

  return (
    <div className={`fp-number${wide ? ' is-wide' : ''}`}>
      <label className="fp-number-label" htmlFor={inputId}>{label}</label>
      <div className="fp-number-row">
        {steppers && (
          <button
            type="button"
            className="fp-step-btn"
            aria-label={t('fpDecrease', { label })}
            onClick={() => setExact(stepPlannerNumber(value, -1, spec))}
          >
            <Minus size={15} aria-hidden="true" />
          </button>
        )}
        <div className="fp-number-box">
          <input
            id={inputId}
            type="text"
            inputMode={decimal ? 'decimal' : 'numeric'}
            autoComplete="off"
            enterKeyHint="done"
            spellCheck={false}
            value={draft}
            onChange={handleChange}
            onBlur={handleBlur}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
            aria-describedby={hintText ? hintId : undefined}
          />
          {unit && <span className="fp-number-unit">{unit}</span>}
        </div>
        {steppers && (
          <button
            type="button"
            className="fp-step-btn"
            aria-label={t('fpIncrease', { label })}
            onClick={() => setExact(stepPlannerNumber(value, 1, spec))}
          >
            <Plus size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {presets?.length > 0 && (
        <div className="fp-presets" role="group" aria-label={label}>
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={value === preset}
              className={`blueprint-chip${value === preset ? ' is-active' : ''}`}
              onClick={() => setExact(presetPlannerNumber(preset, spec))}
            >
              {formatPreset ? formatPreset(preset) : fmt(preset)}
            </button>
          ))}
        </div>
      )}
      {hintText && (
        <small id={hintId} className={`fp-number-hint${clampHint ? ' is-clamped' : ''}`} role={clampHint ? 'status' : undefined}>
          {hintText}
        </small>
      )}
    </div>
  )
}
