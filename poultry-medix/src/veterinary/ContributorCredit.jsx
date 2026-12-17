import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Award, X } from 'lucide-react'
import { formatCredit } from '../lib/contributorCredit.js'
import { localDigits } from '../lib/plural.js'
import './ContributorCredit.css'

function formatCreditDate(value, language) {
  const time = Date.parse(value || '')
  if (!Number.isFinite(time)) return ''
  try {
    return new Date(time).toLocaleDateString(language === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  } catch {
    return new Date(time).toISOString().slice(0, 10)
  }
}

/** Who contributed: name (or the anonymous label) and only the fields the person chose to show. */
export function CreditPersonCard({ t, credit }) {
  const info = formatCredit(credit)
  const about = info.rows.find((row) => row.field === 'about')
  const lines = info.rows.filter((row) => row.field !== 'about')
  return (
    <div className="pmx-credit-person">
      <span className="pmx-credit-avatar" aria-hidden="true"><Award size={18} /></span>
      <div className="pmx-credit-person-text">
        <strong className={info.isAnonymous ? 'is-anonymous' : undefined} data-credit-line="name">{info.name || t('creditAnonymous')}</strong>
        {lines.map((row) => (
          <span key={row.field} className={`pmx-credit-line${row.field === 'role' ? ' is-role' : ''}`} data-credit-line={row.field}>
            {row.labelKey ? t(row.labelKey) : row.text}
          </span>
        ))}
        {about && <p className="pmx-credit-about" data-credit-line="about">{about.text}</p>}
      </div>
    </div>
  )
}

/** One accepted edit: accepted date, source and the change, under the contributor. */
export function CreditItemDetails({ t, language, item }) {
  const date = formatCreditDate(item.accepted_at, language)
  const page = String(item.ref_page || '').trim()
  const source = item.ref_title
    ? `${item.ref_title}${page ? ` · ${t('creditPageShort', { page: localDigits(page, language) })}` : ''}`
    : ''
  const passage = String(item.passage_text || '').trim()
  const suggested = String(item.suggested_text || '').trim()
  return (
    <div className="pmx-credit-item-details">
      {date && <span>{t('creditAcceptedOn', { date })}</span>}
      {source && <span>{t('creditSource', { ref: source })}</span>}
      {(passage || suggested) && (
        <p className="pmx-credit-change">
          {passage && suggested ? t('creditChange', { passage, suggested }) : (suggested || `“${passage}”`)}
        </p>
      )}
    </div>
  )
}

/** "Contributed by" sheet for one icon (all items at that anchor) or one footer row. */
export function CreditSheet({ t, language, items = [], onClose }) {
  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return createPortal(
    <div
      className="pmx-modal-backdrop pmx-credit-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section className="pmx-credit-sheet" role="dialog" aria-modal="true" aria-labelledby="pmx-credit-sheet-title" data-hb="credit-sheet">
        <header className="pmx-credit-sheet-head">
          <h3 id="pmx-credit-sheet-title"><Award size={16} aria-hidden="true" /> {t('creditSheetTitle')}</h3>
          <button type="button" className="pmx-modal-close" onClick={onClose} aria-label={t('close')} title={t('close')}>
            <X size={18} />
          </button>
        </header>
        <ul className="pmx-credit-sheet-list">
          {items.map((item) => (
            <li key={item.contribution_id} className="pmx-credit-sheet-item" data-credit-id={item.contribution_id}>
              <CreditPersonCard t={t} credit={item.credit} />
              <CreditItemDetails t={t} language={language} item={item} />
            </li>
          ))}
        </ul>
      </section>
    </div>,
    document.body
  )
}

/**
 * The inline credit icon. It holds NO text nodes (the count is drawn by CSS from data-count), is
 * contenteditable=false / user-select:none and carries data-hb-credit, so the reader's selection
 * offsets skip it (lib/contributorCredit.js textOffsetWithin).
 */
export function CreditIcon({ t, language, anchor, onOpen }) {
  const ids = anchor.items.map((item) => item.contribution_id).join(',')
  const count = anchor.items.length
  return (
    <button
      type="button"
      className="pmx-hb-credit-icon"
      data-hb-credit=""
      data-credit-ids={ids}
      data-count={count > 1 ? localDigits(count, language) : undefined}
      contentEditable={false}
      suppressContentEditableWarning
      aria-label={t('creditIconLabel')}
      title={t('creditIconLabel')}
      onMouseDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onOpen(anchor.items)
      }}
    >
      <Award size={14} aria-hidden="true" />
    </button>
  )
}

/** Bottom of a chapter: one row per accepted community edit (hidden when there are none). */
export function CreditFooter({ t, language, items = [], onOpen }) {
  if (!items.length) return null
  return (
    <section className="pmx-credit-footer" data-hb="credit-footer" aria-label={t('creditFooterHeading', { n: localDigits(items.length, language) })}>
      <p className="pmx-credit-subhead" role="heading" aria-level={4}><Award size={14} aria-hidden="true" /> {t('creditFooterHeading', { n: localDigits(items.length, language) })}</p>
      <ul>
        {items.map((item) => {
          const info = formatCredit(item.credit)
          return (
            <li key={item.contribution_id}>
              <button type="button" className="pmx-credit-footer-row" data-credit-id={item.contribution_id} onClick={() => onOpen([item])}>
                <span className={info.isAnonymous ? 'is-anonymous' : undefined}>{info.name || t('creditAnonymous')}</span>
                {item.section_label && <small>· {item.section_label}</small>}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
