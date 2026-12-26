// The AI model chain: a slow or failing model is overtaken, then asked last for a while.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createModelChain } from '../server/geminiChain.js'

const wait = (ms, value) => new Promise((resolve) => setTimeout(resolve, ms, value))

test('a slow first model is overtaken and is asked last until its time is over', async () => {
  let time = 0
  let asked = []
  const speed = { main: 200, fast: 5 }
  const run = createModelChain({ generate: (_parts, _config, { model }) => { asked.push(model); return wait(speed[model], model) }, models: ['main', 'fast'], hedgeMs: 30, slowForMs: 1000, now: () => time })
  assert.equal((await run([])).model, 'fast')
  assert.deepEqual(asked, ['main', 'fast'])
  asked = []
  assert.equal((await run([])).model, 'fast')
  assert.deepEqual(asked, ['fast'], 'no second wait for the slow model')
  time = 2000
  speed.main = 5
  asked = []
  assert.equal((await run([])).model, 'main', 'the better model leads again')
})

test('a failing model is skipped at once; two chains share what they learn', async () => {
  const slow = new Map()
  const asked = []
  const generate = async (_parts, _config, { model }) => { asked.push(model); if (model === 'main') throw new Error('busy'); return model }
  const options = { generate, models: ['main', 'fast'], slow }
  assert.equal((await createModelChain(options)([])).model, 'fast')
  assert.equal((await createModelChain(options)([])).model, 'fast')
  assert.deepEqual(asked, ['main', 'fast', 'fast'])
})

test('when every model fails or is late, the caller gets the error', async () => {
  await assert.rejects(createModelChain({ generate: async () => { throw new Error('busy') }, models: ['a', 'b'] })([]), /busy/)
  await assert.rejects(createModelChain({ generate: () => wait(100), models: ['a', 'b'], hedgeMs: 5, totalMs: 20 })([]), (error) => error.status === 504)
})
