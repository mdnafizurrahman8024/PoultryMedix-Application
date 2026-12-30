/**
 * Sends one generateContent request through the first Gemini account that can answer.
 *
 * Two kinds of key exist and neither works at the other's address:
 *   vertex : Google Cloud (Agent Platform / Vertex AI) key, `VERTEX_API_KEY`
 *   studio : Google AI Studio key, `GEMINI_API_KEY`
 *
 * With both set, vertex goes first. When its budget is used up, the key has expired or it does not have the
 * model, the same request goes to the next account at once, and the refused one rests for a while.
 * Both keys stay on the server and travel in the x-goog-api-key header, never in a URL.
 */
export class GeminiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

const ADDRESS = {
  vertex: (model) => `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent`,
  studio: (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
}

export function geminiAccounts({ vertexKey, studioKey }) {
  return [
    { name: 'vertex', key: String(vertexKey || '').trim() },
    { name: 'studio', key: String(studioKey || '').trim() },
  ].filter((account) => account.key)
}

export function createGeminiSender({ accounts, fetchImpl = fetch, restMs = 300_000, now = Date.now, log = console.warn }) {
  const resting = new Map()
  const rests = (id) => (resting.get(id) || 0) > now()

  return async function send(model, body, { timeoutMs = 90_000 } = {}) {
    if (!accounts.length) throw new GeminiError('No Gemini key is set.', 503)
    const modelId = (account) => `${account.name}/${model}`
    const ready = accounts.filter((account) => !rests(account.name) && !rests(modelId(account)))
    // If every account rests, ask them all again rather than refuse the user.
    const list = ready.length ? ready : accounts
    const deadline = now() + timeoutMs
    let lastError
    for (const account of list) {
      let response
      try {
        response = await fetchImpl(ADDRESS[account.name](model), {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': account.key },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(Math.max(1, deadline - now())),
        })
      } catch (error) {
        // Unreachable or too slow: rest it, and use the time that is left on the next account.
        resting.set(modelId(account), now() + restMs)
        lastError = error
        if (now() >= deadline) throw error
        continue
      }
      const result = await response.json().catch(() => ({}))
      if (response.ok) return { result, account: account.name }

      const { status } = response
      const message = result?.error?.message || `Gemini request failed (${status}).`
      lastError = new GeminiError(message, status)
      const keyRefused = status === 401 || status === 403 || (status === 400 && /api key/i.test(message))
      if (keyRefused) resting.set(account.name, now() + restMs)
      else if (status === 404 || status === 429) resting.set(modelId(account), now() + restMs)
      else if (status < 500) throw lastError // the request itself is wrong; another key gives the same answer
      if (list.length > 1) log(`[ai-gateway] Gemini account "${account.name}" did not answer for ${model} (${status}).`)
    }
    throw lastError
  }
}
