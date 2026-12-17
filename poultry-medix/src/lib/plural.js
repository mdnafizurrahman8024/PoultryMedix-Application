/**
 * Small shared number helpers for user-facing counts (the Android app follows the
 * same rules):
 * - English has a singular form for exactly 1 ("1 photo", "2 photos"); Bangla uses one form
 *   ("১টি ছবি", "২টি ছবি"), so Bangla always reads the base key.
 * - Bangla shows Bengali digits.
 */
const BN_DIGITS = '০১২৩৪৫৬৭৮৯'

/** "12" → "১২" in Bangla; unchanged in English. */
export function localDigits(value, language = 'en') {
  const text = String(value ?? '')
  return language === 'bn' ? text.replace(/\d/g, (d) => BN_DIGITS[Number(d)]) : text
}

/** True when English needs the singular form for this count. */
export function isSingular(n, language = 'en') {
  return language !== 'bn' && Number(n) === 1
}

/**
 * Translation key for a count: `${baseKey}One` for exactly 1 in English, otherwise the base key
 * (which holds the plural English form and the only Bangla form). Example: suggestEditSubmit /
 * suggestEditSubmitOne.
 */
export function pluralKey(baseKey, n, language = 'en') {
  return isSingular(n, language) ? `${baseKey}One` : baseKey
}

/** Picks the English word form for a count: plural(1, 'clip', 'clips') → 'clip'. */
export function plural(n, one, other, language = 'en') {
  return isSingular(n, language) ? one : other
}
