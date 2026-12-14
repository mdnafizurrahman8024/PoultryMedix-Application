/**
 * TEMPORARY LOCAL-TEST BYPASS client (see docs/LOCAL_TEST_BYPASS.md). Calls the gateway's
 * /api/local-test/* routes as a local Dev Guest. Only reachable while isLocalTestBypassActive().
 */
import { isLocalTestBypassActive } from './devAccess.js'
import { toAiAccessRole } from './aiServiceAdapter.js'

export async function postLocalTest(path, body = {}, appRole = 'FARMER') {
  // import.meta.env.DEV is the literal false in production builds, so everything below is stripped there.
  if (!import.meta.env.DEV || !isLocalTestBypassActive()) throw new Error('Sign in to use this feature.')
  const response = await fetch(`/api/local-test/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-pm-dev-guest': '1' },
    body: JSON.stringify({ ...body, appRole, userRole: toAiAccessRole(appRole) }),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(result.error || 'The request could not be completed.')
    if (result.fieldErrors) error.fieldErrors = result.fieldErrors
    throw error
  }
  return result
}
