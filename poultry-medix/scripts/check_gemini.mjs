// Asks every Gemini key in .env one tiny question per model and says what works. It never prints a key.
// Cost: a few tokens per model. Usage: npm run check:gemini
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { createGeminiSender, geminiAccounts } from '../server/geminiAccounts.js'

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env'), quiet: true })
const accounts = geminiAccounts({ vertexKey: process.env.VERTEX_API_KEY, studioKey: process.env.GEMINI_API_KEY, first: process.env.AI_FIRST_KEY })
if (!accounts.length) console.log('No key found. Put VERTEX_API_KEY or GEMINI_API_KEY in poultry-medix/.env')
const names = { vertex: 'VERTEX_API_KEY', studio: 'GEMINI_API_KEY' }
for (const account of accounts) {
  for (const model of ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']) {
    const send = createGeminiSender({ accounts: [account], log: () => {} })
    const started = Date.now()
    const answer = await send(model, { contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }], generationConfig: { maxOutputTokens: 200 } }, { timeoutMs: 20_000 })
      .then(() => 'WORKS', (error) => `NO (${error.status || error.name}) ${String(error.message).slice(0, 140)}`)
    console.log(`${names[account.name].padEnd(15)} ${model.padEnd(22)} ${answer}  ${((Date.now() - started) / 1000).toFixed(1)}s`)
  }
}
