import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BookOpen,
  Bookmark,
  CheckCircle2,
  GraduationCap,
  HeartHandshake,
  Lock,
  MessageSquare,
  Pin,
  PlusCircle,
  Search,
  Send,
  ShieldCheck,
  Stethoscope,
  Trophy,
  Upload,
  Users,
  X,
  ZoomIn,
} from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { BASELINE_DISEASE_CHAPTERS, fetchDiseaseChaptersWithFallback } from '../lib/handbookChaptersStore.js'
import { readAttachmentAsDataUrl } from '../lib/bookingContextHelper.js'
import { validateBookContributionImageFile } from '../lib/bookContributionsStore.js'
import { toDbUserRole } from '../lib/roleAccessControl.js'
import {
  POULTRYMEDIX_VET_CIRCLE_UPDATED_EVENT,
  VET_CIRCLE_CATEGORIES,
  VET_CIRCLE_CHANNEL,
  addVetCircleComment,
  canAccessVetCircle,
  createVetCirclePost,
  filterVetCirclePosts,
  loadLocalVetCirclePosts,
  loadVetCircleBookmarks,
  pinExpertSolutionComment,
  toggleVetCircleBookmark,
} from '../lib/vetCircleStore.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import TrainingBoard from '../components/TrainingBoard.jsx'
import VetCircleWorkshops from './VetCircleWorkshops.jsx'
import VetCircleGrandRounds from './VetCircleGrandRounds.jsx'
import VetCircleMentorship from './VetCircleMentorship.jsx'
import './VetCircle.css'

export default function VetCircle({ onOpenHandbookChapter, onOpenSeminars, initialTab = 'feed' }) {
  const { t, language } = useLanguage()
  const { role, profile } = useUser()
  const isBn = language === 'bn'
  const allowed = canAccessVetCircle(role)
  const dbRole = toDbUserRole(role)
  const currentUserId = profile?.id || `local-${dbRole}`

  const [activeTab, setActiveTab] = useState(initialTab || 'feed')
  const [posts, setPosts] = useState(() => loadLocalVetCirclePosts())
  const [chapters, setChapters] = useState(BASELINE_DISEASE_CHAPTERS)
  const [bookmarksRev, setBookmarksRev] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false)
  const [expandedComments, setExpandedComments] = useState({})
  const [commentDrafts, setCommentDrafts] = useState({})
  const [composerOpen, setComposerOpen] = useState(false)
  const [lightboxSrc, setLightboxSrc] = useState('')

  // Post composer fields
  const [postCategory, setPostCategory] = useState(VET_CIRCLE_CATEGORIES[0])
  const [postTitle, setPostTitle] = useState('')
  const [postContent, setPostContent] = useState('')
  const [postFiles, setPostFiles] = useState([])
  const [postImagePreviews, setPostImagePreviews] = useState([])
  const [diseaseSearch, setDiseaseSearch] = useState('')
  const [linkedDiseaseId, setLinkedDiseaseId] = useState('')
  const [composerError, setComposerError] = useState('')
  const [submittingPost, setSubmittingPost] = useState(false)

  const bookmarkSet = useMemo(() => {
    void bookmarksRev
    return loadVetCircleBookmarks(currentUserId)
  }, [currentUserId, bookmarksRev])

  const chapterById = useMemo(
    () => new Map((chapters || []).map((c) => [c.id, c])),
    [chapters]
  )

  const filteredHandbookChoices = useMemo(() => {
    const q = diseaseSearch.trim().toLowerCase()
    if (!q) return chapters
    return chapters.filter((ch) =>
      String(ch.title_en || '').toLowerCase().includes(q)
      || String(ch.title_bn || '').toLowerCase().includes(q)
      || String(ch.category || '').toLowerCase().includes(q)
    )
  }, [chapters, diseaseSearch])

  const toastTimerRef = useRef(null)
  const [feedToast, setFeedToast] = useState('')

  function flashToast(msg) {
    setFeedToast(msg)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setFeedToast(''), 4000)
  }

  useEffect(() => {
    let active = true
    import('../lib/vetCircleStore.js').then(({ fetchVetCircleFeedWithFallback }) => {
      fetchVetCircleFeedWithFallback(supabase).then((rows) => {
        if (active && Array.isArray(rows)) setPosts(rows)
      })
    })
    fetchDiseaseChaptersWithFallback(supabase).then((list) => {
      if (active && Array.isArray(list) && list.length > 0) setChapters(list)
    })

    function handleSync() {
      setPosts(loadLocalVetCirclePosts())
      setBookmarksRev((r) => r + 1)
    }

    let bc = null
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(VET_CIRCLE_CHANNEL)
      bc.onmessage = handleSync
    }
    window.addEventListener(POULTRYMEDIX_VET_CIRCLE_UPDATED_EVENT, handleSync)

    return () => {
      active = false
      if (bc) bc.close()
      window.removeEventListener(POULTRYMEDIX_VET_CIRCLE_UPDATED_EVENT, handleSync)
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!composerOpen && !lightboxSrc) return undefined
    function onEsc(event) {
      if (event.key === 'Escape') {
        setComposerOpen(false)
        setLightboxSrc('')
      }
    }
    document.addEventListener('keydown', onEsc)
    return () => document.removeEventListener('keydown', onEsc)
  }, [composerOpen, lightboxSrc])

  const visiblePosts = useMemo(
    () =>
      filterVetCirclePosts({
        posts,
        query: searchQuery,
        category: selectedCategory,
        bookmarkedOnly,
        bookmarkSet,
        chapters,
      }),
    [posts, searchQuery, selectedCategory, bookmarkedOnly, bookmarkSet, chapters]
  )

  if (!allowed) {
    return (
      <section className="pmx-vet-circle-locked dark:bg-gray-800 dark:border-gray-700">
        <Lock size={26} aria-hidden="true" />
        <h2>{t('vetCircleTitle')}</h2>
        <p>{t('vetCircleRestrictedDesc')}</p>
        <p>{t('vetCircleRestrictedSeminarsHint')}</p>
        {onOpenSeminars && (
          <button type="button" className="pmx-vc-locked-seminars-btn" onClick={onOpenSeminars}>
            <GraduationCap size={16} aria-hidden="true" />
            <span>{t('notificationsOpenFreeSeminarsBtn')}</span>
          </button>
        )}
      </section>
    )
  }

  async function handleMultiImagePick(event) {
    const selected = Array.from(event.target.files || [])
    event.target.value = ''
    if (!selected.length) return
    setComposerError('')

    const acceptedFiles = []
    const previews = []
    for (const f of selected.slice(0, 6 - postFiles.length)) {
      const check = validateBookContributionImageFile(f, language)
      if (!check.ok) {
        setComposerError(check.error)
        continue
      }
      acceptedFiles.push(f)
      try {
        const url = await readAttachmentAsDataUrl(f)
        previews.push({ id: `${f.name}-${Date.now()}-${Math.random()}`, name: f.name, url })
      } catch {
        // Ignore preview read failure
      }
    }
    setPostFiles((prev) => [...prev, ...acceptedFiles].slice(0, 6))
    setPostImagePreviews((prev) => [...prev, ...previews].slice(0, 6))
  }

  async function handleCreatePostSubmit(event) {
    event.preventDefault()
    if (submittingPost) return
    setSubmittingPost(true)
    setComposerError('')

    const authorDisplay = profile?.full_name
      || (dbRole === 'reg_vet' ? 'Registered Veterinarian' : dbRole === 'intern_vet' ? 'Intern Veterinarian' : 'DVM Student')
    const authorMeta = profile?.bvc_reg_no || profile?.university_name || (dbRole === 'reg_vet' ? 'BVC Registered Vet' : 'Veterinary Member')

    try {
      const res = await createVetCirclePost({
        supabaseClient: supabase,
        role,
        authorId: currentUserId,
        authorName: authorDisplay,
        authorMeta,
        category: postCategory,
        title: postTitle,
        content: postContent,
        files: postFiles,
        previewDataUrls: postImagePreviews.map((p) => p.url),
        linkedDiseaseId: linkedDiseaseId || null,
        language,
      })

      if (!res.ok) {
        setComposerError(res.error || t('pleaseWait'))
        setSubmittingPost(false)
        return
      }

      setPostTitle('')
      setPostContent('')
      setPostFiles([])
      setPostImagePreviews([])
      setDiseaseSearch('')
      setLinkedDiseaseId('')
      setComposerOpen(false)
      setPosts(loadLocalVetCirclePosts())
      flashToast(t('vetCirclePostCreatedToast'))
    } catch (err) {
      setComposerError(err?.message || t('pleaseWait'))
    } finally {
      setSubmittingPost(false)
    }
  }

  async function handleSubmitComment(postId) {
    const draft = String(commentDrafts[postId] || '').trim()
    if (!draft) return
    const authorDisplay = profile?.full_name
      || (dbRole === 'reg_vet' ? 'Registered Veterinarian' : dbRole === 'intern_vet' ? 'Intern Veterinarian' : 'DVM Student')
    const authorMeta = profile?.bvc_reg_no || profile?.university_name || ''

    const res = await addVetCircleComment({
      supabaseClient: supabase,
      role,
      postId,
      authorId: currentUserId,
      authorName: authorDisplay,
      authorMeta,
      content: draft,
    })

    if (res.ok) {
      setCommentDrafts((prev) => ({ ...prev, [postId]: '' }))
      setExpandedComments((prev) => ({ ...prev, [postId]: true }))
      setPosts(loadLocalVetCirclePosts())
    }
  }

  async function handlePinComment(postId, commentId) {
    try {
      const res = await pinExpertSolutionComment({
        supabaseClient: supabase,
        postId,
        commentId,
        actorRole: role,
        actorId: currentUserId,
        isModerator: dbRole === 'reg_vet',
      })
      if (res.ok) {
        setPosts(loadLocalVetCirclePosts())
        flashToast(res.pinnedCommentId ? t('vetCirclePinnedToast') : t('vetCircleUnpinnedToast'))
      }
    } catch (err) {
      flashToast(err?.message || '')
    }
  }

  function renderAuthorBadge(authorRole) {
    const clean = toDbUserRole(authorRole)
    if (clean === 'reg_vet') {
      return (
        <span className="pmx-vc-regvet-badge">
          <ShieldCheck size={12} aria-hidden="true" />
          <span>{t('vetCircleRegVetBadge')}</span>
        </span>
      )
    }
    if (clean === 'intern_vet') {
      return <span className="pmx-vc-peer-badge is-intern">{t('roleInternVet')}</span>
    }
    return <span className="pmx-vc-peer-badge">{t('roleOptions.VET_STUDENT')}</span>
  }

  return (
    <section className="pmx-vet-circle-page dark:text-gray-100" aria-labelledby="vet-circle-heading">
      <header className="pmx-vc-header dark:bg-gray-800 dark:border-gray-700">
        <div className="pmx-vc-header-copy">
          <div className="pmx-vc-kicker-row">
            <span className="veterinary-kicker">
              <Users size={12} style={{ display: 'inline', marginRight: 4 }} aria-hidden="true" />
              {t('vetCircleEyebrow')}
            </span>
            <span className="pmx-vc-pointfree-pill">{t('vetCirclePointFreeBadge')}</span>
          </div>
          <h1 id="vet-circle-heading">{t('vetCircleTitle')}</h1>
          <p>{t('vetCircleSubtitle')}</p>
        </div>
        <button
          type="button"
          className="pmx-primary-submit-btn pmx-vc-create-btn"
          onClick={() => {
            setActiveTab('feed')
            setComposerError('')
            setComposerOpen(true)
          }}
        >
          <PlusCircle size={16} aria-hidden="true" />
          <span>{t('vetCircleCreatePostBtn')}</span>
        </button>
      </header>

      <nav className="pmx-vc-module-tabs dark:bg-gray-800 dark:border-gray-700" role="tablist" aria-label={t('vetCircleTitle')}>
        {[
          ['feed', MessageSquare, 'vcTabFeed'],
          ['workshops', GraduationCap, 'vcTabWorkshops'],
          ['rounds', Trophy, 'vcTabGrandRounds'],
          ['mentorship', HeartHandshake, 'vcTabMentorship'],
        ].map(([tabKey, TabIcon, labelKey]) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={activeTab === tabKey}
            className={`pmx-vc-module-tab${activeTab === tabKey ? ' is-active' : ''}`}
            onClick={() => setActiveTab(tabKey)}
          >
            <TabIcon size={15} aria-hidden="true" />
            <span>{t(labelKey)}</span>
          </button>
        ))}
      </nav>

      {activeTab === 'workshops' ? (
        <>
          <TrainingBoard />
          <VetCircleWorkshops flashToast={flashToast} />
        </>
      ) : activeTab === 'rounds' ? (
        <VetCircleGrandRounds flashToast={flashToast} />
      ) : activeTab === 'mentorship' ? (
        <VetCircleMentorship flashToast={flashToast} />
      ) : (
        <>
      <div className="pmx-vc-filters dark:bg-gray-800 dark:border-gray-700">
        <div className="pmx-vc-search-bar dark:bg-gray-900 dark:border-gray-700">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('vetCircleSearchPlaceholder')}
            aria-label={t('vetCircleSearchPlaceholder')}
          />
        </div>

        <div className="pmx-vc-filter-pills" role="group" aria-label={t('vetCircleCategoryFilterLabel')}>
          {['All', ...VET_CIRCLE_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              className={`pmx-vc-cat-pill${selectedCategory === cat ? ' is-active' : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat === 'All' ? t('notifFilterAll') : t(`vetCircleCategories.${cat}`, cat)}
            </button>
          ))}

          <button
            type="button"
            className={`pmx-vc-cat-pill is-bookmark-filter${bookmarkedOnly ? ' is-active' : ''}`}
            aria-pressed={bookmarkedOnly}
            onClick={() => setBookmarkedOnly((prev) => !prev)}
          >
            <Bookmark size={13} fill={bookmarkedOnly ? 'currentColor' : 'none'} aria-hidden="true" />
            <span>{t('vetCircleBookmarksFilterBtn')} ({bookmarkSet.size})</span>
          </button>
        </div>
      </div>

      {visiblePosts.length === 0 ? (
        <div className="pmx-vc-empty dark:bg-gray-800 dark:border-gray-700">
          <p>{t('vetCircleEmptyFeed')}</p>
        </div>
      ) : (
        <div className="pmx-vc-feed">
          {visiblePosts.map((post) => {
            const linkedChapter = post.linked_disease_id ? chapterById.get(post.linked_disease_id) : null
            const isBookmarked = bookmarkSet.has(post.id)
            const allComments = Array.isArray(post.comments) ? post.comments : []
            const pinnedComment = post.pinned_comment_id
              ? allComments.find((c) => c.id === post.pinned_comment_id)
              : null
            const remainingComments = allComments.filter((c) => c.id !== post.pinned_comment_id)
            const isCommentsOpen = Boolean(expandedComments[post.id])
            const canPinOnPost = post.author_id === currentUserId || dbRole === 'reg_vet'

            return (
              <article key={post.id} className="pmx-vc-post-card dark:bg-gray-800 dark:border-gray-700">
                <header className="pmx-vc-post-head">
                  <div className="pmx-vc-author-block">
                    <span className="pmx-vc-avatar-circle" aria-hidden="true">
                      <Stethoscope size={16} />
                    </span>
                    <div>
                      <div className="pmx-vc-author-name-row">
                        <strong>{post.author_name}</strong>
                        {renderAuthorBadge(post.author_role)}
                      </div>
                      <small>
                        {[post.author_meta, post.created_at ? new Date(post.created_at).toLocaleString() : ''].filter(Boolean).join(' · ')}
                      </small>
                    </div>
                  </div>

                  <div className="pmx-vc-post-head-right">
                    <span className="pmx-vc-topic-chip">
                      {t(`vetCircleCategories.${post.category}`, post.category)}
                    </span>
                    <button
                      type="button"
                      className={`pmx-vc-bookmark-btn${isBookmarked ? ' is-saved' : ''}`}
                      aria-pressed={isBookmarked}
                      aria-label={t('vetCircleBookmarkBtn')}
                      onClick={() => {
                        toggleVetCircleBookmark(currentUserId, post.id)
                        setBookmarksRev((r) => r + 1)
                      }}
                    >
                      <Bookmark size={15} fill={isBookmarked ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </header>

                <h2 className="pmx-vc-post-title">{post.title}</h2>
                <p className="pmx-vc-post-content">{post.content}</p>

                {linkedChapter && (
                  <button
                    type="button"
                    className="pmx-vc-handbook-link-pill"
                    onClick={() => onOpenHandbookChapter?.(linkedChapter.id)}
                  >
                    <BookOpen size={14} aria-hidden="true" />
                    <span>
                      {t('vetCircleLinkedDiseaseLabel')}:{' '}
                      <strong>{isBn ? (linkedChapter.title_bn || linkedChapter.title_en) : linkedChapter.title_en}</strong>
                    </span>
                  </button>
                )}

                {Array.isArray(post.image_urls) && post.image_urls.length > 0 && (
                  <div className="pmx-vc-image-strip">
                    {post.image_urls.map((imgUrl, idx) => (
                      <button
                        key={`${post.id}-img-${idx}`}
                        type="button"
                        className="pmx-vc-image-thumb"
                        onClick={() => setLightboxSrc(imgUrl)}
                        aria-label={post.title}
                      >
                        <img src={imgUrl} alt={post.title} />
                        <span className="pmx-vc-zoom-pip" aria-hidden="true">
                          <ZoomIn size={13} />
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Pinned Expert Solution highlighted at top of discussion */}
                {pinnedComment && (
                  <div className="pmx-vc-expert-pin-box dark:bg-emerald-950/35 dark:border-emerald-700">
                    <div className="pmx-vc-expert-pin-head">
                      <span className="pmx-vc-expert-solution-tag">
                        <CheckCircle2 size={13} aria-hidden="true" />
                        <span>{t('vetCircleExpertSolutionLabel')}</span>
                      </span>
                      <div className="pmx-vc-author-name-row">
                        <strong>{pinnedComment.author_name}</strong>
                        {renderAuthorBadge(pinnedComment.author_role)}
                      </div>
                      {canPinOnPost && (
                        <button
                          type="button"
                          className="pmx-vc-pin-action-btn is-pinned"
                          onClick={() => handlePinComment(post.id, pinnedComment.id)}
                        >
                          <Pin size={12} aria-hidden="true" />
                          <span>{t('vetCircleUnpinBtn')}</span>
                        </button>
                      )}
                    </div>
                    <p>{pinnedComment.content}</p>
                  </div>
                )}

                <footer className="pmx-vc-post-footer dark:border-gray-700">
                  <button
                    type="button"
                    className="pmx-vc-toggle-comments-btn"
                    onClick={() => setExpandedComments((prev) => ({ ...prev, [post.id]: !prev[post.id] }))}
                  >
                    <MessageSquare size={15} aria-hidden="true" />
                    <span>
                      {allComments.length} {t('vetCircleCommentsCountUnit')}
                    </span>
                  </button>
                </footer>

                {isCommentsOpen && (
                  <div className="pmx-vc-comments-section dark:border-gray-700">
                    {remainingComments.length > 0 && (
                      <ul className="pmx-vc-comments-list">
                        {remainingComments.map((cmt) => {
                          const isRegVetComment = toDbUserRole(cmt.author_role) === 'reg_vet'
                          return (
                            <li key={cmt.id} className="pmx-vc-comment-item dark:bg-gray-900 dark:border-gray-700">
                              <div className="pmx-vc-comment-head">
                                <div className="pmx-vc-author-name-row">
                                  <strong>{cmt.author_name}</strong>
                                  {renderAuthorBadge(cmt.author_role)}
                                </div>
                                {canPinOnPost && isRegVetComment && (
                                  <button
                                    type="button"
                                    className="pmx-vc-pin-action-btn"
                                    onClick={() => handlePinComment(post.id, cmt.id)}
                                  >
                                    <Pin size={12} aria-hidden="true" />
                                    <span>{t('vetCirclePinSolutionBtn')}</span>
                                  </button>
                                )}
                              </div>
                              <p>{cmt.content}</p>
                            </li>
                          )
                        })}
                      </ul>
                    )}

                    <form
                      className="pmx-vc-comment-form"
                      onSubmit={(e) => {
                        e.preventDefault()
                        handleSubmitComment(post.id)
                      }}
                    >
                      <input
                        type="text"
                        value={commentDrafts[post.id] || ''}
                        onChange={(e) => setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))}
                        placeholder={t('vetCircleCommentPlaceholder')}
                      />
                      <button
                        type="submit"
                        className="pmx-primary-submit-btn"
                        disabled={!String(commentDrafts[post.id] || '').trim()}
                      >
                        <Send size={14} aria-hidden="true" />
                        <span>{t('vetCircleReplyBtn')}</span>
                      </button>
                    </form>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
        </>
      )}

      {/* Structured Create Post Modal */}
      {composerOpen && createPortal(
        <div
          className="pmx-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submittingPost) setComposerOpen(false)
          }}
        >
          <section
            className="pmx-vc-composer-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vc-composer-title"
          >
            <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
              <div>
                <span className="veterinary-kicker">{t('vetCirclePointFreeBadge')}</span>
                <h2 id="vc-composer-title">{t('vetCircleCreatePostBtn')}</h2>
              </div>
              <button
                type="button"
                className="pmx-modal-close dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
                onClick={() => setComposerOpen(false)}
                aria-label={t('close')}
              >
                <X size={18} />
              </button>
            </header>

            <form className="pmx-vc-composer-form" onSubmit={handleCreatePostSubmit}>
              <label className="pmx-field-stack">
                <span>{t('vetCirclePostCategoryLabel')}</span>
                <select value={postCategory} onChange={(e) => setPostCategory(e.target.value)}>
                  {VET_CIRCLE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{t(`vetCircleCategories.${cat}`, cat)}</option>
                  ))}
                </select>
              </label>

              <label className="pmx-field-stack">
                <span>{t('vetCirclePostTitleLabel')} *</span>
                <input
                  type="text"
                  required
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder={t('vetCirclePostTitlePlaceholder')}
                />
              </label>

              <label className="pmx-field-stack">
                <span>{t('vetCirclePostContentLabel')} *</span>
                <textarea
                  rows={4}
                  required
                  value={postContent}
                  onChange={(e) => setPostContent(e.target.value)}
                  placeholder={t('vetCirclePostContentPlaceholder')}
                />
              </label>

              <div className="pmx-field-stack">
                <span>{t('vetCircleLinkHandbookOptionalLabel')}</span>
                <input
                  type="search"
                  value={diseaseSearch}
                  onChange={(e) => setDiseaseSearch(e.target.value)}
                  placeholder={t('vetCircleSearchHandbookPlaceholder')}
                />
                <select
                  value={linkedDiseaseId}
                  onChange={(e) => setLinkedDiseaseId(e.target.value)}
                  aria-label={t('vetCircleLinkHandbookOptionalLabel')}
                >
                  <option value="">{t('vetCircleNoHandbookLinkOption')}</option>
                  {filteredHandbookChoices.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      [{ch.category}] {isBn ? (ch.title_bn || ch.title_en) : ch.title_en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pmx-field-stack">
                <span>{t('vetCircleMultiImageLabel')}</span>
                <label className="pmx-hb-upload-drop dark:bg-gray-800 dark:border-gray-700">
                  <Upload size={16} aria-hidden="true" />
                  <span>{t('vetCircleUploadImagesHint')}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleMultiImagePick}
                  />
                </label>
                {postImagePreviews.length > 0 && (
                  <div className="pmx-vc-preview-row">
                    {postImagePreviews.map((pv, idx) => (
                      <div key={pv.id} className="pmx-vc-preview-tile">
                        <img src={pv.url} alt={pv.name} />
                        <button
                          type="button"
                          aria-label={t('close')}
                          onClick={() => {
                            setPostImagePreviews((p) => p.filter((_, i) => i !== idx))
                            setPostFiles((p) => p.filter((_, i) => i !== idx))
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {composerError && <p className="pmx-hb-form-error" role="alert">{composerError}</p>}

              <div className="pmx-hb-modal-footer">
                <button type="button" className="pmx-secondary-btn" onClick={() => setComposerOpen(false)}>
                  {t('cancel')}
                </button>
                <button type="submit" className="pmx-primary-submit-btn" disabled={submittingPost}>
                  {submittingPost ? t('pleaseWait') : t('vetCirclePublishPostBtn')}
                </button>
              </div>
            </form>
          </section>
        </div>,
        document.body
      )}

      {lightboxSrc && createPortal(
        <div
          className="pmx-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setLightboxSrc('')
          }}
        >
          <section className="pmx-hb-lightbox-card dark:bg-gray-900 dark:border-gray-700" role="dialog" aria-modal="true">
            <header className="pmx-modal-header">
              <strong>{t('vetCircleTitle')}</strong>
              <button type="button" className="pmx-modal-close" onClick={() => setLightboxSrc('')} aria-label={t('close')}>
                <X size={18} />
              </button>
            </header>
            <div className="pmx-hb-lightbox-body">
              <img src={lightboxSrc} alt="" />
            </div>
          </section>
        </div>,
        document.body
      )}

      {feedToast && (
        <div className="points-toast" role="status">{feedToast}</div>
      )}
    </section>
  )
}

