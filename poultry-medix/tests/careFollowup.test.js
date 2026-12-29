// Ratings, "how are the birds" and removing history (202701090001). The Dev Guest's store gives the same
// answers as the database; the database rules themselves are tried in a local copy of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { deadCount, canRate, careCards, carePrompts, carePromptText, careReminder, checksToAsk, createCareApi, fetchCareResults, fetchVetRatings, lateConsultDay, followupLineText, needsHelp, normalizeVetRatings, openFollowupDay, putAside, readPutAside, neverAsk } from '../src/lib/careFollowup.js'
import { UNDO_MS, clearPlan, finishRemovals, hiddenOnDevice, isWaiting, nextRemovalAt, openUndo, startUndo, takeBack, waitingRemovals, hideOnDevice, historyKeys, isHidden, removalOf, syncHidden } from '../src/lib/historyRemoval.js'
import { buildAppNotifications } from '../src/lib/notificationsEngine.js'
import { normalizeMyBookings } from '../src/lib/consultBooking.js'
import { canCancelWithRefund, canMoveBooking } from '../src/lib/consultMessages.js'
import { createConsultCallApi } from '../src/lib/consultCallApi.js'
import { DEV_GUEST_VET_ID, createLocalVetSlotsStore } from '../src/lib/localVetSlots.js'

const DAY = 86_400_000
const START = Date.parse('2026-12-28T03:00:00Z')
const T = Object.fromEntries(['en', 'bn'].map((l) => [l, JSON.parse(readFileSync(new URL(`../src/locales/${l}/translation.json`, import.meta.url), 'utf8'))]))
const tr = (lang) => (key, v = {}) => { assert.ok(key in T[lang], `text ${key}`); return Object.entries(v).reduce((s, [k, x]) => s.replaceAll(`{${k}}`, x), T[lang][key]) }
const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) } }

function setup() {
  let clock = START
  const local = createLocalVetSlotsStore({ storage: memory(), now: () => clock, notify: () => {} })
  let vet = false
  const calls = createConsultCallApi({ isDevGuest: true, local, isVetRole: () => vet })
  local.vetAddSlots({ dates: ['2026-12-29'], start: '10:00', end: '12:00', duration: 30 })
  const book = () => { const r = local.bookVetSlot(local.listVetSlots(DEV_GUEST_VET_ID, { days: 7 }).find((s) => s.state === 'free').slot_id, { caller_name: 'Karim', species: 'Broiler', flock_size: 300, division: 'Dhaka', district: 'Dhaka', upazila: 'Savar', concern: 'Birds cough since two days' }); local.confirmBooking(r.booking_ref); return r.booking_ref }
  return { local, calls, care: createCareApi({ isDevGuest: true, local }), book, as: (v) => { vet = v }, at: (v) => { clock = v }, now: () => clock }
}

test('a rating is asked after the three days, and can be changed for a week', async () => {
  const s = setup()
  const ref = s.book()
  assert.equal((await s.care.rate(ref, { stars: 5 })).code, 'not_yet')
  const end = Date.parse('2026-12-29T04:30:00Z')
  s.at(end)
  s.local.markRxSent(ref)
  let [row] = (await s.care.mine()).rows
  assert.deepEqual([0, 3, 4, 10, 11].map((d) => carePrompts({ consults: [row], on: false, now: end + d * DAY }).length), [0, 0, 1, 1, 0])
  assert.equal((await s.care.rate(ref, { stars: 0 })).code, 'invalid')
  assert.ok((await s.care.rate(ref, { stars: 4, onTime: 'late', clear: true })).ok)
  ;[row] = (await s.care.mine()).rows
  assert.deepEqual([row.rating.stars, row.rating.onTime, row.rating.listened, row.rating.clear], [4, 'late', null, true])
  assert.ok(canRate(row, s.now() + 6 * DAY))
  assert.ok(!canRate(row, s.now() + 8 * DAY))
  const totals = await fetchVetRatings({ isDevGuest: true, local: s.local })
  assert.deepEqual([totals[DEV_GUEST_VET_ID].count, totals[DEV_GUEST_VET_ID].stars], [1, null], 'only the number below five')
})

test('three days of care: days of the calendar, one answer a day, the vet sees who needs them', async () => {
  const s = setup()
  const ref = s.book()
  const end = Date.parse('2026-12-29T17:30:00Z') // 23:30 in Bangladesh
  s.at(end); s.local.markRxSent(ref)
  const mine = async () => (await s.care.mine()).rows
  const card = async () => careCards(await mine(), s.now())[0]
  const patient = async () => (await s.calls.myCarePatients()).rows[0]
  assert.deepEqual([(await card()).day, careReminder({ consults: await mine(), now: s.now() })], [0, null])
  assert.equal((await s.care.answer({ source: 'consult', ref, day: 1, state: 'better' })).code, 'not_yet')
  s.at(end + 3_600_000) // half past midnight: the next day
  assert.deepEqual([(await card()).day, careReminder({ consults: await mine(), now: s.now() }).key], [1, `consult:${ref}:1`])
  assert.equal(careReminder({ consults: await mine(), on: false, now: s.now() }), null, 'switched off')
  assert.deepEqual([(await s.care.answer({ source: 'consult', ref, day: 1, state: 'better' })).help, (await card()).answer.state, careReminder({ consults: await mine(), now: s.now() })], [false, 'better', null])
  s.as(true)
  assert.deepEqual([(await s.calls.unreadMessages()).rows.length, (await patient()).waiting, (await patient()).last.state], [0, false, 'better'], 'good news makes no message')
  s.as(false); s.at(end + DAY + 3_600_000)
  assert.equal((await s.care.answer({ source: 'consult', ref, day: 2, state: 'worse', deaths: 'few' })).help, true)
  s.as(true)
  const [unread] = (await s.calls.unreadMessages()).rows
  assert.deepEqual([unread.kind, unread.body, (await patient()).waiting, (await patient()).unread], ['followup', '2:worse:few', true, 1])
  assert.equal(followupLineText(unread.body, tr('bn'), (n) => (n === 2 ? '২' : n)), '২ দিন পরে: খারাপ। মারা গেছে: কয়েকটি')
  s.as(false)
  assert.ok((await s.care.answer({ source: 'consult', ref, day: 2, state: 'worse', deaths: 'few', dead: 7, feed: 'less' })).ok)
  assert.deepEqual([(await card()).answer.dead, (await card()).answer.feed], [7, 'less'], 'the optional details')
  s.as(true)
  assert.deepEqual([(await patient()).last.dead, (await patient()).unread], [7, 1], 'the vet sees them without a second message')
  s.at(s.now() + 60_000)
  assert.ok((await s.calls.sendMessage(ref, 'কল দিচ্ছি')).ok)
  assert.equal((await patient()).waiting, false, 'the vet wrote')
  s.at(end + 4 * DAY)
  assert.equal((await s.calls.myCarePatients()).rows.length, 1, 'three more days after an answer that asks for help')
  assert.equal(careCards(await mine(), s.now()).length, 0)
  s.at(end + 6 * DAY)
  assert.deepEqual([(await s.calls.myCarePatients()).rows.length, (await s.calls.sendMessage(ref, 'hi')).code, (await s.calls.vetFollowupCall(ref)).code], [0, 'closed', 'too_late'])
  assert.deepEqual([3, 4, 6, 7, 20, 21].map((d) => lateConsultDay(end, {}, end + d * DAY)), [0, 3, 3, 7, 7, 0])
})

test('the vet calls again without a fee; the days still count from the consultation', async () => {
  const s = setup()
  const ref = s.book()
  const end = Date.parse('2026-12-29T04:30:00Z')
  s.at(end); s.local.markRxSent(ref); s.at(end + DAY)
  assert.equal((await s.calls.vetCallUser(ref)).code, 'completed')
  const call = await s.calls.vetFollowupCall(ref)
  assert.deepEqual([call.ok, call.view.callState, call.view.followupOf, call.view.bookingRef !== ref], [true, 'ringing', ref, true])
  assert.equal((await s.calls.vetFollowupCall(ref)).view.bookingRef, call.view.bookingRef, 'the same call within its hour')
  const seen = normalizeMyBookings(s.local.listMyBookings()).find((b) => b.bookingRef === call.view.bookingRef)
  assert.deepEqual([seen.callState, seen.followupOf, canMoveBooking(seen, s.now()), canCancelWithRefund(seen, s.now() + 2 * DAY)], ['ringing', ref, false, false])
  assert.ok((await s.calls.answer(call.view.bookingRef)).ok)
  s.at(end + DAY + 600_000); await s.calls.end(call.view.bookingRef)
  assert.deepEqual([(await s.care.mine()).rows.map((r) => [r.ref, Date.parse(r.endedAt)]), (await s.care.rate(call.view.bookingRef, { stars: 5 })).code], [[[ref, end]], 'not_yet'])
  assert.ok(!s.local.listMyConsultReminders().some((r) => r.booking_ref === call.view.bookingRef), 'no reminder')
  s.at(end + DAY + 3 * 3_600_000)
  assert.ok(!s.local.listMyBookings().some((b) => b.booking_ref === call.view.bookingRef), 'listed for two hours')
})

test('what users got: a percentage only when the server gives one', async () => {
  const client = (data, error = null) => ({ rpc: async () => ({ data, error }) })
  const res = await fetchCareResults(client({ from: 10, consults: 12, answered: 10, good: 70, help: 2, replied_12h: null, stars: null, ratings: 3 }))
  assert.deepEqual(res.data.shares.slice(0, 2), [{ key: 'rsGood', value: 70, count: 10 }, { key: 'rsReplied', value: null, count: 2 }])
  assert.equal((await fetchCareResults(client(null, { code: 'PGRST202', message: 'Could not find the function' }))).notReady, true)
})

test('disease checks: which day is open', () => {
  const from = START
  assert.deepEqual([2.9, 3, 6.9, 7, 20.9, 21].map((d) => openFollowupDay(from, {}, from + d * DAY)), [0, 3, 3, 7, 7, 0])
  assert.equal(openFollowupDay(from, { 3: { state: 'better' } }, from + 5 * DAY), 0)
  const check = (id, hours, data = {}) => ({ id, kind: 'diagnosis', title: 'Coccidiosis', at: new Date(from + hours * 3_600_000).toISOString(), data })
  const activity = [check('a', 0), check('b', 5, { slug: 'coccidiosis', titleBn: 'রক্ত আমাশয়' }), check('c', 40), { id: 'x', kind: 'vaccine', at: new Date(from).toISOString() }]
  assert.deepEqual(checksToAsk(activity).map((i) => i.id), ['c', 'b'])
  const [p] = carePrompts({ activity: activity.slice(0, 2), now: from + 4 * DAY })
  assert.equal(p.key, 'diagnosis:b:3')
  assert.match(carePromptText(p, { t: tr('bn'), isBn: true, nowMs: from + 4 * DAY }).body, /রক্ত আমাশয়/)
  assert.ok(buildAppNotifications({ nowMs: from + 4 * DAY, carePrompt: p, language: 'bn', t: tr('bn') }).some((i) => i.careKey === 'diagnosis:b:3' && i.targetView === 'home'))
  assert.ok(needsHelp({ state: 'better', deaths: 'many' }) && !needsHelp({ state: 'better', deaths: 'few' }))
  const s = memory()
  putAside(p.key, { now: from, s })
  assert.equal(carePrompts({ activity: activity.slice(0, 2), put: readPutAside(s), now: from + 0.5 * DAY + 3 * DAY }).length, 1, 'asked again after a day')
  neverAsk(p, { s })
  assert.equal(carePrompts({ activity: activity.slice(0, 2), put: readPutAside(s), now: from + 8 * DAY }).length, 0)
})

test('without the migration nothing breaks', async () => {
  const api = createCareApi({ client: { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }) } })
  assert.deepEqual([(await api.mine()).ok, (await api.answer({ source: 'diagnosis', ref: 'abcd', day: 3, state: 'same' })).code], [false, 'not_ready'])
  assert.deepEqual(normalizeVetRatings(null), {})
})

const row = (id, kind, data = {}, more = {}) => ({ id, kind, at: new Date(START).toISOString(), status: 'saved', data, ...more })
test('own records are deleted, shared papers hidden, unfinished ones stay', () => {
  const ref = 'PMX-BK-ABC123'
  const now = START + 3_600_000
  const open = [{ bookingRef: ref, status: 'confirmed', callState: 'none', startsAt: new Date(now + DAY).toISOString(), durationMins: 30, rxSentAt: '' }]
  assert.equal(removalOf(row('cl-1', 'diagnosis', { logId: '1' })).how, 'delete')
  assert.deepEqual([removalOf(row('srv-flock-9', 'flockLog')).how, removalOf(row('srv-flock-9', 'flockLog')).flockId], ['delete', '9'])
  assert.deepEqual(historyKeys(row('cl-2', 'payment', { trxId: ref, paymentId: 'p1' })), ['pay:p1', `bk:${ref}`])
  assert.deepEqual([historyKeys(row('rx-RX-1', 'prescription', { rxCode: 'RX-1' })), historyKeys(row('cl-RX-1', 'consult', { rx: true, logId: 'RX-1' }))], [['rx:RX-1'], ['rx:RX-1']], 'both copies of a prescription go together')
  const consult = row('cl-3', 'consult', { trxId: ref })
  assert.equal(removalOf(consult, { bookings: open, now }).reason, 'consult')
  assert.equal(removalOf(consult, { bookings: [{ ...open[0], callState: 'ended' }], now }).how, 'hide')
  assert.equal(removalOf(consult, { bookings: open, now: now + 3 * DAY }).how, 'hide', 'the time is over')
  const pending = row('cl-4', 'payment', { paymentId: 'p2' }, { status: 'pending' })
  assert.equal(removalOf(pending, { now }).reason, 'payment')
  const plan = clearPlan([row('cl-1', 'diagnosis', { logId: '1' }), consult, pending], { bookings: [], now })
  assert.deepEqual([plan.gone.length, plan.hidden.length, plan.kept.length], [1, 1, 1])
})

test('hidden keys: this device first, then the account, and they stay gone', async () => {
  const s = memory()
  hideOnDevice(['rx:RX-1', 'voucher:V 1'], s)
  assert.ok(isHidden(row('rx-RX-1', 'prescription', { rxCode: 'RX-1' }), hiddenOnDevice('', s)))
  const table = []
  let down = true
  const client = { from: () => ({
    upsert: async (rows) => (down ? { error: { code: '42P01' } } : (table.push(...rows.map((r) => r.item_key)), { error: null })),
    select: () => ({ eq: () => ({ order: () => ({ limit: async () => (down ? { error: {} } : { data: table.map((item_key) => ({ item_key })), error: null }) }) }) }),
  }) }
  assert.deepEqual([...(await syncHidden(client, 'u1', s))].sort(), ['rx:RX-1', 'voucher:V 1'], 'kept here while the table is missing')
  down = false
  await syncHidden(client, 'u1', s)
  assert.deepEqual(table, ['rx:RX-1'])
  assert.deepEqual([...hiddenOnDevice('u2', s)], ['voucher:V 1'], 'another account does not get them')
  assert.deepEqual([...(await syncHidden(client, 'u1', memory()))], ['rx:RX-1'], 'also gone on a new device')
})

test('one minute to undo, then gone for good', async () => {
  const s = memory()
  const now = START
  const check = row('cl-1', 'diagnosis', { logId: '1', checkId: 'c1' })
  const paper = row('rx-RX-1', 'prescription', { rxCode: 'RX-1' })
  const flock = row('srv-flock-9', 'flockLog')
  const put = (rows, userId = 'u1', at = now) => startUndo(clearPlan(rows, { now }), { userId, now: at, s })
  put([check, paper])
  assert.deepEqual([openUndo({ userId: 'u1', now, s }), isWaiting(check, waitingRemovals({ userId: 'u1', s })), isWaiting(row('cl-RX-1', 'consult', { rx: true, logId: 'RX-1' }), waitingRemovals({ userId: 'u1', s }))], [{ count: 2, until: now + UNDO_MS }, true, true], 'the other copy leaves the list too')
  takeBack({ userId: 'u1', now: now + UNDO_MS - 1, s })
  assert.deepEqual([waitingRemovals({ userId: 'u1', s }).size, nextRemovalAt({ userId: 'u1', s })], [0, null])
  put([check, paper, flock])
  const asked = []
  let online = false
  const client = {
    rpc: async (name, p) => { asked.push([name, p.p_id]); return { error: online ? null : { message: 'Failed to fetch' } } },
    from: (table) => ({
      delete: () => ({ in: async (_c, ids) => { asked.push([table, ...ids]); return { error: online ? null : { message: 'Failed to fetch' } } } }),
      upsert: async () => ({ error: online ? null : {} }),
      select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: null, error: {} }) }) }) }),
    }),
  }
  const gone = []
  const finish = (at, userId = 'u1') => finishRemovals({ client, userId, device: (i) => { gone.push(i.logId); return [] }, now: at, s })
  await finish(now + UNDO_MS - 1)
  assert.equal(asked.length, 0, 'not before the minute is over')
  assert.equal(await finish(now + UNDO_MS), 2, 'no internet: the check and the flock log wait')
  assert.deepEqual([gone, isHidden(paper, hiddenOnDevice('u1', s)), openUndo({ userId: 'u1', now: now + UNDO_MS, s })], [[], true, null], 'undo is over all the same')
  takeBack({ userId: 'u1', now: now + UNDO_MS, s })
  assert.ok(isWaiting(check, waitingRemovals({ userId: 'u1', s })), 'cannot be brought back any more')
  assert.equal(await finish(now + UNDO_MS, 'u2'), 0, 'another account leaves them alone')
  online = true
  assert.equal(await finish(now + 2 * UNDO_MS), 0)
  assert.deepEqual([gone, nextRemovalAt({ userId: 'u1', s })], [['1'], null])
})

test('how many died: Bangla or English digits, or nothing', () => {
  assert.deepEqual(['৭', ' 12 ', '0', '', null, '-3', '2.5', 'many', '1000000'].map(deadCount), [7, 12, null, null, null, null, null, null, null])
})
