import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { DOC_WATERMARK_CSS, DOC_WATERMARK_OPACITY, DOC_WATERMARK_SRC, docWatermarkHtml, docWatermarkUrl } from '../src/lib/docWatermark.js'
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

test('launch splash fades out and is removed after the minimum time', async () => {
  const classes = new Set()
  let removed = false
  const splash = {
    classList: { add: (c) => classes.add(c) },
    setAttribute() {},
    remove: () => { removed = true },
  }
  const doc = { getElementById: (id) => (id === 'pm-splash' ? splash : null) }
  assert.equal(dismissLaunchSplash({ minMs: 0, doc }), true)
  await new Promise((r) => setTimeout(r, 560))
  assert.ok(classes.has('pm-splash--out'))
  assert.equal(removed, true)
  assert.equal(dismissLaunchSplash({ doc: { getElementById: () => null } }), false)
})
