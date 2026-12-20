// Handbook copy / share citation footer. Run: npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHandbookCitation, handbookAnchor, isVerifiedChapter, withHandbookCitation } from '../src/lib/handbookCitation.js'

const labels = { verified: 'Verified guideline', provisional: 'Provisional — Verify with Vet / Official Label' }

test('full citation for a chapter section, provisional without verification metadata', () => {
  const chapter = { id: 'c1', slug: 'crd', title_en: 'CRD' }
  const footer = buildHandbookCitation({ chapterTitle: 'CRD', sectionLabel: 'Clinical signs', anchor: handbookAnchor(chapter, 'clinical_signs:en'), chapter }, labels)
  assert.equal(footer, 'Source: PoultryMedix Handbook | Chapter/Section: CRD › Clinical signs | Page/Anchor: crd#clinical_signs\nProvisional — Verify with Vet / Official Label')
  assert.doesNotMatch(footer, /Primary Ref/)
})

test('missing metadata is omitted, never null / undefined', () => {
  const footer = buildHandbookCitation({ chapterTitle: undefined, sectionLabel: null, anchor: '', chapter: null }, labels)
  assert.equal(footer, 'Source: PoultryMedix Handbook\nProvisional — Verify with Vet / Official Label')
  assert.doesNotMatch(buildHandbookCitation({ chapterTitle: 'null', sectionLabel: 'undefined' }, {}), /null|undefined/)
  assert.equal(handbookAnchor(null, undefined), '')
  assert.equal(handbookAnchor({ id: 'x' }, ''), 'x')
})

test('Primary Ref only for a chapter marked verified with a named reference', () => {
  assert.equal(isVerifiedChapter({ verification_status: 'verified' }), false)
  assert.equal(isVerifiedChapter({ primary_ref: 'WOAH Manual' }), false)
  const chapter = { slug: 'nd', verification_status: 'verified', primary_ref: 'WOAH Terrestrial Manual' }
  const footer = buildHandbookCitation({ chapterTitle: 'ND', anchor: 'nd', chapter }, labels)
  assert.match(footer, /\| Primary Ref: WOAH Terrestrial Manual\nVerified guideline$/)
})

test('footer follows the copied text; empty text copies nothing', () => {
  assert.equal(withHandbookCitation('  Keep litter dry. ', 'Source: PoultryMedix Handbook'), 'Keep litter dry.\n\n— Source: PoultryMedix Handbook')
  assert.equal(withHandbookCitation('', 'Source: X'), '')
  assert.equal(withHandbookCitation('Text', ''), 'Text')
})
