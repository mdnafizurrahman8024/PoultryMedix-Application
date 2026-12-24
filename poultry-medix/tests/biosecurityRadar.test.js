import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  blurPoint,
  classifyDistance,
  formatMeters,
  haversineMeters,
  mapRingRadii,
  metersToMiles,
  normalizeStandard,
  rankNeighbors,
  ringValueLabel,
  separationRule,
  standardRings,
} from '../src/lib/biosecurityRadar.js'
import { MILE_IN_METERS, SEPARATION_STANDARDS, WOAH_SITE_PRINCIPLE } from '../src/lib/provisionalLectureStandards.js'

test('haversine: 1° of latitude ≈ 111.19 km, zero for the same point, null for bad input', () => {
  const d = haversineMeters({ lat: 23, lng: 90 }, { lat: 24, lng: 90 })
  assert.ok(Math.abs(d - 111195) < 50, `got ${d}`)
  assert.equal(haversineMeters({ lat: 23.8, lng: 90.4 }, { lat: 23.8, lng: 90.4 }), 0)
  assert.equal(haversineMeters({ lat: NaN, lng: 90 }, { lat: 23, lng: 90 }), null)
  assert.equal(haversineMeters({ lat: 95, lng: 90 }, { lat: 23, lng: 90 }), null)
  assert.equal(haversineMeters(null, { lat: 23, lng: 90 }), null)
})

test('km ↔ mile and distance formatting', () => {
  assert.equal(MILE_IN_METERS, 1609.344)
  assert.ok(Math.abs(metersToMiles(1609.344) - 1) < 1e-12)
  assert.equal(metersToMiles(NaN), null)
  assert.equal(formatMeters(850.4), '850 m')
  assert.equal(formatMeters(1234), '1.23 km')
  assert.equal(formatMeters(48280), '48.3 km')
  assert.equal(formatMeters(-1), '')
})

test('every standard ring has a status, source and non-negative metres', () => {
  for (const [id, std] of Object.entries(SEPARATION_STANDARDS)) {
    assert.equal(std.id, id)
    for (const r of std.rings) {
      assert.ok(['verified', 'provisional', 'needs_vet_review'].includes(r.status), `${id}.${r.id}`)
      assert.ok(r.source_label && r.note)
      if (r.meters) {
        assert.ok(Number.isFinite(r.meters.min) && r.meters.min > 0)
        if (r.meters.max != null) assert.ok(r.meters.max > r.meters.min)
      }
    }
  }
  // No km figure is attributed to FAO / WOAH: only the no-distance principle is verified.
  assert.equal(WOAH_SITE_PRINCIPLE.status, 'verified')
  assert.equal(WOAH_SITE_PRINCIPLE.value, null)
  for (const std of Object.values(SEPARATION_STANDARDS)) {
    for (const r of std.rings) assert.notEqual(r.status, 'verified')
  }
})

test('BD lecture thresholds: 0.5–1 mile commercial, 5 mi PS, 30 mi GPS (provisional)', () => {
  const rings = standardRings('lecture')
  const commercial = rings.find((r) => r.id === 'commercial')
  assert.ok(Math.abs(commercial.meters.min - 804.672) < 1e-6)
  assert.ok(Math.abs(commercial.meters.max - 1609.344) < 1e-6)
  assert.ok(Math.abs(rings.find((r) => r.id === 'ps').meters.min - 8046.72) < 1e-6)
  assert.ok(Math.abs(rings.find((r) => r.id === 'gps').meters.min - 48280.32) < 1e-6)
  assert.ok(rings.every((r) => r.status === 'provisional'))
  assert.equal(ringValueLabel(commercial, 'lecture'), '≥ 0.5–1 mile (≈0.8–1.6 km)')
  assert.equal(ringValueLabel(rings.find((r) => r.id === 'gps'), 'lecture'), '≥ 30 mile (≈48 km)')
})

test('separation rule per neighbour type and standard', () => {
  assert.equal(separationRule('guide', 'broiler', 'broiler').meters.min, 500)
  assert.equal(separationRule('guide', 'broiler', 'layer').meters.min, 1000) // broiler ↔ layer
  assert.equal(separationRule('guide', 'layer', 'broiler').meters.min, 1000)
  assert.equal(separationRule('guide', 'layer', 'layer').meters.min, 500)
  assert.equal(separationRule('guide', 'broiler', 'hatchery').meters.max, 3000)
  assert.equal(separationRule('policy', 'broiler', 'layer').meters.min, 200)
  assert.equal(separationRule('policy', 'broiler', 'hatchery'), null) // no figure
  assert.equal(separationRule('lecture', 'broiler', 'hatchery'), null)
  assert.ok(Math.abs(separationRule('lecture', 'broiler', 'breeder').meters.min - 8046.72) < 1e-6)
  assert.equal(separationRule('lecture', 'broiler', 'unknown-type').id, 'commercial') // falls back to mixed
  assert.equal(normalizeStandard('fao'), 'guide')
})

test('classification boundaries: risk < min ≤ caution < max ≤ safe; unknown without a figure', () => {
  const range = { meters: { min: 2000, max: 3000 } }
  assert.equal(classifyDistance(1999.9, range), 'risk')
  assert.equal(classifyDistance(2000, range), 'caution')
  assert.equal(classifyDistance(2999.9, range), 'caution')
  assert.equal(classifyDistance(3000, range), 'safe')
  assert.equal(classifyDistance(499, { meters: { min: 500 } }), 'risk')
  assert.equal(classifyDistance(500, { meters: { min: 500 } }), 'safe')
  assert.equal(classifyDistance(100, null), 'unknown')
  assert.equal(classifyDistance(NaN, range), 'unknown')
  assert.equal(classifyDistance(-5, range), 'unknown')
})

test('blur grid moves a point < ~110 m and snaps neighbours to the same cell', () => {
  const p = { lat: 23.81234, lng: 90.41234 }
  const b = blurPoint(p.lat, p.lng)
  assert.ok(haversineMeters(p, b) < 110)
  const b2 = blurPoint(p.lat + 0.00001, p.lng + 0.00001)
  assert.deepEqual(b, b2)
  assert.equal(blurPoint(NaN, 90), null)
})

test('rankNeighbors sorts nearest first and judges registered farms by the farm ring', () => {
  const c = { lat: 23.8, lng: 90.4 }
  const out = rankNeighbors(c, [
    { id: 'far', lat: 23.83, lng: 90.4, type: 'broiler', source: 'pin' },
    { id: 'near', lat: 23.802, lng: 90.4, type: null, source: 'registered' },
    { id: 'bad', lat: NaN, lng: 90.4, type: 'layer', source: 'pin' },
  ], { standard: 'guide', ownType: 'broiler' })
  assert.deepEqual(out.map((n) => n.id), ['near', 'far'])
  assert.equal(out[0].status, 'risk') // ~222 m < 500 m
  assert.equal(out[1].status, 'safe') // ~3.3 km
})

test('map ring radii: min and dashed max, none for distance-less rings', () => {
  const guide = mapRingRadii('guide')
  assert.deepEqual(guide.map((r) => r.meters), [100, 200, 500, 1000, 2000, 3000])
  assert.equal(guide.filter((r) => r.dashed).length, 2)
  assert.equal(mapRingRadii('lecture').length, 4) // gate has no distance
  assert.ok(mapRingRadii('policy').every((r) => r.meters > 0 && Number.isFinite(r.meters)))
})

import { readFileSync } from 'node:fs'
import { registeredFromLegacyRows, registeredFromNeighborRows } from '../src/lib/biosecurityRadar.js'

test('get_neighbor_farm_points rows: type category, count, bad rows dropped', () => {
  const out = registeredFromNeighborRows([
    { latitude: 23.8013, longitude: 90.4011, farm_type: 'layer', farm_count: 2 },
    { latitude: '23.81', longitude: '90.41', farm_type: 'Sonali', farm_count: 1 }, // not a category → null
    { latitude: 23.82, longitude: 90.42, farm_type: 'duck', farm_count: 0 },
    { latitude: null, longitude: 90.4, farm_type: 'broiler', farm_count: 1 },
    { latitude: 123, longitude: 90.4, farm_type: 'broiler', farm_count: 1 },
  ])
  assert.equal(out.length, 3)
  assert.deepEqual(out.map((p) => [p.type, p.count]), [['layer', 2], [null, 1], ['duck', 1]])
  assert.ok(out.every((p) => p.source === 'registered'))
  assert.deepEqual(registeredFromNeighborRows(null), [])
  // sonali / duck neighbours are judged by the general farm-to-farm ring
  assert.equal(separationRule('guide', 'broiler', 'duck').id, 'commercial')
})

test('legacy rows: precise blurred + own farm skipped, area cells only counted', () => {
  const center = { lat: 23.8, lng: 90.4 }
  const { points, areaFarms } = registeredFromLegacyRows([
    { latitude: 23.8, longitude: 90.4, farm_count: 1, is_precise: true }, // own farm
    { latitude: 23.8031, longitude: 90.4022, farm_count: 1, is_precise: true },
    { latitude: 23.8, longitude: 90.4, farm_count: 4, is_precise: false },
    { latitude: 24.5, longitude: 90.4, farm_count: 9, is_precise: false }, // > 10 km
  ], center, { lat: 23.8, lng: 90.4 }, 10)
  assert.equal(points.length, 1)
  assert.equal(points[0].type, null)
  assert.ok(haversineMeters({ lat: 23.8031, lng: 90.4022 }, points[0]) < 110)
  assert.equal(areaFarms, 4)
})

test('neighbour migration: server-side blur, consent, signed-in only, no identifiers', () => {
  const sql = readFileSync(new URL('../supabase/migrations/202612270001_neighbor_farm_points.sql', import.meta.url), 'utf8')
  const body = sql.replace(/--[^\n]*/g, '')
  assert.match(body, /security definer/)
  assert.match(body, /set search_path = public, pg_temp/)
  assert.match(body, /p\.precise_location_consent/)
  assert.match(body, /auth\.uid\(\) is not null/)
  assert.match(body, /p\.id <> auth\.uid\(\)/)
  assert.match(body, /150\.0 \/ 111320\.0/)
  assert.match(body, /least\(60\.0, greatest\(1\.0/)
  assert.match(body, /revoke all on function public\.get_neighbor_farm_points\([^)]*\) from anon/)
  assert.match(body, /grant execute on function public\.get_neighbor_farm_points\([^)]*\) to authenticated/)
  const returns = body.slice(body.indexOf('returns table'), body.indexOf('language sql'))
  for (const leak of ['id', 'full_name', 'phone', 'email', 'farm_name']) {
    assert.doesNotMatch(returns, new RegExp(`\\b${leak}\\b`))
  }
  assert.doesNotMatch(body, /alter table|drop |create policy/i)
})

test('farm density migration: ~5 km cells only, never an exact pin', () => {
  const sql = readFileSync(new URL('../supabase/migrations/202612280001_farm_points_area_only.sql', import.meta.url), 'utf8')
  const body = sql.replace(/--[^\n]*/g, '')
  assert.match(body, /round\(\(p\.latitude \/ 0\.05\)::numeric\) \* 0\.05/)
  assert.match(body, /false as is_precise/)
  assert.doesNotMatch(body, /then p\.latitude|precise_location_consent/)
  assert.match(body, /revoke all on function public\.get_public_farm_location_points\(\) from public, anon/)
})
