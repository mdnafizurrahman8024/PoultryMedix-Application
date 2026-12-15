// First-run language: Bangla for people in Bangladesh, English otherwise. A language the user picked
// (saved by the EN / বাংলা switch) always wins; this only runs when nothing is saved.
// Same rule in the Android app.

const DHAKA_TIME_ZONE = 'Asia/Dhaka'
const DHAKA_OFFSET_MINUTES = -360 // Date#getTimezoneOffset() for UTC+6

/**
 * @param {object} env
 * @param {string[]} [env.languages]   browser languages, e.g. navigator.languages
 * @param {string}   [env.timeZone]    IANA zone, e.g. Intl.DateTimeFormat().resolvedOptions().timeZone
 * @param {number}   [env.timezoneOffset] new Date().getTimezoneOffset()
 * @returns {'bn' | 'en'}
 */
export function detectDefaultLanguage({ languages = [], timeZone = '', timezoneOffset = null } = {}) {
  for (const entry of languages) {
    const lang = String(entry || '').toLowerCase()
    if (lang.startsWith('bn') || lang.endsWith('-bd')) return 'bn'
  }
  if (timeZone === DHAKA_TIME_ZONE) return 'bn'
  if (timezoneOffset === DHAKA_OFFSET_MINUTES) return 'bn'
  return 'en'
}

function readSafely(read, fallback) {
  try {
    return read() ?? fallback
  } catch {
    return fallback
  }
}

/** Reads the browser's languages and time zone and applies detectDefaultLanguage. */
export function detectBrowserDefaultLanguage() {
  const languages = typeof navigator === 'undefined'
    ? []
    : (navigator.languages?.length ? navigator.languages : [navigator.language])
  const timeZone = readSafely(() => Intl.DateTimeFormat().resolvedOptions().timeZone, '')
  const timezoneOffset = readSafely(() => new Date().getTimezoneOffset(), null)
  return detectDefaultLanguage({ languages, timeZone, timezoneOffset })
}
