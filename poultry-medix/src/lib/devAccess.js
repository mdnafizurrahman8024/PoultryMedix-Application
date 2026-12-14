/**
 * Development-only access helpers.
 *
 * Everything here is gated on `import.meta.env.DEV`, which Vite replaces with the literal `false` in
 * production builds, so the minifier strips these branches entirely.
 *
 * - Dev role switcher: admin account on the dev server, or the local Dev Guest session.
 * - Dev Guest ("Continue as Guest (Dev Mode)"): login-free testing of every role and AI feature,
 *   only while the page itself is served from this PC or a private LAN address. AI requests then
 *   carry `x-pm-dev-guest: 1`, which the gateway honours only when NODE_ENV=development and the
 *   request's TCP peer is loopback / private LAN.
 * In production the same "Continue as Guest" button opens the read-only Guest Preview instead.
 */
const DEV_ADMIN_EMAIL = 'mdnafizurrahman8024@gmail.com'

export function isLocalDevHost(hostname = typeof window !== 'undefined' ? window.location.hostname : '') {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  return host === 'localhost'
    || host === '127.0.0.1'
    || host === '::1'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || /^10\.\d+\.\d+\.\d+$/.test(host)
    || /^192\.168\.\d+\.\d+$/.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)
}

/** True only on the Vite dev server opened from this PC / the local network. */
export function isLocalDevGuestAllowed() {
  if (!import.meta.env.DEV) return false
  return isLocalDevHost()
}

export function isDevRoleSwitcherAllowed(email) {
  if (!import.meta.env.DEV) return false
  return typeof email === 'string' && email.trim().toLowerCase() === DEV_ADMIN_EMAIL
}

export const SIGN_IN_REQUIRED_EVENT = 'poultrymedix:sign-in-required'

/** Asks the app shell to show the "Sign in / Create account" prompt (used by Guest Preview). */
export function requestSignIn(reason = 'ai') {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(SIGN_IN_REQUIRED_EVENT, { detail: { reason } }))
}

/**
 * TEMPORARY LOCAL-TEST BYPASS (pre-release only; see docs/LOCAL_TEST_BYPASS.md).
 * While true, a Dev Guest on the local dev server can mark a case as reported and file / withdraw data
 * access requests without signing in; the gateway stores those rows flagged as test data.
 * Set to false (and PM_LOCAL_TEST_BYPASS=off on the server) to require sign-in again before release.
 * Production builds never use it: isLocalDevGuestAllowed() is false outside the Vite dev server.
 */
export const LOCAL_TEST_BYPASS = true

export function isLocalTestBypassActive() {
  return LOCAL_TEST_BYPASS && isLocalDevGuestAllowed()
}
