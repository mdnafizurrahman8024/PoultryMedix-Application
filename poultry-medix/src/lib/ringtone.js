/**
 * Incoming-call ring: an original two-tone pattern made with the WebAudio API (no sound file), plus
 * vibration where the browser supports navigator.vibrate. Browsers may block sound until the user
 * has interacted with the page; the ringing screen still shows and vibrates.
 */

/** One ring cycle: two short two-tone bursts, then a pause (milliseconds). */
export const RING_PATTERN = Object.freeze([
  { at: 0, len: 380, tones: [440, 554] },
  { at: 520, len: 380, tones: [440, 554] },
])
export const RING_CYCLE_MS = 2600
export const VIBRATE_PATTERN = Object.freeze([400, 200, 400, 1600])

/**
 * Starts the looping ring. Returns stop(). Safe to call where WebAudio / vibrate are missing.
 * @param {object} [options]
 * @param {() => AudioContext} [options.createContext]
 * @param {Navigator} [options.nav]
 */
export function startRingtone({ createContext, nav } = {}) {
  let ctx = null
  let timer = null
  let stopped = false
  const navigatorRef = nav || (typeof navigator !== 'undefined' ? navigator : null)

  try {
    const Ctor = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null
    ctx = createContext ? createContext() : (Ctor ? new Ctor() : null)
  } catch {
    ctx = null
  }

  function burst(startAt, len, freqs) {
    if (!ctx) return
    try {
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, startAt)
      gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.02)
      gain.gain.setValueAtTime(0.18, startAt + len / 1000 - 0.05)
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + len / 1000)
      gain.connect(ctx.destination)
      for (const f of freqs) {
        const osc = ctx.createOscillator()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(f, startAt)
        osc.connect(gain)
        osc.start(startAt)
        osc.stop(startAt + len / 1000 + 0.02)
      }
    } catch {
      // a failed burst only means silence
    }
  }

  function cycle() {
    if (stopped) return
    if (ctx) {
      try {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {})
        const t0 = ctx.currentTime + 0.05
        for (const part of RING_PATTERN) burst(t0 + part.at / 1000, part.len, part.tones)
      } catch {
        // keep vibrating
      }
    }
    try {
      if (navigatorRef && typeof navigatorRef.vibrate === 'function') navigatorRef.vibrate([...VIBRATE_PATTERN])
    } catch {
      // vibration not allowed
    }
  }

  cycle()
  timer = setInterval(cycle, RING_CYCLE_MS)

  return function stop() {
    if (stopped) return
    stopped = true
    if (timer) clearInterval(timer)
    try {
      if (navigatorRef && typeof navigatorRef.vibrate === 'function') navigatorRef.vibrate(0)
    } catch {
      // ignore
    }
    if (ctx) {
      try {
        ctx.close().catch(() => {})
      } catch {
        // ignore
      }
    }
  }
}
