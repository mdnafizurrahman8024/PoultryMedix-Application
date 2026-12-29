/**
 * Keeps a small server alive when many people send photos at the same moment: a photo waits in memory
 * until the AI has answered, so only a limited amount is taken in at once. Everybody else is told at
 * once that the service is busy (code ai_busy, which both apps already explain) instead of the whole
 * server running out of memory for all.
 */
export const BIG_REQUEST_BYTES = 256 * 1024

export function createLoadGuard({ maxBytes = 70 * 1024 * 1024, maxRequests = 20 } = {}) {
  let bytes = 0
  let requests = 0
  const guard = (request, response, next) => {
    const said = Number(request.get('content-length'))
    const size = Number.isFinite(said) && said >= 0 ? said : 22 * 1024 * 1024 // no length given: the most it can be
    if (request.method === 'GET' || size <= BIG_REQUEST_BYTES) return next()
    if (requests >= maxRequests || bytes + size > maxBytes) {
      response.setHeader('retry-after', '15')
      return response.status(503).json({ error: 'The AI service is busy. Please try again shortly.', code: 'ai_busy' })
    }
    bytes += size
    requests += 1
    let open = true
    response.once('close', () => {
      if (!open) return
      open = false
      bytes -= size
      requests -= 1
    })
    return next()
  }
  guard.now = () => ({ bytes, requests })
  return guard
}
