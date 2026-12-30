import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { getUpazilaOptions, BD_64_DISTRICTS } from '../src/data/bangladeshLocations.js'
import { UNIVERSITY_VET_TEACHING_HOSPITALS } from '../src/data/vetTeachingHospitals.js'
import { haversineKm, isWithinBangladesh } from '../src/lib/geoLocation.js'
import { buildDirectionsUrl, fetchPartnerVetClinics, getStaticFacilities, matchesFinderFilter, mergeFacilityLayers, rankFacilities } from '../src/lib/vetFacilityFinder.js'
import { clusterFacilities, fetchRoute, formatMinutes, formatRoad, parseRoute, stepKey } from '../src/lib/vetMap.js'

const points = JSON.parse(readFileSync(new URL('../src/data/vetMapPoints.json', import.meta.url), 'utf8'))
const towns = JSON.parse(readFileSync(new URL('../src/data/vetTownPoints.json', import.meta.url), 'utf8'))
const rows = getStaticFacilities()
const byId = new Map(rows.map((r) => [r.id, r]))

test('every upazila has its government hospital, all inside Bangladesh', () => {
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length)
  assert.ok(rows.every((r) => isWithinBangladesh(r.lat, r.lng)), 'a place lies outside the country')
  const upazilas = BD_64_DISTRICTS.flatMap((d) => getUpazilaOptions(d.id).filter((u) => !u.metro).map((u) => `${d.id}|${u.nameEn}`))
  const covered = new Set(rows.filter((r) => r.category === 'govt').map((r) => `${r.district}|${r.upazila}`))
  assert.deepEqual(upazilas.filter((u) => !covered.has(u)), [])
})

test('the mapped offices stand at their real place, near their own upazila', () => {
  assert.equal(points.length, 155)
  assert.equal(new Set(points.map((p) => p.target || p.id)).size, points.length)
  for (const p of points) {
    const row = byId.get(p.target || p.id)
    assert.ok(row, `${p.target || p.id} is not in the list`)
    assert.equal(row.approx, false)
    assert.deepEqual([row.lat, row.lng], [p.lat, p.lng])
    const upazila = row.upazila && getUpazilaOptions(row.district).find((u) => u.nameEn === row.upazila)
    if (upazila) assert.ok(haversineKm(p.lat, p.lng, upazila.lat, upazila.lon) < 20, `${row.nameEn} is far from its upazila`)
  }
})

test('an office with no known place stands in the upazila town and says so', () => {
  for (const [id, [lat, lng]] of Object.entries(towns)) {
    const row = byId.get(id)
    assert.ok(row, id)
    assert.deepEqual([row.lat, row.lng, row.approx, row.nearTown], [lat, lng, true, true])
    assert.ok(!points.some((p) => p.target === id), `${id} has a real place too`)
    const upazila = row.upazila && getUpazilaOptions(row.district).find((u) => u.nameEn === row.upazila)
    // Sharankhola is mostly forest: its town lies 28 km from the middle
    if (upazila) assert.ok(haversineKm(lat, lng, upazila.lat, upazila.lon) < 30, `${row.nameEn}: ${haversineKm(lat, lng, upazila.lat, upazila.lon)} km`)
  }
  const centre = rows.filter((r) => r.category === 'govt' && r.approx && !r.nearTown)
  assert.ok(centre.length <= 12, `${centre.length} offices still in the middle of the upazila`)
  // Two neighbours that OpenStreetMap had under one name
  assert.ok(haversineKm(byId.get('ulo-285').lat, byId.get('ulo-285').lng, byId.get('ulo-291').lat, byId.get('ulo-291').lng) > 5)
})

test('the Bangla word for a vet is প্রাণিচিকিৎসক everywhere', () => {
  const old = ['পশু', 'চিকিৎস'].join('')
  const dir = new URL('../src/', import.meta.url)
  const files = readdirSync(dir, { recursive: true }).filter((f) => /\.(jsx?|json|css)$/.test(f))
  assert.ok(files.length > 100)
  assert.deepEqual(files.filter((f) => readFileSync(new URL(f.replaceAll('\\', '/'), dir), 'utf8').includes(old)), [])
})

test('university hospitals: the known ones, PSTU in Barishal and JUST in Jhenaidah', () => {
  const vth = Object.fromEntries(UNIVERSITY_VET_TEACHING_HOSPITALS.map((h) => [h.id, h]))
  for (const id of ['vth-bau', 'vth-cvasu', 'vth-ru', 'vth-sau', 'vth-hstu', 'vth-gau', 'vth-sylau', 'vth-kau']) assert.ok(vth[id], id)
  assert.equal(vth['vth-pstu'].district, 'Barishal')
  assert.equal(vth['vth-just'].district, 'Jhenaidah')
  assert.match(buildDirectionsUrl(byId.get('vth-bau')), /24\.725745,90\.433954$/)
  assert.match(buildDirectionsUrl(byId.get('vth-pstu')), /Patuakhali/, 'an approximate place is searched by name')
})

test('low zoom groups the offices, never a university, a partner or the chosen one', () => {
  const partner = { id: 'partner-1', category: 'partner', lat: 23.17, lng: 89.21 }
  const all = [...rows, partner]
  const far = clusterFacilities(all, 7, 'ulo-333')
  assert.equal(far.singles.length + far.clusters.reduce((n, c) => n + c.count, 0), all.length)
  assert.ok(far.clusters.length > 10 && far.clusters.length < 140, `${far.clusters.length} groups`)
  const ids = new Set(far.singles.map((f) => f.id))
  assert.ok(ids.has('partner-1') && ids.has('ulo-333'))
  assert.equal(far.singles.filter((f) => f.category === 'vth').length, UNIVERSITY_VET_TEACHING_HOSPITALS.length)
  assert.equal(clusterFacilities(all, 10).clusters.length, 0)
})

test('a partner clinic with a pin shows at the pin, without one at its upazila', async () => {
  const base = { full_name: 'Test Vet', clinic_details: 'Test Clinic', district: 'Jashore', upazila: 'Jashore Sadar', phone: '' }
  const client = { rpc: async (name) => ({ data: name === 'list_partner_vet_clinics' ? [{ ...base, id: 'a', latitude: 23.18, longitude: 89.2, location_source: 'map_pin' }, { ...base, id: 'b' }] : [], error: null }) }
  const partners = await fetchPartnerVetClinics(client)
  const merged = rankFacilities(mergeFacilityLayers({ staticRows: rows, partners }), { lat: 23.17, lng: 89.21 }, { radiusKm: 0 })
  const shown = merged.filter((f) => matchesFinderFilter(f, 'partner'))
  assert.deepEqual(shown.map((f) => [f.partnerVetId, f.approx]).sort(), [['a', false], ['b', true]])
  assert.deepEqual([shown.find((f) => f.partnerVetId === 'a').lat, shown.find((f) => f.partnerVetId === 'a').lng], [23.18, 89.2])
})

test('a live OpenStreetMap answer never doubles an office that is already placed', () => {
  const p = points.find((x) => x.target === 'ulo-333')
  const osm = (id, lat, lng) => ({ id, category: 'osm', govtLike: true, nameEn: 'Basail Veterinary Hospital', nameBn: '', lat, lng, approx: false })
  const merged = mergeFacilityLayers({ staticRows: rows, osm: [osm(`osm-${p.osm.replace('/', '-')}`, p.lat, p.lng), osm('osm-way-1', p.lat + 0.001, p.lng)] })
  assert.equal(merged.length, rows.length)
})

test('the road answer: distance, time and joined turns', async () => {
  const step = (type, modifier, name, distance) => ({ maneuver: { type, modifier }, name, ref: '', distance })
  const json = { code: 'Ok', routes: [{ distance: 53714, duration: 2401, geometry: { coordinates: [[89.21, 23.17], [89.1, 23.5]] }, legs: [{ steps: [step('depart', '', 'A', 200), step('new name', 'right', 'B', 100), step('turn', 'right', 'N707', 2500), step('fork', 'slight left', '', 900), step('roundabout', 'left', '', 50), step('arrive', '', '', 0)] }] }] }
  const r = parseRoute(json)
  assert.deepEqual(r.points[0], [23.17, 89.21])
  assert.equal(r.minutes, 40)
  assert.deepEqual(r.steps.map((s) => [s.key, s.meters]), [['vmStepStart', 300], ['vmStepRight', 2500], ['vmStepSlightLeft', 900], ['vmStepRound', 50], ['vmStepArrive', 0]])
  assert.equal(parseRoute({ code: 'NoRoute' }), null)
  assert.equal(stepKey('turn', 'uturn'), 'vmStepUturn')

  const original = globalThis.fetch
  let url = ''
  globalThis.fetch = async (u) => { url = u; return { ok: true, json: async () => json } }
  try {
    assert.ok(await fetchRoute({ lat: 23.1712345, lng: 89.21 }, { lat: 23.5, lng: 89.1 }))
    assert.match(url, /89\.21000,23\.17123;89\.10000,23\.50000\?/)
    const asked = []
    globalThis.fetch = async (u) => { asked.push(new URL(u).host); if (asked.length === 1) throw new Error('no answer'); return { ok: true, json: async () => json } }
    assert.ok(await fetchRoute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }), 'the second server answers')
    assert.equal(new Set(asked).size, 2)
    globalThis.fetch = async () => { throw new Error('offline') }
    assert.equal(await fetchRoute({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }), null)
  } finally { globalThis.fetch = original }
})

test('distance and time in both languages', () => {
  assert.equal(formatRoad(0.42, 'en'), '420 m')
  assert.equal(formatRoad(53.7, 'bn'), '৫৪ কিমি')
  assert.equal(formatMinutes(125, 'bn'), '২ ঘণ্টা ৫ মিনিট')
  assert.equal(formatMinutes(60, 'en'), '1 h')
})

test('every map text exists in both languages', () => {
  const src = ['src/veterinary/VetFacilityMap.jsx', 'src/veterinary/VetHospitalFinder.jsx', 'src/lib/vetMap.js'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n')
  const keys = new Set([...src.matchAll(/'(vm[A-Z][A-Za-z]+)'/g)].map((m) => m[1]).concat(['all', 'govt', 'vth', 'partner', 'community'].map((k) => `vmType_${k}`)))
  for (const l of ['en', 'bn']) {
    const words = JSON.parse(readFileSync(new URL(`../src/locales/${l}/translation.json`, import.meta.url), 'utf8'))
    for (const k of keys) assert.ok(words[k], `${l} ${k}`)
    for (const r of ['title', 'farmer', 'student', 'intern', 'vet']) assert.ok(words[`rm_vetmap_${r}`])
  }
})
