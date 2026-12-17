import { useEffect, useState } from 'react'
import { AlertCircle, Award, CheckCircle2, Clock, FileEdit, Image as ImageIcon, XCircle } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { BASELINE_DISEASE_CHAPTERS } from '../lib/handbookChaptersStore.js'
import {
  BOOK_CONTRIBUTIONS_UPDATED_EVENT,
  devAcceptLocalContribution,
  fetchMyBookContributions,
  getLocalUserContributions,
} from '../lib/bookContributionsStore.js'
import { contributionStatusInfo, formatCitation } from '../lib/suggestEditDraft.js'
import { refreshPointsFromServer } from '../lib/pointsStore.js'
import { isLocalContribution } from '../lib/contributorCredit.js'
import { isLocalTestBypassActive } from '../lib/devAccess.js'
import { localDigits } from '../lib/plural.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import './ContributorCredit.css'

const STATUS_ICONS = { accepted: CheckCircle2, pending: Clock, rejected: XCircle, needs_revision: AlertCircle }
const timeOf = (item) => Date.parse(item?.created_at || '') || 0

/**
 * PoultryMedix Handbook → My Contributions: every Suggest Edit passage (and case image) the user sent,
 * newest first, with its own review status. Opening the list syncs the real points balance
 * (points are added by the database trigger when a reviewer accepts an item).
 */
export default function MyContributionsPanel() {
  const { t, language } = useLanguage()
  const { profile, role, isDevGuest } = useUser()
  // TEMPORARY LOCAL-TEST BYPASS: Dev Guest can simulate a reviewer accepting a local item.
  const canDevAccept = Boolean(isDevGuest) && isLocalTestBypassActive()
  const [devAcceptMsg, setDevAcceptMsg] = useState('')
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
    if (userId && !isDevGuest) refreshPointsFromServer(supabase, { userId, language })
    window.addEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, refresh)
    return () => {
      active = false
      window.removeEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, refresh)
    }
  }, [userId, isDevGuest, language])

  const sorted = [...contributions].sort((a, b) => timeOf(b) - timeOf(a))
  const statuses = sorted.map((item) => contributionStatusInfo(item.status))
  const pendingCount = statuses.filter((s) => s.key === 'pending').length
  const earnedPts = statuses.reduce((sum, s) => sum + s.points, 0)
  const citeLabels = { page: t('contribCitePage'), para: t('contribCitePara'), line: t('contribCiteLine') }

  return (
    <section className="pmx-contrib-tracker" aria-label={t('handbookMyContributionsHeading')} data-hb="my-contributions-list">
      <div className="pmx-contrib-summary-bar">
        <span>
          <strong>{localDigits(sorted.length, language)}</strong> {t('handbookContribTotalLabel')}
        </span>
        <span>
          <strong>{localDigits(pendingCount, language)}</strong> {t('contribStatusPending')}
        </span>
        <span className="is-approved-metric">
          <Award size={14} aria-hidden="true" />
          <strong>+{localDigits(earnedPts, language)}</strong> {t('handbookContribPointsEarnedLabel')}
        </span>
      </div>

      {devAcceptMsg && <p className="pmx-contrib-empty" role="status">{devAcceptMsg}</p>}

      {loading ? (
        <p className="pmx-contrib-empty">{t('pleaseWait')}</p>
      ) : sorted.length === 0 ? (
        <p className="pmx-contrib-empty">{t('handbookMyContributionsEmpty')}</p>
      ) : (
        <ul className="pmx-contrib-list">
          {sorted.map((item, index) => {
            const status = statuses[index]
            const StatusIcon = STATUS_ICONS[status.key] || Clock
            const chapterTitle = item.chapter_title || (isBn
              ? (item.disease_title_bn || item.disease_title_en)
              : (item.disease_title_en || item.disease_title_bn))
            const where = [chapterTitle, item.section_label].filter(Boolean).join(' › ')
            const isImage = item.contribution_type === 'image'
            const citation = item.ref_title
              ? formatCitation({ refTitle: item.ref_title, refPage: item.ref_page, refPara: item.ref_para, refLine: item.ref_line }, citeLabels)
              : item.reference_source
            const suggested = item.suggested_text || (isImage ? '' : item.description)

            return (
              <li key={item.id} className="pmx-contrib-item dark:bg-gray-900 dark:border-gray-700" data-contrib-status={status.key}>
                <div className="pmx-contrib-item-head">
                  <div className="pmx-contrib-item-title">
                    {isImage ? <ImageIcon size={14} aria-hidden="true" /> : <FileEdit size={14} aria-hidden="true" />}
                    <strong>{where}</strong>
                    {isImage && (
                      <span className="pmx-contrib-type-tag">
                        {item.image_category === 'pm' ? t('handbookContribTypePmImg') : t('handbookContribTypeClinicalImg')}
                      </span>
                    )}
                  </div>
                  <span className={`pmx-contrib-status-badge pm-status-chip is-${status.tone}`}>
                    <StatusIcon size={12} aria-hidden="true" />
                    <span>{t(status.labelKey)}</span>
                  </span>
                </div>

                {item.passage_text && <p className="pmx-contrib-passage">“{item.passage_text}”</p>}
                {suggested && (
                  <p className="pmx-contrib-desc">
                    <span className="pmx-contrib-desc-label">{t('contribSuggestedLabel')}</span> {suggested}
                  </p>
                )}
                {isImage && item.description && <p className="pmx-contrib-desc">{item.description}</p>}
                <div className="pmx-contrib-meta">
                  {citation && <span>{t('handbookRefSourceShort')}: {citation}</span>}
                  {item.created_at && <span>{new Date(item.created_at).toLocaleDateString()}</span>}
                  {status.points > 0
                    ? <span className="pm-points-chip">+{status.points}</span>
                    : status.key === 'pending' && <span className="pmx-contrib-points-muted">{t('contribPointsOnAcceptance')}</span>}
                </div>

                {canDevAccept && isLocalContribution(item) && status.key === 'pending' && item.contribution_type !== 'image' && (
                  <button
                    type="button"
                    className="pmx-credit-btn pmx-dev-accept-btn"
                    data-dev-accept={item.id}
                    onClick={() => {
                      const res = devAcceptLocalContribution(item.id, { role, language })
                      if (res.ok) setDevAcceptMsg(t('devAcceptDone'))
                    }}
                  >
                    <CheckCircle2 size={13} aria-hidden="true" />
                    <span>{t('devAcceptBtn')}</span>
                  </button>
                )}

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
