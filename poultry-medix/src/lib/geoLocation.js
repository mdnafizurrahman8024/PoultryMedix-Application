/**
 * Precise location helpers: coordinate parsing (incl. Google Maps links), Nominatim search /
 * reverse geocoding (free, no API key), admin-centroid fallback, distance ranking and
 * privacy-safe display coordinates for public outbreak maps.
 */

import { resolveDistrictRecord, resolveUpazilaRecord } from '../data/bangladeshLocations.js'

export const LOCATION_SOURCES = ['map_pin', 'gps', 'admin_centroid']
export const BANGLADESH_CENTER = { lat: 23.685, lng: 90.3563 }
export const BANGLADESH_BOUNDS = { minLat: 20.3, maxLat: 26.85, minLng: 87.9, maxLng: 92.9 }

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org'
const COORD_DECIMALS = 6

export function isFiniteCoordinatePair(lat, lng) {
  const nLat = Number(lat)
  const nLng = Number(lng)
  return (
    lat !== null && lat !== '' && lng !== null && lng !== '' &&
    Number.isFinite(nLat) && Number.isFinite(nLng) &&
    nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180
  )
}

export function isWithinBangladesh(lat, lng) {
  const nLat = Number(lat)
  const nLng = Number(lng)
  return (
    isFiniteCoordinatePair(nLat, nLng) &&
    nLat >= BANGLADESH_BOUNDS.minLat && nLat <= BANGLADESH_BOUNDS.maxLat &&
    nLng >= BANGLADESH_BOUNDS.minLng && nLng <= BANGLADESH_BOUNDS.maxLng
  )
}

export function roundCoordinate(value, decimals = COORD_DECIMALS) {
  const factor = 10 ** decimals
  return Math.round(Number(value) * factor) / factor
}

export function formatCoordinatePair(lat, lng, decimals = 4) {
  if (!isFiniteCoordinatePair(lat, lng)) return ''
  return `Lat: ${Number(lat).toFixed(decimals)}, Lng: ${Number(lng).toFixed(decimals)}`
}

/**
 * Parses "24.3679, 88.6246", "24.3679 88.6246" or common Google Maps / OSM URL shapes:
 *   .../@24.3679,88.6246,15z   ...?q=24.3679,88.6246   ...!3d24.3679!4d88.6246
 *   ...?ll=24.3679,88.6246      ...#map=15/24.3679/88.6246   geo:24.3679,88.6246
 * Short links (maps.app.goo.gl) cannot be expanded in the browser; they return { shortLink: true }.
 */
export function parseCoordinateInput(raw = '') {
  const text = decodeURIComponent(String(raw || '').trim()).replace(/\s+/g, ' ')
  if (!text) return null

  if (/^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(text)) {
    return { shortLink: true }
  }

  const num = '(-?\\d{1,3}(?:\\.\\d+)?)'
  const patterns = [
    new RegExp(`!3d${num}!4d${num}`),
    new RegExp(`@${num},${num}`),
    new RegExp(`[?&](?:q|query|ll|center|destination|daddr|sll)=(?:loc:)?${num}\\s*,\\s*${num}`, 'i'),
    new RegExp(`#map=\\d+/${num}/${num}`),
    new RegExp(`^geo:${num},${num}`, 'i'),
    new RegExp(`^${num}\\s*[,; ]\\s*${num}$`),
  ]

  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match) {
      const lat = Number(match[1])
      const lng = Number(match[2])
      if (isFiniteCoordinatePair(lat, lng)) {
        return { lat: roundCoordinate(lat), lng: roundCoordinate(lng) }
      }
    }
  }
  return null
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  if (!isFiniteCoordinatePair(lat1, lng1) || !isFiniteCoordinatePair(lat2, lng2)) return Infinity
  const toRad = (deg) => (Number(deg) * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function formatDistanceKm(km, language = 'en') {
  if (!Number.isFinite(km)) return ''
  const value = km < 10 ? km.toFixed(1) : String(Math.round(km))
  if (language === 'bn') {
    const bnDigits = value.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)])
    return `≈ ${bnDigits} কিমি দূরে`
  }
  return `≈ ${value} km away`
}

/** Upazila centroid when known, else district centroid. */
export function resolveAdminCentroid(district = '', upazila = '') {
  const dist = resolveDistrictRecord(district)
  if (!dist) return null
  const upz = upazila ? resolveUpazilaRecord(dist.id, upazila) : null
  if (upz && isFiniteCoordinatePair(upz.lat, upz.lon)) {
    return { lat: upz.lat, lng: upz.lon, level: 'upazila' }
  }
  if (isFiniteCoordinatePair(dist.lat, dist.lon)) {
    return { lat: dist.lat, lng: dist.lon, level: 'district' }
  }
  return null
}

/**
 * Best known coordinates for a profile row: the saved pin / GPS point, else the upazila or
 * district centroid. Returns null when nothing can be resolved.
 */
export function getProfileCoordinates(profile) {
  if (!profile) return null
  if (isFiniteCoordinatePair(profile.latitude, profile.longitude)) {
    const source = LOCATION_SOURCES.includes(profile.location_source) ? profile.location_source : 'map_pin'
    return {
      lat: Number(profile.latitude),
      lng: Number(profile.longitude),
      source,
      precise: source !== 'admin_centroid',
    }
  }
  const centroid = resolveAdminCentroid(profile.district, profile.upazila)
  return centroid ? { lat: centroid.lat, lng: centroid.lng, source: 'admin_centroid', precise: false } : null
}

/** Coordinates of a free-text place such as "Rajshahi / BAU" via its first resolvable district. */
export function resolvePlaceTextCoordinates(placeText = '') {
  const parts = String(placeText || '').split(/[/,|·-]/).map((p) => p.trim()).filter(Boolean)
  for (const part of parts) {
    const centroid = resolveAdminCentroid(part)
    if (centroid) return centroid
  }
  return null
}

function hashSeed(seed = '') {
  let h = 2166136261
  for (const ch of String(seed)) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967295
}

/**
 * Privacy-safe coordinates for anything shown beyond the owner: snaps to a ~5 km grid and
 * adds a stable per-seed offset so the same farm does not reveal its exact spot.
 */
export function getPrivacySafeCoordinates(lat, lng, { seed = '', consented = false, gridDeg = 0.05 } = {}) {
  if (!isFiniteCoordinatePair(lat, lng)) return null
  if (consented) return { lat: Number(lat), lng: Number(lng), jittered: false }
  const snappedLat = Math.round(Number(lat) / gridDeg) * gridDeg
  const snappedLng = Math.round(Number(lng) / gridDeg) * gridDeg
  const offsetLat = (hashSeed(`${seed}:lat`) - 0.5) * gridDeg * 0.6
  const offsetLng = (hashSeed(`${seed}:lng`) - 0.5) * gridDeg * 0.6
  return {
    lat: roundCoordinate(snappedLat + offsetLat, 4),
    lng: roundCoordinate(snappedLng + offsetLng, 4),
    jittered: true,
  }
}

export async function searchPlaces(query, { signal, limit = 6 } = {}) {
  const clean = String(query || '').trim()
  if (clean.length < 2) return []
  const params = new URLSearchParams({
    q: clean,
    format: 'jsonv2',
    addressdetails: '1',
    limit: String(limit),
    countrycodes: 'bd',
    'accept-language': 'en,bn',
  })
  const res = await fetch(`${NOMINATIM_BASE}/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!res.ok) throw new Error('searchFailed')
  const rows = await res.json().catch(() => [])
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      id: String(row.place_id ?? `${row.lat},${row.lon}`),
      lat: Number(row.lat),
      lng: Number(row.lon),
      label: String(row.display_name || ''),
      type: String(row.type || row.category || ''),
    }))
    .filter((row) => isFiniteCoordinatePair(row.lat, row.lng))
}

export async function reverseGeocode(lat, lng, { signal } = {}) {
  if (!isFiniteCoordinatePair(lat, lng)) return null
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    format: 'json',
    zoom: '18',
    addressdetails: '1',
    'accept-language': 'en,bn',
  })
  const res = await fetch(`${NOMINATIM_BASE}/reverse?${params.toString()}`, {
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!res.ok) return null
  return res.json().catch(() => null)
}

export function getCurrentGpsPosition({ timeout = 12000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(Object.assign(new Error('unsupported'), { code: 'unsupported' }))
      return
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        lat: roundCoordinate(coords.latitude),
        lng: roundCoordinate(coords.longitude),
        accuracy: coords.accuracy,
      }),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 },
    )
  })
}
