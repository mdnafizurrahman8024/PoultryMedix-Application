/**
 * The app's own audio / video call (WebRTC). The Android twin is lib/features/care/peer_call.dart: both
 * speak the messages below, so a phone and a laptop can call each other.
 *
 * Joining: everyone in the call sends small messages through one channel named after the call's secret
 * room (Supabase Realtime broadcast; the server gives the name only to the people of a running call).
 *   hello { role, name, mic, cam }  to all, every 3 s until joined      hi { same }  the answer to it
 *   offer / answer { n, sdp }, ice { c }, restart                        between two people
 *   state { mic, cam }, backup, bye                                      to all
 *   moved                                                                to the older of one person's two devices
 * Every message has v, type, from (a new random id per join) and to (empty = all).
 * Of two people the one with the smaller id makes the offers, so offers never cross. Both sides always
 * have one audio and one video line; muting, switching the camera or turning it on needs no new offer.
 * Sound and picture then go directly between the two devices, or through the relay when they must.
 */

export const CALL_EVENT = 'sig'
export const HELLO_MS = 3000
/** Not joined after this: the screen offers the backup line. */
export const SLOW_JOIN_MS = 25000
const LOST_MS = 3000
const RETRY_MS = 6000
const MAX_PEOPLE = 3 // the user, the vet and the vet's intern
const MAX_VIDEO_BPS = 700_000

export const STUN_ONLY = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]

const removing = new Map()

/** Messages through Supabase Realtime. */
export function supabaseSignal(client, room) {
  const topic = `call-${room}`
  let channel = null
  let closed = false
  return {
    async open(onMessage, onReady) {
      await removing.get(topic) // the same call left a moment ago
      if (closed) return
      channel = client
        .channel(topic, { config: { broadcast: { self: false, ack: false } } })
        .on('broadcast', { event: CALL_EVENT }, ({ payload }) => onMessage(payload))
        .subscribe((status) => { if (status === 'SUBSCRIBED') onReady() })
    },
    send(message) {
      channel?.send({ type: 'broadcast', event: CALL_EVENT, payload: message })
    },
    close() {
      closed = true
      if (!channel) return
      const gone = Promise.resolve(client.removeChannel(channel)).catch(() => {})
      removing.set(topic, gone)
      gone.then(() => { if (removing.get(topic) === gone) removing.delete(topic) })
      channel = null
    },
  }
}

/** Dev Guest: two tabs of this browser. */
export function localSignal(room) {
  let channel = null
  return {
    async open(onMessage, onReady) {
      if (typeof BroadcastChannel === 'undefined') return
      channel = new BroadcastChannel(`pmx-call-${room}`)
      channel.onmessage = (event) => onMessage(event.data)
      onReady()
    },
    send(message) { channel?.postMessage(message) },
    close() { channel?.close(); channel = null },
  }
}

/** Addresses for joining, from the server function "turn"; without it the free STUN ones (most calls still join). */
export async function fetchIceServers(client, ref, { publicKey, waitMs = 5000 } = {}) {
  try {
    const { data } = await client.auth.getSession()
    const login = data?.session?.access_token
    if (!login) return STUN_ONLY
    const asked = client.functions.invoke('turn', { body: { ref }, headers: { Authorization: `Bearer ${publicKey}`, 'x-user-token': login } })
    const late = new Promise((resolve) => { setTimeout(() => resolve({}), waitMs) })
    const res = await Promise.race([asked, late])
    return Array.isArray(res?.data?.iceServers) && res.data.iceServers.length ? res.data.iceServers : STUN_ONLY
  } catch {
    return STUN_ONLY
  }
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')

/**
 * One join of one call.
 * @param {object} o
 * @param {{ open: Function, send: Function, close: Function }} o.signal
 * @param {{ role: string, name: string }} o.me
 * @param {() => Promise<object[]>} o.getIceServers
 * @param {(state: object) => void} o.onChange { people: [{ id, role, name, mic, cam, stream, state }], left, backup, moved }
 */
export function createPeerCall({ signal, me, getIceServers = async () => STUN_ONLY, onChange = () => {}, RTC = globalThis.RTCPeerConnection, Stream = globalThis.MediaStream, id = newId(), now = Date.now }) {
  const people = new Map()
  const tracks = { audio: null, video: null }
  const own = { mic: false, cam: false }
  const localStream = Stream ? new Stream() : null
  let ice = null
  let closed = false
  let ready = false
  let left = ''
  let backup = false
  let moved = false
  let timer = null

  const say = (type, to = '', more = {}) => { if (!closed) signal.send({ v: 1, type, from: id, to, ...more }) }
  const card = () => ({ role: me.role, name: me.name, ...own })
  const starts = (p) => id < p.id
  const changed = () => {
    if (closed) return
    onChange({
      people: [...people.values()].map(({ id: pid, role, name, mic, cam, stream, state }) => ({ id: pid, role, name, mic, cam, stream, state })),
      left,
      backup,
      moved,
    })
  }

  /** One thing at a time per person: descriptions must not overlap. */
  const queued = (p, work) => {
    p.work = p.work.then(async () => { if (!closed && people.get(p.id) === p) await work() }).catch((error) => { console.warn('call step failed:', error?.message) })
    return p.work
  }

  function drop(p) {
    people.delete(p.id)
    p.pc.onicecandidate = null
    p.pc.ontrack = null
    p.pc.oniceconnectionstatechange = null
    p.pc.close()
  }

  function person(message) {
    let p = people.get(message.from)
    if (p) return p
    // The same person joined again (reload, other tab): the older place is empty.
    for (const other of [...people.values()]) if (message.role && other.role === message.role) {
      say('moved', other.id)
      drop(other)
    }
    if (people.size >= MAX_PEOPLE - 1) return null
    const pc = new RTC({ iceServers: ice || STUN_ONLY, bundlePolicy: 'max-bundle' })
    p = { id: message.from, role: '', name: '', mic: true, cam: false, stream: Stream ? new Stream() : null, state: 'connecting', pc, n: 0, offeredAt: 0, askedAt: 0, lostAt: 0, waiting: [], work: Promise.resolve() }
    people.set(p.id, p)
    left = ''
    pc.onicecandidate = (event) => { if (event.candidate?.candidate) say('ice', p.id, { c: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate }) }
    pc.ontrack = (event) => {
      if (p.stream && !p.stream.getTracks().includes(event.track)) p.stream.addTrack(event.track)
      changed()
    }
    pc.oniceconnectionstatechange = () => {
      const s = pc.iceConnectionState
      if (s === 'connected' || s === 'completed') {
        p.state = 'connected'
        p.lostAt = 0
        limitVideo(pc)
      } else if (s === 'disconnected' || s === 'failed') {
        p.state = p.state === 'connecting' ? 'connecting' : 'reconnecting'
        p.lostAt = s === 'failed' ? now() - LOST_MS : p.lostAt || now()
        if (s === 'failed') rejoin(p)
      }
      changed()
    }
    if (starts(p)) {
      for (const kind of ['audio', 'video']) {
        const line = pc.addTransceiver(kind, { direction: 'sendrecv', ...(localStream ? { streams: [localStream] } : {}) })
        if (tracks[kind]) line.sender.replaceTrack(tracks[kind])
      }
      offer(p)
    }
    return p
  }

  function limitVideo(pc) {
    for (const sender of pc.getSenders?.() || []) {
      if (sender.track?.kind !== 'video' || !sender.getParameters) continue
      const params = sender.getParameters()
      if (!params.encodings?.length || params.encodings[0].maxBitrate === MAX_VIDEO_BPS) continue
      params.encodings[0].maxBitrate = MAX_VIDEO_BPS
      sender.setParameters(params).catch(() => {})
    }
  }

  const offer = (p, again = false) => {
    p.offeredAt = now()
    return queued(p, async () => {
      const description = await p.pc.createOffer(again ? { iceRestart: true } : undefined)
      p.n += 1
      p.open = p.n
      await p.pc.setLocalDescription(description)
      say('offer', p.id, { ...card(), n: p.n, sdp: p.pc.localDescription.sdp })
    })
  }

  /** The way between us broke: look for a new one. */
  function rejoin(p) {
    if (now() - p.askedAt < RETRY_MS) return
    p.askedAt = now()
    if (starts(p)) offer(p, true)
    else say('restart', p.id)
  }

  async function takeWaiting(p) {
    for (const c of p.waiting.splice(0)) await p.pc.addIceCandidate(c).catch(() => {})
  }

  function meet(message) {
    const p = person(message)
    if (!p) return null
    if (message.role !== undefined) Object.assign(p, { role: message.role, name: message.name || '', mic: message.mic !== false, cam: message.cam === true })
    return p
  }

  function onMessage(message) {
    if (closed || !ready || message?.v !== 1 || !message.from || message.from === id || (message.to && message.to !== id)) return
    if (message.role && message.role === me.role) return // my own other device
    if (message.type === 'moved') {
      moved = true
      changed()
      return
    }
    if (message.type === 'bye') {
      const p = people.get(message.from)
      if (!p) return
      left = p.name || p.role
      drop(p)
      changed()
      return
    }
    if (message.type === 'hello' || message.type === 'hi') {
      const known = people.has(message.from)
      const p = meet(message)
      if (!p) return
      if (message.type === 'hello') say('hi', p.id, card())
      // My offer got lost on the way.
      if (known && starts(p) && p.open && now() - p.offeredAt > HELLO_MS) {
        p.offeredAt = now()
        queued(p, async () => { if (p.pc.localDescription) say('offer', p.id, { ...card(), n: p.n, sdp: p.pc.localDescription.sdp }) })
      }
      changed()
      return
    }
    if (message.type === 'offer') {
      const p = meet(message)
      if (!p || starts(p)) return
      queued(p, async () => {
        if (message.n < p.n) return
        if (message.n > p.n || !p.pc.localDescription) {
          await p.pc.setRemoteDescription({ type: 'offer', sdp: message.sdp })
          p.n = message.n
          for (const line of p.pc.getTransceivers()) {
            const kind = line.receiver.track.kind
            if (line.direction !== 'sendrecv') line.direction = 'sendrecv'
            if (localStream) line.sender.setStreams?.(localStream)
            await line.sender.replaceTrack(tracks[kind])
          }
          await p.pc.setLocalDescription(await p.pc.createAnswer())
        }
        say('answer', p.id, { n: p.n, sdp: p.pc.localDescription.sdp })
        await takeWaiting(p)
      })
      changed()
      return
    }
    const p = people.get(message.from)
    if (!p) return
    if (message.type === 'answer') {
      queued(p, async () => {
        if (message.n !== p.open) return
        p.open = 0
        await p.pc.setRemoteDescription({ type: 'answer', sdp: message.sdp })
        await takeWaiting(p)
      })
    } else if (message.type === 'ice') {
      queued(p, async () => {
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(message.c).catch(() => {})
        else p.waiting.push(message.c)
      })
    } else if (message.type === 'restart') {
      if (starts(p) && now() - p.offeredAt > LOST_MS) offer(p, true)
    } else if (message.type === 'state') {
      Object.assign(p, { mic: message.mic !== false, cam: message.cam === true })
      changed()
    } else if (message.type === 'backup') {
      backup = true
      changed()
    }
  }

  function tick() {
    if (!ready) return
    if (![...people.values()].some((p) => p.state === 'connected')) say('hello', '', card())
    for (const p of people.values()) if (p.lostAt && now() - p.lostAt >= LOST_MS) rejoin(p)
  }

  return {
    id,
    localStream,

    async start() {
      ice = await getIceServers()
      if (closed) return
      timer = setInterval(tick, HELLO_MS)
      await signal.open(onMessage, () => {
        ready = true
        say('hello', '', card()) // also after the channel itself came back
      })
    },

    /** My microphone / camera / screen; null = nothing is sent. Works before and during the call. */
    async setTrack(kind, track) {
      const old = tracks[kind]
      tracks[kind] = track
      if (localStream && old !== track) {
        if (old) localStream.removeTrack(old)
        if (track) localStream.addTrack(track)
      }
      for (const p of people.values()) {
        await queued(p, async () => {
          for (const line of p.pc.getTransceivers()) if (line.receiver.track.kind === kind) await line.sender.replaceTrack(track)
          limitVideo(p.pc)
        })
      }
    },

    /** Tells the others what I send, so that they see "camera off" instead of a frozen picture. */
    setState({ mic, cam }) {
      if (own.mic === mic && own.cam === cam) return
      Object.assign(own, { mic, cam })
      if (ready) say('state', '', own)
    },

    /** The network came back or changed: do not wait for the timer. */
    networkChanged() {
      for (const p of people.values()) if (p.lostAt) { p.askedAt = 0; rejoin(p) }
    },

    /** The others are asked to move to the backup line too. */
    askBackup() { say('backup') },

    close() {
      if (closed) return
      say('bye')
      closed = true
      clearInterval(timer)
      for (const p of [...people.values()]) drop(p)
      signal.close()
    },
  }
}

/** What the screen says: ringing | waiting | connecting | connected | reconnecting. */
export function callPhase({ people = [], ringing = false } = {}) {
  if (people.some((p) => p.state === 'connected')) return 'connected'
  if (people.some((p) => p.state === 'reconnecting')) return 'reconnecting'
  if (people.length) return 'connecting'
  return ringing ? 'ringing' : 'waiting'
}
