import { useState } from 'react'
import Icon from './Icon.jsx'
import { useLanguage } from '../context/useLanguage.js'
import { saveResearchConsent } from '../lib/medicineUseApi.js'

/** Settings row: may my answers be counted in research totals? Same choice as the sign-up question. */
export default function ResearchChoice({ on, isDevGuest, onChanged }) {
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function change() {
    setBusy(true)
    setFailed(false)
    const saved = isDevGuest || await saveResearchConsent(!on)
    setBusy(false)
    if (saved) onChanged(!on)
    else setFailed(true)
  }

  return (
    <div className="settings-row" data-settings="research">
      <Icon name="shield" size={18} />
      <span>{t('pmResearch')}<small>{t('pmResearchSub')}</small>{failed && <small role="alert">{t('pmResearchFailed')}</small>}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={t('pmResearch')} disabled={busy} className={`toggle-switch${on ? ' is-on' : ''}`} onClick={change}><span /></button>
    </div>
  )
}
