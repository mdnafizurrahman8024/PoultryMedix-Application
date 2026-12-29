// Trainings and registration; Android runs the same cases (test/training_events_test.dart).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { bdMobile, boardEvents, dhakaIso, dhakaParts, httpsLink, readRegistrationForm, readTrainingForm, registrationState, trainingAlerts, trainingPhase, trainingRecord, trainingText, trainingWhen } from '../src/lib/trainingEvents.js'
import { devTrainings, getTrainingState, refreshTrainings, serverTrainings } from '../src/lib/trainingStore.js'
import { buildAppNotifications } from '../src/lib/notificationsEngine.js'

const read = (file) => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'))
const cases = read('./fixtures/trainingCases.json')
const now = Date.parse(cases.now)

beforeEach(() => {
  const kept = new Map()
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) }
})

test('phones, links and dates', () => {
  for (const [input, expected] of cases.phones) assert.equal(bdMobile(input), expected, input)
  for (const [input, expected] of cases.links) assert.equal(httpsLink(input), expected, input)
  for (const [iso, bn, en] of cases.when) assert.deepEqual([trainingWhen(iso, true), trainingWhen(iso, false)], [bn, en])
  assert.deepEqual(dhakaParts(dhakaIso('2027-01-01', '00:30')), { date: '2027-01-01', time: '00:30' })
  assert.equal(dhakaIso('2027-02-xx', '10:00'), '')
})

test('phase, registration and notification of every case', () => {
  for (const c of cases.states) {
    const event = { ...cases.base, ...c.event }
    assert.equal(trainingPhase(event, now), c.phase, c.name)
    assert.equal(registrationState(event, c.role, now), c.state, c.name)
    assert.equal(trainingAlerts([event], c.role, now)[0]?.kind || '', c.alert, c.name)
  }
  const moved = { ...cases.base, starts_at: '2027-01-21T13:00:00Z' }
  assert.notEqual(trainingAlerts([cases.base], 'farmer', now)[0].id, trainingAlerts([moved], 'farmer', now)[0].id, 'a new date is news again')
})

test('the board shows the role its events, coming first', () => {
  const event = (id, starts, more = {}) => ({ ...cases.base, id, starts_at: starts, ...more })
  const list = [event('old', '2027-01-02T10:00:00Z'), event('late', '2027-02-01T10:00:00Z'), event('soon', '2027-01-12T10:00:00Z'), event('older', '2027-01-01T10:00:00Z'), event('vets', '2027-01-12T10:00:00Z', { audience: ['reg_vet'] })]
  assert.deepEqual(boardEvents(list, 'farmer', now).map((e) => e.id), ['soon', 'late', 'old', 'older'])
  assert.deepEqual(trainingText({ title_bn: 'বাংলা', title_en: '' }, 'title', false), 'বাংলা')
})

test('what is kept after the event', () => {
  for (const c of cases.records) {
    const r = trainingRecord({ ...cases.base, ...c.event }, true, now)
    assert.deepEqual(r && [r.registered, r.attended, r.certificates, r.note], c.record, c.name)
  }
})

test('the organiser form', () => {
  assert.deepEqual(readTrainingForm(cases.form, now), { event: cases.formEvent })
  for (const [change, fields] of cases.badForms) assert.deepEqual(Object.keys(readTrainingForm({ ...cases.form, ...change }, now).errors || {}), fields, JSON.stringify(change))
  assert.deepEqual(readRegistrationForm({ name: 'Karim', phone: '01712345678', district: 'Dhaka', upazila: 'Savar' }).values.phone, '01712345678')
  assert.deepEqual(Object.keys(readRegistrationForm({ name: '', phone: '1' }).errors), ['name', 'phone', 'place'])
})

test('Dev Guest: post, register without a limit, cancel', async () => {
  const vet = devTrainings('reg_vet')
  const farmer = devTrainings('farmer')
  const student = devTrainings('vet_student')
  const event = { ...cases.formEvent, audience: ['farmer', 'vet_student'], starts_at: new Date(Date.now() + 9e7).toISOString(), register_by: null }
  assert.equal((await farmer.save('', event)).code, 'not_allowed')
  const { id } = await vet.save('', event)
  const person = { name: 'Karim', phone: '01712345678', district: 'Dhaka', upazila: 'Savar' }
  const seat = await farmer.register(id, person)
  assert.equal(seat.status, 'confirmed')
  assert.match(seat.code, /^TRN-[0-9A-F]{8}$/)
  assert.equal((await student.register(id, person)).status, 'confirmed')
  assert.equal((await student.list()).rows[0].registered, 2)
  assert.equal((await vet.attendees(id)).rows.length, 2)
  assert.equal((await farmer.attendees(id)).rows.length, 0)
  await farmer.cancel(id)
  assert.equal((await student.list()).rows[0].my_status, 'confirmed')
  assert.equal((await student.list()).rows[0].join_url, event.join_url)
  await vet.setStatus(id, 'cancelled')
  assert.deepEqual([(await farmer.list()).rows.length, (await student.list()).rows[0].status], [0, 'cancelled'])
})

test('Dev Guest sees the real events too, read only, and its own ones when there is no internet', async () => {
  const real = { ...cases.base, id: 'real', image_url: 'https://pranimedix.app/img/a.webp' }
  const up = { list: async () => ({ ok: true, rows: [real] }) }
  const down = { list: async () => ({ ok: false, code: 'network' }) }
  const ids = async (server) => (await devTrainings('farmer', server).list()).rows.filter((r) => r.id === 'real').length
  assert.deepEqual([await ids(up), await ids(down), await ids(null)], [1, 0, 0])
  assert.equal((await devTrainings('reg_vet', up).setStatus('real', 'cancelled')).ok, false)
})

test('the shared list: kept for offline, never shown to another account; notifications', async () => {
  const row = { ...cases.base, starts_at: new Date(Date.now() + 9e8).toISOString(), title_bn: 'ব্রুডিং', organizer: 'PoultryMedix' }
  const client = (rows) => ({ rpc: async (name) => (rows ? { data: name === 'can_post_training' ? false : rows } : { error: { code: 'x', message: 'down' } }) })
  await refreshTrainings(serverTrainings(client([row])), 'u1|farmer')
  assert.equal(getTrainingState().rows.length, 1)
  await refreshTrainings(serverTrainings(client(null)), 'u2|farmer')
  assert.deepEqual([getTrainingState().rows.length, getTrainingState().status], [0, 'error'])
  await refreshTrainings(serverTrainings(client(null)), 'u1|farmer')
  assert.equal(getTrainingState().rows.length, 1, 'last list without internet')
  const words = read('../src/locales/bn/translation.json')
  const [item] = buildAppNotifications({ trainings: getTrainingState().rows, userRole: 'FARMER', language: 'bn', t: (key) => words[key], dailyTipsEnabled: false, noticesEnabled: false, freeSeminars: [] }).filter((n) => n.category === 'training')
  assert.ok(item.title.includes('ব্রুডিং') && item.trainingId === 'e1' && item.targetView === 'seminars')
})

test('every text of the board exists in both languages', () => {
  const code = ['../src/components/TrainingBoard.jsx', '../src/lib/trainingEvents.js', '../src/lib/notificationsEngine.js'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')
  const keys = [...new Set([...code.matchAll(/'(tr[A-Z][A-Za-z_]+)'/g)].map((m) => m[1]))]
  assert.ok(keys.length > 60)
  for (const language of ['en', 'bn']) {
    const words = read(`../src/locales/${language}/translation.json`)
    for (const key of [...keys, ...['training', 'workshop', 'seminar', 'course'].map((k) => `trKind_${k}`), ...['farmer', 'vet_student', 'intern_vet', 'reg_vet'].map((k) => `trRole_${k}`), ...['cancelled', 'soon', 'confirmed', 'new'].map((k) => `trAlert_${k}`)]) assert.ok(words[key], `${language} ${key}`)
  }
})
