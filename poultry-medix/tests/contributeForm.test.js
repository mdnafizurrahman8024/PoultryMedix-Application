// Contribute: 3 steps (Flock & signs → Photos & audio → Location), flock rule, counters, clip cap,
// saved-shed mapping, duplicate fingerprint, mandatory location, no book card, no local points.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  CONTRIBUTE_FINGERPRINT_LIMIT,
  CONTRIBUTE_LIMITS,
  approximatePoint,
  bytesToMb,
  checkContributionFile,
  contributionFingerprint,
  formatClipDuration,
  groupContributionFiles,
  hasContributionLocation,
  isDuplicateFingerprint,
  needsFlockLabel,
  readContributeFingerprints,
  rememberFingerprint,
  saveContributeFingerprint,
  shedFlockIdentifier,
  shedToFlockFields,
  summarizeContributionMedia,
} from '../src/lib/contributeForm.js'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
const MB = 1024 * 1024
const photo = (name, size = MB) => ({ type: 'image/jpeg', name, size })
const clip = (name, size = MB / 2) => ({ type: 'audio/webm', name, size })
const pdf = (name, size = MB) => ({ type: 'application/pdf', name, size })

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) }
}

test('location: District + Upazila, or a GPS / map pin; only an approximate point is stored', () => {
  assert.equal(hasContributionLocation({ district: '', upazila: '' }), false)
  assert.equal(hasContributionLocation({ district: 'Rajshahi', upazila: '' }), false)
  assert.equal(hasContributionLocation({ district: 'Rajshahi', upazila: 'Paba' }), true)
  assert.equal(hasContributionLocation({ latitude: 24.37, longitude: 88.6 }), true)
  assert.equal(hasContributionLocation(null), false)
  assert.deepEqual(approximatePoint({ latitude: 24.3745, longitude: 88.6042 }), { latitude: 24.37, longitude: 88.6 })
  assert.deepEqual(approximatePoint({ district: 'X', upazila: 'Y' }, { lat: 23.456, lng: 90.123 }), { latitude: 23.46, longitude: 90.12 })
})

test('flock rule: a flock identifier OR at least one photo / clip (other files do not count)', () => {
  assert.equal(needsFlockLabel({}), true)
  assert.equal(needsFlockLabel({ flockLabel: '  ' }), true)
  assert.equal(needsFlockLabel({ flockLabel: 'Shed A - Broiler' }), false)
  assert.equal(needsFlockLabel({ files: [photo('a.jpg')] }), false, 'a photo is enough')
  assert.equal(needsFlockLabel({ files: [clip('b.webm')] }), false, 'a clip is enough')
  assert.equal(needsFlockLabel({ files: [pdf('c.pdf')] }), true, 'a PDF is not enough')
  const groups = groupContributionFiles([photo('a.jpg'), clip('b.webm'), pdf('c.pdf'), photo('d.jpg')])
  assert.deepEqual(groups.photos.map((g) => g.index), [0, 3])
  assert.deepEqual(groups.sounds.map((g) => g.index), [1])
  assert.deepEqual(groups.others.map((g) => g.index), [2])
})

test('counters: photos and clips counted separately, others only in the combined total', () => {
  const files = [photo('a.jpg', 2 * MB), photo('b.jpg', MB / 2), clip('c.webm', 0.3 * MB), pdf('d.pdf', MB)]
  const media = summarizeContributionMedia(files)
  assert.deepEqual(media.photos, { count: 2, bytes: 2.5 * MB })
  assert.equal(media.clips.count, 1)
  assert.equal(media.others.count, 1)
  assert.equal(bytesToMb(media.photos.bytes), '2.5')
  assert.equal(bytesToMb(media.clips.bytes), '0.3')
  assert.equal(bytesToMb(media.totalBytes), '3.8')
  assert.equal(bytesToMb(0), '0.0')
  assert.equal(CONTRIBUTE_LIMITS.maxPhotos, 4)
  assert.equal(CONTRIBUTE_LIMITS.maxClips, 3)
  assert.equal(CONTRIBUTE_LIMITS.maxTotalBytes, 15 * MB)
})

test('clips append up to 3; photos up to 4; per-file 8 MB and 15 MB total; duplicates refused', () => {
  const clips = [clip('1.webm'), clip('2.webm')]
  assert.equal(checkContributionFile(clips, clip('3.webm')), '', 'the third clip is appended')
  assert.equal(checkContributionFile([...clips, clip('3.webm')], clip('4.webm')), 'maxClips')
  const photos = [photo('1.jpg'), photo('2.jpg'), photo('3.jpg'), photo('4.jpg')]
  assert.equal(checkContributionFile(photos, photo('5.jpg')), 'maxPhotos')
  assert.equal(checkContributionFile(photos, clip('x.webm')), '', 'a full photo card does not block clips')
  assert.equal(checkContributionFile([], photo('big.jpg', 9 * MB)), 'fileTooLarge')
  assert.equal(checkContributionFile([photo('a.jpg', 7 * MB), photo('b.jpg', 7 * MB)], clip('c.webm', 2 * MB)), 'totalTooLarge')
  assert.equal(checkContributionFile([photo('a.jpg')], photo('a.jpg')), 'duplicate')
  assert.equal(checkContributionFile([], { type: 'text/plain', name: 'x.txt' }, { isSupported: () => false }), 'unsupported')
  assert.equal(formatClipDuration(65), '01:05')
  assert.equal(formatClipDuration(0), '00:00')
  assert.equal(formatClipDuration(undefined), '—')
  assert.equal(formatClipDuration(NaN), '—')
})

test('saved shed → flock identifier "<Shed> - <species> · Day n" and flock fields', () => {
  const now = Date.now()
  const shed = { id: 's1', name: 'Shed A', species: 'Broiler', birdCount: 1200, currentAgeDays: 21, placementTimestamp: now }
  assert.equal(shedFlockIdentifier(shed, { speciesLabel: 'Broiler' }), 'Shed A - Broiler · Day 21')
  assert.equal(shedFlockIdentifier(shed, { speciesLabel: 'ব্রয়লার', dayWord: 'দিন' }), 'Shed A - ব্রয়লার · দিন 21')
  assert.equal(shedFlockIdentifier({ name: 'Shed B', species: 'Layer' }), 'Shed B - Layer', 'no age → no Day part')
  const fields = shedToFlockFields(shed, { speciesLabel: 'Broiler' })
  assert.deepEqual(fields, { flockLabel: 'Shed A - Broiler · Day 21', speciesBreed: 'Broiler', birdType: 'meat', age: '21', ageUnit: 'days', flockSize: '1200' })
  assert.equal(shedToFlockFields({ name: 'L', species: 'Layer' }).birdType, 'egg')
  assert.equal(shedToFlockFields({ name: 'S', species: 'Sonali' }).birdType, 'dual-purpose')
  assert.equal('flockSize' in shedToFlockFields({ name: 'E', species: 'Layer', birdCount: 0 }), false)
  assert.deepEqual(shedToFlockFields(null), {})
})

test('duplicate fingerprint: same report → same print; any change → a new one; last 20 per user', () => {
  const base = {
    topic: 'Clinical signs',
    fields: { flockLabel: 'Shed A', signs: ['cough', 'diarrhoea'], notes: 'Sudden deaths' },
    location: { district: 'Rajshahi', upazila: 'Paba' },
    files: [photo('a.jpg', 1000)],
  }
  const fp = contributionFingerprint(base)
  assert.match(fp, /^fp-[0-9a-f]+$/)
  assert.equal(contributionFingerprint({ ...base, fields: { ...base.fields, signs: ['diarrhoea', 'cough'], notes: ' sudden  DEATHS ' } }), fp, 'order / case / spaces do not matter')
  assert.notEqual(contributionFingerprint({ ...base, topic: 'Feed' }), fp)
  assert.notEqual(contributionFingerprint({ ...base, files: [photo('a.jpg', 1001)] }), fp)
  assert.notEqual(contributionFingerprint({ ...base, location: { district: 'Rajshahi', upazila: 'Godagari' } }), fp)

  let list = []
  for (let i = 0; i < 25; i += 1) list = rememberFingerprint(list, `fp-${i}`)
  assert.equal(list.length, CONTRIBUTE_FINGERPRINT_LIMIT)
  assert.equal(list[0], 'fp-24')
  assert.equal(isDuplicateFingerprint(list, 'fp-24'), true)
  assert.equal(isDuplicateFingerprint(list, 'fp-0'), false, 'older than the last 20')

  const storage = memoryStorage()
  saveContributeFingerprint(storage, 'user-1', fp)
  assert.deepEqual(readContributeFingerprints(storage, 'user-1'), [fp])
  assert.deepEqual(readContributeFingerprints(storage, 'user-2'), [], 'kept per user')
})

test('the Contribute screen: 3 steps, shed picker, media cards with counters, location + combined total', () => {
  const src = read('../src/veterinary/DataHub.jsx')
  assert.match(src, /accept="image\/\*" capture="environment"/)
  assert.match(src, /ref=\{imageGalleryInput\}[^>]*accept="image\/\*"/)
  assert.match(src, /ref=\{audioFileInput\}[^>]*accept="audio\/\*"/)
  assert.match(src, /<VoiceRecorder compact showPreview hideSendNow/)
  assert.match(src, /disabled=\{loading \|\| !locationReady\}/)
  assert.match(src, /className="pm-ctb-thumbs"/)

  const step0 = src.slice(src.indexOf('{step === 0 && ('), src.indexOf('{step === 1 && ('))
  const step1 = src.slice(src.indexOf('{step === 1 && ('), src.indexOf('{step === 2 && ('))
  const step2 = src.slice(src.indexOf('{step === 2 && ('))
  assert.ok(step0.includes('data-ctb="shed-select"'), 'step 1 starts with the saved-shed picker')
  assert.ok(step0.indexOf('data-ctb="shed-select"') < step0.indexOf('data-ctb="flock-label"'), 'shed picker before the flock identifier')
  assert.ok(step1.includes("t('ctbMediaIntro')") && step1.indexOf('{photoSection}') < step1.indexOf('{audioSection}'), 'step 2: intro, photos, then sound')
  assert.ok(step2.includes('<ContributeLocationField') && step2.includes("t('ctbDescription')"), 'step 3: optional description + location')
  assert.ok(step2.includes('data-ctb="attached-total"') && step2.includes('data-ctb="points-note"'), 'step 3: combined total + points note')
  assert.match(src, /data-ctb="photo-counter"/)
  assert.match(src, /data-ctb="clip-counter"/)
  assert.match(src, /index === 1 && flockNeeded\) return \{ step: 0, message: t\('clinicalFlockRequired'\)/)

  // Book reference / errata is gone from Contribute, and the app never adds points itself.
  for (const gone of ['bookFields', 'ctbBook', 'contributeBookIncomplete', 'showBookFieldsFirst', 'awardContributionPoints', 'errata']) {
    assert.equal(src.includes(gone), false, `DataHub has no ${gone}`)
  }
  assert.match(src, /refreshPointsFromServer\(/)

  const recorder = read('../src/components/VoiceRecorder.jsx')
  assert.match(recorder, /recorder\.pause\(\)/)
  assert.match(recorder, /recorder\.resume\(\)/)
  assert.match(recorder, /onAudioReady\(blob, \{ seconds/)
})

test('Contribute strings exist in EN and BN with the spec wording', () => {
  const en = JSON.parse(read('../src/locales/en/translation.json'))
  const bn = JSON.parse(read('../src/locales/bn/translation.json'))
  const keys = [
    'contributeStep1', 'contributeStep2', 'contributeStep3', 'ctbMediaIntro', 'ctbPhotoCounter', 'ctbClipCounter',
    'ctbAttachedTotal', 'ctbMaxPhotos', 'ctbMaxClips', 'ctbClipLabel', 'ctbSelectShed', 'ctbShedManual', 'ctbShedHelper',
    'ctbShedNone', 'ctbSubmittedPending', 'ctbDuplicateReport', 'ctbPointsNote', 'clinicalFlockRequired',
    'contribStatusPending', 'contribStatusAccepted', 'contribStatusRejected', 'ctbLocationMissing', 'ctbOptionalTag',
    'ctbSoundHint', 'ctbUseRecording', 'ctbPlayRecording', 'ctbOtherFiles', 'rm_contribute_title', 'rm_contribute_vet',
  ]
  for (const key of keys) {
    assert.equal(typeof en[key], 'string', `en: ${key}`)
    assert.equal(typeof bn[key], 'string', `bn: ${key}`)
  }
  assert.equal(en.contributeStep1, 'Flock & signs')
  assert.equal(bn.contributeStep2, 'ছবি ও অডিও')
  assert.equal(en.ctbPhotoCounter, '{count}/{max} photos · {mb} MB')
  assert.equal(bn.ctbClipCounter, '{count}/{max}টি ক্লিপ · {mb} MB')
  assert.equal(en.ctbAttachedTotal, 'Attached: {photos} photos + {clips} clips · {mb} MB of {limit} MB')
  assert.equal(en.ctbSubmittedPending, 'Report submitted — status: Pending review. You can send another report.')
  assert.equal(bn.ctbPointsNote, 'পর্যালোচক গ্রহণ করলে +৫ পয়েন্ট।')
  for (const gone of ['ctbBookTitle', 'contributeBookIncomplete', 'ctbEvidenceIntro']) {
    assert.equal(gone in en, false, `en has no ${gone}`)
    assert.equal(gone in bn, false, `bn has no ${gone}`)
  }
})
