// Live location: the place where the user is now wins, but never replaces or loses the farm.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { currentCoordinates, farmWhenAway, judgePoint } from '../src/lib/liveLocation.js'

const magura = { latitude: 23.4873, longitude: 89.4199, location_source: 'map_pin', district: 'Magura' }
const jashore = { lat: 23.1664, lng: 89.2081 }

test('a rough or invalid point is ignored, a short walk is not a move', () => {
  assert.equal(judgePoint(null, { ...jashore, accuracy: 40 }), 'move')
  assert.equal(judgePoint(null, { ...jashore, accuracy: 90000 }), 'ignore') // PC that only knows the provider's city
  assert.equal(judgePoint(null, { lat: 'x', lng: 1 }), 'ignore')
  assert.equal(judgePoint(jashore, { lat: jashore.lat + 0.002, lng: jashore.lng }), 'same')
  assert.equal(judgePoint(jashore, { lat: jashore.lat + 0.05, lng: jashore.lng }), 'move')
})

test('live place when on, saved pin or district when off or unknown', () => {
  assert.deepEqual(currentCoordinates(magura, { on: true, point: jashore }), { ...jashore, source: 'live', precise: true })
  assert.equal(currentCoordinates(magura, { on: false, point: jashore }).source, 'map_pin')
  assert.equal(currentCoordinates(magura, { on: true, point: null }).source, 'map_pin')
  assert.equal(currentCoordinates({ district: 'Magura' }, { on: true, point: null }).source, 'admin_centroid')
  assert.equal(currentCoordinates(null, { on: true, point: null }), null)
})

test('far from the farm the farm keeps its own place; near it there is only one', () => {
  assert.equal(farmWhenAway(magura, { on: true, point: jashore }).lat, magura.latitude)
  assert.equal(farmWhenAway(magura, { on: true, point: { lat: 23.5, lng: 89.42 } }), null)
  assert.equal(farmWhenAway({ district: 'Magura' }, { on: true, point: jashore }), null)
  assert.equal(farmWhenAway(magura, { on: false, point: null }), null)
})

test('the live place is never saved, and only a rounded point is looked up by itself', () => {
  const source = readFileSync(new URL('../src/lib/liveLocation.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /supabase|updateAuthenticatedProfile/)
  assert.match(source, /reverseGeocode\(roundCoordinate\(point\.lat, 2\), roundCoordinate\(point\.lng, 2\)\)/)
  assert.equal((source.match(/setItem\(/g) || []).length, 1) // the switch only
})
