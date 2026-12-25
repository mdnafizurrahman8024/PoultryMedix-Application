/**
 * PraniMedix, the parent brand of PoultryMedix: its public pages and contact address, and the
 * identity-check state of an account. Twin of the phone's lib/core/pranimedix.dart.
 */
export const PRANI_SITE = 'pranimedix.app'
export const PRANI_EMAIL = 'pranimedix@gmail.com'

/** Public page in the app language: Bangla at the root, English under /en/. */
export function praniPage(path, language) {
  return `https://${PRANI_SITE}${language === 'bn' ? '' : '/en'}${path}`
}

export function praniMail(subject = '', body = '') {
  const query = [subject && `subject=${encodeURIComponent(subject)}`, body && `body=${encodeURIComponent(body)}`].filter(Boolean).join('&')
  return `mailto:${PRANI_EMAIL}${query ? `?${query}` : ''}`
}

/**
 * 'none' (farmers are not checked) | 'pending' | 'verified' | 'rejected'.
 * Only the administrator's is_verified flag verifies an account, never the status text alone.
 */
export function verifyStateOf(role, profile) {
  if (!role || role === 'FARMER') return 'none'
  if (profile?.is_verified === true) return 'verified'
  return profile?.verification_status === 'rejected' ? 'rejected' : 'pending'
}

/** True when the profile holds no ID card / certificate file yet, so nobody can check it. */
export function verifyProofMissing(role, profile) {
  if (verifyStateOf(role, profile) !== 'pending') return false
  const path = role === 'REGISTERED_VET' ? profile?.bvc_certificate_url : profile?.student_id_card_url
  return !String(path || '').trim()
}
