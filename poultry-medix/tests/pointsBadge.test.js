import { test } from 'node:test'
import assert from 'node:assert/strict'

import { formatPointsCompact } from '../src/lib/pointsStore.js'

test('header points badge numbers stay short on every screen size', () => {
  assert.equal(formatPointsCompact(0), '0')
  assert.equal(formatPointsCompact(999), '999')
  assert.equal(formatPointsCompact(1000), '1k')
  assert.equal(formatPointsCompact(1250), '1.3k')
  assert.equal(formatPointsCompact(48210), '48k')
  assert.equal(formatPointsCompact(-5), '0')
  assert.equal(formatPointsCompact('x'), '0')
})
