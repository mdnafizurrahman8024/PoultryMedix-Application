import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { closerSquares, withCloserLook } from '../src/lib/closerLook.js'
import { createVisionEngine } from '../src/lib/visionEngine.js'

const look = (pox, other = 1 - pox) => [{ disease: 'Fowlpox', confidence: pox }, { disease: 'Other or unclear problem', confidence: other }]

test('closer squares stay inside the photo and reach its corners', () => {
  const squares = closerSquares(614, 373)
  assert.deepEqual(squares, [[0, 0, 231], [383, 0, 231], [191, 71, 231], [0, 142, 231], [383, 142, 231]])
})

test('a closer look counts only when it reaches 60% for fowlpox', () => {
  const sure = look(0.91)
  assert.equal(withCloserLook(look(0.3), 600, 400, ([x, y]) => (x === 0 && y === 0 ? sure : look(0.1))), sure)
  const first = look(0.3)
  assert.equal(withCloserLook(first, 600, 400, () => look(0.59)), first)
})

test('no closer look when fowlpox has no room or the first look is already sure', () => {
  const never = () => assert.fail('must not look again')
  for (const first of [look(0.14), look(0.85), look(0.16, 0.84)]) assert.equal(withCloserLook(first, 600, 400, never), first)
})

test('the closer look reads the answers of the real photo model', () => {
  const folder = new URL('../public/models/vision/', import.meta.url)
  const spec = JSON.parse(fs.readFileSync(new URL('ops.json', folder)))
  const bytes = fs.readFileSync(new URL('ops-weights.bin', folder))
  const answer = createVisionEngine(spec, new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)))
    .predict(new Uint8ClampedArray(224 * 224 * 4).fill(120))
  const as = (pox) => answer.map((item) => ({ ...item, confidence: item.disease === 'Fowlpox' ? pox : (1 - pox) / (answer.length - 1) }))
  const sure = as(0.9)
  assert.equal(withCloserLook(as(0.3), 600, 400, () => sure), sure)
})
