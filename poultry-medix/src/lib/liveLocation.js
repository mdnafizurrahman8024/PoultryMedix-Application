/**
 * Live location: where this phone or PC is now, for weather, the map and nearby places. On by default,
 * switched off in Settings (this device only). It never changes the farm pin or the address saved in the
 * profile, and it is kept in memory only. The Android app has the same rules (lib/data/live_location.dart).
 */
import { useSyncExternalStore } from 'react'
import { matchBangladeshLocationFromGeocode } from '../data/bangladeshLocations.js'
import { getProfileCoordinates, haversineKm, isFiniteCoordinatePair, reverseGeocode, roundCoordinate } from './geoLocation.js'

export const LIVE_LOCATION_KEY = 'poultrymedix_live_location_v1'
/** A new point counts as a move from this distance. */
export const LIVE_MOVE_KM = 1
/** A PC without GPS may only know its internet provider's city; such a point is worse than the saved one. */
export const LIVE_MAX_ACCURACY_M = 20000
/** Farther than this from the farm, the farm gets its own weather and its own nearby check. */
export const AWAY_FROM_FARM_KM = 10

/** 'ignore' (too rough or invalid), 'same' (not moved) or 'move'. */
export function judgePoint(previous, next) {
  if (!isFiniteCoordinatePair(next?.lat, next?.lng) || Number(next.accuracy) > LIVE_MAX_ACCURACY_M) return 'ignore'
  if (!previous) return 'move'
  return haversineKm(previous.lat, previous.lng, next.lat, next.lng) >= LIVE_MOVE_KM ? 'move' : 'same'
}

/** The live point when there is one, otherwise the saved pin or the centre of the saved area. */
export function currentCoordinates(profile, live) {
  if (live?.on && live.point) return { lat: live.point.lat, lng: live.point.lng, source: 'live', precise: true }
  return getProfileCoordinates(profile)
}

/** The saved farm pin when the user is now far from it, otherwise null. */
export function farmWhenAway(profile, live) {
  if (!live?.on || !live.point) return null
  const farm = getProfileCoordinates(profile)
  if (!farm?.precise) return null
  return haversineKm(farm.lat, farm.lng, live.point.lat, live.point.lng) >= AWAY_FROM_FARM_KM ? farm : null
}

function storage() {
  try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null }
}

const supported = () => typeof navigator !== 'undefined' && Boolean(navigator.geolocation)
let state = {
  on: storage()?.getItem(LIVE_LOCATION_KEY) !== 'off',
  status: 'waiting', // waiting | live | rough | denied | unavailable | off
  point: null, // { lat, lng, district, upazila }
}
if (!state.on) state = { ...state, status: 'off' }
const listeners = new Set()
let watchId = null
let users = 0

function set(patch) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

async function nameThePlace(point) {
  let payload = null
  // About 1 km is enough for the upazila name, so no exact point leaves the device by itself.
  try { payload = await reverseGeocode(roundCoordinate(point.lat, 2), roundCoordinate(point.lng, 2)) } catch { /* offline: matched from the point below */ }
  const place = matchBangladeshLocationFromGeocode({ address: payload?.address || {}, displayName: payload?.display_name || '', lat: point.lat, lon: point.lng })
  if (place.ok && state.point === point) set({ point: { ...point, district: place.district || '', upazila: place.upazila || '' } })
}

function onPosition({ coords }) {
  const next = { lat: roundCoordinate(coords.latitude, 4), lng: roundCoordinate(coords.longitude, 4), accuracy: coords.accuracy }
  const verdict = judgePoint(state.point, next)
  if (verdict === 'ignore') {
    if (!state.point) set({ status: 'rough' })
  } else if (verdict === 'move') {
    const point = { lat: next.lat, lng: next.lng, district: '', upazila: '' }
    set({ status: 'live', point })
    nameThePlace(point)
  } else if (state.status !== 'live') set({ status: 'live' })
}

function onError(error) {
  if (error?.code === 1) set({ status: 'denied', point: null })
  else if (!state.point) set({ status: 'unavailable' })
}

function watch() {
  const wanted = state.on && users > 0 && document.visibilityState !== 'hidden'
  if (wanted && watchId === null) {
    if (!supported()) return set({ status: 'unavailable' })
    watchId = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: false, timeout: 20000, maximumAge: 300000 })
  } else if (!wanted && watchId !== null) {
    navigator.geolocation.clearWatch(watchId)
    watchId = null
  }
  return undefined
}

/** Follows the position while a page that needs it is open and visible. Returns the stop function. */
export function followLiveLocation() {
  users += 1
  if (users === 1) document.addEventListener('visibilitychange', watch)
  watch()
  return () => {
    users -= 1
    if (users === 0) document.removeEventListener('visibilitychange', watch)
    watch()
  }
}

export function setLiveLocation(on) {
  try { storage()?.setItem(LIVE_LOCATION_KEY, on ? 'on' : 'off') } catch { /* private window: this visit only */ }
  set(on ? { on: true, status: 'waiting' } : { on: false, status: 'off', point: null })
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId)
    watchId = null
  }
  watch()
}

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const getLiveLocation = () => state

export function useLiveLocation() {
  return useSyncExternalStore(subscribe, getLiveLocation, getLiveLocation)
}
