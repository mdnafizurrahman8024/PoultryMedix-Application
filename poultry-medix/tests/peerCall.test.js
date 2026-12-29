import assert from 'node:assert/strict'
import test from 'node:test'
import { STUN_ONLY, callPhase, createPeerCall, fetchIceServers } from '../src/lib/peerCall.js'

/** A connection that joins once both sides know each other's newest description. */
class FakeRTC {
  static all = []
  constructor(config) { this.config = config; this.lines = []; this.log = []; this.iceConnectionState = 'new'; FakeRTC.all.push(this) }
  addTransceiver(kind, init) { const line = { receiver: { track: { kind } }, direction: init.direction, sender: { track: null, replaceTrack: async function (t) { this.track = t } } }; this.lines.push(line); return line }
  getTransceivers() { return this.lines }
  getSenders() { return this.lines.map((l) => l.sender) }
  async createOffer(o) { this.log.push(o?.iceRestart ? 'restart' : 'offer'); return { type: 'offer', sdp: `offer-${this.log.length}` } }
  async createAnswer() { return { type: 'answer', sdp: `answer-to-${this.remoteDescription.sdp}` } }
  async setLocalDescription(d) { this.localDescription = d; this.onicecandidate?.({ candidate: { candidate: `c-${d.sdp}` } }); this.see() }
  async setRemoteDescription(d) {
    if (d.type === 'offer' && !this.lines.length) for (const kind of ['audio', 'video']) this.addTransceiver(kind, { direction: 'recvonly' })
    this.remoteDescription = d
    this.see()
  }
  async addIceCandidate(c) { if (!this.remoteDescription) throw new Error('too early'); this.log.push(c.candidate) }
  see() { if (this.localDescription && this.remoteDescription && this.localDescription.type !== this.remoteDescription.type) this.move('connected') }
  move(state) { this.iceConnectionState = state; this.oniceconnectionstatechange?.() }
  close() { this.closed = true }
}

const wait = (ms = 20) => new Promise((resolve) => { setTimeout(resolve, ms) })

function room() {
  const inside = new Set()
  const lost = []
  return {
    lost,
    signal() {
      const me = {}
      return {
        async open(onMessage, onReady) { me.on = onMessage; inside.add(me); onReady() },
        send(m) { for (const o of [...inside]) if (o !== me) { if (lost.includes(m.type)) { lost.splice(lost.indexOf(m.type), 1); continue } queueMicrotask(() => o.on(structuredClone(m))) } },
        close() { inside.delete(me) },
      }
    },
  }
}

function join(r, id, role, clock = { t: 0 }) {
  const seen = { people: [] }
  const call = createPeerCall({ signal: r.signal(), me: { role, name: role }, id, RTC: FakeRTC, Stream: null, now: () => clock.t, onChange: (s) => Object.assign(seen, s) })
  return { call, seen }
}

test('two people join whoever comes first, and only the smaller id offers', async () => {
  for (const [first, second] of [['a', 'b'], ['b', 'a']]) {
    FakeRTC.all = []
    const r = room()
    const x = join(r, first, 'vet')
    await x.call.start()
    await wait()
    assert.equal(callPhase({ ...x.seen, ringing: true }), 'ringing')
    const y = join(r, second, 'user')
    await y.call.start()
    await wait()
    assert.equal(callPhase(x.seen), 'connected')
    assert.equal(callPhase(y.seen), 'connected')
    assert.deepEqual([x.seen.people[0].name, y.seen.people[0].name], ['user', 'vet'])
    assert.equal(FakeRTC.all.length, 2)
    assert.equal(FakeRTC.all.filter((pc) => pc.log.includes('offer')).length, 1)
    assert.ok(FakeRTC.all.every((pc) => pc.lines.length === 2 && pc.lines.every((l) => l.direction === 'sendrecv')))
    assert.ok(FakeRTC.all.every((pc) => pc.log.some((l) => l.startsWith('c-')))) // early addresses are kept, not lost
    y.call.close()
    await wait()
    assert.deepEqual([x.seen.people.length, x.seen.left], [0, 'user'])
    x.call.close()
  }
})

test('a lost offer is sent again, a broken line is joined again by the offering side', async () => {
  FakeRTC.all = []
  const clock = { t: 0 }
  const r = room()
  r.lost.push('offer')
  const a = join(r, 'a', 'vet', clock)
  const b = join(r, 'b', 'user', clock)
  await a.call.start(); await b.call.start(); await wait()
  assert.equal(callPhase(b.seen), 'connecting')
  clock.t = 4000
  await wait(3100) // the next hello
  assert.equal(callPhase(a.seen), 'connected')
  assert.equal(callPhase(b.seen), 'connected')

  const [pa, pb] = FakeRTC.all
  clock.t = 60000
  pb.move('failed') // b may not offer: it asks a
  assert.equal(callPhase(b.seen), 'reconnecting')
  await wait()
  assert.ok(pa.log.includes('restart'))
  assert.equal(callPhase(b.seen), 'connected')
  a.call.close(); b.call.close()
})

test('microphone and camera go on every line and are told to the others; three people at most', async () => {
  FakeRTC.all = []
  const r = room()
  const a = join(r, 'a', 'vet'), b = join(r, 'b', 'user'), c = join(r, 'c', 'intern')
  await a.call.setTrack('audio', { kind: 'audio', name: 'mic' })
  for (const x of [a, b, c]) await x.call.start()
  await wait()
  assert.equal(a.seen.people.length, 2)
  a.call.setState({ mic: true, cam: true })
  await a.call.setTrack('video', { kind: 'video', name: 'camera' })
  await wait()
  assert.equal(b.seen.people.find((p) => p.role === 'vet').cam, true)
  const mine = FakeRTC.all.filter((pc) => pc.lines.some((l) => l.sender.track?.name === 'mic'))
  assert.equal(mine.length, 2)
  assert.ok(mine.every((pc) => pc.lines[1].sender.track.name === 'camera'))
  const d = join(r, 'd', 'stranger')
  await d.call.start(); await wait()
  assert.equal(a.seen.people.length, 2)

  // The user opens the call on a second device: the new one stays, the old one is told.
  const b2 = join(r, 'b2', 'user')
  await b2.call.start(); await wait()
  assert.equal(b.seen.moved, true)
  assert.equal(a.seen.people.filter((p) => p.role === 'user').length, 1)
  for (const x of [a, b, c, d, b2]) x.call.close()
})

test('addresses come from the server function with the login beside the public key; without it the free ones', async () => {
  let asked
  const client = (data, token = 'a.b.c') => ({ auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) }, functions: { invoke: async (name, options) => { asked = { name, options }; return { data } } } })
  const relay = [{ urls: ['turn:x'], username: 'u', credential: 'c' }]
  assert.deepEqual(await fetchIceServers(client({ iceServers: relay }), 'PMX-BK-ABC123', { publicKey: 'PUB' }), relay)
  assert.deepEqual([asked.name, asked.options.body, asked.options.headers], ['turn', { ref: 'PMX-BK-ABC123' }, { Authorization: 'Bearer PUB', 'x-user-token': 'a.b.c' }])
  assert.deepEqual(await fetchIceServers(client(null), 'PMX-BK-ABC123', { publicKey: 'PUB', waitMs: 10 }), STUN_ONLY)
  assert.deepEqual(await fetchIceServers(client({ iceServers: relay }, ''), 'PMX-BK-ABC123', {}), STUN_ONLY)
})
