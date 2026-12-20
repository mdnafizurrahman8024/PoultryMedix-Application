/**
 * Citation footer added to text copied or shared from the Handbook (all chapter sections, including
 * Farmer Guidelines & Biosecurity):
 *   Source: PoultryMedix Handbook | Chapter/Section: <chapter › section> | Page/Anchor: <ref> | Primary Ref: <ref>
 *   <content status>
 * Missing parts are left out (never "null" / "undefined"). A Primary Ref is shown only for a chapter
 * marked verified with a named reference; no chapter carries that metadata today, so every copy is
 * labelled provisional. Same rules as Android handbookCitation (lib/features/handbook/handbook_citation.dart).
 */

function clean(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text && text !== 'null' && text !== 'undefined' ? text : ''
}

/** True only when the chapter record itself says it was checked against a named primary source. */
export function isVerifiedChapter(chapter) {
  return clean(chapter?.verification_status).toLowerCase() === 'verified' && Boolean(clean(chapter?.primary_ref))
}

/** "crd#clinical_signs" from the chapter slug (or id) and the section key without its language. */
export function handbookAnchor(chapter, sectionKey) {
  const page = clean(chapter?.slug) || clean(chapter?.id)
  const section = clean(String(sectionKey ?? '').split(':')[0])
  if (page && section) return `${page}#${section}`
  return page || (section ? `#${section}` : '')
}

/**
 * The footer lines. statusLabels: { verified, provisional } in the reader's language.
 */
export function buildHandbookCitation({ chapterTitle, sectionLabel, anchor, chapter }, statusLabels = {}) {
  const verified = isVerifiedChapter(chapter)
  const place = [clean(chapterTitle), clean(sectionLabel)].filter(Boolean).join(' › ')
  const parts = ['Source: PoultryMedix Handbook']
  if (place) parts.push(`Chapter/Section: ${place}`)
  if (clean(anchor)) parts.push(`Page/Anchor: ${clean(anchor)}`)
  if (verified) parts.push(`Primary Ref: ${clean(chapter.primary_ref)}`)
  const status = clean(verified ? statusLabels.verified : statusLabels.provisional)
  return status ? `${parts.join(' | ')}\n${status}` : parts.join(' | ')
}

/** Selected text + a blank line + the footer. */
export function withHandbookCitation(text, citation) {
  const body = String(text ?? '').trim()
  const footer = clean(citation) ? String(citation).trim() : ''
  if (!body) return ''
  return footer ? `${body}\n\n— ${footer}` : body
}
