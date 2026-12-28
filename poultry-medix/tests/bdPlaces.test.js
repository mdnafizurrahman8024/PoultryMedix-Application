// City thanas next to the 495 upazilas; Android runs the same checks (test/bd_places_test.dart).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BD_64_DISTRICTS, bdPlaceLabel, getUpazilaOptions, matchBangladeshLocationFromGeocode, resolveUpazilaRecord, searchBdPlaces } from '../src/data/bangladeshLocations.js'
import { getStaticFacilities } from '../src/lib/vetFacilityFinder.js'
import { resolveAdminCentroid } from '../src/lib/geoLocation.js'
import { BANGLADESH_DISTRICT_COORDINATES } from '../src/lib/analyticsEngine.js'
import { buildUrgentUloAdvisoryText, resolveFarmUpazilaDistrict } from '../src/lib/clinicalEscalationHelper.js'

const all = BD_64_DISTRICTS.flatMap((d) => getUpazilaOptions(d.id))
const first = (query) => { const p = searchBdPlaces(query)[0]; return p ? `${p.upazila}|${p.district}` : '' }

test('64 districts, 495 upazilas and the 105 city thanas, with one name per district', () => {
  assert.deepEqual([BD_64_DISTRICTS.length, all.filter((u) => !u.metro).length, all.filter((u) => u.metro).length], [64, 495, 105])
  for (const d of BD_64_DISTRICTS) {
    const names = getUpazilaOptions(d.id).map((u) => u.nameEn)
    assert.equal(new Set(names).size, names.length, d.id)
  }
  assert.deepEqual(getUpazilaOptions('Dhaka').slice(0, 5).map((u) => u.nameEn), ['Dhamrai', 'Dohar', 'Keraniganj', 'Nawabganj', 'Savar'], 'upazilas come first')
})

test('city places are found in both languages and in other spellings', () => {
  for (const [query, expected] of [['Uttara', 'Uttara East|Dhaka'], ['উত্তরা পশ্চিম', 'Uttara West|Dhaka'], ['Dhanmondi', 'Dhanmondi|Dhaka'], ['ধানমন্ডি', 'Dhanmondi|Dhaka'], ['Mirpur dhaka', 'Mirpur|Dhaka'],
    ['Karnafuli', 'Karnaphuli|Chattogram'], ['কর্ণফুলী', 'Karnaphuli|Chattogram'], ['Tongi east', 'Tongi East|Gazipur'], ['boalia', 'Boalia|Rajshahi'], ['Savar', 'Savar|Dhaka']]) assert.equal(first(query), expected, query)
  assert.equal(bdPlaceLabel('Dhaka', 'Gulshan', 'bn'), 'গুলশান, ঢাকা')
})

test('a city thana has no point and no livestock office of its own', () => {
  assert.equal(resolveUpazilaRecord('Dhaka', 'Dhanmondi').lat, null)
  assert.equal(resolveAdminCentroid('Dhaka', 'Dhanmondi').level, 'district')
  assert.ok(!getStaticFacilities().some((f) => f.id.startsWith('ulo-metro')))
})

test('GPS names a city thana, but a road name is not a thana', () => {
  const at = (address, displayName) => matchBangladeshLocationFromGeocode({ address: { country_code: 'bd', ...address }, displayName, lat: 23.75, lon: 90.38 }).upazila
  assert.equal(at({ city: 'Dhaka', suburb: 'Dhanmondi' }, 'Road 5, Dhanmondi, Dhaka'), 'Dhanmondi')
  assert.equal(at({ city: 'Dhaka', suburb: 'Mirpur Model Thana' }, 'Mirpur, Dhaka'), 'Mirpur')
  assert.equal(at({ state_district: 'Dhaka District', town: 'Savar' }, 'Airport Road, Savar, Dhaka'), 'Savar')
  assert.notEqual(at({ state_district: 'Dhaka District' }, 'Airport Road, Dhaka'), 'Airport')
})

test('no guessed district: every district has a point, an unknown place is not named', () => {
  for (const d of BD_64_DISTRICTS) assert.ok(BANGLADESH_DISTRICT_COORDINATES[d.id].every(Number.isFinite), d.id)
  assert.equal(resolveFarmUpazilaDistrict({}), '')
  for (const language of ['en', 'bn']) assert.doesNotMatch(buildUrgentUloAdvisoryText('', language), /Rajshahi|রাজশাহী|undefined| {2}/)
  assert.match(buildUrgentUloAdvisoryText('Savar, Dhaka', 'en'), /in Savar, Dhaka immediately/)
})
