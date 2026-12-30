/**
 * Map of vet hospitals: groups near points at low zoom and works out the road to one hospital.
 * Same rules as the phone app (lib/data/vet_map.dart); keep the two in step.
 *
 * The road comes from the public OpenStreetMap routers (the second one only when the first does not
 * answer). They are asked only when the user
 * presses "Show the way", with the two coordinates and nothing else. They are free shared servers:
 * move to an own router before many people use the app.
 */

const ROUTE_ENDPOINTS = ['https://routing.openstreetmap.de/routed-car/route/v1/driving', 'https://router.project-osrm.org/route/v1/driving']
const ROUTE_TIMEOUT_MS = 9 * 1000
const CLUSTER_CELL_PX = 58
export const CLUSTER_UNTIL_ZOOM = 10
export const COUNTRY_BOUNDS = [[20.6, 88.0], [26.65, 92.7]]

/** Only government offices are grouped: universities, partners and the chosen place stay visible. */
export function clusterFacilities(rows, zoom, selectedId = '') {
  const singles = []
  const cells = new Map()
  const scale = 256 * 2 ** Math.floor(zoom)
  for (const f of rows) {
    const grouped = zoom < CLUSTER_UNTIL_ZOOM && (f.category === 'govt' || f.category === 'osm') && f.id !== selectedId
    if (!grouped) {
      singles.push(f)
      continue
    }
    const sin = Math.sin((f.lat * Math.PI) / 180)
    const x = ((f.lng + 180) / 360) * scale
    const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale
    const key = `${Math.floor(x / CLUSTER_CELL_PX)}:${Math.floor(y / CLUSTER_CELL_PX)}`
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push(f)
  }
  const clusters = []
  for (const [key, list] of cells) {
    if (list.length === 1) singles.push(list[0])
    else {
      clusters.push({
        key,
        count: list.length,
        lat: list.reduce((sum, f) => sum + f.lat, 0) / list.length,
        lng: list.reduce((sum, f) => sum + f.lng, 0) / list.length,
      })
    }
  }
  return { singles, clusters }
}

/** Text key of one turn. */
export function stepKey(type = '', modifier = '') {
  if (type === 'depart') return 'vmStepStart'
  if (type === 'arrive') return 'vmStepArrive'
  if (/roundabout|rotary/.test(type)) return 'vmStepRound'
  if (modifier === 'uturn') return 'vmStepUturn'
  if (type === 'new name' || modifier === 'straight' || !modifier) return 'vmStepStraight'
  if (modifier.startsWith('slight')) return modifier.endsWith('left') ? 'vmStepSlightLeft' : 'vmStepSlightRight'
  return modifier.endsWith('left') ? 'vmStepLeft' : 'vmStepRight'
}

export function parseRoute(json) {
  const route = json?.code === 'Ok' ? json.routes?.[0] : null
  const points = (route?.geometry?.coordinates || []).map(([lng, lat]) => [lat, lng])
  if (points.length < 2) return null
  const steps = []
  for (const leg of route.legs || []) {
    for (const s of leg.steps || []) {
      const key = stepKey(s.maneuver?.type, s.maneuver?.modifier)
      const road = [s.name, s.ref].filter(Boolean).join(' · ')
      const last = steps[steps.length - 1]
      // Going straight on is not a turn: it only makes the last piece longer.
      if (key === 'vmStepStraight' && last) {
        last.meters += s.distance || 0
        if (!last.road) last.road = road
      } else steps.push({ key, road, meters: s.distance || 0 })
    }
  }
  return { km: route.distance / 1000, minutes: Math.max(1, Math.round(route.duration / 60)), points, steps }
}

export async function fetchRoute(from, to, { signal } = {}) {
  const pair = (p) => `${Number(p.lng).toFixed(5)},${Number(p.lat).toFixed(5)}`
  for (const endpoint of ROUTE_ENDPOINTS) {
    if (signal?.aborted) return null
    const controller = new AbortController()
    const stop = () => controller.abort()
    signal?.addEventListener('abort', stop, { once: true })
    const timer = setTimeout(stop, ROUTE_TIMEOUT_MS)
    try {
      const res = await fetch(`${endpoint}/${pair(from)};${pair(to)}?overview=simplified&geometries=geojson&steps=true`, { signal: controller.signal })
      const route = res.ok ? parseRoute(await res.json()) : null
      if (route) return route
    } catch {
      // the next server may answer
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
  }
  return null
}

const bnDigits = (text) => String(text).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])

export function formatRoad(km, language = 'en') {
  const bn = language === 'bn'
  if (km < 1) {
    const m = Math.max(10, Math.round(km * 100) * 10)
    return bn ? `${bnDigits(m)} মিটার` : `${m} m`
  }
  const value = km < 10 ? km.toFixed(1) : String(Math.round(km))
  return bn ? `${bnDigits(value)} কিমি` : `${value} km`
}

export function formatMinutes(minutes, language = 'en') {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (language === 'bn') return bnDigits([h && `${h} ঘণ্টা`, (m || !h) && `${m} মিনিট`].filter(Boolean).join(' '))
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ')
}
