/**
 * Online test access (pre-release only). See docs/LOCAL_TEST_BYPASS.md, "Testing without the PC".
 *
 * The phone TEST build (never a release build) can use the AI tools of the online server without an
 * account, by sending the code in the server's PM_TESTER_CODE setting as `x-pm-tester`.
 *   - Off unless the setting holds a well-formed code: `pmt-` and 32 or more random characters.
 *   - No last day: it works until PM_TESTER_CODE is deleted on the server, which must be done before release.
 *   - It opens the AI and drug-lookup routes only: no payment, no account, no saved row.
 *   - All testers share one daily limit and one per-minute limit.
 */
import crypto from 'node:crypto'

export const TESTER_HEADER = 'x-pm-tester'
export const TESTER_DAILY_LIMIT = 100
const CODE = /^pmt-[A-Za-z0-9_-]{32,}$/

const digest = (value) => crypto.createHash('sha256').update(String(value), 'utf8').digest()

export function createTesterAccess({ env = process.env } = {}) {
  const code = String(env.PM_TESTER_CODE || '').trim()
  const active = CODE.test(code)
  const wanted = digest(code)
  return {
    active,
    /** True when a code was sent, right or wrong. */
    asked: (request) => Boolean(request.get(TESTER_HEADER)),
    /** True when the right code was sent. */
    allows: (request) => active && crypto.timingSafeEqual(digest(request.get(TESTER_HEADER) || ''), wanted),
  }
}
