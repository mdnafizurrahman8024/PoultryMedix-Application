// Removes the launch screen painted by index.html (#pm-splash) once the app has rendered: it stays
// at least `minMs` from page start so the entrance animation is never cut off, then fades out.
export function dismissLaunchSplash({ minMs = 900, doc = globalThis.document } = {}) {
  const splash = doc?.getElementById?.('pm-splash')
  if (!splash) return false
  const elapsed = typeof performance !== 'undefined' ? performance.now() : minMs
  const wait = Math.max(0, minMs - elapsed)
  setTimeout(() => {
    splash.classList.add('pm-splash--out')
    splash.setAttribute('aria-hidden', 'true')
    setTimeout(() => splash.remove(), 480)
  }, wait)
  return true
}
