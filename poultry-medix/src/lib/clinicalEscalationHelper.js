/**
 * Contextual Location Resolution, High-Risk Triage Escalation & ULO Maps Linking
 */

const HIGH_RISK_KEYWORDS = [
  'avian influenza',
  'bird flu',
  'hpai',
  'h5n1',
  'h9n2',
  'newcastle',
  'ranikhet',
  'fowl cholera',
  'pasteurella',
  'duck plague',
  'gumboro',
  'heat stroke',
  'severe heat stress',
  'hyperthermia',
  'বার্ড ফ্লু',
  'এভিয়ান ইনফ্লুয়েঞ্জা',
  'রানীক্ষেত',
  'ফাউল কলেরা',
  'তাপ-পীড়ন',
]

export function assessDiagnosisEscalation({
  topDisease = '',
  diagnosisSummary = '',
  symptoms = '',
  predictions = [],
  severity = '',
} = {}) {
  const sev = String(severity || '').trim().toLowerCase()
  const explicitCritical = sev === 'high' || sev === 'critical'

  const combinedText = [
    topDisease,
    diagnosisSummary,
    symptoms,
    ...(Array.isArray(predictions) ? predictions.slice(0, 2).map((p) => p?.disease || '') : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  const matchedKeyword = HIGH_RISK_KEYWORDS.find((kw) => combinedText.includes(kw)) || ''
  const isUrgent = Boolean(explicitCritical || matchedKeyword)

  let riskLevel = 'standard'
  if (explicitCritical || ['avian influenza', 'bird flu', 'hpai', 'h5n1', 'newcastle', 'ranikhet', 'fowl cholera'].some((k) => matchedKeyword.includes(k))) {
    riskLevel = 'critical'
  } else if (isUrgent) {
    riskLevel = 'high'
  }

  return {
    isUrgent,
    riskLevel,
    matchedKeyword,
  }
}

export function resolveFarmUpazilaDistrict({
  profileLocation = '',
  shedDistrict = '',
  shedUpazila = '',
  weatherCity = '',
  geoCity = '',
  fallback = '',
} = {}) {
  const clean = (val) => String(val || '').replace(/\s+/g, ' ').trim()
  if (clean(shedUpazila) && clean(shedDistrict)) {
    return `${clean(shedUpazila)}, ${clean(shedDistrict)}`
  }
  if (clean(profileLocation)) return clean(profileLocation)
  if (clean(geoCity)) return clean(geoCity)
  if (clean(shedDistrict)) return clean(shedDistrict)
  if (clean(weatherCity)) return clean(weatherCity)
  return fallback
}

/** Names the place only when it is known: a guessed district would send the farmer to the wrong office. */
export function buildUrgentUloAdvisoryText(detectedLocation = '', language = 'en') {
  const loc = String(detectedLocation || '').trim()
  if (language === 'bn') {
    return `জরুরি সতর্কতা: রোগের তীব্রতা বেশি হওয়ায় দ্রুত সরেজমিন পরীক্ষা প্রয়োজন। অনুগ্রহ করে অবিলম্বে ${loc ? `${loc}-এর` : 'আপনার'} উপজেলা প্রাণিসম্পদ কর্মকর্তা (ULO) বা উপজেলা ভেটেরিনারি হাসপাতালে যোগাযোগ করুন।`
  }
  return `High-Risk Alert: Immediate physical inspection recommended. Please contact your nearest Upazila Livestock Officer (ULO) / Upazila Veterinary Hospital${loc ? ` in ${loc}` : ''} immediately.`
}

export function buildUloGoogleMapsSearchUrl(detectedLocation = 'Bangladesh') {
  const loc = String(detectedLocation || 'Bangladesh').trim() || 'Bangladesh'
  return `https://www.google.com/maps/search/?api=1&query=Upazila+Livestock+Office+near+${encodeURIComponent(loc)}`
}

export async function detectBrowserGeoLocationLabel() {
  if (typeof window === 'undefined' || !navigator?.geolocation) return ''
  try {
    const coords = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve(pos.coords),
        reject,
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 600000 }
      )
    })
    if (!coords) return ''
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(coords.latitude)}&lon=${encodeURIComponent(coords.longitude)}`
    const resp = await fetch(url, { headers: { Accept: 'application/json' } })
    if (!resp.ok) return ''
    const payload = await resp.json().catch(() => null)
    const addr = payload?.address || {}
    const upazila = addr.suburb || addr.town || addr.county || addr.village || ''
    const district = addr.state_district || addr.city || addr.state || ''
    return [upazila, district].filter(Boolean).join(', ')
  } catch {
    return ''
  }
}
