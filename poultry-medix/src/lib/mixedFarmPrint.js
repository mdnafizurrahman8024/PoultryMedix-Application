/**
 * The mixed-farm guide on paper: the blocks of mixedReport() as one HTML page with the farm map drawn in
 * it, printed from a hidden frame ("Save as PDF" in the print window). The phone draws the same blocks
 * in lib/features/farm/planner/mixed_farm_pdf.dart.
 */
import { DOC_WATERMARK_CSS, docWatermarkHtml } from './docWatermark.js'
import { houseRect, rectOf, shedSizes } from './farmMap.js'
import { SHED_PALETTE } from './shed3dScene.js'

export const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** The farm from above as an SVG string: every thing has a number, the names stand under the map. */
export function farmMapSvg({ map, sizes, num, north, width = 680, maxHeight = 310 }) {
  const { land, items } = map
  const pal = SHED_PALETTE.day
  const sheds = items.filter((it) => it.type === 'shed').length
  const pad = 14
  const side = 26 // room for the arrow to the north
  const k = Math.min((width - 2 * pad - side) / land.l, (maxHeight - 2 * pad) / land.w)
  const W = land.l * k + 2 * pad + side
  const H = land.w * k + 2 * pad
  const f = (v) => Math.round(v * 10) / 10
  const rect = (r, style) => `<rect x="${f(pad + r.x * k)}" y="${f(pad + r.y * k)}" width="${f(r.w * k)}" height="${f(r.h * k)}" ${style}/>`
  const out = [rect({ x: 0, y: 0, w: land.l, h: land.w }, 'fill="#eef4e2" stroke="#6f5a3e" stroke-width="1.5" stroke-dasharray="6 3"')]
  const big = items.filter((it) => it.type === 'shed' || it.type === 'pond')
  for (const it of big) {
    const r = rectOf(it, sizes, sheds)
    if (it.type === 'pond') {
      out.push(rect(r, `rx="${f(Math.min(r.w, r.h) * k * 0.26)}" fill="${pal.pond}" stroke="${pal.bank}" stroke-width="2"`))
      continue
    }
    const own = shedSizes(it, sizes)
    if (own.yardFt > 0) out.push(rect(r, `fill="${own.pondDecimal > 0 ? pal.yardEarth : pal.yardStraw}" stroke="${pal.fencePost}" stroke-dasharray="4 2"`))
    out.push(rect(houseRect(it, sizes), `fill="${pal.tin}" stroke="${pal.edge}" stroke-width="1.2"`))
  }
  items.forEach((it, i) => {
    const r = rectOf(it, sizes, sheds)
    const x = f(pad + (r.x + r.w / 2) * k)
    const y = f(pad + (r.y + r.h / 2) * k)
    out.push(`<circle cx="${x}" cy="${y}" r="10" fill="#ffffff" stroke="#14532d" stroke-width="1.4"/><text x="${x}" y="${f(y + 4)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#14532d">${escapeHtml(num(i + 1))}</text>`)
  })
  out.push(`<g transform="translate(${f(W - 16)}, 28)"><path d="M0 -11 L5 5 L-5 5 Z" fill="#c2410c"/><text y="17" text-anchor="middle" font-size="11" font-weight="700" fill="#c2410c">${escapeHtml(north)}</text></g>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(W)} ${f(H)}" width="${f(W)}" height="${f(H)}">${out.join('')}</svg>`
}

function blockHtml(b, mapHtml) {
  const text = escapeHtml(b.text)
  if (b.k === 'title') return `<header><b class="brand">Poultry<i>Medix</i></b><h1>${text}</h1><span>${escapeHtml(b.sub)}</span></header>`
  if (b.k === 'h') return `<h2>${text}</h2>`
  if (b.k === 'warn') return `<p class="warn">${text}</p>`
  if (b.k === 'li') return `<p class="li"><b>${b.num ? escapeHtml(b.num) : '•'}</b><span>${text}</span></p>`
  if (b.k === 'small') return `<p class="small">${text}</p>`
  if (b.k === 'map') return mapHtml
  if (b.k === 'table') {
    const row = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join('')}</tr>`
    return `<table><thead>${row(b.head, 'th')}</thead><tbody>${b.rows.map((r) => row(r, 'td')).join('')}</tbody></table>`
  }
  return `<p${b.bold ? ' class="lead"' : ''}>${text}</p>`
}

/** A complete HTML page for these blocks. `legend` = names of the things on the map, in its order. */
export function mixedReportHtml({ blocks, svg, legend, num, language, origin }) {
  const mapHtml = `<figure>${svg}<figcaption>${legend.map((name, i) => `<span><b>${escapeHtml(num(i + 1))}</b> ${escapeHtml(name)}</span>`).join('')}</figcaption></figure>`
  const body = blocks.map((b) => blockHtml(b.n ? { ...b, num: num(b.n) } : b, mapHtml)).join('\n')
  return `<!doctype html>
<html lang="${language === 'bn' ? 'bn' : 'en'}">
<head>
  <meta charset="utf-8" />
  <title>PoultryMedix – ${escapeHtml(blocks[0]?.text)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font: 12px/1.5 "Noto Sans Bengali", "Hind Siliguri", "Nirmala UI", system-ui, sans-serif; color: #1f2937; }
    main { position: relative; z-index: 1; }
    header { display: grid; grid-template-columns: 1fr auto; align-items: end; gap: 0 12px; padding-bottom: 8px; border-bottom: 2px solid #1e7e53; }
    header .brand { grid-column: 1 / -1; color: #274c35; font-size: 12px; } header i { font-style: normal; color: #c38155; }
    h1 { margin: 0; font-size: 20px; line-height: 1.3; color: #14532d; }
    h2 { margin: 16px 0 6px; font-size: 14.5px; line-height: 1.35; color: #14532d; break-after: avoid; }
    p { margin: 4px 0; } .lead { margin-top: 10px; font-weight: 700; break-after: avoid; }
    .warn { margin: 10px 0 0; padding: 8px 10px; border: 1px solid #f1d19a; border-radius: 6px; background: #fdf6e9; color: #78350f; font-weight: 600; }
    .li { display: grid; grid-template-columns: 18px 1fr; break-inside: avoid; } .li b { color: #14532d; }
    .small { color: #475569; font-size: 10.5px; }
    table { width: 100%; margin: 4px 0 6px; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 4px 6px; border-bottom: 1px solid #d9e2dc; text-align: start; vertical-align: top; }
    th { background: #eef7f1; color: #14532d; font-size: 11px; } tr { break-inside: avoid; }
    figure { margin: 6px 0; break-inside: avoid; } svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
    figcaption { display: flex; flex-wrap: wrap; gap: 2px 14px; margin-top: 6px; }
    ${DOC_WATERMARK_CSS}
  </style>
</head>
<body>
${docWatermarkHtml({ caption: '', origin })}
<main>
${body}
</main>
</body>
</html>`
}

/** Opens the print window for a page without leaving the app; resolves once the window was asked for. */
export function printHtml(html) {
  return new Promise((resolve, reject) => {
    const old = document.getElementById('pmx-print-frame')
    old?.remove()
    const frame = document.createElement('iframe')
    frame.id = 'pmx-print-frame'
    frame.title = 'print'
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0;visibility:hidden'
    frame.onload = () => {
      try {
        frame.contentWindow.focus()
        frame.contentWindow.print()
        resolve()
      } catch (error) {
        reject(error)
      }
    }
    frame.srcdoc = html
    document.body.appendChild(frame)
  })
}
