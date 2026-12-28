/**
 * The free hosting stops the AI server when nobody uses it, and waking it takes about a minute. While
 * it wakes, the hosting answers 502 with its own page. These helpers wait for the server and then ask
 * again, and tell the app to show "the AI server is starting". Android twin: AiGateway.wake / isAsleep.
 */
const pauseFor = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
const listeners = new Set()
let waiting = 0
let waking = null

/** The hosting's own "not ready" page, not an answer of our server (that is always JSON with an error). */
export function isAsleep(status, body) {
  return [502, 503, 504].includes(status) && !String(body || '').trimStart().startsWith('{')
}

/** listener(true) when a request starts waiting for the server, listener(false) when it is over. */
export function onServerWaiting(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function setWaiting(change) {
  waiting += change
  for (const listener of listeners) listener(waiting > 0)
}

async function wakeUp({ fetchImpl, limitMs, pauseMs }) {
  const start = Date.now()
  while (Date.now() - start < limitMs) {
    try {
      const response = await fetchImpl('/api/health', { cache: 'no-store' })
      if (response.status < 500) return true
    } catch {
      return false // no internet: waiting does not help
    }
    await pauseFor(pauseMs)
  }
  return false
}

/** True when the server answers. Calls made meanwhile share the same wait. Sends no user data. */
export function wakeServer({ fetchImpl = fetch, limitMs = 90_000, pauseMs = 3000 } = {}) {
  waking ||= wakeUp({ fetchImpl, limitMs, pauseMs }).finally(() => { waking = null })
  return waking
}

/** fetch() that waits for a sleeping server and asks once more: { status, ok, body }. */
export async function fetchWhenAwake(path, init, options = {}) {
  const fetchImpl = options.fetchImpl || fetch
  const send = async () => {
    const response = await fetchImpl(path, init)
    return { status: response.status, ok: response.ok, body: await response.text() }
  }
  const first = await send()
  if (!isAsleep(first.status, first.body)) return first
  setWaiting(1)
  try {
    return await wakeServer({ ...options, fetchImpl }) ? await send() : first
  } finally {
    setWaiting(-1)
  }
}

/** Translation key for a failed AI call, or '' when the server's own message is written for the user. */
export function aiErrorKey({ status = 0, code = '', message = '' } = {}) {
  if (status === 0) return 'aiErrNetwork'
  if (status === 401 && code !== 'tester_code') return 'aiSignInRequired'
  if (code === 'daily_quota') return 'aiErrDailyLimit'
  if (code === 'burst_limited') return 'aiErrSlowDown'
  if (status === 503 || code === 'ai_busy' || (status === 502 && !message)) return 'aiErrBusy'
  if (status === 504) return 'aiErrNetwork'
  return status < 500 && message ? '' : 'aiErrGeneric'
}
