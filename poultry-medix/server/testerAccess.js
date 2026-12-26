/**
 * Online test access (pre-release only). See docs/LOCAL_TEST_BYPASS.md, "Testing without the PC".
 *
 * The phone TEST build (never a release build) can use the AI tools of the online server without an
 * account, by sending the code in the server's PM_TESTER_CODE setting as `x-pm-tester`.
 *   - Off unless the setting holds a well-formed code: pmt-YYYYMMDD-<32 or more random characters>.
 *   - The date is the last day it works (Bangladesh time), so a forgotten code stops by itself.
 *   - It opens the AI and drug-lookup routes only: no payment, no account, no saved row.
 *   - All testers share one daily limit and one per-minute limit.
 * To close it at once: delete PM_TESTER_CODE on the server.
 */
import crypto from 'node:crypto'

export const TESTER_HEADER = 'x-pm-tester'
export const TESTER_DAILY_LIMIT = 100
const CODE = /^pmt-(\d{4})(\d{2})(\d{2})-[A-Za-z0-9_-]{32,}$/

/** End of the code's last day in Bangladesh (UTC+6) as a timestamp, or 0 when it is not a valid code. */
export function testerCodeExpiry(code) {
  const parts = CODE.exec(String(code || '').trim())
  if (!parts) return 0
  const [year, month, day] = parts.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return 0
  return date.getTime() + 18 * 3_600_000
}

const digest = (value) => crypto.createHash('sha256').update(String(value), 'utf8').digest()

export function createTesterAccess({ env = process.env, now = Date.now } = {}) {
  const code = String(env.PM_TESTER_CODE || '').trim()
  const expiry = testerCodeExpiry(code)
  const wanted = digest(code)
  const active = () => expiry > 0 && now() < expiry
  return {
    active,
    lastDay: expiry ? new Date(expiry - 1 + 6 * 3_600_000).toISOString().slice(0, 10) : '',
    /** True when a code was sent, right or wrong. */
    asked: (request) => Boolean(request.get(TESTER_HEADER)),
    /** True when the right code was sent before its last day ended. */
    allows: (request) => active() && crypto.timingSafeEqual(digest(request.get(TESTER_HEADER) || ''), wanted),
  }
}
