// PoultryMedix document watermark: the transparent emblem, centred at ~8% opacity behind (visually)
// the clinical text, for prescriptions and payment receipts / invoices. Used by the printable HTML
// documents (window.print / downloaded .html); screens use <DocWatermark /> with the same values.

export const DOC_WATERMARK_SRC = '/images/logo-emblem-512.png'
export const DOC_WATERMARK_OPACITY = 0.08

/** Absolute URL, so the image still loads from a print popup or a downloaded receipt file. */
export function docWatermarkUrl(origin = globalThis.window?.location?.origin || '') {
  return `${origin}${DOC_WATERMARK_SRC}`
}

/**
 * CSS for a standalone printable document. `position: fixed` repeats the mark on every printed
 * page; `pointer-events: none` and the low opacity keep the text above it selectable and crisp.
 */
export const DOC_WATERMARK_CSS = `
    .pmx-doc-watermark {
      position: fixed;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      opacity: ${DOC_WATERMARK_OPACITY};
      pointer-events: none;
      user-select: none;
      z-index: 0;
      mix-blend-mode: multiply;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .pmx-doc-watermark img { width: min(58vw, 360px); height: auto; aspect-ratio: 1; object-fit: contain; }
    .pmx-doc-watermark span { font: 900 15px/1.2 system-ui, sans-serif; letter-spacing: 0.08em; color: #14532d; text-transform: uppercase; text-align: center; }
    @media print { .pmx-doc-watermark { opacity: ${DOC_WATERMARK_OPACITY} !important; } }`

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

/** Markup for the watermark; place it first inside <body>. */
export function docWatermarkHtml({ caption = 'PoultryMedix', origin } = {}) {
  return `<div class="pmx-doc-watermark" aria-hidden="true" data-pmx-watermark="logo">
      <img src="${escapeHtml(docWatermarkUrl(origin))}" alt="" />
      ${caption ? `<span>${escapeHtml(caption)}</span>` : ''}
    </div>`
}
