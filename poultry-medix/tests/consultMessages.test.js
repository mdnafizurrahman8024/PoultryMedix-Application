// Messages, another time and the money back, on the Dev Guest's own store (the database rules have the
// same answers: 202701070001_consult_messages_and_refunds.sql).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConsultCallApi } from '../src/lib/consultCallApi.js'
import { createConsultSlotsApi } from '../src/lib/consultSlotsApi.js'
import { DEV_GUEST_VET_ID, createLocalVetSlotsStore } from '../src/lib/localVetSlots.js'
import { canCancelWithRefund, canMoveBooking, messageErrorKey, workingDaysFrom } from '../src/lib/consultMessages.js'
import { buildAppNotifications } from '../src/lib/notificationsEngine.js'

const DAY = 86_400_000
const START = Date.parse('2026-12-28T03:00:00Z')
const intake = { caller_name: 'Karim', species: 'Broiler', flock_size: 1200, division: 'Dhaka', district: 'Dhaka', upazila: 'Savar', concern: 'Birds cough since two days' }

function setup() {
  let clock = START
  const map = new Map()
  const local = createLocalVetSlotsStore({ storage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) }, now: () => clock, notify: () => {} })
  let vet = false
  const calls = createConsultCallApi({ isDevGuest: true, local, isVetRole: () => vet })
  const slots = createConsultSlotsApi({ isDevGuest: true, local })
  local.vetAddSlots({ dates: ['2026-12-29', '2026-12-30'], start: '10:00', end: '12:00', duration: 30 })
  const free = () => local.listVetSlots(DEV_GUEST_VET_ID, { days: 7 }).filter((s) => s.state === 'free')
  const book = (paid = true) => { const r = local.bookVetSlot(free()[0].slot_id, intake); assert.equal(r.status, 'held', JSON.stringify(r)); if (paid) local.confirmBooking(r.booking_ref); return r.booking_ref }
  return { local, calls, slots, free, book, as: (v) => { vet = v }, at: (ms) => { clock = ms } }
}
const mine = async (s, ref) => (await s.slots.listMyBookings()).rows.find((b) => b.bookingRef === ref)

test('both sides write and read, unread is counted once', async () => {
  const s = setup()
  const held = s.book(false)
  assert.equal((await s.calls.sendMessage(held, 'hi')).code, 'closed', 'closed until it is paid')
  const ref = s.book()
  assert.ok((await s.calls.sendMessage(ref, '  আমার একটু সমস্যা আছে ')).ok)
  assert.equal((await s.calls.sendMessage(ref, '   ')).code, 'length')
  s.as(true)
  const unread = (await s.calls.unreadMessages()).rows
  assert.deepEqual([unread.length, unread[0].count, unread[0].name, unread[0].body], [1, 1, 'Karim', 'আমার একটু সমস্যা আছে'])
  const chat = await s.calls.readMessages(ref)
  assert.deepEqual([chat.role, chat.open, chat.messages.length, chat.messages[0].fromVet], ['vet', true, 1, false])
  assert.equal((await s.calls.unreadMessages()).rows.length, 0)
  await s.calls.sendMessage(ref, 'আমার দেরি হবে')
  s.as(false)
  const note = buildAppNotifications({ language: 'bn', consultMessages: (await s.calls.unreadMessages()).rows, t: (k, p) => (p?.name ? `${k}:${p.name}` : k) }).find((n) => n.callRoomRef === ref)
  assert.equal(note.body, 'আমার দেরি হবে')
  assert.match(note.title, /^cmFrom:.+/)
})

test('another free time of the same vet: the old one is free again, three times at most', async () => {
  const s = setup()
  const ref = s.book()
  const old = (await mine(s, ref)).startsAt
  assert.ok(canMoveBooking(await mine(s, ref), START))
  for (let i = 0; i < 3; i += 1) assert.ok((await s.slots.moveMyBooking(ref, s.free().at(-1).slot_id)).ok)
  assert.ok(s.free().some((x) => x.starts_at === old))
  assert.equal((await mine(s, ref)).status, 'confirmed')
  assert.equal((await s.slots.moveMyBooking(ref, s.free()[0].slot_id)).code, 'moved_often')
  const other = s.book()
  const taken = s.local.listVetSlots(DEV_GUEST_VET_ID, { days: 7 }).find((x) => x.booking_ref === ref).slot_id
  assert.equal((await s.slots.moveMyBooking(other, taken)).code, 'slot_taken')
  assert.equal((await s.calls.readMessages(ref)).messages.at(-1).kind, 'moved')
})

test('cancelling a paid booking owes the money within seven working days', async () => {
  const s = setup()
  const ref = s.book()
  const res = await s.slots.cancelWithRefund(ref, 'পাখি সুস্থ', 'bKash 01700000000')
  assert.deepEqual([res.ok, res.refund, res.dueOn], [true, 'due', '2027-01-06'], '28 Dec is a Monday; 1 and 2 January are a weekend')
  assert.deepEqual((await s.slots.listMyRefunds())[ref], { state: 'due', amount: 1000, dueOn: '2027-01-06', to: 'bKash 01700000000', trx: '' })
  assert.equal((await s.slots.cancelWithRefund(ref)).code, 'not_cancellable')
  const unpaid = s.book(false)
  assert.equal((await s.slots.cancelWithRefund(unpaid)).refund, '')
})

test('during the consultation it cannot be cancelled; if the vet never called, afterwards it can', async () => {
  const s = setup()
  const ref = s.book()
  const start = Date.parse((await mine(s, ref)).startsAt)
  s.at(start + 60_000)
  assert.equal((await s.slots.cancelWithRefund(ref)).code, 'slot_started')
  assert.ok(!canCancelWithRefund(await mine(s, ref), start + 60_000))
  s.at(start + 3 * 3_600_000)
  assert.ok(canCancelWithRefund(await mine(s, ref), start + 3 * 3_600_000))
  assert.ok(!canMoveBooking(await mine(s, ref), start + 3 * 3_600_000))
  assert.ok(!canCancelWithRefund({ ...(await mine(s, ref)), callAnsweredAt: 'x' }, start + 3 * 3_600_000))
  assert.ok(!canCancelWithRefund(await mine(s, ref), start + 8 * DAY))
  assert.equal((await s.slots.cancelWithRefund(ref)).refund, 'due')
})

test('working days skip Friday and Saturday; unknown errors have a text', () => {
  assert.equal(workingDaysFrom('2026-12-31', 1), '2027-01-03')
  assert.equal(messageErrorKey('moved_often'), 'cmErr_moved_often')
  assert.equal(messageErrorKey('something'), 'cmErr_network')
})
