// Contribute: mandatory location, optional description, book errata first for vet roles, photo + audio inputs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  approximatePoint,
  groupContributionFiles,
  hasContributionContent,
  hasContributionLocation,
  isBookReferenceIncomplete,
  needsFlockLabel,
  normalizeBookReference,
  showBookFieldsFirst,
} from '../src/lib/contributeForm.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')

test('location: District + Upazila, or a GPS / map pin', () => {
  assert.equal(hasContributionLocation({ district: '', upazila: '' }), false)
  assert.equal(hasContributionLocation({ district: 'Rajshahi', upazila: '' }), false)
  assert.equal(hasContributionLocation({ district: 'Rajshahi', upazila: 'Paba' }), true)
  assert.equal(hasContributionLocation({ latitude: 24.37, longitude: 88.6 }), true)
  assert.equal(hasContributionLocation(null), false)
})

test('content: a file, a book correction or a description', () => {
  assert.equal(hasContributionContent({}), false)
  assert.equal(hasContributionContent({ files: [{}] }), true)
  assert.equal(hasContributionContent({ book: { title: 'Poultry Diseases', correctedText: 'Withdrawal 10 days' } }), true)
  assert.equal(hasContributionContent({ book: { title: 'only a title' } }), false)
  assert.equal(hasContributionContent({ description: '  ' }), false)
  assert.equal(normalizeBookReference({ title: ' ', page: '' }), null)
})

test('book errata first for vet roles; approximate stored point', () => {
  assert.equal(showBookFieldsFirst('FARMER'), false)
  for (const role of ['VET_STUDENT', 'INTERN_VET', 'REGISTERED_VET']) assert.equal(showBookFieldsFirst(role), true)
  assert.deepEqual(approximatePoint({ latitude: 24.3745, longitude: 88.6042 }), { latitude: 24.37, longitude: 88.6 })
  assert.deepEqual(approximatePoint({ district: 'X', upazila: 'Y' }, { lat: 23.456, lng: 90.123 }), { latitude: 23.46, longitude: 90.12 })
})

test('the Contribute screen has camera + gallery photo, audio record + file, and blocks submit without a location', () => {
  const src = read('../src/veterinary/DataHub.jsx')
  assert.match(src, /accept="image\/\*" capture="environment"/)
  assert.match(src, /ref=\{imageGalleryInput\}[^>]*accept="image\/\*"/)
  assert.match(src, /ref=\{audioFileInput\}[^>]*accept="audio\/\*"/)
  assert.match(src, /<VoiceRecorder/)
  assert.match(src, /disabled=\{loading \|\| !locationReady\}/)
  assert.match(src, /ctbOptionalTag/)
  for (const lang of ['en', 'bn']) {
    const strings = JSON.parse(read(`../src/locales/${lang}/translation.json`))
    for (const key of ['ctbBookTitle', 'ctbBookEdition', 'ctbBookPage', 'ctbBookCorrected', 'ctbLocationMissing', 'ctbOptionalTag', 'rm_contribute_title', 'rm_contribute_vet']) {
      assert.equal(typeof strings[key], 'string', `${lang}: ${key}`)
    }
  }
})

test('photo, sound and book fix each stand alone; a half-filled book fix is flagged', () => {
  assert.equal(isBookReferenceIncomplete({ title: 'Poultry Diseases' }), true)
  assert.equal(isBookReferenceIncomplete({ title: 'Poultry Diseases', correctedText: 'Day 10–12' }), false)
  assert.equal(isBookReferenceIncomplete({}), false)
  const photo = { type: 'image/jpeg', name: 'a.jpg' }
  const sound = { type: 'audio/webm', name: 'b.webm' }
  assert.equal(needsFlockLabel({ clinicalSignsTopic: true }), true, 'text-only clinical report needs a flock name')
  assert.equal(needsFlockLabel({ clinicalSignsTopic: true, files: [photo] }), false, 'a photo is enough')
  assert.equal(needsFlockLabel({ clinicalSignsTopic: true, files: [sound] }), false, 'a sound is enough')
  assert.equal(needsFlockLabel({ clinicalSignsTopic: true, book: { title: 'X', correctedText: 'Y' } }), false, 'a book fix is enough')
  assert.equal(needsFlockLabel({ clinicalSignsTopic: false }), false)
  const groups = groupContributionFiles([photo, sound, { type: 'application/pdf', name: 'c.pdf' }, photo])
  assert.deepEqual(groups.photos.map((g) => g.index), [0, 3])
  assert.deepEqual(groups.sounds.map((g) => g.index), [1])
  assert.deepEqual(groups.others.map((g) => g.index), [2])
})

test('step 1 holds photos (thumbnails + remove), the recorder with playback preview and the book fix', () => {
  const src = read('../src/veterinary/DataHub.jsx')
  const step0 = src.slice(src.indexOf('{step === 0 && ('), src.indexOf('{step === 1 && ('))
  for (const part of ['{photoSection}', '{audioSection}', 'bookFields', "t('ctbEvidenceIntro')"]) assert.ok(step0.includes(part), `step 1 has ${part}`)
  assert.match(src, /className="pm-ctb-thumbs"/)
  assert.match(src, /<audio controls preload="metadata" src=\{previewUrls\[index\]\}/)
  assert.match(src, /<VoiceRecorder compact showPreview hideSendNow/)
  const step2 = src.slice(src.indexOf('{step === 2 && ('))
  assert.ok(step2.includes('<ContributeLocationField') && step2.includes("t('ctbDescription')"), 'step 3: optional description + location')
  const recorder = read('../src/components/VoiceRecorder.jsx')
  assert.match(recorder, /recorder\.pause\(\)/)
  assert.match(recorder, /recorder\.resume\(\)/)
  assert.match(recorder, /<audio className="voice-recorder-preview" controls/)
  for (const lang of ['en', 'bn']) {
    const strings = JSON.parse(read(`../src/locales/${lang}/translation.json`))
    for (const key of ['ctbEvidenceIntro', 'ctbSoundHint', 'ctbUseRecording', 'ctbPlayRecording', 'ctbOtherFiles', 'contributeBookIncomplete']) {
      assert.equal(typeof strings[key], 'string', `${lang}: ${key}`)
    }
  }
})
