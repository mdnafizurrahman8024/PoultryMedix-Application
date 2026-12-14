import { useState } from 'react'
import { FilterButton, FilterGroup, FilterSheet } from '../components/FilterSheet.jsx'
import { createPortal } from 'react-dom'
import { AlertTriangle, ExternalLink, Flame, Leaf, Megaphone, Share2, ShieldAlert, X } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import {
  GOVT_NOTICE_SEVERITIES,
  publishGovtNotice,
} from '../lib/noticesAndTipsStore.js'
import { useLanguage } from '../context/useLanguage.js'

export function NoticesTipsArchiveModal({
  isOpen,
  notices = [],
  tips = [],
  isHeatPriority = false,
  onShareItem,
  onClose,
}) {
  const { t, language } = useLanguage()
  const isBn = language === 'bn'
  const [tab, setTab] = useState('all')
  const [severity, setSeverity] = useState('all')
  const [topic, setTopic] = useState('all')
  const [sheetOpen, setSheetOpen] = useState(false)
  const closeSheet = () => setSheetOpen(false)

  if (!isOpen) return null

  const showNotices = tab === 'all' || tab === 'notices'
  const showTips = tab === 'all' || tab === 'tips'
  const shownNotices = notices.filter((notice) => severity === 'all' || (notice.severity || 'regulatory') === severity)
  const shownTips = tips.filter((tip) => topic === 'all' || (tip.tag || 'general') === topic)
  const shownCount = (showNotices ? shownNotices.length : 0) + (showTips ? shownTips.length : 0)
  const activeFilterCount = (tab !== 'all' ? 1 : 0) + (severity !== 'all' ? 1 : 0) + (topic !== 'all' ? 1 : 0)

  return createPortal(
    <div
      className="pmx-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section
        className="pmx-notices-archive-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pmx-archive-title"
      >
        <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
          <div>
            <span className="veterinary-kicker">{t('noticeLabel')}</span>
            <h2 id="pmx-archive-title">{t('viewAllNoticesTipsTitle')}</h2>
          </div>
          <button
            type="button"
            className="pmx-modal-close dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
            onClick={onClose}
            aria-label={t('close')}
          >
            <X size={18} />
          </button>
        </header>

        {/* Show / severity / topic in one Filter sheet (UI/UX redesign step 5). */}
        <div className="pm-filter-bar pmx-archive-filter-bar">
          <FilterButton count={activeFilterCount} onClick={() => setSheetOpen(true)} label={t('filterButton')} language={language} expanded={sheetOpen} />
          <span className="pm-filter-summary">{t('filterShowingCount', { count: isBn ? String(shownCount).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : shownCount })}</span>
        </div>
        <FilterSheet
          open={sheetOpen}
          onClose={closeSheet}
          title={t('filterNoticesTitle')}
          onReset={() => { setTab('all'); setSeverity('all'); setTopic('all') }}
          resetLabel={t('filterReset')}
          doneLabel={t('filterDone')}
          closeLabel={t('close')}
        >
          <FilterGroup
            label={t('filterShowLabel')}
            language={language}
            value={tab}
            onChange={setTab}
            options={[
              { value: 'all', label: t('notifFilterAll'), count: notices.length + tips.length },
              { value: 'notices', label: t('govtNoticesTabLabel'), count: notices.length },
              { value: 'tips', label: t('dailyTipsTabLabel'), count: tips.length },
            ]}
          />
          <FilterGroup
            label={t('noticeSeverityLabel')}
            language={language}
            value={severity}
            onChange={setSeverity}
            disabled={tab === 'tips'}
            options={['all', 'critical', 'regulatory', 'advisory'].map((value) => ({
              value,
              label: value === 'all' ? t('notifFilterAll') : t(`noticeSeverity.${value}`),
              count: value === 'all' ? notices.length : notices.filter((notice) => (notice.severity || 'regulatory') === value).length,
            }))}
          />
          <FilterGroup
            label={t('filterTipTopicLabel')}
            language={language}
            value={topic}
            onChange={setTopic}
            disabled={tab === 'notices'}
            options={['all', 'general', 'heat_stress', 'brooding', 'biosecurity'].map((value) => ({
              value,
              label: value === 'all' ? t('notifFilterAll') : t(`tipTagLabels.${value}`),
              count: value === 'all' ? tips.length : tips.filter((tip) => (tip.tag || 'general') === value).length,
            }))}
          />
        </FilterSheet>

        <div className="pmx-archive-scroll">
          {showNotices && (
            <section className="pmx-archive-group">
              <h3>{t('govtNoticesTabLabel')} ({shownNotices.length})</h3>
              <ul className="pmx-archive-list">
                {shownNotices.map((notice) => (
                  <li key={notice.id} className={`pmx-archive-card is-notice is-${notice.severity || 'regulatory'} dark:bg-gray-800 dark:border-gray-700`}>
                    <div className="pmx-archive-card-head">
                      <span className={`pmx-govt-sev-pill is-${notice.severity || 'regulatory'}`}>
                        <ShieldAlert size={12} aria-hidden="true" />
                        <span>{t(`noticeSeverity.${notice.severity || 'regulatory'}`, notice.severity)} · {notice.authority || 'DLS / DGDA'}</span>
                      </span>
                      <button
                        type="button"
                        className="pmx-notice-share-btn"
                        onClick={() => onShareItem?.(notice, true)}
                        aria-label={t('shareNoticeTipBtn')}
                      >
                        <Share2 size={13} aria-hidden="true" />
                        <span>{t('shareNoticeTipBtn')}</span>
                      </button>
                    </div>
                    <strong>{isBn ? (notice.title_bn || notice.title_en) : notice.title_en}</strong>
                    <p>{isBn ? (notice.body_bn || notice.body_en) : notice.body_en}</p>
                    <div className="pmx-archive-card-foot">
                      {notice.circular_url && (
                        <a href={notice.circular_url} target="_blank" rel="noopener noreferrer">
                          <ExternalLink size={12} aria-hidden="true" />
                          <span>{t('openCircularBtn')}</span>
                        </a>
                      )}
                      {notice.created_at && <time>{new Date(notice.created_at).toLocaleDateString()}</time>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {showTips && (
            <section className="pmx-archive-group">
              <h3>
                {t('dailyTipsTabLabel')} ({shownTips.length})
                {isHeatPriority && (
                  <span className="pmx-heat-priority-pill" style={{ marginLeft: '8px' }}>
                    <Flame size={11} aria-hidden="true" />
                    <span>{t('heatStressTipPriorityBadge')}</span>
                  </span>
                )}
              </h3>
              <ul className="pmx-archive-list">
                {shownTips.map((tip) => (
                  <li key={tip.id} className="pmx-archive-card dark:bg-gray-800 dark:border-gray-700">
                    <div className="pmx-archive-card-head">
                      <span className={`pmx-tip-tag-pill is-${tip.tag || 'general'}`}>
                        {tip.tag === 'heat_stress' ? <Flame size={11} aria-hidden="true" /> : <Leaf size={11} aria-hidden="true" />}
                        <span>{t(`tipTagLabels.${tip.tag || 'general'}`, tip.tag)}</span>
                      </span>
                      <button
                        type="button"
                        className="pmx-notice-share-btn"
                        onClick={() => onShareItem?.(tip, false)}
                        aria-label={t('shareNoticeTipBtn')}
                      >
                        <Share2 size={13} aria-hidden="true" />
                        <span>{t('shareNoticeTipBtn')}</span>
                      </button>
                    </div>
                    <strong>{isBn ? (tip.title_bn || tip.title_en) : tip.title_en}</strong>
                    <p>{isBn ? (tip.body_bn || tip.body_en) : tip.body_en}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </section>
    </div>,
    document.body
  )
}

export function PostGovtNoticeModal({
  isOpen,
  onClose,
  onPublished,
  isDevMode = false,
}) {
  const { t } = useLanguage()
  const [titleEn, setTitleEn] = useState('')
  const [titleBn, setTitleBn] = useState('')
  const [bodyEn, setBodyEn] = useState('')
  const [bodyBn, setBodyBn] = useState('')
  const [severity, setSeverity] = useState('regulatory')
  const [authority, setAuthority] = useState('DLS / DGDA')
  const [circularUrl, setCircularUrl] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  if (!isOpen) return null

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError('')

    let sessionUser
    try {
      const { data } = await supabase.auth.getUser()
      sessionUser = data?.user || null
    } catch {
      sessionUser = null
    }

    try {
      const res = await publishGovtNotice({
        supabaseClient: supabase,
        sessionUser,
        isDevMode,
        titleEn,
        titleBn,
        bodyEn,
        bodyBn,
        severity,
        authority,
        circularUrl,
      })

      if (!res.ok) {
        setError(res.error || t('pleaseWait'))
        setSubmitting(false)
        return
      }

      setTitleEn('')
      setTitleBn('')
      setBodyEn('')
      setBodyBn('')
      setCircularUrl('')
      setSubmitting(false)
      onPublished?.(res.notice)
      onClose()
    } catch (err) {
      setError(err?.message || t('pleaseWait'))
      setSubmitting(false)
    }
  }

  return createPortal(
    <div
      className="pmx-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose()
      }}
    >
      <section
        className="pmx-notices-archive-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700"
        style={{ width: 'min(540px, calc(100vw - 24px))' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pmx-post-govt-title"
      >
        <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
          <div>
            <span className="veterinary-kicker">
              <Megaphone size={12} style={{ display: 'inline', marginRight: 4 }} aria-hidden="true" />
              {t('postGovtNoticeAdminBadge')}
            </span>
            <h2 id="pmx-post-govt-title">{t('postGovtNoticeBtn')}</h2>
          </div>
          <button
            type="button"
            className="pmx-modal-close dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
            onClick={onClose}
            aria-label={t('close')}
          >
            <X size={18} />
          </button>
        </header>

        <form className="pmx-post-notice-form" onSubmit={handleSubmit}>
          <div className="pmx-post-notice-grid">
            <label className="pmx-field-stack">
              <span>{t('noticeAuthorityLabel')}</span>
              <input
                type="text"
                required
                value={authority}
                onChange={(e) => setAuthority(e.target.value)}
                placeholder="DLS / DGDA Bangladesh"
              />
            </label>
            <label className="pmx-field-stack">
              <span>{t('noticeSeverityLabel')}</span>
              <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
                {GOVT_NOTICE_SEVERITIES.map((sev) => (
                  <option key={sev} value={sev}>{t(`noticeSeverity.${sev}`, sev)}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="pmx-field-stack">
            <span>{t('noticeTitleEnLabel')} *</span>
            <input
              type="text"
              required
              value={titleEn}
              onChange={(e) => setTitleEn(e.target.value)}
              placeholder="e.g. Immediate Restriction on Antibiotic Residue Movement"
            />
          </label>
          <label className="pmx-field-stack">
            <span>{t('noticeTitleBnLabel')}</span>
            <input
              type="text"
              value={titleBn}
              onChange={(e) => setTitleBn(e.target.value)}
              placeholder="বাংলা শিরোনাম (ঐচ্ছিক)"
            />
          </label>

          <label className="pmx-field-stack">
            <span>{t('noticeBodyEnLabel')} *</span>
            <textarea
              rows={3}
              required
              value={bodyEn}
              onChange={(e) => setBodyEn(e.target.value)}
              placeholder="Full statutory directive or outbreak circular summary..."
            />
          </label>
          <label className="pmx-field-stack">
            <span>{t('noticeBodyBnLabel')}</span>
            <textarea
              rows={2}
              value={bodyBn}
              onChange={(e) => setBodyBn(e.target.value)}
              placeholder="বাংলা বিবরণ (ঐচ্ছিক)"
            />
          </label>

          <label className="pmx-field-stack">
            <span>{t('noticeCircularUrlLabel')}</span>
            <input
              type="url"
              value={circularUrl}
              onChange={(e) => setCircularUrl(e.target.value)}
              placeholder="https://dls.gov.bd/circular.pdf"
            />
          </label>

          {error && (
            <p className="pmx-checkout-error" role="alert">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}

          <div className="pmx-post-notice-actions">
            <button type="button" className="pmx-secondary-btn" onClick={onClose}>
              {t('cancel')}
            </button>
            <button type="submit" className="pmx-primary-submit-btn" disabled={submitting}>
              {submitting ? t('pleaseWait') : t('publishGovtNoticeSubmitBtn')}
            </button>
          </div>
        </form>
      </section>
    </div>,
    document.body
  )
}
