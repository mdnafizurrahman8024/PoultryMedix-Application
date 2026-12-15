import { DOC_WATERMARK_SRC } from '../lib/docWatermark.js'
import './DocWatermark.css'

/**
 * Centred PoultryMedix logo lockup (emblem above the title, as on the launch card) at ~8% opacity for on-screen prescriptions and receipts. The parent
 * needs `position: relative`; the mark never takes taps and is kept in print.
 */
export default function DocWatermark({ caption, className = '' }) {
  return (
    <div className={`pmx-doc-watermark-screen ${className}`.trim()} aria-hidden="true" data-pmx-watermark="logo">
      <div className="pmx-lockup">
        <img src={DOC_WATERMARK_SRC} alt="" />
        <b>Poultry<i>Medix</i></b>
      </div>
      {caption ? <span>{caption}</span> : null}
    </div>
  )
}
