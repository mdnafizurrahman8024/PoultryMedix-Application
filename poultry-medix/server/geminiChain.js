/**
 * Runs one Gemini request over a list of models: the first model starts at once, the next one starts
 * when it fails or has not answered within hedgeMs, and the first readable answer wins. Gives up after totalMs. Keeps the
 * diagnosis usable when one model is overloaded.
 */
export function createModelChain({ generate, models, hedgeMs = 8_000, timeoutMs = 25_000, totalMs = 40_000 }) {
  const list = [...new Set(models.filter(Boolean))]
  return function run(parts, config = {}, parse = (raw) => raw) {
    return new Promise((resolve, reject) => {
      let started = 0
      let failed = 0
      let settled = false
      let timer = null
      const deadline = setTimeout(() => finish(reject, new Error('The AI models did not answer in time.')), totalMs)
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
          .then((raw) => finish(resolve, { value: parse(raw), model }))
          .catch((error) => {
            failed += 1
            if (failed === list.length) finish(reject, error)
            else if (failed === started) startNext()
          })
      }
      startNext()
    })
  }
}
