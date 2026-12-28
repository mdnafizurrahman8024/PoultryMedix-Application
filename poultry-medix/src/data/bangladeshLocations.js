/**
 * City thanas of the eight metropolitan police areas (metro_thanas.json) follow the upazilas of their
 * district: the 495 upazilas do not cover the big cities. They have no centroid of their own, so a
 * place there is shown at its district.
 * Official Bangladesh 64-District -> 495-Upazila/Thana -> 4,567 Real Union/Pourashava Hierarchy
 * Powered by local bundled bangladesh-geocode JSON data (EN & BN) + OSM Nominatim reverse-geocode matcher
 * & Official 16 Bangladeshi Veterinary Universities / Colleges
 */

import rawDivisions from './bd-geocode/divisions.json' with { type: 'json' }
import rawDistricts from './bd-geocode/districts.json' with { type: 'json' }
import rawUpazilas from './bd-geocode/upazilas.json' with { type: 'json' }
import rawMetroThanas from './bd-geocode/metro_thanas.json' with { type: 'json' }
import rawUnions from './bd-geocode/unions.json' with { type: 'json' }

export const BD_VET_UNIVERSITIES = [
  'Chattogram Veterinary and Animal Sciences University (CVASU)',
  'Bangladesh Agricultural University (BAU)',
  'Sher-e-Bangla Agricultural University (SAU)',
  'Gazipur Agricultural University (GAU)',
  'Sylhet Agricultural University (SAU)',
  'Patuakhali Science and Technology University (PSTU)',
  'Khulna Agricultural University (KAU)',
  'Habiganj Agricultural University (HAU)',
  'Kurigram Agricultural University (KuriAU)',
  'University of Rajshahi (RU)',
  'Hajee Mohammad Danesh Science and Technology University (HSTU)',
  'Jashore University of Science and Technology (JUST)',
  'Gopalganj Science and Technology University (GSTU)',
  'Bogura Science and Technology University (BSTU)',
  'Sirajganj Government Veterinary College',
  'Gono Bishwabidyalay',
]

const DISTRICT_SPELLING_ALIASES = {
  comilla: 'Cumilla',
  cumilla: 'Cumilla',
  chittagong: 'Chattogram',
  chattogram: 'Chattogram',
  bogra: 'Bogura',
  bogura: 'Bogura',
  jessore: 'Jashore',
  jashore: 'Jashore',
  barisal: 'Barishal',
  barishal: 'Barishal',
  khagrachhari: 'Khagrachari',
  khagrachari: 'Khagrachari',
  chapainababganj: 'Chapainawabganj',
  chapainawabganj: 'Chapainawabganj',
  'chapai nawabganj': 'Chapainawabganj',
  netrakona: 'Netrokona',
  netrokona: 'Netrokona',
  jhalakathi: 'Jhalokati',
  jhalokathi: 'Jhalokati',
  jhalokati: 'Jhalokati',
  maulvibazar: 'Moulvibazar',
  moulvibazar: 'Moulvibazar',
  coxsbazar: "Cox's Bazar",
  'coxs bazar': "Cox's Bazar",
  "cox's bazar": "Cox's Bazar",
  'brahman baria': 'Brahmanbaria',
  brahmanbaria: 'Brahmanbaria',
  narsingdhi: 'Narsingdi',
  nawabganj: 'Chapainawabganj',
  kushtia: 'Kushtia',
  kustia: 'Kushtia',
  gaibanda: 'Gaibandha',
  munshigonj: 'Munshiganj',
  habigonj: 'Habiganj',
  sirajgonj: 'Sirajganj',
  lakshmipur: 'Lakshmipur',
  laxmipur: 'Lakshmipur',
  bandarban: 'Bandarban',
  panchagar: 'Panchagarh',
}

export function normalizeBilingualSearchText(raw = '') {
  return String(raw || '')
    .normalize('NFKC')
    .replace(/য়/g, 'য়')
    .replace(/ড়/g, 'ড়')
    .replace(/ঢ়/g, 'ঢ়')
    .replace(/[’'`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function normalizeAdminToken(raw = '') {
  const cleaned = normalizeBilingualSearchText(raw)
    .replace(/\b(district|zila|zilla|upazila|upazilla|thana|union parishad|union|parishad)\b/gi, ' ')
    .replace(/(জেলা|উপজেলা|থানা|ইউনিয়ন|ইউনিয়ন|পরিষদ)/g, ' ')
    .replace(/[^a-z0-9\u0980-\u09ff']/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return DISTRICT_SPELLING_ALIASES[cleaned] ? normalizeBilingualSearchText(DISTRICT_SPELLING_ALIASES[cleaned]) : cleaned
}

export const BD_DIVISIONS = rawDivisions.map((d) => ({
  id: String(d.id),
  nameEn: String(d.name || '').trim(),
  nameBn: String(d.bn_name || d.name || '').trim(),
}))

export const BD_64_DISTRICTS = rawDistricts
  .map((d) => {
    const canonicalId = String(d.canonical_id || DISTRICT_SPELLING_ALIASES[normalizeBilingualSearchText(d.name)] || d.name || '').trim()
    return {
      id: canonicalId,
      geocodeId: String(d.id),
      divisionId: String(d.division_id),
      officialNameEn: String(d.name || '').trim(),
      nameEn: canonicalId,
      nameBn: String(d.bn_name || canonicalId).trim(),
      lat: Number.isFinite(Number(d.lat)) ? Number(d.lat) : null,
      lon: Number.isFinite(Number(d.lon)) ? Number(d.lon) : null,
    }
  })
  .sort((a, b) => a.nameEn.localeCompare(b.nameEn))

const districtByGeoId = new Map()
const districtByLookupKey = new Map()

for (const dist of BD_64_DISTRICTS) {
  districtByGeoId.set(dist.geocodeId, dist)
  for (const variant of [dist.id, dist.officialNameEn, dist.nameEn, dist.nameBn]) {
    const k1 = normalizeBilingualSearchText(variant)
    const k2 = normalizeAdminToken(variant)
    if (k1) districtByLookupKey.set(k1, dist)
    if (k2) districtByLookupKey.set(k2, dist)
  }
}

for (const [alias, canonical] of Object.entries(DISTRICT_SPELLING_ALIASES)) {
  const dist = districtByLookupKey.get(normalizeBilingualSearchText(canonical))
  if (dist) {
    districtByLookupKey.set(alias, dist)
  }
}

const unionsByUpazilaGeoId = new Map()
for (const un of rawUnions) {
  const upzId = String(un.upazilla_id || '')
  if (!upzId) continue
  if (!unionsByUpazilaGeoId.has(upzId)) unionsByUpazilaGeoId.set(upzId, [])
  unionsByUpazilaGeoId.get(upzId).push({
    id: String(un.id),
    upazilaId: upzId,
    value: String(un.name || '').trim(),
    nameEn: String(un.name || '').trim(),
    nameBn: String(un.bn_name || un.name || '').trim(),
  })
}

const upazilaItemsByDistrictId = {}
const unionItemsByDistrictUpazilaKey = {}
export const BD_UPAZILAS_BY_DISTRICT = {}
export const BD_UNIONS_BY_UPAZILA = {}

for (const dist of BD_64_DISTRICTS) {
  upazilaItemsByDistrictId[dist.id] = []
  BD_UPAZILAS_BY_DISTRICT[dist.id] = []
}

const metroRows = rawMetroThanas.map((row) => ({ ...row, metro: true }))
for (const upz of [...rawUpazilas, ...metroRows]) {
  const dist = districtByGeoId.get(String(upz.district_id || ''))
  if (!dist) continue
  const nameEn = String(upz.name || '').trim()
  const nameBn = String(upz.bn_name || nameEn).trim()
  const item = {
    id: String(upz.id),
    districtId: dist.id,
    value: nameEn,
    nameEn,
    nameBn,
    metro: Boolean(upz.metro),
    // Every spelling a search may use.
    searchText: [nameEn, nameBn, upz.also].filter(Boolean).join(' '),
    lat: Number.isFinite(Number(upz.lat)) ? Number(upz.lat) : null,
    lon: Number.isFinite(Number(upz.lon)) ? Number(upz.lon) : null,
  }
  upazilaItemsByDistrictId[dist.id].push(item)
  BD_UPAZILAS_BY_DISTRICT[dist.id].push(nameEn)

  const unionList = (unionsByUpazilaGeoId.get(item.id) || [])
    .slice()
    .sort((a, b) => a.nameEn.localeCompare(b.nameEn))
  const compositeKey = `${dist.id}::${nameEn}`
  unionItemsByDistrictUpazilaKey[compositeKey] = unionList
  BD_UNIONS_BY_UPAZILA[compositeKey] = unionList.map((u) => u.nameEn)
}

for (const dist of BD_64_DISTRICTS) {
  // Upazilas first, then the city thanas.
  upazilaItemsByDistrictId[dist.id].sort((a, b) => a.metro - b.metro || a.nameEn.localeCompare(b.nameEn))
  BD_UPAZILAS_BY_DISTRICT[dist.id] = upazilaItemsByDistrictId[dist.id].map((item) => item.nameEn)
}

export function resolveDistrictRecord(district = '') {
  const clean = String(district || '').trim()
  if (!clean) return null
  return (
    districtByLookupKey.get(normalizeBilingualSearchText(clean)) ||
    districtByLookupKey.get(normalizeAdminToken(clean)) ||
    null
  )
}

export function getDistrictOptions() {
  return BD_64_DISTRICTS
}

export function getUpazilaOptions(district = '') {
  const dist = resolveDistrictRecord(district)
  if (!dist) return []
  return upazilaItemsByDistrictId[dist.id] || []
}

export function getUpazilasForDistrict(district = '') {
  return getUpazilaOptions(district).map((item) => item.nameEn)
}

export function resolveUpazilaRecord(district = '', upazila = '') {
  const list = getUpazilaOptions(district)
  if (list.length === 0) return null
  const kRaw = normalizeBilingualSearchText(upazila)
  const kAdmin = normalizeAdminToken(upazila)
  if (!kRaw && !kAdmin) return null
  return (
    list.find(
      (u) =>
        normalizeBilingualSearchText(u.nameEn) === kRaw ||
        normalizeBilingualSearchText(u.nameBn) === kRaw ||
        normalizeAdminToken(u.nameEn) === kAdmin ||
        normalizeAdminToken(u.nameBn) === kAdmin
    ) || null
  )
}

const placeWords = (...names) => normalizeBilingualSearchText(names.join(' ')).split(/[^a-z0-9\u0980-\u09ff]+/).filter(Boolean)
const starts = (words, token) => words.some((word) => word.startsWith(token))
const holds = (words, token) => words.some((word) => word.includes(token))

/**
 * One search for district and upazila together, in English or Bangla: "sherpur", "শেরপুর বগুড়া",
 * "bogra". Best match first: a district, then its upazilas. An empty upazila means the whole district.
 * Android twin: BdLocations.searchPlaces.
 */
export function searchBdPlaces(query = '', limit = 8) {
  const clean = normalizeAdminToken(query) || normalizeBilingualSearchText(query)
  const tokens = clean.split(' ').filter(Boolean)
  if (!tokens.length) return []
  const exactDistrict = resolveDistrictRecord(clean)
  const found = []
  for (const dist of BD_64_DISTRICTS) {
    const dWords = placeWords(dist.nameEn, dist.id, dist.officialNameEn, dist.nameBn)
    const wholeDistrict = exactDistrict?.id === dist.id || tokens.every((token) => starts(dWords, token))
    const place = (upz, score) => found.push({
      district: dist.id,
      upazila: upz?.nameEn || '',
      nameEn: upz ? `${upz.nameEn}, ${dist.nameEn}` : dist.nameEn,
      nameBn: upz ? `${upz.nameBn}, ${dist.nameBn}` : dist.nameBn,
      score,
      metro: Boolean(upz?.metro),
    })
    if (wholeDistrict) place(null, exactDistrict?.id === dist.id ? 0 : 1)
    for (const upz of upazilaItemsByDistrictId[dist.id]) {
      const uWords = placeWords(upz.searchText)
      const own = tokens.filter((token) => starts(uWords, token))
      const rest = tokens.filter((token) => !own.includes(token))
      if (own.length && rest.every((token) => starts(dWords, token))) {
        const whole = [upz.nameEn, upz.nameBn].some((name) => normalizeBilingualSearchText(name) === clean)
        // A match by another spelling or a nearby name comes after the places with that name.
        const byName = own.every((token) => starts(placeWords(upz.nameEn, upz.nameBn), token))
        place(upz, (whole || rest.length ? 1 : 2) + (byName ? 0 : 1))
      } else if (wholeDistrict) place(upz, 3)
      else if (tokens.every((token) => token.length > 2 && (holds(uWords, token) || holds(dWords, token)))) place(upz, 4)
    }
  }
  return found.sort((a, b) => a.score - b.score || a.metro - b.metro || a.nameEn.localeCompare(b.nameEn)).slice(0, limit)
}

/** "Sherpur, Bogura" in the reader's language; a place typed by hand stays as it was typed. */
export function bdPlaceLabel(district = '', upazila = '', language = 'en') {
  const dist = resolveDistrictRecord(district)
  const upz = dist ? resolveUpazilaRecord(district, upazila) : null
  const name = (row, raw) => (row ? (language === 'bn' ? row.nameBn : row.nameEn) : String(raw || '').trim())
  return [name(upz, upazila), name(dist, district)].filter(Boolean).join(', ')
}

export function getUnionOptions(district = '', upazila = '') {
  const dist = resolveDistrictRecord(district)
  const upz = dist ? resolveUpazilaRecord(dist.id, upazila) : null
  if (!dist || !upz) return []
  return unionItemsByDistrictUpazilaKey[`${dist.id}::${upz.nameEn}`] || []
}

export function getUnionsForUpazila(district = '', upazila = '') {
  return getUnionOptions(district, upazila).map((item) => item.nameEn)
}

function approxSqDistance(lat1, lon1, lat2, lon2) {
  if (!Number.isFinite(lat1) || !Number.isFinite(lon1) || !Number.isFinite(lat2) || !Number.isFinite(lon2)) {
    return Infinity
  }
  const dLat = lat1 - lat2
  const dLon = (lon1 - lon2) * Math.cos(((lat1 + lat2) * Math.PI) / 360)
  return dLat * dLat + dLon * dLon
}

function isWithinBangladeshBounds(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= 20.3 && lat <= 26.85 && lon >= 87.9 && lon <= 92.9
}

export function matchBangladeshLocationFromGeocode({ address = {}, displayName = '', lat = null, lon = null } = {}) {
  const numLat = lat != null ? Number(lat) : null
  const numLon = lon != null ? Number(lon) : null
  const countryCode = String(address?.country_code || '').toLowerCase()

  if (countryCode && countryCode !== 'bd') {
    return { ok: false, outsideBangladesh: true, district: '', upazila: '', unionName: '' }
  }
  if (!countryCode && numLat !== null && numLon !== null && !isWithinBangladeshBounds(numLat, numLon)) {
    return { ok: false, outsideBangladesh: true, district: '', upazila: '', unionName: '' }
  }

  const displayParts = String(displayName || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)

  const districtCandidates = [
    address.state_district,
    address.county,
    address.city_district,
    address.city,
    address.town,
    address.state,
    ...displayParts,
  ].filter(Boolean)

  let matchedDistrict = null
  for (const cand of districtCandidates) {
    matchedDistrict = resolveDistrictRecord(cand)
    if (matchedDistrict) break
  }

  if (!matchedDistrict && isWithinBangladeshBounds(numLat, numLon)) {
    let bestDistSq = Infinity
    for (const d of BD_64_DISTRICTS) {
      const sq = approxSqDistance(numLat, numLon, d.lat, d.lon)
      if (sq < bestDistSq) {
        bestDistSq = sq
        matchedDistrict = d
      }
    }
  }

  if (!matchedDistrict) {
    return { ok: false, outsideBangladesh: false, district: '', upazila: '', unionName: '' }
  }

  const upazilas = getUpazilaOptions(matchedDistrict.id)
  const upazilaCandidates = [
    address.county,
    address.town,
    address.subdistrict,
    address.city_district,
    address.suburb,
    address.municipality,
    ...displayParts,
  ].filter(Boolean)

  let matchedUpazila = null
  for (const cand of upazilaCandidates) {
    const cleanCand = normalizeAdminToken(cand)
    if (!cleanCand || cleanCand === normalizeAdminToken(matchedDistrict.nameEn)) continue
    matchedUpazila = resolveUpazilaRecord(matchedDistrict.id, cand)
    if (matchedUpazila) break
    // Try secondary token containment (e.g., "Cumilla Adarsha Sadar" matching "Adarsha Sadar")
    const fuzzy = upazilas.find((u) => {
      if (u.metro && !/\b(thana|police station|model)\b|থানা/i.test(cand)) return false // "Airport Road" is not Airport thana
      const en = normalizeAdminToken(u.nameEn)
      const bn = normalizeAdminToken(u.nameBn)
      return (en.length >= 4 && cleanCand.includes(en)) || (bn.length >= 3 && cleanCand.includes(bn))
    })
    if (fuzzy) {
      matchedUpazila = fuzzy
      break
    }
  }

  // Metro / City Corporation custom fallback (e.g. Dhaka City Thanas like Mirpur / Uttara / Dhanmondi)
  const rawCityArea = [
    address.suburb,
    address.city_district,
    address.town,
    address.county,
  ]
    .map((v) => String(v || '').trim())
    .find((v) => {
      const norm = normalizeAdminToken(v)
      return norm && norm !== normalizeAdminToken(matchedDistrict.nameEn) && norm !== 'dhaka' && norm !== 'bangladesh'
    }) || ''

  let finalUpazila = matchedUpazila ? matchedUpazila.nameEn : ''
  if (!finalUpazila && isWithinBangladeshBounds(numLat, numLon)) {
    // Only use raw Metro Thana directly when user is in a City Corporation zone (where rural upazilas don't include Metro Thanas)
    const hasCityCorpHint = /city corporation|মেট্রো|সিটি কর্পোরেশন/i.test(`${address.city || ''} ${address.municipality || ''} ${displayName || ''}`)
    if (hasCityCorpHint && rawCityArea) {
      finalUpazila = rawCityArea.replace(/\s+(Thana|Police Station|থানা)$/i, '').trim()
    } else if (upazilas.length > 0) {
      let bestUpzSq = Infinity
      for (const u of upazilas) {
        const sq = approxSqDistance(numLat, numLon, u.lat, u.lon)
        if (sq < bestUpzSq) {
          bestUpzSq = sq
          matchedUpazila = u
        }
      }
      finalUpazila = matchedUpazila ? matchedUpazila.nameEn : ''
    }
  }

  const unions = matchedUpazila ? getUnionOptions(matchedDistrict.id, matchedUpazila.nameEn) : []
  const unionCandidates = [
    address.village,
    address.hamlet,
    address.neighbourhood,
    address.quarter,
    address.suburb,
    address.municipality,
    address.town,
    address.road,
    ...displayParts,
  ].filter(Boolean)

  let matchedUnionName = ''
  if (unions.length > 0) {
    for (const cand of unionCandidates) {
      const kRaw = normalizeBilingualSearchText(cand)
      const kAdmin = normalizeAdminToken(cand)
      const exact = unions.find(
        (un) =>
          normalizeBilingualSearchText(un.nameEn) === kRaw ||
          normalizeBilingualSearchText(un.nameBn) === kRaw ||
          normalizeAdminToken(un.nameEn) === kAdmin ||
          normalizeAdminToken(un.nameBn) === kAdmin
      )
      if (exact) {
        matchedUnionName = exact.nameEn
        break
      }
    }
  }

  if (!matchedUnionName) {
    const specificArea = [
      address.village,
      address.neighbourhood,
      address.quarter,
      address.suburb,
      address.hamlet,
    ]
      .map((v) => String(v || '').trim())
      .find((v) => {
        const norm = normalizeAdminToken(v)
        return norm && norm !== normalizeAdminToken(finalUpazila) && norm !== normalizeAdminToken(matchedDistrict.nameEn)
      })
    if (specificArea) {
      matchedUnionName = specificArea
    }
  }

  return {
    ok: true,
    outsideBangladesh: false,
    district: matchedDistrict.id,
    districtLabelEn: matchedDistrict.nameEn,
    districtLabelBn: matchedDistrict.nameBn,
    upazila: finalUpazila,
    unionName: matchedUnionName,
  }
}
