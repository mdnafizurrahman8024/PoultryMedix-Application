/**
 * Nearest veterinary hospital / ULO / clinic finder data layer.
 *
 * Four layers, merged and distance-sorted:
 *   1. University teaching hospitals (verified campus coordinates) + Govt. ULO offices derived from
 *      the bundled 495-upazila dataset + curated DLS directory entries. Offices with a known place
 *      stand there (vetMapPoints.json: OpenStreetMap, the office's own site or Overture Maps, each
 *      checked against its upazila);
 *      the others stand in the upazila town (marked approximate, directions search by name).
 *   2. Verified reg_vet partner clinics (RPC list_partner_vet_clinics).
 *   3. Live OpenStreetMap Overpass search around the user (amenity=veterinary and livestock offices).
 *   4. Admin-approved community submissions (vet_facilities, status = 'approved').
 * Nothing here invents phone numbers: when none is verified the UI offers the DLS helpline.
 */

import { BD_64_DISTRICTS, getUpazilaOptions, normalizeAdminToken } from '../data/bangladeshLocations.js'
import { CURATED_ENTRIES_COVERED_BY_UNIVERSITIES, UNIVERSITY_VET_TEACHING_HOSPITALS } from '../data/vetTeachingHospitals.js'
import VET_MAP_POINTS from '../data/vetMapPoints.json' with { type: 'json' }
import VET_TOWN_POINTS from '../data/vetTownPoints.json' with { type: 'json' }
import { DLS_EMERGENCY_HELPLINE, ULO_DIRECTORY_ENTRIES } from './uloDirectory.js'
import { haversineKm, isFiniteCoordinatePair, isWithinBangladesh, resolveAdminCentroid } from './geoLocation.js'

export const FACILITY_CATEGORIES = ['govt', 'vth', 'partner', 'community', 'osm']
export const SUBMISSION_FACILITY_TYPES = ['govt_ulo', 'university_vth', 'private_clinic', 'diagnostic_lab']
export const FINDER_RADIUS_OPTIONS = [10, 25, 50, 0] // 0 = all of Bangladesh
export const FACILITY_REWARD_POINTS = 5

const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter'
const OVERPASS_CACHE_PREFIX = 'pmx_overpass_vet_v1:'
const OVERPASS_CACHE_TTL_MS = 30 * 60 * 1000
const OVERPASS_CLIENT_TIMEOUT_MS = 40 * 1000
const PROOF_BUCKET = 'vet-facility-proofs'

export const CATEGORY_COLORS = {
  govt: '#15803d',
  vth: '#7c3aed',
  partner: '#2563eb',
  community: '#d97706',
  osm: '#0891b2',
}

function cleanPhone(raw = '') {
  return String(raw || '').split(/[;,/]/)[0].replace(/[^\d+]/g, '').slice(0, 20)
}

export function buildTelHref(phone = '') {
  const clean = cleanPhone(phone)
  return clean ? `tel:${clean}` : `tel:${DLS_EMERGENCY_HELPLINE}`
}

export function buildDirectionsUrl(facility) {
  const base = 'https://www.google.com/maps/dir/?api=1&destination='
  if (!facility.approx && isFiniteCoordinatePair(facility.lat, facility.lng)) {
    return `${base}${facility.lat},${facility.lng}`
  }
  const query = [facility.nameEn, facility.upazila, facility.district, 'Bangladesh'].filter(Boolean).join(', ')
  return `${base}${encodeURIComponent(query)}`
}

/* ---------------- Layer 1: static govt + university ---------------- */

let staticCache = null

function findUpazilaInText(districtId, text) {
  const hay = normalizeAdminToken(text)
  if (!hay) return null
  return getUpazilaOptions(districtId).find((u) => {
    if (u.metro) return false // the offices are named after upazilas
    const key = normalizeAdminToken(u.nameEn)
    return key && key.length > 2 && hay.includes(key)
  }) || null
}

export function getStaticFacilities() {
  if (staticCache) return staticCache

  const vth = UNIVERSITY_VET_TEACHING_HOSPITALS.map((h) => ({
    id: h.id,
    category: 'vth',
    nameEn: h.nameEn,
    nameBn: h.nameBn,
    district: h.district,
    upazila: h.upazila,
    lat: h.lat,
    lng: h.lng,
    approx: h.place === 'area',
    campusLocation: h.place === 'campus',
    shortName: h.shortName,
    phone: '',
    services: '',
    emergency24x7: false,
    isLab: false,
    source: 'university',
  }))

  // Curated DLS directory (district hospitals, FDIL labs, a few named ULOs)
  const curatedUpazilaKeys = new Set()
  const curated = ULO_DIRECTORY_ENTRIES
    .filter((entry) => !CURATED_ENTRIES_COVERED_BY_UNIVERSITIES.has(entry.id))
    .map((entry) => {
      const dist = BD_64_DISTRICTS.find((d) => d.id === entry.district)
      const upz = dist ? findUpazilaInText(dist.id, `${entry.nameEn} ${entry.addressEn}`) : null
      const point = upz && isFiniteCoordinatePair(upz.lat, upz.lon)
        ? { lat: upz.lat, lng: upz.lon }
        : resolveAdminCentroid(entry.district)
      if (upz && /upazila/i.test(entry.type)) curatedUpazilaKeys.add(`${entry.district}::${upz.nameEn}`)
      return {
        id: `dls-${entry.id}`,
        category: 'govt',
        nameEn: entry.nameEn,
        nameBn: entry.nameBn,
        addressEn: entry.addressEn,
        addressBn: entry.addressBn,
        district: entry.district,
        upazila: upz?.nameEn || '',
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        approx: true,
        phone: '',
        services: entry.servicesEn,
        servicesBn: entry.servicesBn,
        hoursEn: entry.hoursEn,
        hoursBn: entry.hoursBn,
        emergency24x7: false,
        isLab: /lab|fdil|cdil|investigation/i.test(`${entry.type} ${entry.nameEn}`),
        source: 'dls_directory',
      }
    })
    .filter((f) => isFiniteCoordinatePair(f.lat, f.lng))

  // One Upazila Livestock Office & Veterinary Hospital per upazila (official DLS structure)
  const ulo = []
  for (const dist of BD_64_DISTRICTS) {
    for (const upz of getUpazilaOptions(dist.id)) {
      if (!isFiniteCoordinatePair(upz.lat, upz.lon)) continue
      if (curatedUpazilaKeys.has(`${dist.id}::${upz.nameEn}`)) continue
      ulo.push({
        id: `ulo-${upz.id}`,
        category: 'govt',
        nameEn: `Upazila Livestock Office & Veterinary Hospital, ${upz.nameEn}`,
        nameBn: `উপজেলা প্রাণিসম্পদ দপ্তর ও ভেটেরিনারি হাসপাতাল, ${upz.nameBn}`,
        district: dist.id,
        upazila: upz.nameEn,
        upazilaBn: upz.nameBn,
        districtBn: dist.nameBn,
        lat: upz.lat,
        lng: upz.lon,
        approx: true,
        phone: '',
        services: '',
        emergency24x7: false,
        isLab: false,
        source: 'dls_upazila',
      })
    }
  }

  staticCache = [...vth, ...withMapPoints([...curated, ...ulo])]
  for (const row of staticCache) {
    if (row.upazila && !row.upazilaBn) row.upazilaBn = getUpazilaOptions(row.district).find((u) => u.nameEn === row.upazila)?.nameBn || ''
  }
  return staticCache
}

/** Puts the offices with a known place there and adds the ones not listed yet. */
function withMapPoints(rows) {
  const byId = new Map(rows.map((r) => [r.id, r]))
  // Offices whose own place is not known stand in the upazila town, nearer than the middle of the upazila
  for (const [id, [lat, lng]] of Object.entries(VET_TOWN_POINTS)) {
    const row = byId.get(id)
    if (row) Object.assign(row, { lat, lng, nearTown: true })
  }
  for (const p of VET_MAP_POINTS) {
    // src: 'gov' = map link on the office's own site, 'open' = Overture Maps, 'user' = given by the app's owner, otherwise OpenStreetMap
    const osmId = p.osm ? `osm-${p.osm.replace('/', '-')}` : ''
    if (p.target) {
      const row = byId.get(p.target)
      if (row) Object.assign(row, { lat: p.lat, lng: p.lng, approx: false, nearTown: false, osmVerifiedPoint: Boolean(p.osm), osmId })
    } else {
      rows.push({
        id: p.id, category: 'govt', nameEn: p.nameEn, nameBn: p.nameBn, district: p.district, upazila: p.upazila,
        lat: p.lat, lng: p.lng, approx: false, osmVerifiedPoint: true, osmId, phone: '', services: '',
        emergency24x7: false, isLab: false, source: 'osm_govt',
      })
    }
  }
  return rows
}

/* ---------------- Layer 2: verified partner vets ---------------- */

export async function fetchPartnerVetClinics(supabaseClient) {
  if (!supabaseClient) return []
  try {
    const { data, error } = await supabaseClient.rpc('list_partner_vet_clinics')
    if (error || !Array.isArray(data)) return []
    return data
      .map((row) => {
        const precise = ['map_pin', 'gps'].includes(row.location_source) && isFiniteCoordinatePair(row.latitude, row.longitude)
        const point = precise
          ? { lat: Number(row.latitude), lng: Number(row.longitude) }
          : resolveAdminCentroid(row.district, row.upazila)
        if (!point) return null
        return {
          id: `partner-${row.id}`,
          partnerVetId: row.id,
          category: 'partner',
          nameEn: row.clinic_details || row.full_name,
          nameBn: row.clinic_details || row.full_name,
          vetName: row.full_name,
          designation: row.designation || '',
          district: row.district,
          upazila: row.upazila || '',
          lat: point.lat,
          lng: point.lng,
          approx: !precise,
          phone: cleanPhone(row.phone),
          services: '',
          consultationFeeBdt: row.consultation_fee_bdt,
          emergency24x7: false,
          isLab: false,
          source: 'partner_vet',
        }
      })
      .filter(Boolean)
  } catch {
    return []
  }
}

/* ---------------- Layer 3: OpenStreetMap Overpass ---------------- */

function readOverpassCache(key) {
  try {
    const raw = sessionStorage.getItem(OVERPASS_CACHE_PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || Date.now() - parsed.at > OVERPASS_CACHE_TTL_MS) return null
    return parsed.rows
  } catch {
    return null
  }
}

function writeOverpassCache(key, rows) {
  try {
    sessionStorage.setItem(OVERPASS_CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), rows }))
  } catch {
    // storage full / blocked: skip cache
  }
}

export async function fetchOverpassVetFacilities({ lat, lng, radiusKm = 25, signal } = {}) {
  if (!isFiniteCoordinatePair(lat, lng)) return []
  const radiusM = Math.round(Math.min(Math.max(radiusKm || 25, 1), 50) * 1000)
  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)},${radiusM}`
  const cached = readOverpassCache(cacheKey)
  if (cached) return cached

  const around = `(around:${radiusM},${lat},${lng})`
  const query = `[out:json][timeout:25];(
nwr["amenity"="veterinary"]${around};
nwr["healthcare"="veterinary"]${around};
nwr["office"="government"]["name"~"Livestock|প্রাণিসম্পদ|Veterinary|ভেটেরিনারি",i]${around};
nwr["amenity"="clinic"]["name"~"Veterinary|Vet |Animal|পশু|প্রাণি",i]${around};
);out center tags 80;`

  // The public Overpass server can take 30 s+ or stall; give up after 40 s so the UI can offer Retry
  const controller = new AbortController()
  const onOuterAbort = () => controller.abort()
  signal?.addEventListener('abort', onOuterAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), OVERPASS_CLIENT_TIMEOUT_MS)
  let json
  try {
    const res = await fetch(OVERPASS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    })
    if (!res.ok) throw new Error('overpassFailed')
    json = await res.json()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onOuterAbort)
  }
  const seen = new Set()
  const rows = (Array.isArray(json?.elements) ? json.elements : [])
    .map((el) => {
      const tags = el.tags || {}
      const pLat = Number(el.lat ?? el.center?.lat)
      const pLng = Number(el.lon ?? el.center?.lon)
      const name = tags['name:en'] || tags.name || ''
      if (!name || !isFiniteCoordinatePair(pLat, pLng)) return null
      const id = `osm-${el.type}-${el.id}`
      if (seen.has(id)) return null
      seen.add(id)
      const govtLike = /livestock|প্রাণিসম্পদ|upazila|govt|government/i.test(`${name} ${tags.name || ''} ${tags.operator || ''}`)
      return {
        id,
        category: 'osm',
        govtLike,
        nameEn: name,
        nameBn: tags['name:bn'] || tags.name || name,
        district: tags['addr:district'] || '',
        upazila: tags['addr:subdistrict'] || tags['addr:city'] || '',
        addressEn: [tags['addr:street'], tags['addr:city']].filter(Boolean).join(', '),
        lat: pLat,
        lng: pLng,
        approx: false,
        phone: cleanPhone(tags.phone || tags['contact:phone'] || ''),
        services: tags.description || '',
        openingHours: tags.opening_hours || '',
        emergency24x7: tags.opening_hours === '24/7' || tags.emergency === 'yes',
        isLab: /lab|diagnostic|investigation/i.test(name),
        source: 'osm',
      }
    })
    .filter(Boolean)
  writeOverpassCache(cacheKey, rows)
  return rows
}

/* ---------------- Layer 4: community submissions ---------------- */

const FACILITY_COLUMNS = 'id, name, bn_name, facility_type, district, upazila, union_name, latitude, longitude, phone, services, emergency_24x7, photo_url, submitted_by, status, reward_credited, review_note, reviewed_at, created_at'

function mapCommunityRow(row) {
  return {
    id: `community-${row.id}`,
    dbId: row.id,
    category: 'community',
    facilityType: row.facility_type,
    nameEn: row.name,
    nameBn: row.bn_name || row.name,
    district: row.district,
    upazila: row.upazila || '',
    unionName: row.union_name || '',
    lat: Number(row.latitude),
    lng: Number(row.longitude),
    approx: false,
    phone: cleanPhone(row.phone),
    services: row.services || '',
    emergency24x7: Boolean(row.emergency_24x7),
    isLab: row.facility_type === 'diagnostic_lab',
    photoUrl: row.photo_url || '',
    status: row.status,
    rewardCredited: Boolean(row.reward_credited),
    reviewNote: row.review_note || '',
    submittedBy: row.submitted_by,
    createdAt: row.created_at,
    source: 'community',
  }
}

export async function fetchApprovedCommunityFacilities(supabaseClient) {
  if (!supabaseClient) return []
  try {
    const { data, error } = await supabaseClient
      .from('vet_facilities')
      .select(FACILITY_COLUMNS)
      .eq('status', 'approved')
      .limit(1000)
    if (error || !Array.isArray(data)) return []
    return data.map(mapCommunityRow).filter((f) => isFiniteCoordinatePair(f.lat, f.lng))
  } catch {
    return []
  }
}

export async function fetchMyFacilitySubmissions(supabaseClient, userId) {
  if (!supabaseClient || !userId) return []
  try {
    const { data, error } = await supabaseClient
      .from('vet_facilities')
      .select(FACILITY_COLUMNS)
      .eq('submitted_by', userId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error || !Array.isArray(data)) return []
    return data.map(mapCommunityRow)
  } catch {
    return []
  }
}

export async function fetchPendingFacilitySubmissions(supabaseClient) {
  if (!supabaseClient) return { ok: false, rows: [] }
  try {
    const { data, error } = await supabaseClient
      .from('vet_facilities')
      .select(FACILITY_COLUMNS)
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(200)
    if (error) return { ok: false, rows: [], error: error.message }
    return { ok: true, rows: (data || []).map(mapCommunityRow) }
  } catch (err) {
    return { ok: false, rows: [], error: err?.message }
  }
}

export async function reviewFacilitySubmission(supabaseClient, dbId, decision, note = '') {
  if (!supabaseClient || !dbId || !['approved', 'rejected'].includes(decision)) return { ok: false }
  const { data, error } = await supabaseClient
    .from('vet_facilities')
    .update({ status: decision, review_note: String(note || '').slice(0, 300) })
    .eq('id', dbId)
    .select(FACILITY_COLUMNS)
    .single()
  if (error) return { ok: false, error: error.message }
  return { ok: true, row: mapCommunityRow(data) }
}

export async function getFacilityProofUrl(supabaseClient, path) {
  if (!supabaseClient || !path) return ''
  try {
    const { data, error } = await supabaseClient.storage.from(PROOF_BUCKET).createSignedUrl(path, 3600)
    return !error && data?.signedUrl ? data.signedUrl : ''
  } catch {
    return ''
  }
}

export function validateFacilitySubmission(values = {}) {
  const name = String(values.name || '').trim()
  if (name.length < 3) return { ok: false, errorKey: 'finderErrName' }
  if (!SUBMISSION_FACILITY_TYPES.includes(values.facilityType)) return { ok: false, errorKey: 'finderErrType' }
  if (!String(values.district || '').trim()) return { ok: false, errorKey: 'finderErrDistrict' }
  if (!isWithinBangladesh(values.latitude, values.longitude)) return { ok: false, errorKey: 'finderErrPin' }
  const phone = cleanPhone(values.phone)
  if (values.phone && phone.replace(/\D/g, '').length < 5) return { ok: false, errorKey: 'finderErrPhone' }
  return {
    ok: true,
    row: {
      name: name.slice(0, 160),
      bn_name: String(values.bnName || '').trim().slice(0, 160),
      facility_type: values.facilityType,
      district: String(values.district).trim().slice(0, 80),
      upazila: String(values.upazila || '').trim().slice(0, 80),
      union_name: String(values.unionName || '').trim().slice(0, 80),
      latitude: Math.round(Number(values.latitude) * 1e6) / 1e6,
      longitude: Math.round(Number(values.longitude) * 1e6) / 1e6,
      phone,
      services: String(values.services || '').trim().slice(0, 400),
      emergency_24x7: Boolean(values.emergency24x7),
    },
  }
}

export async function submitFacility(supabaseClient, userId, values, photoFile = null) {
  const check = validateFacilitySubmission(values)
  if (!check.ok) return check
  if (!supabaseClient || !userId) return { ok: false, errorKey: 'finderErrSignIn' }

  let photoPath = ''
  if (photoFile) {
    const ext = (photoFile.name?.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').slice(0, 5) || 'jpg'
    const path = `${userId}/facility-${Date.now()}.${ext}`
    const { error: upErr } = await supabaseClient.storage.from(PROOF_BUCKET).upload(path, photoFile, { upsert: false })
    if (!upErr) photoPath = path
  }

  const { data, error } = await supabaseClient
    .from('vet_facilities')
    .insert({ ...check.row, photo_url: photoPath, submitted_by: userId })
    .select(FACILITY_COLUMNS)
    .single()
  if (error) return { ok: false, errorKey: 'finderErrSubmit', error: error.message }
  return { ok: true, row: mapCommunityRow(data) }
}

/* ---------------- Merge, de-duplicate, rank ---------------- */

function nameKey(text = '') {
  return normalizeAdminToken(text).replace(/(veterinary|hospital|clinic|livestock|office|upazila|and|the)/g, '')
}

/**
 * Merges layers. OSM livestock offices close to an approximate ULO upgrade that ULO to the mapped
 * point (and phone, if tagged); other OSM entries within 150 m of an existing facility are dropped.
 */
export function mergeFacilityLayers({ staticRows = [], partners = [], community = [], osm = [] }) {
  const rows = [...community, ...partners, ...staticRows.map((r) => ({ ...r }))]
  // Approximate upazila-level offices that a mapped OSM livestock office can pin down precisely
  const uloByUpazila = new Map()
  for (const r of rows) {
    const upazilaOffice = r.source === 'dls_upazila' || (r.source === 'dls_directory' && /upazila/i.test(r.nameEn))
    if (upazilaOffice) uloByUpazila.set(r.id, r)
  }

  const known = new Set(rows.map((r) => r.osmId).filter(Boolean))
  for (const o of osm) {
    if (known.has(o.id)) continue // already on the map from the bundled points
    if (o.govtLike) {
      // The same office mapped twice (a dot and its building)
      if (rows.some((r) => r.category === 'govt' && !r.approx && haversineKm(o.lat, o.lng, r.lat, r.lng) <= 0.3)) continue
      // Same-named upazila within 20 km (upazilas can be that wide), otherwise nearest within 8 km
      const osmNameKey = normalizeAdminToken(`${o.nameEn} ${o.nameBn}`)
      let best = null
      let bestScore = Infinity
      for (const r of uloByUpazila.values()) {
        if (!r.approx) continue
        const km = haversineKm(o.lat, o.lng, r.lat, r.lng)
        const upzKey = normalizeAdminToken(r.upazila)
        const nameMatch = upzKey.length > 2 && osmNameKey.includes(upzKey)
        const limit = nameMatch ? 20 : 8
        const score = nameMatch ? km - 100 : km
        if (km <= limit && score < bestScore) {
          bestScore = score
          best = r
        }
      }
      if (best) {
        best.lat = o.lat
        best.lng = o.lng
        best.approx = false
        best.nearTown = false
        best.osmVerifiedPoint = true
        if (o.phone && !best.phone) best.phone = o.phone
        continue
      }
    }
    const duplicate = rows.some((r) => !r.approx
      && haversineKm(o.lat, o.lng, r.lat, r.lng) <= 0.15
      && (nameKey(r.nameEn).slice(0, 6) === nameKey(o.nameEn).slice(0, 6) || haversineKm(o.lat, o.lng, r.lat, r.lng) <= 0.04))
    if (!duplicate) rows.push(o)
  }
  return rows
}

export function rankFacilities(rows, origin, { radiusKm = 25 } = {}) {
  if (!origin) return rows.map((r) => ({ ...r, distanceKm: null }))
  return rows
    .map((r) => ({ ...r, distanceKm: haversineKm(origin.lat, origin.lng, r.lat, r.lng) }))
    .filter((r) => Number.isFinite(r.distanceKm) && (!radiusKm || r.distanceKm <= radiusKm))
    .sort((a, b) => a.distanceKm - b.distanceKm)
}

export function matchesFinderFilter(facility, filter) {
  switch (filter) {
    case 'govt':
      return facility.category === 'govt' || (facility.category === 'osm' && facility.govtLike)
        || (facility.category === 'community' && facility.facilityType === 'govt_ulo')
    case 'vth':
      return facility.category === 'vth' || (facility.category === 'community' && facility.facilityType === 'university_vth')
    case 'partner':
      return facility.category === 'partner'
    case 'community':
      return facility.category === 'community'
    case 'emergency':
      return Boolean(facility.emergency24x7)
    case 'lab':
      return Boolean(facility.isLab)
    default:
      return true
  }
}
