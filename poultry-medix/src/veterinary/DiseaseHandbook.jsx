import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Award,
  BookOpen,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Download,
  FileEdit,
  Globe,
  Highlighter,
  ImagePlus,
  Info,
  ListTree,
  Lock,
  Printer,
  Search,
  ShieldCheck,
  StickyNote,
  Stethoscope,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import {
  BASELINE_DISEASE_CHAPTERS,
  HANDBOOK_CATEGORIES,
  fetchDiseaseChaptersWithFallback,
  filterHandbookChapters,
  isClinicalHandbookUnlocked,
} from '../lib/handbookChaptersStore.js'
import {
  HANDBOOK_ANNOTATIONS_UPDATED_EVENT,
  HIGHLIGHT_COLORS,
  buildStudyNotesMarkdown,
  buildStudyNotesPrintHtml,
  deleteHighlightAnnotation,
  loadHandbookAnnotations,
  resolveAnnotationUserId,
  splitTextWithAnnotations,
  toggleChapterBookmark,
  upsertHighlightAnnotation,
} from '../lib/handbookAnnotationsStore.js'
import {
  CONTRIBUTION_ENTRY_TYPES,
  submitBookContribution,
  validateBookContributionImageFile,
} from '../lib/bookContributionsStore.js'
import {
  canSyncHandbookToRx,
  requestHandbookRxSync,
} from '../lib/supervisedRxStore.js'
import { requestTelemedicineReferral } from '../lib/uloDirectory.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import './DiseaseHandbook.css'

const FONT_SCALES = [0.92, 1, 1.12, 1.24]

function AnnotatedTextBlock({
  chapterId,
  sectionKey,
  sectionLabel,
  lang,
  text,
  highlights,
  onSelectExistingHighlight,
  noteLabel,
}) {
  const scopedHighlights = useMemo(
    () => (highlights || []).filter(
      (h) => h.diseaseId === chapterId && h.sectionKey === `${sectionKey}:${lang}`
    ),
    [highlights, chapterId, sectionKey, lang]
  )

  const segments = useMemo(
    () => splitTextWithAnnotations(text, scopedHighlights),
    [text, scopedHighlights]
  )

  return (
    <p
      className="pmx-hb-annotatable-p"
      data-ann-disease={chapterId}
      data-ann-section={`${sectionKey}:${lang}`}
      data-ann-label={sectionLabel}
      data-ann-lang={lang}
    >
      {segments.map((seg, idx) => {
        const ann = seg.annotation
        if (!ann) return <span key={idx}>{seg.text}</span>
        return (
          <mark
            key={`${ann.id}-${idx}`}
            data-hl-id={ann.id}
            className={`pmx-hb-mark is-${ann.color}${ann.bold ? ' is-bold' : ''}${ann.underline ? ' is-underline' : ''}`}
            onClick={(event) => {
              event.stopPropagation()
              const rect = event.currentTarget.getBoundingClientRect()
              onSelectExistingHighlight(ann, rect)
            }}
            title={ann.note || undefined}
          >
            {seg.text}
            {ann.note && (
              <span
                className="pmx-hb-mark-note-pip"
                aria-label={noteLabel}
                title={ann.note}
              >
                <StickyNote size={11} aria-hidden="true" />
              </span>
            )}
          </mark>
        )
      })}
    </p>
  )
}

export default function DiseaseHandbook({ onConsultVet, onSendToRxBuilder, initialChapterId = '' }) {
  const { t, language, setLanguage } = useLanguage()
  const { role, profile } = useUser()
  const isBn = language === 'bn'
  const clinicalUnlocked = isClinicalHandbookUnlocked(role)
  const canSyncToRx = canSyncHandbookToRx(role)
  const annotationUserId = resolveAnnotationUserId(profile)

  const [chaptersRaw, setChaptersRaw] = useState(BASELINE_DISEASE_CHAPTERS)
  const [searchQuery, setSearchQuery] = useState('')
  const [fontScaleIdx, setFontScaleIdx] = useState(1)
  const [activeChapterId, setActiveChapterId] = useState(initialChapterId || BASELINE_DISEASE_CHAPTERS[0]?.id || '')
  const [collapsedCats, setCollapsedCats] = useState({})
  const [mobileTocOpen, setMobileTocOpen] = useState(false)
  const [chapterTabMap, setChapterTabMap] = useState({})
  const [lightboxImage, setLightboxImage] = useState(null)

  // Local-first annotations state backed by localStorage
  const [annotationsRev, setAnnotationsRev] = useState(0)
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false)
  const [floatingToolbar, setFloatingToolbar] = useState(null)
  const [toolbarNoteOpen, setToolbarNoteOpen] = useState(false)
  const [toolbarNoteText, setToolbarNoteText] = useState('')
  const [toolbarBold, setToolbarBold] = useState(false)
  const [toolbarUnderline, setToolbarUnderline] = useState(false)
  const [toolbarColor, setToolbarColor] = useState('yellow')

  // Community contribution modal (+5 Points)
  const [contribTargetDisease, setContribTargetDisease] = useState(null)
  const [contribEntryType, setContribEntryType] = useState('correction')
  const [contribDescription, setContribDescription] = useState('')
  const [contribReference, setContribReference] = useState('')
  const [contribFile, setContribFile] = useState(null)
  const [contribImagePreview, setContribImagePreview] = useState('')
  const [contribError, setContribError] = useState('')
  const [contribSubmitting, setContribSubmitting] = useState(false)
  const [contribToast, setContribToast] = useState('')

  const isProgramScrollRef = useRef(false)
  const programScrollTimerRef = useRef(null)
  const streamContainerRef = useRef(null)
  const floatingToolbarRef = useRef(null)
  const selectionDebounceRef = useRef(null)
  const toastTimerRef = useRef(null)

  const annotationsState = useMemo(() => {
    void annotationsRev
    return loadHandbookAnnotations(annotationUserId)
  }, [annotationUserId, annotationsRev])

  useEffect(() => {
    function onUpdated(event) {
      if (!event?.detail?.userId || event.detail.userId === annotationUserId) {
        setAnnotationsRev((rev) => rev + 1)
      }
    }
    window.addEventListener(HANDBOOK_ANNOTATIONS_UPDATED_EVENT, onUpdated)
    return () => window.removeEventListener(HANDBOOK_ANNOTATIONS_UPDATED_EVENT, onUpdated)
  }, [annotationUserId])

  useEffect(() => {
    let active = true
    fetchDiseaseChaptersWithFallback(supabase).then((list) => {
      if (active && Array.isArray(list) && list.length > 0) {
        setChaptersRaw(list)
      }
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!initialChapterId) return undefined
    isProgramScrollRef.current = true
    const timer = window.setTimeout(() => {
      document.getElementById(`hb-chapter-${initialChapterId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      if (programScrollTimerRef.current) clearTimeout(programScrollTimerRef.current)
      programScrollTimerRef.current = window.setTimeout(() => {
        isProgramScrollRef.current = false
      }, 650)
    }, 80)
    return () => window.clearTimeout(timer)
  }, [initialChapterId])

  const visibleChapters = useMemo(
    () => filterHandbookChapters(chaptersRaw, searchQuery, role),
    [chaptersRaw, searchQuery, role]
  )

  const effectiveActiveChapterId = visibleChapters.some((ch) => ch.id === activeChapterId)
    ? activeChapterId
    : (visibleChapters[0]?.id || '')

  const chaptersByCategory = useMemo(() => {
    return HANDBOOK_CATEGORIES.map((cat) => ({
      ...cat,
      items: visibleChapters.filter((ch) => ch.category === cat.id),
    })).filter((grp) => grp.items.length > 0)
  }, [visibleChapters])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || visibleChapters.length === 0) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (isProgramScrollRef.current) return
        const topMost = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (topMost?.target?.dataset?.chapterId) {
          setActiveChapterId(topMost.target.dataset.chapterId)
        }
      },
      { rootMargin: '-14% 0px -68% 0px', threshold: 0.05 }
    )

    visibleChapters.forEach((ch) => {
      const el = document.getElementById(`hb-chapter-${ch.id}`)
      if (el) observer.observe(el)
    })

    return () => {
      observer.disconnect()
      if (programScrollTimerRef.current) clearTimeout(programScrollTimerRef.current)
    }
  }, [visibleChapters])

  useEffect(() => {
    if (!lightboxImage && !mobileTocOpen && !notesDrawerOpen && !contribTargetDisease) return undefined
    function handleEsc(event) {
      if (event.key === 'Escape') {
        setLightboxImage(null)
        setMobileTocOpen(false)
        setNotesDrawerOpen(false)
        setContribTargetDisease(null)
      }
    }
    document.addEventListener('keydown', handleEsc)
    return () => document.removeEventListener('keydown', handleEsc)
  }, [lightboxImage, mobileTocOpen, notesDrawerOpen, contribTargetDisease])

  // Detect mouse or touch text selections inside annotatable chapter paragraphs
  useEffect(() => {
    function evaluateSelection() {
      if (contribTargetDisease || lightboxImage) return
      const sel = window.getSelection?.()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return
      const range = sel.getRangeAt(0)
      const selectedText = sel.toString()
      if (!selectedText || selectedText.trim().length < 2) return

      const startEl = range.startContainer.nodeType === 1
        ? range.startContainer
        : range.startContainer.parentElement
      const endEl = range.endContainer.nodeType === 1
        ? range.endContainer
        : range.endContainer.parentElement

      const startBlock = startEl?.closest?.('[data-ann-disease][data-ann-section]')
      const endBlock = endEl?.closest?.('[data-ann-disease][data-ann-section]')
      if (!startBlock || startBlock !== endBlock) return
      if (!streamContainerRef.current?.contains(startBlock)) return

      const preRange = document.createRange()
      preRange.selectNodeContents(startBlock)
      preRange.setEnd(range.startContainer, range.startOffset)
      const startOffset = preRange.toString().length
      const endOffset = startOffset + selectedText.length
      if (endOffset <= startOffset) return

      const rect = range.getBoundingClientRect()
      if (!rect || (rect.width === 0 && rect.height === 0)) return

      const diseaseId = startBlock.dataset.annDisease
      const matchedChapter = chaptersRaw.find((c) => c.id === diseaseId)
      const top = Math.max(12, rect.top - 58)
      const centerX = rect.left + rect.width / 2
      const left = Math.max(155, Math.min(window.innerWidth - 155, centerX))

      setFloatingToolbar({
        mode: 'create',
        diseaseId,
        diseaseTitleEn: matchedChapter?.title_en || '',
        diseaseTitleBn: matchedChapter?.title_bn || '',
        sectionKey: startBlock.dataset.annSection,
        sectionLabel: startBlock.dataset.annLabel || '',
        lang: startBlock.dataset.annLang || language,
        startOffset,
        endOffset,
        text: selectedText,
        top,
        left,
      })
      setToolbarBold(false)
      setToolbarUnderline(false)
      setToolbarColor('yellow')
      setToolbarNoteText('')
      setToolbarNoteOpen(false)
    }

    function scheduleEvaluate() {
      if (selectionDebounceRef.current) clearTimeout(selectionDebounceRef.current)
      selectionDebounceRef.current = setTimeout(evaluateSelection, 130)
    }

    function handleMouseDownOutside(event) {
      if (floatingToolbarRef.current?.contains(event.target)) return
      const hlTarget = event.target?.closest?.('[data-hl-id]')
      if (hlTarget) return
      const sel = window.getSelection?.()
      if (!sel || sel.isCollapsed) {
        setFloatingToolbar(null)
        setToolbarNoteOpen(false)
      }
    }

    document.addEventListener('selectionchange', scheduleEvaluate)
    document.addEventListener('mousedown', handleMouseDownOutside)
    return () => {
      document.removeEventListener('selectionchange', scheduleEvaluate)
      document.removeEventListener('mousedown', handleMouseDownOutside)
      if (selectionDebounceRef.current) clearTimeout(selectionDebounceRef.current)
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [chaptersRaw, contribTargetDisease, language, lightboxImage])

  function handleJumpToChapter(chapterId) {
    setActiveChapterId(chapterId)
    setMobileTocOpen(false)
    setNotesDrawerOpen(false)
    isProgramScrollRef.current = true
    if (programScrollTimerRef.current) clearTimeout(programScrollTimerRef.current)
    programScrollTimerRef.current = setTimeout(() => {
      isProgramScrollRef.current = false
    }, 550)
    const targetEl = document.getElementById(`hb-chapter-${chapterId}`)
    targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function toggleCategoryGroup(catId) {
    setCollapsedCats((prev) => ({ ...prev, [catId]: !prev[catId] }))
  }

  function setChapterTab(chapterId, tabId) {
    setChapterTabMap((prev) => ({ ...prev, [chapterId]: tabId }))
  }

  function handleConsultRegisteredVet(chapterTitle) {
    requestTelemedicineReferral({ concern: `${chapterTitle} — Veterinary Consultation` })
    if (typeof onConsultVet === 'function') {
      onConsultVet()
    }
  }

  function handleSendProtocolToRxBuilder(chapter) {
    requestHandbookRxSync({ chapter, language })
    if (typeof onSendToRxBuilder === 'function') {
      onSendToRxBuilder()
    } else if (typeof onConsultVet === 'function') {
      onConsultVet()
    }
  }

  function handleOpenExistingHighlight(ann, rect) {
    const top = Math.max(12, rect.top - 58)
    const centerX = rect.left + rect.width / 2
    const left = Math.max(155, Math.min(window.innerWidth - 155, centerX))
    setFloatingToolbar({
      mode: 'edit',
      id: ann.id,
      diseaseId: ann.diseaseId,
      diseaseTitleEn: ann.diseaseTitleEn,
      diseaseTitleBn: ann.diseaseTitleBn,
      sectionKey: ann.sectionKey,
      sectionLabel: ann.sectionLabel,
      lang: ann.lang || language,
      startOffset: ann.startOffset,
      endOffset: ann.endOffset,
      text: ann.text,
      top,
      left,
    })
    setToolbarColor(ann.color || 'yellow')
    setToolbarBold(Boolean(ann.bold))
    setToolbarUnderline(Boolean(ann.underline))
    setToolbarNoteText(ann.note || '')
    setToolbarNoteOpen(Boolean(ann.note))
  }

  function commitToolbarHighlight(overrides = {}, closeAfter = false) {
    if (!floatingToolbar) return
    const nextColor = overrides.color ?? toolbarColor
    const nextBold = overrides.bold ?? toolbarBold
    const nextUnderline = overrides.underline ?? toolbarUnderline
    const nextNote = overrides.note ?? toolbarNoteText

    const updated = upsertHighlightAnnotation(annotationUserId, {
      id: floatingToolbar.mode === 'edit' ? floatingToolbar.id : undefined,
      diseaseId: floatingToolbar.diseaseId,
      diseaseTitleEn: floatingToolbar.diseaseTitleEn,
      diseaseTitleBn: floatingToolbar.diseaseTitleBn,
      sectionKey: floatingToolbar.sectionKey,
      sectionLabel: floatingToolbar.sectionLabel,
      startOffset: floatingToolbar.startOffset,
      endOffset: floatingToolbar.endOffset,
      text: floatingToolbar.text,
      color: nextColor,
      bold: nextBold,
      underline: nextUnderline,
      note: nextNote,
      lang: floatingToolbar.lang,
    })

    const savedMatch = updated.highlights.find(
      (h) =>
        h.diseaseId === floatingToolbar.diseaseId &&
        h.sectionKey === floatingToolbar.sectionKey &&
        h.startOffset === floatingToolbar.startOffset &&
        h.endOffset === floatingToolbar.endOffset
    )
    if (savedMatch && !closeAfter) {
      setFloatingToolbar((prev) => (prev ? { ...prev, mode: 'edit', id: savedMatch.id } : null))
    }

    if (closeAfter) {
      window.getSelection?.()?.removeAllRanges?.()
      setFloatingToolbar(null)
      setToolbarNoteOpen(false)
    }
  }

  function handleDeleteFloatingHighlight() {
    if (floatingToolbar?.id) {
      deleteHighlightAnnotation(annotationUserId, floatingToolbar.id)
    }
    window.getSelection?.()?.removeAllRanges?.()
    setFloatingToolbar(null)
    setToolbarNoteOpen(false)
  }

  function handleExportStudyNotes(mode = 'print') {
    const userName = profile?.full_name || ''
    if (mode === 'print') {
      const html = buildStudyNotesPrintHtml({ annotations: annotationsState, language, userName })
      const printWin = window.open('', '_blank', 'noopener,noreferrer')
      if (printWin) {
        printWin.document.open()
        printWin.document.write(html)
        printWin.document.close()
        printWin.focus()
        printWin.print()
        return
      }
    }
    const md = buildStudyNotesMarkdown({ annotations: annotationsState, language, userName })
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `poultrymedix-study-notes-${new Date().toISOString().slice(0, 10)}.md`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function openContributionModal(chapter, defaultType = 'correction') {
    setContribTargetDisease(chapter)
    setContribEntryType(defaultType)
    setContribDescription('')
    setContribReference('')
    setContribFile(null)
    setContribImagePreview('')
    setContribError('')
  }

  function handleContributionFileChange(event) {
    const file = event.target.files?.[0] || null
    if (!file) {
      setContribFile(null)
      setContribImagePreview('')
      return
    }
    const check = validateBookContributionImageFile(file, language)
    if (!check.ok) {
      setContribError(check.error)
      setContribFile(null)
      setContribImagePreview('')
      return
    }
    setContribError('')
    setContribFile(file)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setContribImagePreview(reader.result)
    }
    reader.readAsDataURL(file)
  }

  async function handleSubmitContribution(event) {
    event.preventDefault()
    if (!contribTargetDisease || contribSubmitting) return
    setContribSubmitting(true)
    setContribError('')

    const result = await submitBookContribution({
      supabaseClient: supabase,
      userId: profile?.id || '',
      disease: contribTargetDisease,
      entryType: contribEntryType,
      description: contribDescription,
      referenceSource: contribReference,
      file: contribFile,
      imageDataUrl: contribImagePreview || null,
      language,
    })

    setContribSubmitting(false)
    if (!result.ok) {
      setContribError(result.error || t('pleaseWait'))
      return
    }

    setContribTargetDisease(null)
    setContribToast(t('handbookContribSuccessToast'))
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setContribToast(''), 6500)
  }

  const fontScale = FONT_SCALES[fontScaleIdx] || 1
  const bookmarkList = Object.values(annotationsState.bookmarks || {})
  const totalNotesCount = bookmarkList.length + (annotationsState.highlights?.length || 0)

  const renderTocList = () => (
    <nav className="pmx-hb-toc-nav" aria-label={t('handbookTocHeading')}>
      {chaptersByCategory.length === 0 ? (
        <p className="pmx-hb-toc-empty">{t('handbookNoMatches')}</p>
      ) : (
        chaptersByCategory.map((group) => {
          const isOpen = !collapsedCats[group.id]
          return (
            <div key={group.id} className="pmx-hb-toc-group">
              <button
                type="button"
                className="pmx-hb-toc-cat-btn"
                aria-expanded={isOpen}
                onClick={() => toggleCategoryGroup(group.id)}
              >
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>{isBn ? group.labelBn : group.labelEn}</span>
                <small>{group.items.length}</small>
              </button>
              {isOpen && (
                <ul className="pmx-hb-toc-items">
                  {group.items.map((ch) => {
                    const active = ch.id === effectiveActiveChapterId
                    return (
                      <li key={ch.id}>
                        <button
                          type="button"
                          className={`pmx-hb-toc-link${active ? ' is-active' : ''}`}
                          aria-current={active ? 'location' : undefined}
                          onClick={() => handleJumpToChapter(ch.id)}
                        >
                          {isBn ? ch.title_bn : ch.title_en}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )
        })
      )}
    </nav>
  )

  return (
    <section className="pmx-handbook-shell dark:text-gray-100" aria-labelledby="handbook-page-title">
      <header className="pmx-hb-toolbar dark:bg-gray-800 dark:border-gray-700">
        <div className="pmx-hb-hero-row">
          <div className="pmx-hb-title-wrap">
            <span className="pmx-hb-icon-badge" aria-hidden="true">
              <BookOpen size={20} />
            </span>
            <div>
              <div className="pmx-hb-kicker-row">
                <span className="veterinary-kicker">{t('handbookEyebrow')}</span>
                <span className={`pmx-hb-role-badge ${clinicalUnlocked ? 'is-clinical' : 'is-farmer'}`}>
                  {clinicalUnlocked ? <Stethoscope size={12} /> : <ShieldCheck size={12} />}
                  <span>{clinicalUnlocked ? t('handbookClinicalRoleBadge') : t('handbookFarmerSafeBadge')}</span>
                </span>
              </div>
              <h1 id="handbook-page-title">{t('guidelinesTitle')}</h1>
              <p>{t('handbookSubtitle')}</p>
            </div>
          </div>

          <div className="pmx-hb-utility-controls">
            <button
              type="button"
              className="pmx-hb-tool-btn is-notes-trigger"
              onClick={() => setNotesDrawerOpen(true)}
            >
              <Highlighter size={15} aria-hidden="true" />
              <span>{t('handbookMyHighlightsBtn')}</span>
              {totalNotesCount > 0 && <strong className="pmx-hb-mini-count">{totalNotesCount}</strong>}
            </button>

            <button
              type="button"
              className="pmx-hb-tool-btn"
              onClick={() => setLanguage(isBn ? 'en' : 'bn')}
              aria-label={t('language')}
            >
              <Globe size={15} aria-hidden="true" />
              <span>EN / বাংলা · {language.toUpperCase()}</span>
            </button>

            <div className="pmx-hb-font-group" role="group" aria-label={t('handbookFontSizeLabel')}>
              <button
                type="button"
                className="pmx-hb-tool-btn"
                disabled={fontScaleIdx === 0}
                onClick={() => setFontScaleIdx((idx) => Math.max(0, idx - 1))}
                aria-label={t('handbookFontDecrease')}
              >
                A-
              </button>
              <button
                type="button"
                className="pmx-hb-tool-btn"
                disabled={fontScaleIdx === FONT_SCALES.length - 1}
                onClick={() => setFontScaleIdx((idx) => Math.min(FONT_SCALES.length - 1, idx + 1))}
                aria-label={t('handbookFontIncrease')}
              >
                A+
              </button>
            </div>
          </div>
        </div>

        <div className="pmx-hb-search-row">
          <div className="pmx-hb-search-box dark:bg-gray-900 dark:border-gray-700">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={clinicalUnlocked ? t('handbookSearchClinicalPlaceholder') : t('handbookSearchFarmerPlaceholder')}
              aria-label={t('handbookSearchLabel')}
            />
            {searchQuery && (
              <button
                type="button"
                className="pmx-hb-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label={t('close')}
              >
                ✕
              </button>
            )}
          </div>
          <span className="pmx-hb-count-pill">
            {visibleChapters.length} {t('handbookChaptersCountUnit')}
          </span>
        </div>
      </header>

      <div className="pmx-hb-book-layout">
        <aside className="pmx-hb-toc-sidebar dark:bg-gray-800 dark:border-gray-700" aria-label={t('handbookTocHeading')}>
          <div className="pmx-hb-toc-header">
            <ListTree size={16} aria-hidden="true" />
            <strong>{t('handbookTocHeading')}</strong>
          </div>
          {renderTocList()}
        </aside>

        <div
          ref={streamContainerRef}
          className="pmx-hb-article-stream"
          style={{ '--hb-font-scale': fontScale }}
        >
          {visibleChapters.length === 0 ? (
            <div className="pmx-hb-empty-card dark:bg-gray-800 dark:border-gray-700">
              <p>{t('handbookNoMatches')}</p>
            </div>
          ) : (
            visibleChapters.map((chapter) => {
              const catMeta = HANDBOOK_CATEGORIES.find((c) => c.id === chapter.category)
              const activeTab = chapterTabMap[chapter.id] || 'all'
              const showOverview = activeTab === 'all' || activeTab === 'overview'
              const showSigns = activeTab === 'all' || activeTab === 'clinical_signs'
              const showGallery = clinicalUnlocked
                ? (activeTab === 'all' || activeTab === 'gallery')
                : (activeTab === 'all' || activeTab === 'clinical_signs')
              const showTreatment = clinicalUnlocked
                ? (activeTab === 'all' || activeTab === 'treatment')
                : (activeTab === 'all' || activeTab === 'biosecurity')

              const isBookmarked = Boolean(annotationsState.bookmarks?.[chapter.id])

              const tabDefs = clinicalUnlocked
                ? [
                    ['all', 'handbookTabAll'],
                    ['overview', 'handbookTabOverview'],
                    ['clinical_signs', 'handbookTabSigns'],
                    ['gallery', 'handbookTabPmGallery'],
                    ['treatment', 'handbookTabTreatment'],
                  ]
                : [
                    ['all', 'handbookTabAll'],
                    ['overview', 'handbookTabOverview'],
                    ['clinical_signs', 'handbookTabSigns'],
                    ['biosecurity', 'handbookTabFarmerBiosecurity'],
                  ]

              return (
                <article
                  key={chapter.id}
                  id={`hb-chapter-${chapter.id}`}
                  data-chapter-id={chapter.id}
                  className="pmx-hb-chapter-card dark:bg-gray-800 dark:border-gray-700"
                >
                  <header className="pmx-hb-chapter-head">
                    <div className="pmx-hb-chapter-title-row">
                      <div>
                        <span className="pmx-hb-cat-chip">
                          {isBn ? catMeta?.labelBn : catMeta?.labelEn}
                        </span>
                        <h2>{isBn ? chapter.title_bn : chapter.title_en}</h2>
                      </div>
                      <button
                        type="button"
                        className={`pmx-hb-bookmark-btn${isBookmarked ? ' is-saved' : ''}`}
                        aria-pressed={isBookmarked}
                        aria-label={t('handbookBookmarkChapter')}
                        onClick={() => toggleChapterBookmark(annotationUserId, chapter)}
                      >
                        <Bookmark size={16} fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                        <span>{isBookmarked ? t('handbookBookmarkedLabel') : t('handbookBookmarkSaveLabel')}</span>
                      </button>
                    </div>

                    <div className="pmx-hb-chapter-tabs" role="tablist" aria-label={chapter.title_en}>
                      {tabDefs.map(([tabId, labelKey]) => (
                        <button
                          key={tabId}
                          type="button"
                          role="tab"
                          aria-selected={activeTab === tabId}
                          className={`pmx-hb-tab-pill${activeTab === tabId ? ' is-active' : ''}`}
                          onClick={() => setChapterTab(chapter.id, tabId)}
                        >
                          {t(labelKey)}
                        </button>
                      ))}
                    </div>
                  </header>

                  <div className="pmx-hb-chapter-body">
                    {showOverview && (
                      <section className="pmx-hb-section-block">
                        <h3>{t('handbookTabOverview')}</h3>
                        <AnnotatedTextBlock
                          chapterId={chapter.id}
                          sectionKey="overview"
                          sectionLabel={t('handbookTabOverview')}
                          lang={language}
                          text={isBn ? chapter.overview_bn : chapter.overview_en}
                          highlights={annotationsState.highlights}
                          onSelectExistingHighlight={handleOpenExistingHighlight}
                          noteLabel={t('handbookStickyNoteLabel')}
                        />
                        {clinicalUnlocked && (chapter.pathogenesis_en || chapter.pathogenesis_bn) && (
                          <div className="pmx-hb-pathogenesis-box dark:bg-gray-900 dark:border-gray-700">
                            <strong>{t('handbookPathogenesisHeading')}:</strong>
                            <AnnotatedTextBlock
                              chapterId={chapter.id}
                              sectionKey="pathogenesis"
                              sectionLabel={t('handbookPathogenesisHeading')}
                              lang={language}
                              text={isBn ? chapter.pathogenesis_bn : chapter.pathogenesis_en}
                              highlights={annotationsState.highlights}
                              onSelectExistingHighlight={handleOpenExistingHighlight}
                              noteLabel={t('handbookStickyNoteLabel')}
                            />
                          </div>
                        )}
                      </section>
                    )}

                    {showSigns && (
                      <section className="pmx-hb-section-block">
                        <h3>{t('handbookTabSigns')}</h3>
                        <AnnotatedTextBlock
                          chapterId={chapter.id}
                          sectionKey="clinical_signs"
                          sectionLabel={t('handbookTabSigns')}
                          lang={language}
                          text={isBn ? chapter.clinical_signs_bn : chapter.clinical_signs_en}
                          highlights={annotationsState.highlights}
                          onSelectExistingHighlight={handleOpenExistingHighlight}
                          noteLabel={t('handbookStickyNoteLabel')}
                        />
                      </section>
                    )}

                    {showGallery && (
                      <section className="pmx-hb-section-block">
                        {clinicalUnlocked && (chapter.pm_lesions_en || chapter.pm_lesions_bn) && (
                          <div className="pmx-hb-pm-summary">
                            <h3>{t('handbookPmLesionsHeading')}</h3>
                            <AnnotatedTextBlock
                              chapterId={chapter.id}
                              sectionKey="pm_lesions"
                              sectionLabel={t('handbookPmLesionsHeading')}
                              lang={language}
                              text={isBn ? chapter.pm_lesions_bn : chapter.pm_lesions_en}
                              highlights={annotationsState.highlights}
                              onSelectExistingHighlight={handleOpenExistingHighlight}
                              noteLabel={t('handbookStickyNoteLabel')}
                            />
                          </div>
                        )}

                        {chapter.gallery_images?.length > 0 && (
                          <div className="pmx-hb-gallery-wrap">
                            <h4>
                              {clinicalUnlocked
                                ? t('handbookSyncedGalleryTitle')
                                : t('handbookFarmerVisualGuideTitle')}
                            </h4>
                            <div className="pmx-hb-gallery-grid">
                              {chapter.gallery_images.map((img, idx) => (
                                <figure key={`${chapter.id}-img-${idx}`} className="pmx-hb-gallery-card dark:bg-gray-900 dark:border-gray-700">
                                  <button
                                    type="button"
                                    className="pmx-hb-gallery-thumb-btn"
                                    onClick={() => setLightboxImage({
                                      ...img,
                                      chapterTitle: isBn ? chapter.title_bn : chapter.title_en,
                                    })}
                                    aria-label={isBn ? (img.caption_bn || img.caption_en) : img.caption_en}
                                  >
                                    <img
                                      src={img.url}
                                      alt={isBn ? (img.caption_bn || img.caption_en) : img.caption_en}
                                    />
                                    <span className={`pmx-hb-media-type-badge is-${img.type}`}>
                                      {img.type === 'pm' ? t('handbookMediaPmTag') : t('handbookMediaClinicalTag')}
                                    </span>
                                    <span className="pmx-hb-zoom-hint" aria-hidden="true">
                                      <ZoomIn size={14} />
                                    </span>
                                  </button>
                                  <figcaption>
                                    <p>{isBn ? (img.caption_bn || img.caption_en) : img.caption_en}</p>
                                    <small>{t('handbookCreditLabel')}: {img.contributor_name || 'PoultryMedix'}</small>
                                  </figcaption>
                                </figure>
                              ))}
                            </div>
                          </div>
                        )}
                      </section>
                    )}

                    {showTreatment && (
                      <section className="pmx-hb-section-block">
                        <div className="pmx-hb-biosecurity-box dark:bg-gray-900 dark:border-gray-700">
                          <h3>{t('handbookTabFarmerBiosecurity')}</h3>
                          <AnnotatedTextBlock
                            chapterId={chapter.id}
                            sectionKey="farmer_guidelines"
                            sectionLabel={t('handbookTabFarmerBiosecurity')}
                            lang={language}
                            text={isBn ? chapter.farmer_guidelines_bn : chapter.farmer_guidelines_en}
                            highlights={annotationsState.highlights}
                            onSelectExistingHighlight={handleOpenExistingHighlight}
                            noteLabel={t('handbookStickyNoteLabel')}
                          />
                        </div>

                        {clinicalUnlocked ? (
                          <div className="pmx-hb-protocol-wrap">
                            <div className="pmx-hb-protocol-head">
                              <h4>{t('handbookTreatmentProtocolHeading')}</h4>
                              {canSyncToRx && (chapter.clinical_protocol_json || []).length > 0 && (
                                <button
                                  type="button"
                                  className="pmx-hb-send-rx-btn"
                                  onClick={() => handleSendProtocolToRxBuilder(chapter)}
                                >
                                  <Stethoscope size={14} aria-hidden="true" />
                                  <span>{t('handbookSendToRxBuilderBtn')}</span>
                                </button>
                              )}
                            </div>
                            <div className="pmx-hb-protocol-table-scroll">
                              <table className="pmx-hb-protocol-table">
                                <thead>
                                  <tr>
                                    <th>{t('rxGenericName')}</th>
                                    <th>{t('dosage')}</th>
                                    <th>{t('rxRouteLabel')}</th>
                                    <th>{t('duration')}</th>
                                    <th>{t('withdrawalPeriod')}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(chapter.clinical_protocol_json || []).map((row, idx) => (
                                    <tr key={idx}>
                                      <td><strong>{row.generic}</strong></td>
                                      <td>{row.doseMgKg}</td>
                                      <td>{row.route}</td>
                                      <td>{row.duration}</td>
                                      <td>{row.withdrawal}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            {(chapter.example_rx_en || chapter.example_rx_bn) && (
                              <div className="pmx-hb-example-rx dark:bg-gray-900 dark:border-gray-700">
                                <strong>{t('handbookExampleRxLabel')}:</strong>
                                <AnnotatedTextBlock
                                  chapterId={chapter.id}
                                  sectionKey="example_rx"
                                  sectionLabel={t('handbookExampleRxLabel')}
                                  lang={language}
                                  text={isBn ? chapter.example_rx_bn : chapter.example_rx_en}
                                  highlights={annotationsState.highlights}
                                  onSelectExistingHighlight={handleOpenExistingHighlight}
                                  noteLabel={t('handbookStickyNoteLabel')}
                                />
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="pmx-hb-amr-farmer-guard dark:bg-gray-900 dark:border-gray-700">
                            <div className="pmx-hb-amr-guard-copy">
                              <Lock size={16} aria-hidden="true" />
                              <div>
                                <strong>{t('handbookAmrProtectedHeading')}</strong>
                                <p>{t('handbookAmrFarmerDesc')}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              className="pmx-primary-submit-btn"
                              onClick={() => handleConsultRegisteredVet(isBn ? chapter.title_bn : chapter.title_en)}
                            >
                              <Stethoscope size={15} aria-hidden="true" />
                              <span>{t('consultVetNav')}</span>
                            </button>
                          </div>
                        )}
                      </section>
                    )}

                    {/* Community Contribution Action Bar (+5 Points on verification) */}
                    <footer className="pmx-hb-contrib-bar dark:border-gray-700">
                      <span className="pmx-hb-contrib-reward">
                        <Award size={14} aria-hidden="true" />
                        <span>{t('handbookContribRewardHint')}</span>
                      </span>
                      <div className="pmx-hb-contrib-actions">
                        <button
                          type="button"
                          className="pmx-hb-contrib-btn"
                          onClick={() => openContributionModal(chapter, 'correction')}
                        >
                          <FileEdit size={14} aria-hidden="true" />
                          <span>{t('handbookSuggestCorrectionBtn')}</span>
                        </button>
                        <button
                          type="button"
                          className="pmx-hb-contrib-btn"
                          onClick={() => openContributionModal(chapter, 'clinical_image')}
                        >
                          <ImagePlus size={14} aria-hidden="true" />
                          <span>{t('handbookContributeImageBtn')}</span>
                        </button>
                      </div>
                    </footer>
                  </div>
                </article>
              )
            })
          )}
        </div>
      </div>

      {/* Floating Mini-Toolbar on Text Selection */}
      {floatingToolbar && createPortal(
        <div
          ref={floatingToolbarRef}
          className="pmx-hb-float-toolbar dark:bg-gray-900 dark:border-gray-700"
          style={{ top: `${floatingToolbar.top}px`, left: `${floatingToolbar.left}px` }}
          role="dialog"
          aria-label={t('handbookHighlighterToolbarLabel')}
        >
          <div className="pmx-hb-float-row">
            <div className="pmx-hb-color-dots" role="group" aria-label={t('handbookHighlightColorsLabel')}>
              {HIGHLIGHT_COLORS.map((colorObj) => (
                <button
                  key={colorObj.id}
                  type="button"
                  className={`pmx-hb-color-dot${toolbarColor === colorObj.id ? ' is-selected' : ''}`}
                  style={{ backgroundColor: colorObj.hex, borderColor: colorObj.border }}
                  title={isBn ? colorObj.labelBn : colorObj.labelEn}
                  aria-label={isBn ? colorObj.labelBn : colorObj.labelEn}
                  onClick={() => {
                    setToolbarColor(colorObj.id)
                    commitToolbarHighlight({ color: colorObj.id }, false)
                  }}
                />
              ))}
            </div>

            <span className="pmx-hb-float-sep" aria-hidden="true" />

            <button
              type="button"
              className={`pmx-hb-fmt-btn${toolbarBold ? ' is-on' : ''}`}
              aria-pressed={toolbarBold}
              title={t('handbookBoldToggle')}
              onClick={() => {
                const next = !toolbarBold
                setToolbarBold(next)
                commitToolbarHighlight({ bold: next }, false)
              }}
            >
              <strong>B</strong>
            </button>
            <button
              type="button"
              className={`pmx-hb-fmt-btn${toolbarUnderline ? ' is-on' : ''}`}
              aria-pressed={toolbarUnderline}
              title={t('handbookUnderlineToggle')}
              onClick={() => {
                const next = !toolbarUnderline
                setToolbarUnderline(next)
                commitToolbarHighlight({ underline: next }, false)
              }}
            >
              <span style={{ textDecoration: 'underline' }}>U</span>
            </button>

            <button
              type="button"
              className={`pmx-hb-fmt-btn is-note-toggle${toolbarNoteOpen ? ' is-on' : ''}`}
              aria-pressed={toolbarNoteOpen}
              onClick={() => {
                if (floatingToolbar.mode === 'create') {
                  commitToolbarHighlight({}, false)
                }
                setToolbarNoteOpen((open) => !open)
              }}
            >
              <StickyNote size={13} aria-hidden="true" />
              <span>{t('handbookAddStickyNoteBtn')}</span>
            </button>

            {floatingToolbar.mode === 'edit' && (
              <button
                type="button"
                className="pmx-hb-fmt-btn is-danger"
                onClick={handleDeleteFloatingHighlight}
                aria-label={t('handbookDeleteHighlightBtn')}
              >
                <Trash2 size={13} />
              </button>
            )}

            <button
              type="button"
              className="pmx-hb-fmt-btn"
              onClick={() => {
                setFloatingToolbar(null)
                setToolbarNoteOpen(false)
              }}
              aria-label={t('close')}
            >
              <X size={13} />
            </button>
          </div>

          {toolbarNoteOpen && (
            <div className="pmx-hb-float-note-box">
              <textarea
                rows={2}
                value={toolbarNoteText}
                onChange={(e) => setToolbarNoteText(e.target.value)}
                placeholder={t('handbookStickyNotePlaceholder')}
              />
              <div className="pmx-hb-float-note-actions">
                <button
                  type="button"
                  className="pmx-primary-submit-btn"
                  onClick={() => commitToolbarHighlight({ note: toolbarNoteText }, true)}
                >
                  {t('handbookSaveNoteBtn')}
                </button>
              </div>
            </div>
          )}
        </div>,
        document.body
      )}

      {/* My Highlights & Bookmarks Drawer */}
      {notesDrawerOpen && createPortal(
        <div
          className="pmx-hb-drawer-backdrop is-right"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setNotesDrawerOpen(false)
          }}
        >
          <aside className="pmx-hb-notes-drawer dark:bg-gray-900 dark:text-gray-100" role="dialog" aria-modal="true" aria-label={t('handbookMyHighlightsBtn')}>
            <header className="pmx-hb-drawer-head">
              <strong>{t('handbookMyHighlightsBtn')}</strong>
              <button
                type="button"
                className="pmx-modal-close"
                onClick={() => setNotesDrawerOpen(false)}
                aria-label={t('close')}
              >
                <X size={18} />
              </button>
            </header>

            <div className="pmx-hb-local-banner dark:bg-gray-800 dark:border-gray-700" role="note">
              <Info size={16} aria-hidden="true" />
              <p>{t('handbookLocalStorageBanner')}</p>
            </div>

            <div className="pmx-hb-export-bar">
              <button
                type="button"
                className="pmx-primary-submit-btn"
                onClick={() => handleExportStudyNotes('print')}
              >
                <Printer size={15} aria-hidden="true" />
                <span>{t('handbookPrintExportBtn')}</span>
              </button>
              <button
                type="button"
                className="pmx-hb-tool-btn"
                onClick={() => handleExportStudyNotes('download')}
              >
                <Download size={14} aria-hidden="true" />
                <span>.MD</span>
              </button>
            </div>

            <div className="pmx-hb-drawer-scroll">
              <section className="pmx-hb-drawer-section">
                <h3>{t('handbookBookmarkedChaptersHeading')} ({bookmarkList.length})</h3>
                {bookmarkList.length === 0 ? (
                  <p className="pmx-hb-drawer-empty">{t('handbookNoBookmarksYet')}</p>
                ) : (
                  <ul className="pmx-hb-drawer-list">
                    {bookmarkList.map((bm) => (
                      <li key={bm.diseaseId} className="pmx-hb-drawer-card dark:bg-gray-800 dark:border-gray-700">
                        <button
                          type="button"
                          className="pmx-hb-drawer-jump"
                          onClick={() => handleJumpToChapter(bm.diseaseId)}
                        >
                          <strong>{isBn ? (bm.titleBn || bm.titleEn) : bm.titleEn}</strong>
                          <small>{bm.category}</small>
                        </button>
                        <button
                          type="button"
                          className="pmx-hb-drawer-del"
                          aria-label={t('handbookDeleteHighlightBtn')}
                          onClick={() => toggleChapterBookmark(annotationUserId, { id: bm.diseaseId })}
                        >
                          <Trash2 size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="pmx-hb-drawer-section">
                <h3>{t('handbookSavedHighlightsHeading')} ({annotationsState.highlights.length})</h3>
                {annotationsState.highlights.length === 0 ? (
                  <p className="pmx-hb-drawer-empty">{t('handbookNoHighlightsYet')}</p>
                ) : (
                  <ul className="pmx-hb-drawer-list">
                    {annotationsState.highlights.map((hl) => (
                      <li key={hl.id} className="pmx-hb-drawer-card is-highlight dark:bg-gray-800 dark:border-gray-700">
                        <div className="pmx-hb-drawer-hl-main">
                          <div className="pmx-hb-drawer-hl-head">
                            <button
                              type="button"
                              className="pmx-hb-drawer-jump-inline"
                              onClick={() => handleJumpToChapter(hl.diseaseId)}
                            >
                              {isBn ? (hl.diseaseTitleBn || hl.diseaseTitleEn) : hl.diseaseTitleEn}
                            </button>
                            <button
                              type="button"
                              className="pmx-hb-drawer-del"
                              aria-label={t('handbookDeleteHighlightBtn')}
                              onClick={() => deleteHighlightAnnotation(annotationUserId, hl.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          <p className="pmx-hb-drawer-quote">
                            <span className={`pmx-hb-mark is-${hl.color}${hl.bold ? ' is-bold' : ''}${hl.underline ? ' is-underline' : ''}`}>
                              {hl.text}
                            </span>
                          </p>
                          {hl.note && (
                            <p className="pmx-hb-drawer-note">
                              <StickyNote size={12} aria-hidden="true" />
                              <span>{hl.note}</span>
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </aside>
        </div>,
        document.body
      )}

      {/* Community Correction / Case Image Contribution Modal (+5 Points) */}
      {contribTargetDisease && createPortal(
        <div
          className="pmx-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setContribTargetDisease(null)
          }}
        >
          <section className="pmx-hb-contrib-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700" role="dialog" aria-modal="true" aria-labelledby="hb-contrib-modal-title">
            <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
              <div>
                <span className="pmx-hb-contrib-modal-pill">
                  <Award size={12} aria-hidden="true" />
                  <span>{t('handbookContribRewardHint')}</span>
                </span>
                <h3 id="hb-contrib-modal-title">{t('handbookContribModalTitle')}</h3>
              </div>
              <button
                type="button"
                className="pmx-modal-close dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
                onClick={() => setContribTargetDisease(null)}
                aria-label={t('close')}
              >
                <X size={18} />
              </button>
            </header>

            <form className="pmx-hb-contrib-form" onSubmit={handleSubmitContribution}>
              <div className="pmx-hb-contrib-prefill dark:bg-gray-800 dark:border-gray-700">
                <span>{contribTargetDisease.category}</span>
                <strong>{isBn ? contribTargetDisease.title_bn : contribTargetDisease.title_en}</strong>
              </div>

              <label className="pmx-hb-field-label">
                <span>{t('handbookContribTypeLabel')}</span>
                <select
                  value={contribEntryType}
                  onChange={(e) => setContribEntryType(e.target.value)}
                >
                  {CONTRIBUTION_ENTRY_TYPES.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.id === 'correction'
                        ? t('handbookContribTypeCorrection')
                        : opt.id === 'pm_image'
                          ? t('handbookContribTypePmImg')
                          : t('handbookContribTypeClinicalImg')}
                    </option>
                  ))}
                </select>
              </label>

              <label className="pmx-hb-field-label">
                <span>{t('handbookContribDescLabel')}</span>
                <textarea
                  rows={4}
                  required
                  value={contribDescription}
                  onChange={(e) => setContribDescription(e.target.value)}
                  placeholder={t('handbookContribDescPlaceholder')}
                />
              </label>

              <div className="pmx-hb-field-label">
                <span>
                  {t('handbookContribUploadLabel')}
                  {contribEntryType !== 'correction' && ' *'}
                </span>
                <label className="pmx-hb-upload-drop dark:bg-gray-800 dark:border-gray-700">
                  <Upload size={16} aria-hidden="true" />
                  <span>{contribFile ? contribFile.name : t('handbookContribUploadHint')}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleContributionFileChange}
                  />
                </label>
                {contribImagePreview && (
                  <div className="pmx-hb-upload-preview">
                    <img src={contribImagePreview} alt="" />
                    <button
                      type="button"
                      onClick={() => { setContribFile(null); setContribImagePreview('') }}
                    >
                      {t('close')}
                    </button>
                  </div>
                )}
              </div>

              <label className="pmx-hb-field-label">
                <span>{t('handbookRefSourceLabel')} *</span>
                <input
                  type="text"
                  required
                  value={contribReference}
                  onChange={(e) => setContribReference(e.target.value)}
                  placeholder={t('handbookRefSourcePlaceholder')}
                />
              </label>

              {contribError && (
                <p className="pmx-hb-form-error" role="alert">{contribError}</p>
              )}

              <div className="pmx-hb-modal-footer">
                <button
                  type="button"
                  className="pmx-hb-tool-btn"
                  onClick={() => setContribTargetDisease(null)}
                >
                  {t('close')}
                </button>
                <button
                  type="submit"
                  className="pmx-primary-submit-btn"
                  disabled={contribSubmitting}
                >
                  {contribSubmitting ? t('pleaseWait') : t('handbookContribSubmitBtn')}
                </button>
              </div>
            </form>
          </section>
        </div>,
        document.body
      )}

      {/* Confirmation Toast on Contribution Submit */}
      {contribToast && (
        <div className="points-toast" role="status">
          {contribToast}
        </div>
      )}

      {/* Floating Mobile TOC Drawer Trigger */}
      <button
        type="button"
        className="pmx-hb-mobile-toc-fab"
        onClick={() => setMobileTocOpen(true)}
      >
        <ListTree size={16} aria-hidden="true" />
        <span>{t('handbookMobileTocBtn')}</span>
      </button>

      {mobileTocOpen && createPortal(
        <div
          className="pmx-hb-drawer-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileTocOpen(false)
          }}
        >
          <aside className="pmx-hb-mobile-drawer dark:bg-gray-900 dark:text-gray-100" role="dialog" aria-modal="true" aria-label={t('handbookTocHeading')}>
            <header className="pmx-hb-drawer-head">
              <strong>{t('handbookTocHeading')}</strong>
              <button
                type="button"
                className="pmx-modal-close"
                onClick={() => setMobileTocOpen(false)}
                aria-label={t('close')}
              >
                <X size={18} />
              </button>
            </header>
            {renderTocList()}
          </aside>
        </div>,
        document.body
      )}

      {lightboxImage && createPortal(
        <div
          className="pmx-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setLightboxImage(null)
          }}
        >
          <section className="pmx-hb-lightbox-card dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700" role="dialog" aria-modal="true">
            <header className="pmx-modal-header dark:bg-gray-950 dark:border-gray-800">
              <div>
                <span className={`pmx-hb-media-type-badge is-${lightboxImage.type}`}>
                  {lightboxImage.type === 'pm' ? t('handbookMediaPmTag') : t('handbookMediaClinicalTag')}
                </span>
                <h3>{lightboxImage.chapterTitle}</h3>
              </div>
              <button
                type="button"
                className="pmx-modal-close dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
                onClick={() => setLightboxImage(null)}
                aria-label={t('close')}
              >
                <X size={18} />
              </button>
            </header>
            <div className="pmx-hb-lightbox-body">
              <img
                src={lightboxImage.url}
                alt={isBn ? (lightboxImage.caption_bn || lightboxImage.caption_en) : lightboxImage.caption_en}
              />
              <p>{isBn ? (lightboxImage.caption_bn || lightboxImage.caption_en) : lightboxImage.caption_en}</p>
              <small>{t('handbookCreditLabel')}: {lightboxImage.contributor_name || 'PoultryMedix'}</small>
            </div>
          </section>
        </div>,
        document.body
      )}
    </section>
  )
}
