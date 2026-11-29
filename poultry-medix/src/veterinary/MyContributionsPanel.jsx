import { useEffect, useState } from 'react'
import { AlertCircle, Award, CheckCircle2, Clock, FileEdit, Image as ImageIcon } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { BASELINE_DISEASE_CHAPTERS } from '../lib/handbookChaptersStore.js'
import {
  BOOK_CONTRIBUTIONS_UPDATED_EVENT,
  fetchMyBookContributions,
  getContributionStatusMeta,
  getLocalUserContributions,
} from '../lib/bookContributionsStore.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'

export default function MyContributionsPanel() {
  const { t, language } = useLanguage()
  const { profile } = useUser()
  const isBn = language === 'bn'
  const userId = profile?.id || ''

  const [contributions, setContributions] = useState(() => getLocalUserContributions(userId))
  const [loading, setLoading] = useState(Boolean(supabase && userId))

  useEffect(() => {
    let active = true

    async function refresh() {
      const list = await fetchMyBookContributions(supabase, userId, BASELINE_DISEASE_CHAPTERS)
      if (active) {
        setContributions(list)
        setLoading(false)
      }
    }

    refresh()
    window.addEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, refresh)
    return () => {
      active = false
      window.removeEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, refresh)
    }
  }, [userId])

  const approvedCount = contributions.filter((c) => c.status === 'approved').length
  const pendingCount = contributions.filter((c) => c.status === 'pending').length
  const earnedPts = approvedCount * 5

  return (
    <section className="pmx-contrib-tracker" aria-label={t('handbookMyContributionsHeading')}>
      <div className="pmx-contrib-summary-bar">
        <span>
          <strong>{contributions.length}</strong> {t('handbookContribTotalLabel')}
        </span>
        <span>
          <strong>{pendingCount}</strong> {t('handbookStatusPending')}
        </span>
        <span className="is-approved-metric">
          <Award size={14} aria-hidden="true" />
          <strong>+{earnedPts}</strong> {t('handbookContribPointsEarnedLabel')}
        </span>
      </div>

      {loading ? (
        <p className="pmx-contrib-empty">{t('pleaseWait')}</p>
      ) : contributions.length === 0 ? (
        <p className="pmx-contrib-empty">{t('handbookMyContributionsEmpty')}</p>
      ) : (
        <ul className="pmx-contrib-list">
          {contributions.map((item) => {
            const meta = getContributionStatusMeta(item.status)
            const diseaseTitle = isBn
              ? (item.disease_title_bn || item.disease_title_en)
              : (item.disease_title_en || item.disease_title_bn)

            const typeLabel = item.contribution_type === 'image'
              ? (item.image_category === 'pm' ? t('handbookContribTypePmImg') : t('handbookContribTypeClinicalImg'))
              : t('handbookContribTypeCorrection')

            const statusLabel = meta.key === 'approved'
              ? t('handbookStatusApprovedPts')
              : meta.key === 'needs_revision'
                ? t('handbookStatusNeedsRevision')
                : t('handbookStatusPending')

            return (
              <li key={item.id} className="pmx-contrib-item dark:bg-gray-900 dark:border-gray-700">
                <div className="pmx-contrib-item-head">
                  <div className="pmx-contrib-item-title">
                    {item.contribution_type === 'image'
                      ? <ImageIcon size={14} aria-hidden="true" />
                      : <FileEdit size={14} aria-hidden="true" />}
                    <strong>{diseaseTitle}</strong>
                    <span className="pmx-contrib-type-tag">{typeLabel}</span>
                  </div>
                  <span className={`pmx-contrib-status-badge is-${meta.badgeTone}`}>
                    {meta.key === 'approved' && <CheckCircle2 size={12} aria-hidden="true" />}
                    {meta.key === 'pending' && <Clock size={12} aria-hidden="true" />}
                    {meta.key === 'needs_revision' && <AlertCircle size={12} aria-hidden="true" />}
                    <span>{statusLabel}</span>
                  </span>
                </div>

                <p className="pmx-contrib-desc">{item.description}</p>
                <div className="pmx-contrib-meta">
                  <span>{t('handbookRefSourceShort')}: {item.reference_source}</span>
                  {item.created_at && (
                    <span>{new Date(item.created_at).toLocaleDateString()}</span>
                  )}
                </div>

                {item.admin_feedback && (
                  <div className="pmx-contrib-feedback dark:bg-gray-800 dark:border-gray-700">
                    <strong>{t('handbookReviewerFeedbackLabel')}:</strong> {item.admin_feedback}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
