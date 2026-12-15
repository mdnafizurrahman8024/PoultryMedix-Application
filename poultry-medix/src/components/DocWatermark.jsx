import { DOC_WATERMARK_SRC, normalizeWatermarkLayout } from '../lib/docWatermark.js'
import './DocWatermark.css'

/**
 * Centred PoultryMedix logo lockup (dark-green bird silhouette + wordmark) at ~8% opacity for on-screen
 * prescriptions, receipts and pay slips. The parent needs `position: relative`; the mark never takes
 * taps and is kept in print.
 * layout: 'auto' (stacked on tall boxes, horizontal on wide / short ones), 'stacked' or 'horizontal'.
 */
export default function DocWatermark({ caption, className = '', layout = 'auto' }) {
  return (
    <div
      className={`pmx-doc-watermark-screen ${className}`.trim()}
      aria-hidden="true"
      data-pmx-watermark="logo"
      data-layout={normalizeWatermarkLayout(layout)}
    >
      <div className="pmx-lockup">
        <img src={DOC_WATERMARK_SRC} alt="" />
        <b>Poultry<i>Medix</i></b>
      </div>
      {caption ? <span>{caption}</span> : null}
    </div>
  )
}
