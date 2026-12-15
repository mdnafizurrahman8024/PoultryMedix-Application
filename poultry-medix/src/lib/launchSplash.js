// Removes the launch screen painted by index.html (#pm-splash) once the app has rendered. It stays
// at least `minMs` from page start (~1.6 s, like the Android intro) so the entrance and the progress
// bar are never cut short, then lifts away (fade + slight scale) while the app fades and slides in.
export function dismissLaunchSplash({ minMs = 1250, doc = globalThis.document } = {}) {
  const splash = doc?.getElementById?.('pm-splash')
  if (!splash) return false
  const elapsed = typeof performance !== 'undefined' ? performance.now() : minMs
  const wait = Math.max(0, minMs - elapsed)
  setTimeout(() => {
    splash.classList.add('pm-splash--out')
    splash.setAttribute('aria-hidden', 'true')
    doc.getElementById?.('root')?.classList?.add('pm-root-enter')
    setTimeout(() => splash.remove(), 480)
  }, wait)
  return true
}
