// PoultryMedix document watermark: the logo lockup of the launch card (the original emblem above the
// PoultryMedix title, optically centred), at ~8% opacity behind (visually) the clinical text, for prescriptions and payment receipts / invoices. Used by the printable HTML
// documents (window.print / downloaded .html); screens use <DocWatermark /> with the same values.

export const DOC_WATERMARK_SRC = '/images/logo-emblem-512.png'
export const DOC_WATERMARK_OPACITY = 0.08

/** The lockup's CSS (shared by the screen component and the printable documents). */
export const BRAND_LOCKUP_CSS = `
    /* Logo lockup of the launch card (index.html): the emblem above the PoultryMedix title in the
       original logo's proportions, as fractions of a square box. */
    .pmx-lockup { position: relative; display: block; flex: none; aspect-ratio: 1; container-type: inline-size; }
    .pmx-lockup img { position: absolute; left: 10.78%; top: 7.03%; width: 80.64%; height: 80.64%; max-width: none; }
    .pmx-lockup b { position: absolute; left: 0; right: 0; top: 77.2%; margin: 0; text-align: center; white-space: nowrap;
      font: 800 11.5cqw/1.1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; letter-spacing: .01em; text-transform: none; color: #274c35; }
    .pmx-lockup b i { font-style: normal; color: #c38155; }`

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
    .pmx-doc-watermark .pmx-lockup { width: min(62vw, 380px); }${BRAND_LOCKUP_CSS}
    .pmx-doc-watermark > span { font: 900 15px/1.2 system-ui, sans-serif; letter-spacing: 0.08em; color: #14532d; text-transform: uppercase; text-align: center; }
    @media print { .pmx-doc-watermark { opacity: ${DOC_WATERMARK_OPACITY} !important; } }`

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

/** Markup for the watermark; place it first inside <body>. */
export function docWatermarkHtml({ caption = 'PoultryMedix', origin } = {}) {
  return `<div class="pmx-doc-watermark" aria-hidden="true" data-pmx-watermark="logo">
      <div class="pmx-lockup"><img src="${escapeHtml(docWatermarkUrl(origin))}" alt="" /><b>Poultry<i>Medix</i></b></div>
      ${caption ? `<span>${escapeHtml(caption)}</span>` : ''}
    </div>`
}
