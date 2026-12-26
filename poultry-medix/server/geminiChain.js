/**
 * Runs one Gemini request over a list of models: the first model starts at once, the next one starts
 * when it fails or has not answered within hedgeMs, and the first readable answer wins. Gives up after totalMs. Keeps the
 * diagnosis usable when one model is overloaded.
 *
 * A model that failed or was overtaken goes to the end of the line for slowForMs, so the next request
 * does not wait for it again. Chains that share one `slow` map learn from each other.
 */
export function createModelChain({ generate, models, hedgeMs = 8_000, timeoutMs = 25_000, totalMs = 40_000, slow = new Map(), slowForMs = 300_000, now = Date.now }) {
  const all = [...new Set(models.filter(Boolean))]
  const isSlow = (model) => (slow.get(model) || 0) > now()
  return function run(parts, config = {}, parse = (raw) => raw) {
    const list = [...all.filter((model) => !isSlow(model)), ...all.filter(isSlow)]
    return new Promise((resolve, reject) => {
      let started = 0
      let failed = 0
      let settled = false
      let timer = null
      const deadline = setTimeout(() => finish(reject, Object.assign(new Error('The AI models did not answer in time.'), { status: 504 })), totalMs)
      const finish = (action, value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        clearTimeout(deadline)
        action(value)
      }
      const startNext = () => {
        if (settled || started >= list.length) return
        const model = list[started]
        started += 1
        clearTimeout(timer)
        if (started < list.length) timer = setTimeout(startNext, hedgeMs)
        Promise.resolve()
          .then(() => generate(parts, config, { timeoutMs, model }))
          .then((raw) => {
            const value = parse(raw)
            if (settled) return
            // Everything started before the winner had its chance and did not answer.
            list.slice(0, list.indexOf(model)).forEach((late) => slow.set(late, now() + slowForMs))
            slow.delete(model)
            finish(resolve, { value, model })
          })
          .catch((error) => {
            failed += 1
            if (!settled) slow.set(model, now() + slowForMs)
            if (failed === list.length) finish(reject, error)
            else if (failed === started) startNext()
          })
      }
      startNext()
    })
  }
}
