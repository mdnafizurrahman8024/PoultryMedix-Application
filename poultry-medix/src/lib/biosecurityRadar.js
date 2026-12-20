/**
 * Biosecurity radar + neighbour farm map: pure logic shared by the radar card and the map.
 * Mirrored by Flutter lib/features/farm/planner/biosecurity_radar.dart.
 * Every distance comes from SEPARATION_STANDARDS in provisionalLectureStandards.js.
 */
import { MILE_IN_METERS, SEPARATION_STANDARDS, SEPARATION_STANDARD_IDS } from './provisionalLectureStandards.js'

export const NEIGHBOR_FARM_TYPES = Object.freeze(['broiler', 'layer', 'breeder', 'hatchery', 'mixed'])
/** Display grid for registered farms that shared a precise pin: ~150 m, never the house itself. */
export const NEIGHBOR_BLUR_METERS = 150
const EARTH_RADIUS_M = 6371008.8

export function normalizeStandard(id) {
  return SEPARATION_STANDARD_IDS.includes(id) ? id : 'guide'
}

export function standardRings(id) {
  return SEPARATION_STANDARDS[normalizeStandard(id)].rings
}

/** Great-circle distance in metres; null for missing / out-of-range coordinates. */
export function haversineMeters(a, b) {
  const nums = [a?.lat, a?.lng, b?.lat, b?.lng].map(Number)
  if (!nums.every(Number.isFinite)) return null
  const [lat1, lng1, lat2, lng2] = nums
  if (Math.abs(lat1) > 90 || Math.abs(lat2) > 90 || Math.abs(lng1) > 180 || Math.abs(lng2) > 180) return null
  const toRad = (d) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function metersToMiles(m) {
  return Number.isFinite(m) ? m / MILE_IN_METERS : null
}

/** "850 m" below 1 km, else "1.2 km"; '' for bad input. */
export function formatMeters(m) {
  if (!Number.isFinite(m) || m < 0) return ''
  if (m < 1000) return `${Math.round(m)} m`
  return `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`
}

export function formatMiles(m) {
  const mi = metersToMiles(m)
  return mi == null || mi < 0 ? '' : `${mi.toFixed(mi < 10 ? 2 : 1)} mi`
}

/** Planner farm type → the radar's own-farm type (only Layer differs from meat birds). */
export function ownFarmType(plannerFarmType) {
  return String(plannerFarmType || '').toLowerCase() === 'layer' ? 'layer' : 'broiler'
}

/**
 * The ring that sets the minimum distance to a neighbour of this type, or null when the standard
 * has no figure for it. Broiler ↔ layer uses a 'cross' ring when the standard has one.
 */
export function separationRule(standardId, ownType, neighborType) {
  const rings = standardRings(standardId).filter((r) => r.meters)
  const type = NEIGHBOR_FARM_TYPES.includes(neighborType) ? neighborType : 'mixed'
  const cross = (ownType === 'broiler' && type === 'layer') || (ownType === 'layer' && type === 'broiler')
  if (cross) {
    const c = rings.find((r) => r.appliesTo.includes('cross'))
    if (c) return c
  }
  return rings.find((r) => r.appliesTo.includes(type)) || null
}

/** 'risk' (closer than the minimum), 'caution' (inside a min–max range), 'safe', or 'unknown'. */
export function classifyDistance(meters, rule) {
  if (!Number.isFinite(meters) || meters < 0 || !rule?.meters) return 'unknown'
  const { min, max } = rule.meters
  if (meters < min) return 'risk'
  if (Number.isFinite(max) && meters < max) return 'caution'
  return 'safe'
}

/** Snap a point to a ~gridM metre grid so a registered farm is never drawn on its house. */
export function blurPoint(lat, lng, gridM = NEIGHBOR_BLUR_METERS) {
  const la = Number(lat)
  const ln = Number(lng)
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null
  const g = Math.max(10, Number(gridM) || NEIGHBOR_BLUR_METERS)
  const dLat = g / 111320
  const snappedLat = Math.round(la / dLat) * dLat
  // Longitude step from the snapped latitude, so every point in a cell lands on the same spot.
  const dLng = g / (111320 * Math.max(0.2, Math.cos((snappedLat * Math.PI) / 180)))
  return { lat: snappedLat, lng: Math.round(ln / dLng) * dLng }
}

/**
 * Neighbours with distance + status, nearest first. Registered farms carry type null (not shared).
 * entries: [{ id, lat, lng, type, source: 'pin' | 'registered' }]
 */
export function rankNeighbors(center, entries, { standard, ownType } = {}) {
  const out = []
  for (const e of entries || []) {
    const meters = haversineMeters(center, e)
    if (meters == null) continue
    const rule = e.type ? separationRule(standard, ownType, e.type) : separationRule(standard, ownType, 'mixed')
    out.push({ ...e, meters, rule, status: classifyDistance(meters, rule) })
  }
  return out.sort((a, b) => a.meters - b.meters)
}

/** Radii (metres) to draw on the map for a standard: each ring's min (and max when a range). */
export function mapRingRadii(standardId) {
  const radii = []
  for (const r of standardRings(standardId)) {
    if (!r.meters) continue
    radii.push({ id: r.id, kind: r.kind, meters: r.meters.min, status: r.status, dashed: false })
    if (Number.isFinite(r.meters.max)) radii.push({ id: `${r.id}-max`, kind: r.kind, meters: r.meters.max, status: r.status, dashed: true })
  }
  return radii
}

/** Badge key for a figure: verified / BD lecture provisional / BD policy provisional / vet review. */
export function badgeKey(status, standardId) {
  if (status === 'verified') return 'fpBadgeVerified'
  if (status === 'needs_vet_review') return 'fpBadgeReview'
  return normalizeStandard(standardId) === 'policy' ? 'fpBadgePolicy' : 'fpBadgeLecture'
}

/** Ring value label: "≥ 500 m", "≥ 100–200 m", "≥ 0.5–1 mile (≈0.8–1.6 km)" or '' when none. */
export function ringValueLabel(ring, standardId) {
  if (!ring?.meters) return ''
  const { min, max } = ring.meters
  if (normalizeStandard(standardId) === 'lecture') {
    const mi = (m) => String(Math.round((m / MILE_IN_METERS) * 10) / 10)
    const km = (m) => (m / 1000 >= 10 ? Math.round(m / 1000) : Math.round(m / 100) / 10)
    return Number.isFinite(max)
      ? `≥ ${mi(min)}–${mi(max)} mile (≈${km(min)}–${km(max)} km)`
      : `≥ ${mi(min)} mile (≈${km(min)} km)`
  }
  const fmt = (m) => (m >= 1000 ? `${m / 1000} km` : `${m} m`)
  if (Number.isFinite(max)) {
    return min >= 1000 ? `≥ ${min / 1000}–${max / 1000} km` : `≥ ${min}–${max} m`
  }
  return `≥ ${fmt(min)}`
}

/** Farm types a registered farmer profile can carry (get_neighbor_farm_points returns these or null). */
export const REGISTERED_FARM_TYPES = Object.freeze(['broiler', 'layer', 'sonali', 'duck', 'mixed'])
export const NEIGHBOR_RPC_RADIUS_KM = 50

/** null / '' / non-numbers → NaN (Number(null) would be 0, a real coordinate). */
function toCoordinate(v) {
  return v == null || v === '' ? NaN : Number(v)
}

/** Rows of get_neighbor_farm_points (already ~150 m-blurred on the server, caller excluded) → map entries. */
export function registeredFromNeighborRows(rows) {
  const out = []
  ;(Array.isArray(rows) ? rows : []).forEach((row, i) => {
    const lat = toCoordinate(row?.latitude)
    const lng = toCoordinate(row?.longitude)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return
    const type = REGISTERED_FARM_TYPES.includes(row.farm_type) ? row.farm_type : null
    const count = Math.max(1, Math.trunc(Number(row.farm_count)) || 1)
    out.push({ id: `reg-${i}`, lat, lng, type, count, source: 'registered' })
  })
  return out
}

/**
 * Fallback for databases without get_neighbor_farm_points: rows of get_public_farm_location_points.
 * Precise (consented) points are blurred here and typeless; ~5 km cells within areaKm only add to a count.
 */
export function registeredFromLegacyRows(rows, center, own, areaKm = 10) {
  const points = []
  let areaFarms = 0
  ;(Array.isArray(rows) ? rows : []).forEach((row, i) => {
    const lat = toCoordinate(row?.latitude)
    const lng = toCoordinate(row?.longitude)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
    if (row.is_precise) {
      if (own && Math.abs(own.lat - lat) < 1e-6 && Math.abs(own.lng - lng) < 1e-6) return // the user's own farm
      const b = blurPoint(lat, lng)
      if (b) points.push({ id: `reg-${i}`, ...b, type: null, count: Math.max(1, Number(row.farm_count) || 1), source: 'registered' })
    } else {
      const km = (haversineMeters(center, { lat, lng }) ?? Infinity) / 1000
      if (km <= areaKm) areaFarms += Number(row.farm_count) || 0
    }
  })
  return { points, areaFarms }
}
