import test from 'node:test'
import assert from 'node:assert/strict'
import { clampView, cropRect, fitView, zoomView } from '../src/lib/avatarCrop.js'

const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 100) / 100]))

// The same numbers are in the phone's test/avatar_test.dart.
test('an upright photo starts near the top and is never stretched', () => {
  const v = fitView(600, 1000, 300)
  assert.deepEqual(round(v), { zoom: 1, x: 0, y: 60 })
  assert.deepEqual(round(cropRect(v, 600, 1000, 300)), { x: 0, y: 80, size: 600 })
  assert.deepEqual(round(cropRect(fitView(1000, 600, 300), 1000, 600, 300)), { x: 200, y: 0, size: 600 })
})

test('moving and zooming never leave an empty edge', () => {
  assert.deepEqual(round(clampView({ zoom: 9, x: 9999, y: -9999 }, 600, 1000, 300)), { zoom: 4, x: 450, y: -850 })
  const z = zoomView({ zoom: 2, x: 100, y: 50 }, 1, 600, 1000, 300)
  assert.deepEqual(round(z), { zoom: 1, x: 0, y: 25 })
  for (const view of [{ zoom: 1, x: -500, y: 500 }, { zoom: 2.5, x: 80, y: -4000 }, { zoom: 4, x: 4000, y: 0 }]) {
    const r = cropRect(clampView(view, 640, 480, 264), 640, 480, 264)
    assert.ok(r.x >= -0.001 && r.y >= -0.001 && r.x + r.size <= 640.001 && r.y + r.size <= 480.001, JSON.stringify(r))
  }
})
