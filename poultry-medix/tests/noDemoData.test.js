// Real data only: no seeded outbreak cases, sample prescriptions, sample doctors, posts or events.
// Reference content (handbook, tips, drug KB, seminar / workshop catalogue) stays.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { BASELINE_SURVEILLANCE_RECORDS } from '../src/lib/oneHealthSurveillance.js'
import { UPCOMING_MENTORSHIP_WORKSHOPS } from '../src/lib/farmBlueprintData.js'
import { SEED_DAILY_TIPS, SEED_GOVT_NOTICES } from '../src/lib/noticesAndTipsStore.js'
import {
  BASELINE_DOCTORS,
  DEV_GUEST_DOCTOR,
  buildDoctorFromProfile,
  findDoctorProfile,
  getDoctorsDirectory,
  resolveSelfDoctor,
} from '../src/lib/doctorsStore.js'
import { defaultPrescriptionSeeds, getLiveOutbreakDistricts, getOneHealthSurveillanceSummary } from '../src/lib/analyticsEngine.js'
import { BASELINE_VET_CIRCLE_POSTS, loadLocalVetCirclePosts } from '../src/lib/vetCircleStore.js'
import { POULTRY_WORKSHOPS, loadVetCircleModulesState } from '../src/lib/vetCircleModulesStore.js'
import { getFreeSeminars } from '../src/lib/seminarStore.js'

test('no seeded outbreak cases or sample prescription statistics', () => {
  assert.equal(BASELINE_SURVEILLANCE_RECORDS.length, 0)
  assert.deepEqual(defaultPrescriptionSeeds, { home: [], consult: [], ulo: [] })
  assert.deepEqual(getLiveOutbreakDistricts(), [])
  const summary = getOneHealthSurveillanceSummary()
  assert.equal(summary.totalCases, 0)
  assert.equal(summary.recentFeed.length, 0)
})

test('no sample doctors; the acting vet is the signed-in profile or the Dev Guest test identity', () => {
  assert.equal(BASELINE_DOCTORS.length, 0)
  assert.deepEqual(getDoctorsDirectory(), [])
  assert.equal(findDoctorProfile({ id: 'dr-nafizur' }, []), null)
  const own = buildDoctorFromProfile({ id: 'u-1', full_name: 'Dr. A Real Vet', bvc_reg_no: 'bvc-1' })
  assert.equal(own.regNo, 'BVC-1')
  assert.equal(own.consultationsServed, 0)
  assert.equal(resolveSelfDoctor(null), null)
  assert.equal(resolveSelfDoctor(null, { isDevGuest: true }).id, DEV_GUEST_DOCTOR.id)
  assert.equal(resolveSelfDoctor({ id: 'u-2', full_name: 'X' }, { isDevGuest: true }).id, 'u-2')
})

test('no sample posts, grand rounds, challenges, field visits, sponsorships or paid workshops', () => {
  assert.equal(BASELINE_VET_CIRCLE_POSTS.length, 0)
  assert.deepEqual(loadLocalVetCirclePosts(), [])
  const modules = loadVetCircleModulesState()
  for (const key of ['sponsorshipOffers', 'grandRounds', 'weeklyChallenges', 'shadowingVisits']) {
    assert.deepEqual(modules[key], [], key)
  }
  assert.equal(UPCOMING_MENTORSHIP_WORKSHOPS.length, 0)
})

test('reference catalogues stay, without invented hosts or registration counts', () => {
  assert.ok(POULTRY_WORKSHOPS.length > 0)
  for (const ws of POULTRY_WORKSHOPS) assert.equal(ws.hostRegNo, '')
  const seminars = getFreeSeminars()
  assert.ok(seminars.length > 0)
  for (const sem of seminars) {
    assert.equal(sem.registeredCount, 0)
    assert.deepEqual(sem.questions, [])
    assert.doesNotMatch(`${sem.hostName} ${sem.hostRoleEn}`, /BVC-REG/)
  }
  assert.ok(SEED_DAILY_TIPS.length > 0)
  assert.deepEqual(SEED_GOVT_NOTICES.map((n) => n.id), ['govt-dgda-colistin-ban'])
})

test('a seminar whose date has passed is ended, never announced as upcoming or live', async () => {
  const { withEffectiveSeminarStatus } = await import('../src/lib/seminarStore.js')
  const { buildAppNotifications } = await import('../src/lib/notificationsEngine.js')
  const now = new Date(2026, 11, 16, 10).getTime()
  const list = [
    { id: 'past', status: 'upcoming', date: '2026-11-26', titleEn: 'Past', titleBn: 'Past', hostName: 'x', time: '20:00' },
    { id: 'pastLive', status: 'live', date: '2026-12-01', titleEn: 'Old live', titleBn: 'Old live', hostName: 'x', time: '20:00' },
    { id: 'future', status: 'upcoming', date: '2026-12-20', titleEn: 'Future', titleBn: 'Future', hostName: 'x', time: '20:00' },
  ]
  assert.deepEqual(withEffectiveSeminarStatus(list, now).map((s) => s.status), ['ended', 'ended', 'upcoming'])
  const notes = buildAppNotifications({ freeSeminars: list, govtNotices: [], nowMs: now, language: 'en' })
  const seminarNotes = notes.filter((n) => n.category === 'seminar')
  assert.deepEqual(seminarNotes.map((n) => n.seminarId), ['future'])
})

test('the same government circular from the bundle and the table is listed once', async () => {
  const { buildAppNotifications } = await import('../src/lib/notificationsEngine.js')
  const row = { title_en: 'Colistin Sulfate Complete Prohibition', body_en: 'b', severity: 'regulatory', is_active: true }
  const notes = buildAppNotifications({ freeSeminars: [], govtNotices: [{ ...row, id: 'seed' }, { ...row, id: 'db-1' }], language: 'en' })
  assert.equal(notes.filter((n) => n.category === 'govt_notice').length, 1)
})

test('doctor directory: exactly the four real BVC doctors, no demo doctor names or ids anywhere', async () => {
  const { REAL_VETS } = await import('../src/lib/vetDirectory.js')
  const { readdirSync, readFileSync, statSync } = await import('node:fs')
  const { join, dirname } = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  assert.deepEqual(REAL_VETS.map((v) => v.bvc_reg_no), ['10809', '10033', '10036', '10035'])

  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const DEMO = /Dr\.? Md\.? Nafizur|ডাঃ? মোঃ? নাফিজুর|ডা\. মো\. নাফিজুর|BVC-REG-11842|dr-nafizur|dr-sarah|dr-tariqul|dr-farhana|Sarah Ahmed|Tariqul Islam|Rafiqul Islam|রফিকুল ইসলাম|Kamrul Hasan|কামরুল হাসান/
  // Allowed: the legacy-id filter in doctorsStore and the Team page / team strings (the real author).
  const allowedLine = (line) => /LEGACY_DEMO_DOCTOR_IDS/.test(line) || /^\s*"?team[A-Z]\w*"?\s*:/.test(line)
  const files = []
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) walk(full)
      else if (/\.(js|jsx|json)$/.test(name) && name !== 'TeamPage.jsx') files.push(full)
    }
  }
  for (const dir of ['src', 'server']) walk(join(root, dir))
  const hits = []
  for (const file of files) {
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (DEMO.test(line) && !allowedLine(line)) hits.push(`${file.slice(root.length + 1)}:${i + 1}`)
    })
  }
  assert.deepEqual(hits, [])
})
