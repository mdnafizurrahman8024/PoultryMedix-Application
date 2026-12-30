import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Ban, Calculator, Pill, Search, X } from 'lucide-react'
import { useLanguage } from '../context/useLanguage.js'
import { loadKnowledgeBaseSnapshot } from '../lib/knowledgeBase.js'
import { withdrawalFor } from '../lib/doseWithdrawal.js'
import { MEDICINE_CATEGORIES, buildMedicineList, filterMedicineList } from '../lib/medicineList.js'
import './MedicineList.css'

const toBnDigits = (s) => String(s).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])

/** Home card `formulary`, vet roles only: every medicine as a card, its details in a window. */
export default function MedicineList({ onCalculate }) {
  const { t, language } = useLanguage()
  const [kb, setKb] = useState(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [open, setOpen] = useState(null)
  const dialog = useRef(null)

  useEffect(() => {
    let active = true
    loadKnowledgeBaseSnapshot().then((data) => { if (active) setKb(data) }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
  }, [open])

  const all = useMemo(() => buildMedicineList(kb), [kb])
  const shown = useMemo(() => filterMedicineList(all, query, category), [all, query, category])
  const num = (value) => (language === 'bn' ? toBnDigits(value) : String(value))

  const wait = (m, tissue) => {
    const w = withdrawalFor(m.antimicrobial, tissue)
    if (w.status === 'zero') return t('mlZero')
    if (w.status === 'days' && w.days != null) return t('mlDays', { days: num(w.days) })
    if (w.blocksUse) return t('mlNotAllowed')
    return t('mlNoData')
  }
  const tags = (m) => (
    <span className="pm-ml-tags">
      {m.status === 'banned' && <em className="is-banned">{t('mlBanned')}</em>}
      {m.status === 'prescription_only' && <em className="is-rx">{t('mlRx')}</em>}
      {m.brands.some((b) => b.pending) && <em>{t('mlPending')}</em>}
      {m.differ && <em className="is-rx">{t('mlDiffer')}</em>}
    </span>
  )

  return (
    <section className="pm-ml" aria-labelledby="pm-ml-title">
      <header className="pm-ml-head">
        <span className="pm-ml-icon" aria-hidden="true"><Pill size={22} /></span>
        <div>
          <h2 id="pm-ml-title">{t('toolFormulary')}</h2>
          <p>{t('mlIntro')}</p>
        </div>
      </header>
      <label className="pm-ml-search">
        <Search size={17} aria-hidden="true" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('mlSearch')} aria-label={t('mlSearch')} />
      </label>
      <div className="pm-ml-chips" role="group" aria-label={t('mlGroups')}>
        {['', ...MEDICINE_CATEGORIES, 'banned'].map((id) => (
          <button key={id || 'all'} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>{t(`mlCat_${id || 'all'}`)}</button>
        ))}
      </div>
      {failed && <p className="pm-ml-note" role="alert">{t('dwcKbError')}</p>}
      {!kb && !failed && <p className="pm-ml-note">{t('pleaseWait')}</p>}
      {kb && <p className="pm-ml-note" role="status">{shown.length ? t('mlCount', { count: num(shown.length) }) : t('mlNone')}</p>}
      <ul className="pm-ml-grid">
        {shown.map((m) => (
          <li key={m.key}>
            <button type="button" className={`pm-ml-card${m.status === 'banned' ? ' is-banned' : ''}`} onClick={() => setOpen(m)}>
              <strong>{m.name}</strong>
              <small>{m.sub || t(`mlCat_${m.category}`)}</small>
              {m.status !== 'banned' && <span className="pm-ml-dose">{m.dose || t('mlNoDose')}</span>}
              {tags(m)}
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <dialog ref={dialog} className="pm-ml-dialog" aria-labelledby="pm-ml-name" onClose={() => setOpen(null)} onClick={(e) => { if (e.target === dialog.current) dialog.current.close() }}>
          <div className="pm-ml-window">
            <header>
              <div><h3 id="pm-ml-name">{open.name}</h3><small>{open.sub || t(`mlCat_${open.category}`)}</small></div>
              <button type="button" className="pm-ml-close" aria-label={t('close')} onClick={() => dialog.current.close()}><X size={18} aria-hidden="true" /></button>
            </header>
            {tags(open)}
            {open.status === 'banned' ? (
              <p className="pm-ml-alert is-banned" role="alert"><Ban size={18} aria-hidden="true" /> {t('mlBannedNote')}</p>
            ) : (
              <>
                <dl className="pm-ml-facts">
                  <div className="is-wide"><dt>{t('mlDose')}</dt><dd>{open.dose || t('mlNoDose')}</dd></div>
                  {open.antimicrobial && <div><dt>{t('mlMeat')}</dt><dd>{wait(open, 'meat')}</dd></div>}
                  {open.antimicrobial && <div><dt>{t('mlEggs')}</dt><dd>{wait(open, 'egg')}</dd></div>}
                  {open.use && <div className="is-wide"><dt>{t('mlUse')}</dt><dd>{open.use}</dd></div>}
                </dl>
                {open.differ && <p className="pm-ml-alert"><AlertTriangle size={18} aria-hidden="true" /> {t('mlDifferNote')}</p>}
                {open.brands.length > 0 && <h4>{t('mlBrands')}</h4>}
                <ul className="pm-ml-brands">
                  {open.brands.map((b, i) => (
                    <li key={i}>
                      <strong>{b.names.join(', ')}</strong>
                      <small>{[b.companies.join(', '), b.label !== open.name && !/^not stated/i.test(b.label) ? b.label : ''].filter(Boolean).join(' · ')}</small>
                      <span>{[b.dose, b.pack, b.price].filter(Boolean).join(' · ')}</span>
                    </li>
                  ))}
                </ul>
                {open.antimicrobial && onCalculate && (
                  <button type="button" className="pm-ml-calc" onClick={() => onCalculate(open.key)}><Calculator size={17} aria-hidden="true" /> {t('mlCalc')}</button>
                )}
              </>
            )}
            <p className="pm-ml-note">{t('mlFooter')}</p>
          </div>
        </dialog>
      )}
    </section>
  )
}
