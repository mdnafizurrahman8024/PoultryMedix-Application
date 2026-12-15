// PoultryMedix document watermark: the full logo lockup (bird emblem + PoultryMedix wordmark) at ~8%
// opacity behind the text of prescriptions and payment receipts / pay slips. Used by the printable HTML
// documents (window.print / downloaded .html); screens use <DocWatermark /> with the same values.
//
// The emblem is a dark-green monochrome silhouette (public/images/logo-emblem-watermark.png, built by
// scripts/build_watermark_emblem.py from logo-emblem-512.png): at 8% the original's pale colours vanish,
// so the bird is drawn in the wordmark's own dark green and stays exactly as visible as the wordmark.
// It is a plain <img>, so it survives window.print, saved .html files and every browser.
//
// Lockups: tall documents (A4 prescription, receipt sheet) get the stacked lockup (emblem above the
// wordmark, as on the launch card); wide, short ones (receipt rows) get the horizontal lockup (emblem
// left, wordmark right). layout 'auto' picks by the box's aspect ratio (container query).

export const DOC_WATERMARK_SRC = '/images/logo-emblem-watermark.png'
/** The original colour emblem the silhouette is built from. */
export const DOC_WATERMARK_SOURCE_EMBLEM = '/images/logo-emblem-512.png'
export const DOC_WATERMARK_OPACITY = 0.08
/** Silhouette and "Poultry" colour (the wordmark's dark green). */
export const DOC_WATERMARK_TINT = '#274c35'
export const DOC_WATERMARK_LAYOUTS = Object.freeze(['auto', 'stacked', 'horizontal'])
/** width / height at or above which 'auto' switches to the horizontal lockup. */
export const DOC_WATERMARK_WIDE_RATIO = '8/5'

const HORIZONTAL_RULES = (scope) => `
    ${scope} .pmx-lockup { aspect-ratio: auto; display: flex; align-items: center; gap: 3%; width: min(78%, 520px); width: min(78cqw, 520px, 250cqh); }
    ${scope} .pmx-lockup img { position: static; flex: none; width: 24%; height: auto; }
    ${scope} .pmx-lockup b { position: static; flex: none; text-align: left; font-size: 9.5cqw; }`

/**
 * The lockup's CSS (shared by the screen component and the printable documents). `root` is the
 * watermark box: it is a size container, so 'auto' can switch lockups by its aspect ratio.
 */
export function brandLockupCss(root) {
  return `
    /* Stacked lockup of the launch card (index.html): the emblem above the PoultryMedix wordmark in the
       original logo's proportions, as fractions of a square box. */
    ${root} { container: pmx-wm / size; }
    .pmx-lockup { position: relative; display: block; flex: none; aspect-ratio: 1; container-type: inline-size; }
    .pmx-lockup img { position: absolute; left: 10.78%; top: 7.03%; width: 80.64%; height: 80.64%; max-width: none; }
    .pmx-lockup b { position: absolute; left: 0; right: 0; top: 77.2%; margin: 0; text-align: center; white-space: nowrap;
      font: 800 11.5cqw/1.1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; letter-spacing: .01em; text-transform: none; color: ${DOC_WATERMARK_TINT}; }
    .pmx-lockup b i { font-style: normal; color: #c38155; }
    /* Horizontal lockup: emblem left, wordmark right (wide, short documents). */${HORIZONTAL_RULES(`${root}[data-layout="horizontal"]`)}
    @container pmx-wm (min-aspect-ratio: ${DOC_WATERMARK_WIDE_RATIO}) {${HORIZONTAL_RULES(`${root}[data-layout="auto"]`)}
    }`
}

/** Back-compat: the lockup CSS scoped to the printable watermark. */
export const BRAND_LOCKUP_CSS = brandLockupCss('.pmx-doc-watermark')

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
    .pmx-doc-watermark .pmx-lockup { width: min(62vw, 380px); width: min(62cqw, 380px, 70cqh); }${BRAND_LOCKUP_CSS}
    .pmx-doc-watermark > span { font: 900 15px/1.2 system-ui, sans-serif; letter-spacing: 0.08em; color: ${DOC_WATERMARK_TINT}; text-transform: uppercase; text-align: center; }
    @media print { .pmx-doc-watermark { opacity: ${DOC_WATERMARK_OPACITY} !important; } }`

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

/** 'stacked' | 'horizontal' | 'auto' (anything else is 'auto'). */
export function normalizeWatermarkLayout(layout) {
  return DOC_WATERMARK_LAYOUTS.includes(layout) ? layout : 'auto'
}

/**
 * Markup for the watermark; place it first inside <body>. Needs DOC_WATERMARK_CSS in the page.
 * Printable documents are A4 portrait, so the default is the stacked lockup; pass layout
 * 'horizontal' for a wide slip or 'auto' to follow the window's shape.
 */
export function docWatermarkHtml({ caption = 'PoultryMedix', origin, layout = 'stacked' } = {}) {
  return `<div class="pmx-doc-watermark" aria-hidden="true" data-pmx-watermark="logo" data-layout="${normalizeWatermarkLayout(layout)}">
      <div class="pmx-lockup"><img src="${escapeHtml(docWatermarkUrl(origin))}" alt="" /><b>Poultry<i>Medix</i></b></div>
      ${caption ? `<span>${escapeHtml(caption)}</span>` : ''}
    </div>`
}
