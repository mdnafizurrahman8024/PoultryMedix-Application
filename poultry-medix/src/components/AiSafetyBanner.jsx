import Icon from './Icon.jsx'
import { useLanguage } from '../context/useLanguage.js'

/**
 * "Veterinary Consulting Alert". Folded to one line (title + short summary) so the diagnosis form is
 * the first thing seen (UI/UX audit §5); the full text opens on click. The note role stays on it.
 */
export default function AiSafetyBanner() {
  const { t } = useLanguage()

  return (
    <details className="ai-safety-banner bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" role="note" aria-label={t('veterinaryConsultingAlertTitle')}>
      <summary>
        <Icon name="shield" size={19} />
        <span className="ai-safety-banner__summary">
          <strong>{t('veterinaryConsultingAlertTitle')}</strong>
          <span>{t('dxSafetySummary')}</span>
        </span>
      </summary>
      <p>{t('veterinaryConsultingAlert')}</p>
    </details>
  )
}
