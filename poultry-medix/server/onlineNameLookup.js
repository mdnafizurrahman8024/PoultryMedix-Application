/**
 * Online spelling / brand → generic suggestions for medicine names that are not in the Bangladesh
 * knowledge base. Sources (free, official, no key): US NLM RxNorm (approximate-term spelling match
 * and brand → ingredient links) and openFDA drug labels (exact brand / generic names).
 * Bangladesh DGDA has no public API, so it cannot be queried here.
 *
 * Results are suggestions for the user to accept or edit, labelled as US references. They never
 * become a withdrawal match on their own: a confirmed name is audited against the BD database.
 * Never throws; returns [] when the services are unreachable.
 */
const ALLOWED_HOSTS = new Set(['rxnav.nlm.nih.gov', 'api.fda.gov'])
const TIMEOUT_MS = 6_000
const CACHE_TTL_MS = 12 * 60 * 60 * 1000
const MAX_CACHE = 500
const cache = new Map()

async function getJson(url) {
  const target = new URL(url)
  if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) throw new Error(`Blocked host ${target.hostname}`)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetch(target, { headers: { accept: 'application/json', 'user-agent': 'PoultryMedix-name-lookup/1.0' }, signal: controller.signal })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`${target.hostname} returned ${response.status}`)
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

const titleCase = (value) => String(value || '').toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())

async function rxNormSuggestions(name) {
  const data = await getJson(`https://rxnav.nlm.nih.gov/REST/approximateTerm.json?term=${encodeURIComponent(name)}&maxEntries=8`)
  const ids = [...new Set((data?.approximateGroup?.candidate || []).filter((item) => item.name).map((item) => item.rxcui))].slice(0, 3)
  const results = await Promise.all(ids.map(async (rxcui) => {
    const properties = (await getJson(`https://rxnav.nlm.nih.gov/REST/rxcui/${rxcui}/properties.json`))?.properties
    if (!properties?.name) return null
    if (properties.tty === 'IN' || properties.tty === 'MIN') {
      return { name: titleCase(properties.name), kind: 'generic', genericNames: [titleCase(properties.name)], source: 'RxNorm (US NLM)' }
    }
    if (properties.tty === 'BN') {
      const related = await getJson(`https://rxnav.nlm.nih.gov/REST/rxcui/${rxcui}/related.json?tty=IN`)
      const generics = (related?.relatedGroup?.conceptGroup || []).flatMap((group) => group.conceptProperties || []).map((item) => titleCase(item.name))
      return { name: properties.name, kind: 'brand', genericNames: [...new Set(generics)].slice(0, 3), source: 'RxNorm (US NLM)' }
    }
    return null
  }))
  return results.filter(Boolean)
}

async function openFdaSuggestions(name) {
  const term = name.replace(/["\\]/g, '').trim()
  const data = await getJson(`https://api.fda.gov/drug/label.json?search=openfda.brand_name:"${encodeURIComponent(term)}"+openfda.generic_name:"${encodeURIComponent(term)}"&limit=3`)
  return (data?.results || []).flatMap((item) => {
    const brand = item.openfda?.brand_name?.[0]
    const generic = item.openfda?.generic_name?.[0]
    if (!generic) return []
    const isGeneric = brand ? generic.toLowerCase() === term.toLowerCase() : true
    return [{ name: isGeneric ? titleCase(generic) : brand, kind: isGeneric ? 'generic' : 'brand', genericNames: [titleCase(generic)], source: 'openFDA' }]
  })
}

export async function findOnlineNameSuggestions(rawName) {
  const name = String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  if (name.length < 3) return []
  const cacheKey = name.toLowerCase()
  const cached = cache.get(cacheKey)
  if (cached && cached.expires > Date.now()) return cached.value

  const [rxnorm, fda] = await Promise.allSettled([rxNormSuggestions(name), openFdaSuggestions(name)])
  if (rxnorm.status === 'rejected') console.warn('[name-lookup] RxNorm unavailable.', rxnorm.reason?.message)
  if (fda.status === 'rejected') console.warn('[name-lookup] openFDA unavailable.', fda.reason?.message)
  const merged = new Map()
  for (const item of [...(fda.status === 'fulfilled' ? fda.value : []), ...(rxnorm.status === 'fulfilled' ? rxnorm.value : [])]) {
    const id = `${item.kind}:${item.name.toLowerCase()}`
    if (!merged.has(id)) merged.set(id, { ...item, online: true })
  }
  const value = [...merged.values()].slice(0, 3)
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value)
  cache.set(cacheKey, { value, expires: Date.now() + CACHE_TTL_MS })
  return value
}
