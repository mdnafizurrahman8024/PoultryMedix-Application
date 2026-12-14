// Home tool grid (UI/UX redesign): every card has EN and BN text, and each role's order only names
// known tools. Read from the source so the test needs no browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
const dashboard = read('../src/Dashboard.jsx')
const literal = (name) => {
  const m = dashboard.match(new RegExp(`const ${name} = (\\{[\\s\\S]*?\\n\\})`))
  assert.ok(m, `${name} found in Dashboard.jsx`)
  return Function(`return (${m[1]})`)()
}
const titles = literal('TOOL_TITLES')
const order = literal('HOME_TOOL_ORDER')

test('each role has a tool order made of known tools, without repeats', () => {
  assert.deepEqual(Object.keys(order).sort(), ['FARMER', 'INTERN_VET', 'REGISTERED_VET', 'VET_STUDENT'])
  for (const [role, ids] of Object.entries(order)) {
    assert.ok(ids.length >= 6, `${role} has a useful set of tools`)
    assert.equal(new Set(ids).size, ids.length, `${role} has no repeated tool`)
    for (const id of ids) assert.ok(titles[id], `${role}: ${id} is a known tool`)
  }
  assert.equal(order.FARMER[0], 'diagnosis', 'farmers see the disease check first')
  assert.equal(order.REGISTERED_VET[0], 'prescriptions', 'registered vets see prescriptions first')
  assert.ok(!order.FARMER.includes('prescriptions'), 'farmers do not get the Rx writing tool')
})

test('every tool card has an English and a Bangla title and one-line subtitle', () => {
  for (const lang of ['en', 'bn']) {
    const strings = JSON.parse(read(`../src/locales/${lang}/translation.json`))
    for (const key of Object.values(titles)) {
      for (const k of [key, `${key}Sub`]) {
        assert.equal(typeof strings[k], 'string', `${lang}: ${k}`)
        assert.ok(strings[k].length <= 30, `${lang}: ${k} stays short enough for one line ("${strings[k]}")`)
      }
    }
    for (const k of ['homeToolsTitle', 'homeToolsBack', 'homeWeatherDetails', 'dxSafetySummary']) assert.equal(typeof strings[k], 'string', `${lang}: ${k}`)
  }
})
