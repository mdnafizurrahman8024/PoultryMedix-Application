import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  DOC_WATERMARK_CSS,
  DOC_WATERMARK_OPACITY,
  DOC_WATERMARK_SOURCE_EMBLEM,
  DOC_WATERMARK_SRC,
  DOC_WATERMARK_TINT,
  docWatermarkHtml,
  docWatermarkUrl,
} from '../src/lib/docWatermark.js'
import { buildDigitalReceiptMarkup } from '../src/lib/paymentAdapter.js'
import { dismissLaunchSplash } from '../src/lib/launchSplash.js'

const publicFile = (path) => fileURLToPath(new URL(`../public${path}`, import.meta.url))

test('watermark is the transparent emblem at 6–10% opacity', () => {
  assert.ok(DOC_WATERMARK_OPACITY >= 0.06 && DOC_WATERMARK_OPACITY <= 0.1)
  assert.ok(existsSync(publicFile(DOC_WATERMARK_SRC)), `${DOC_WATERMARK_SRC} must exist in public/`)
  assert.match(DOC_WATERMARK_CSS, /pointer-events: none/)
  assert.match(DOC_WATERMARK_CSS, /@media print/)
  assert.equal(docWatermarkUrl('https://app.example'), `https://app.example${DOC_WATERMARK_SRC}`)
})

test('watermark is the launch card lockup: fixed emblem above the PoultryMedix title', () => {
  const html = docWatermarkHtml({ origin: 'https://app.example' })
  assert.match(html, /class="pmx-lockup"><img src="https:\/\/app\.example\/images\/logo-emblem-watermark\.png" alt="" \/><b>Poultry<i>Medix<\/i><\/b>/)
  // Same geometry as the splash card in index.html.
  assert.match(DOC_WATERMARK_CSS, /left: 10\.78%; top: 7\.03%; width: 80\.64%/)
  assert.match(DOC_WATERMARK_CSS, /color: #c38155/)
})

/** Reads a PNG's chunks (type -> data) without any image library. */
function pngChunks(file) {
  const buf = readFileSync(file)
  assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG')
  const chunks = {}
  let at = 8
  while (at < buf.length) {
    const len = buf.readUInt32BE(at)
    const type = buf.subarray(at + 4, at + 8).toString('latin1')
    chunks[type] = buf.subarray(at + 8, at + 8 + len)
    at += 12 + len
  }
  return chunks
}

test('emblem is a dark-green monochrome silhouette (every palette entry is the wordmark green)', () => {
  assert.equal(DOC_WATERMARK_TINT.toLowerCase(), '#274c35')
  assert.ok(existsSync(publicFile(DOC_WATERMARK_SOURCE_EMBLEM)), 'source emblem stays in public/')
  const chunks = pngChunks(publicFile(DOC_WATERMARK_SRC))
  assert.equal(chunks.IHDR[9], 3, 'palette PNG')
  assert.ok(chunks.PLTE && chunks.PLTE.length >= 3, 'has a palette')
  assert.ok(chunks.tRNS && chunks.tRNS.length > 0, 'alpha comes from tRNS (transparent background)')
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(DOC_WATERMARK_TINT.slice(i, i + 2), 16))
  for (let i = 0; i < chunks.PLTE.length; i += 3) {
    assert.deepEqual([...chunks.PLTE.subarray(i, i + 3)], [r, g, b], `palette entry ${i / 3} is ${DOC_WATERMARK_TINT}`)
  }
  // Silhouette and "Poultry" share the colour, so the emblem is as visible as the wordmark.
  assert.match(DOC_WATERMARK_CSS, new RegExp(`\\.pmx-lockup b \\{[^}]*color: ${DOC_WATERMARK_TINT}`))
})

test('stacked lockup on tall documents, horizontal on wide / short ones', () => {
  const stacked = docWatermarkHtml({ origin: 'https://app.example' })
  assert.match(stacked, /data-layout="stacked"/, 'printable A4 documents default to the stacked lockup')
  assert.match(docWatermarkHtml({ layout: 'horizontal' }), /data-layout="horizontal"/)
  assert.match(docWatermarkHtml({ layout: 'auto' }), /data-layout="auto"/)
  assert.match(docWatermarkHtml({ layout: 'sideways' }), /data-layout="auto"/, 'unknown layouts fall back to auto')
  // Horizontal: emblem left (static, 24% wide), wordmark right; auto switches at 8:5 via a container query.
  assert.match(DOC_WATERMARK_CSS, /\[data-layout="horizontal"\] \.pmx-lockup \{ aspect-ratio: auto; display: flex/)
  assert.match(DOC_WATERMARK_CSS, /@container pmx-wm \(min-aspect-ratio: 8\/5\) \{[\s\S]*\[data-layout="auto"\] \.pmx-lockup img \{ position: static; flex: none; width: 24%/)
  assert.match(DOC_WATERMARK_CSS, /container: pmx-wm \/ size/)
  const screenCss = readFileSync(fileURLToPath(new URL('../src/components/DocWatermark.css', import.meta.url)), 'utf8')
  assert.match(screenCss, /opacity: 0\.08/)
  assert.match(screenCss, /container: pmx-wm \/ size/)
  assert.match(screenCss, /@container pmx-wm \(min-aspect-ratio: 8\/5\)/)
  assert.match(screenCss, /\[data-layout="horizontal"\] \.pmx-lockup img \{ position: static; flex: none; width: 24%/)
  assert.match(screenCss, /left: 10\.78%; top: 7\.03%; width: 80\.64%/, 'stacked geometry matches the printable one')
})

test('every prescription, receipt and pay-slip surface carries the shared watermark', () => {
  const src = (file) => readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf8')
  for (const file of ['veterinary/Telemedicine.jsx', 'veterinary/DigitalReceiptModal.jsx', 'veterinary/MfsCheckout.jsx', 'veterinary/RxReviewModal.jsx', 'veterinary/ClinicalLog.jsx']) {
    assert.match(src(file), /<DocWatermark\b/, `${file} renders <DocWatermark />`)
  }
  const log = src('veterinary/ClinicalLog.jsx')
  for (const fn of ['prescriptionMarkup', 'consultationMarkup']) {
    const body = log.slice(log.indexOf(`function ${fn}(`), log.indexOf('\nfunction ', log.indexOf(`function ${fn}(`) + 10))
    assert.match(body, /docWatermarkHtml\(/, `printed ${fn} carries the watermark`)
  }
  assert.match(log, /\$\{DOC_WATERMARK_CSS\}/, 'printed Clinical Log documents include the watermark CSS')
  assert.match(log, /<ReceiptWatermarkWrap active caption=/, 'on-screen prescription detail is watermarked')
})

test('watermark markup escapes its caption', () => {
  const html = docWatermarkHtml({ caption: '<b>x</b>', origin: 'https://app.example' })
  assert.match(html, /data-pmx-watermark="logo"/)
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/)
  assert.doesNotMatch(html, /<b>x<\/b>/)
})

test('printable / downloadable payment receipt carries the logo watermark (EN and BN)', () => {
  const receipt = { trxId: 'PMX-TRX-1', amount: 500, status: 'Completed', doctorName: 'Dr. Test' }
  for (const lang of ['en', 'bn']) {
    const html = buildDigitalReceiptMarkup(receipt, lang)
    assert.match(html, /class="pmx-doc-watermark"/)
    assert.ok(html.includes(DOC_WATERMARK_SRC))
    assert.ok(html.indexOf('pmx-doc-watermark" aria-hidden') < html.indexOf('class="hdr"'), 'watermark sits behind the content')
    assert.match(html, /PMX-TRX-1/)
  }
})

test('launch splash lifts away after the minimum time and the app slides in', async () => {
  const classes = new Set()
  const rootClasses = new Set()
  let removed = false
  const splash = {
    classList: { add: (c) => classes.add(c) },
    setAttribute() {},
    remove: () => { removed = true },
  }
  const root = { classList: { add: (c) => rootClasses.add(c) } }
  const doc = { getElementById: (id) => ({ 'pm-splash': splash, root })[id] ?? null }
  assert.equal(dismissLaunchSplash({ minMs: 0, doc }), true)
  // Wait for the fade-out timer; poll instead of one fixed sleep so a busy machine doesn't fail it.
  for (let waited = 0; !removed && waited < 2000; waited += 50) {
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.ok(classes.has('pm-splash--out'))
  assert.ok(rootClasses.has('pm-root-enter'))
  assert.equal(removed, true)
  assert.equal(dismissLaunchSplash({ doc: { getElementById: () => null } }), false)
})

test('index.html launch screen: mint in every mode, logo card, progress bar beneath it', async () => {
  const { readFileSync } = await import('node:fs')
  const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8')
  assert.match(html, /linear-gradient\(180deg, #f2fbf7 0%, #e6f6ee 100%\)/)
  assert.doesNotMatch(html, /pm-splash--dark|prefers-color-scheme/, 'no dark-green variant')
  const card = html.indexOf('class="pm-splash__card"')
  const bar = html.indexOf('class="pm-splash__bar"')
  assert.ok(card > 0 && bar > card, 'bar comes after the card')
  assert.ok(html.indexOf('logo-emblem-512.png', card) < bar && html.indexOf('pm-splash__name', card) < bar, 'logo + title inside the card')
})
