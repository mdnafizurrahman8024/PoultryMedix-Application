/**
 * Compact colour plates of the Handbook toolbar: circular swatches with no text labels (every dot
 * has an EN / BN aria-label and title), an active ring on the selected one, and for highlights an
 * opacity slider (20 % – 90 %) with a live preview chip. They wrap onto more rows on narrow phones.
 *
 * The plates only report picks; DiseaseHandbook saves them (and records Undo / Redo).
 */
import { useId } from 'react'
import { Ban, RotateCcw } from 'lucide-react'
import {
  HIGHLIGHT_OPACITY_MAX,
  HIGHLIGHT_OPACITY_MIN,
  HIGHLIGHT_OPACITY_STEP,
  HIGHLIGHT_PALETTE,
  TEXT_COLORS,
  highlightHex,
  highlightNeedsDarkText,
  normalizeHighlightOpacity,
  rgbaOf,
} from '../lib/handbookMarkLogic.js'

const toBnDigits = (value) => String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])

/**
 * color          current highlight colour id, or 'none'
 * previewColor   colour shown in the preview chip when there is no highlight yet (the remembered one)
 * opacity        the slider value (0.2 – 0.9), owned by the parent
 * onPick(id)     a swatch was tapped
 * onClear()      the Clear circle was tapped (disabled when there is no highlight)
 * onOpacityInput(value)   live slider movement (preview only)
 * onOpacityCommit(value)  the slider was released / changed by keyboard: save it
 */
export function HighlightPlate({
  t,
  isBn,
  color,
  previewColor,
  opacity,
  onPick,
  onClear,
  onOpacityInput,
  onOpacityCommit,
}) {
  const labelId = useId()
  const value = normalizeHighlightOpacity(opacity)
  const percent = Math.round(value * 100)
  const percentLabel = `${isBn ? toBnDigits(percent) : percent}%`
  const hasHighlight = color && color !== 'none'
  const shownHex = highlightHex(hasHighlight ? color : previewColor) || HIGHLIGHT_PALETTE[0].hex
  const commit = (event) => onOpacityCommit?.(Number(event.currentTarget.value) / 100)

  return (
    <div className="pmx-hb-plate" role="group" aria-label={t('hbHlPlateLabel')} data-hb="highlight-plate">
      <div className="pmx-hb-plate-dots">
        {HIGHLIGHT_PALETTE.map((swatch) => {
          const selected = color === swatch.id
          return (
            <button
              key={swatch.id}
              type="button"
              className={`pmx-hb-swatch${selected ? ' is-selected' : ''}`}
              style={{ '--hb-sw': swatch.hex }}
              aria-label={t(swatch.labelKey)}
              title={t(swatch.labelKey)}
              aria-pressed={selected}
              data-hb-color={swatch.id}
              onClick={() => onPick?.(swatch.id)}
            />
          )
        })}
        <button
          type="button"
          className="pmx-hb-swatch is-clear"
          aria-label={t('hbHlClear')}
          title={t('hbHlClear')}
          disabled={!hasHighlight}
          data-hb-action="remove-highlight"
          onClick={() => onClear?.()}
        >
          <Ban size={13} aria-hidden="true" />
        </button>
      </div>
      <div className="pmx-hb-plate-opacity">
        <span className="pmx-hb-plate-label" id={labelId}>{t('hbHlOpacity')}</span>
        <input
          type="range"
          className="pmx-hb-plate-range"
          min={Math.round(HIGHLIGHT_OPACITY_MIN * 100)}
          max={Math.round(HIGHLIGHT_OPACITY_MAX * 100)}
          step={Math.round(HIGHLIGHT_OPACITY_STEP * 100)}
          value={percent}
          aria-labelledby={labelId}
          aria-valuetext={percentLabel}
          data-hb="highlight-opacity"
          onChange={(event) => onOpacityInput?.(Number(event.currentTarget.value) / 100)}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        <span
          className={`pmx-hb-plate-preview${highlightNeedsDarkText(shownHex, value) ? ' is-strong' : ''}`}
          style={{ backgroundColor: rgbaOf(shownHex, value) }}
          title={t('hbHlPreview')}
          aria-hidden="true"
        >
          Aa
        </span>
        <span className="pmx-hb-plate-pct" aria-hidden="true">{percentLabel}</span>
      </div>
    </div>
  )
}

/**
 * Text colour plate: Default / Auto, the six colours, and a small Reset circle.
 * textColor   current id ('' = Default / Auto)
 * onPick(id)  '' for Default / Reset
 */
export function TextColorPlate({ t, textColor, onPick }) {
  const current = textColor || ''
  return (
    <div className="pmx-hb-plate is-text" role="group" aria-label={t('hbColorPlateLabel')} data-hb="text-color-palette">
      <div className="pmx-hb-plate-dots">
        <button
          type="button"
          className={`pmx-hb-swatch is-auto${current ? '' : ' is-selected'}`}
          aria-label={t('hbColorAuto')}
          title={t('hbColorAuto')}
          aria-pressed={!current}
          data-hb-text-color="default"
          onClick={() => onPick?.('')}
        >
          <span aria-hidden="true">A</span>
        </button>
        {TEXT_COLORS.map((swatch) => {
          const selected = current === swatch.id
          return (
            <button
              key={swatch.id}
              type="button"
              className={`pmx-hb-swatch is-text-swatch${selected ? ' is-selected' : ''}`}
              style={{ '--hb-sw': swatch.hex, '--hb-sw-dark': swatch.darkHex }}
              aria-label={t(swatch.labelKey)}
              title={t(swatch.labelKey)}
              aria-pressed={selected}
              data-hb-text-color={swatch.id}
              onClick={() => onPick?.(swatch.id)}
            />
          )
        })}
        <button
          type="button"
          className="pmx-hb-swatch is-reset"
          aria-label={t('hbColorReset')}
          title={t('hbColorReset')}
          disabled={!current}
          data-hb-action="remove-text-color"
          onClick={() => onPick?.('')}
        >
          <RotateCcw size={11} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
