import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Award,
  BookOpen,
  Baseline,
  Bold,
  Bookmark,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Copy,
  Download,
  FilePenLine,
  Globe,
  Highlighter,
  ImagePlus,
  Info,
  ListTree,
  Lock,
  Printer,
  Redo2,
  Search,
  Share2,
  ShieldCheck,
  StickyNote,
  Stethoscope,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import {
  applyMarkAction,
  highlightHex,
  isEmptyMark,
  markClassName,
  markMenuItems,
  markState,
  markStyle,
  normalizeHighlightOpacity,
  rgbaOf,
} from '../lib/handbookMarkLogic.js'
import { HighlightPlate, TextColorPlate } from './HandbookColorPlates.jsx'
import {
  annotationChangeToApply,
  annotationScope,
  canRedo,
  canUndo,
  createAnnotationHistory,
  recordAnnotationChange,
  takeRedo,
  takeUndo,
} from '../lib/annotationHistory.js'
import {
  appendItem,
  itemFromSelection,
  readSuggestEditDraft,
  writeSuggestEditDraft,
} from '../lib/suggestEditDraft.js'
import SuggestEditForm from './SuggestEditForm.jsx'
import MyContributionsPanel from './MyContributionsPanel.jsx'
import { CreditFooter, CreditIcon, CreditSheet } from './ContributorCredit.jsx'
import {
  placeCredits,
  plainTextWithin,
  splitSegmentsAtAnchors,
  textOffsetWithin,
} from '../lib/contributorCredit.js'
import { PUBLIC_CREDIT_UPDATED_EVENT, fetchHandbookCredits } from '../lib/contributorCreditStore.js'
import { pluralKey } from '../lib/plural.js'
import {
  BASELINE_DISEASE_CHAPTERS,
  HANDBOOK_CATEGORIES,
  fetchDiseaseChaptersWithFallback,
  filterHandbookChapters,
  isClinicalHandbookUnlocked,
} from '../lib/handbookChaptersStore.js'
import {
  HANDBOOK_ANNOTATIONS_UPDATED_EVENT,
  buildStudyNotesMarkdown,
  buildStudyNotesPrintHtml,
  deleteHighlightAnnotation,
  findHighlightAnnotation,
  loadHandbookAnnotations,
  loadHighlightPrefs,
  resolveAnnotationUserId,
  restoreHighlightAnnotation,
  saveHighlightPrefs,
  splitTextWithAnnotations,
  toggleChapterBookmark,
  upsertHighlightAnnotation,
} from '../lib/handbookAnnotationsStore.js'
import {
  BOOK_CONTRIBUTIONS_UPDATED_EVENT,
  CONTRIBUTION_ENTRY_TYPES,
  getLocalUserContributions,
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
import { buildHandbookCitation, handbookAnchor, withHandbookCitation } from '../lib/handbookCitation.js'

const FONT_SCALES = [0.92, 1, 1.12, 1.24]
const NO_CREDITS = []
const IMAGE_ENTRY_TYPES = CONTRIBUTION_ENTRY_TYPES.filter((type) => type.id !== 'correction')
const toBnDigits = (value) => String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])

// The Suggest Edit draft lives in localStorage; an in-memory copy keeps it when storage is unavailable.
const memoryDraftStorage = (() => {
  const data = new Map()
  return { getItem: (key) => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, String(value)) }
})()
function draftStorage() {
  try {
    const storage = window.localStorage
    storage.getItem('poultrymedix_storage_probe')
    return storage
  } catch {
    return memoryDraftStorage
  }
}

// Opacity the highlight slider starts at: the span's own highlight, else the one remembered on this device.
function draftOpacityFor(record) {
  const state = markState(record)
  return record && state.color !== 'none' ? state.opacity : loadHighlightPrefs().opacity
}

function AnnotatedTextBlock({
  chapterId,
  sectionKey,
  sectionLabel,
  lang,
  text,
  highlights,
  onSelectExistingHighlight,
  noteLabel,
  credits,
  onOpenCredit,
  t,
}) {
  const scopedHighlights = useMemo(
    () => (highlights || []).filter(
      (h) => h.diseaseId === chapterId && h.sectionKey === `${sectionKey}:${lang}`
    ),
    [highlights, chapterId, sectionKey, lang]
  )

  // Highlight segments, split at the community-credit anchors. The icon holds no text and is skipped
  // by the selection offsets, so highlights / bold / notes / Undo / Suggest Edit keep their offsets.
  const segments = useMemo(
    () => splitSegmentsAtAnchors(splitTextWithAnnotations(text, scopedHighlights), credits || []),
    [text, scopedHighlights, credits]
  )
  const renderParts = (seg) => seg.parts.map((part) => (part.type === 'credit'
    ? <CreditIcon key={`credit-${part.anchor.offset}`} t={t} language={lang} anchor={part.anchor} onOpen={onOpenCredit} />
    : part.text))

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
        if (!ann) return <span key={idx}>{renderParts(seg)}</span>
        return (
          <mark
            key={`${ann.id}-${idx}`}
            data-hl-id={ann.id}
            className={markClassName(ann)}
            style={markStyle(ann)}
            data-hb-mark={markMenuItems(ann).join(' ')}
            onClick={(event) => {
              event.stopPropagation()
              const rect = event.currentTarget.getBoundingClientRect()
              onSelectExistingHighlight(ann, rect)
            }}
            title={ann.note || undefined}
          >
            {renderParts(seg)}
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
  const { role, profile, isDevGuest } = useUser()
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
  // Formatting of the span the toolbar sits on (see lib/handbookMarkLogic.js).
  const [toolbarMark, setToolbarMark] = useState(() => markState(null))
  const [toolbarPaletteOpen, setToolbarPaletteOpen] = useState(false)
  // Highlight plate (swatches + opacity). The last colour / opacity picked on this device is the
  // default of the next highlight; the slider value lives here while it moves.
  const [hlPlateOpen, setHlPlateOpen] = useState(false)
  const [hlPrefs, setHlPrefs] = useState(loadHighlightPrefs)
  const [hlDraftOpacity, setHlDraftOpacity] = useState(() => loadHighlightPrefs().opacity)

  // Undo / Redo of highlight changes in this reader (lib/annotationHistory.js).
  const [annotationHistory, setAnnotationHistory] = useState(createAnnotationHistory)

  // Suggest Edit: the batch draft (persisted per user), its in-memory proof photos, the form and lists.
  const [draftRev, setDraftRev] = useState(0)
  const [proofFiles, setProofFiles] = useState({})
  const [suggestEdit, setSuggestEdit] = useState(null)
  const [contribListOpen, setContribListOpen] = useState(false)
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false)

  // Community credit: accepted Handbook edits per chapter (RPC handbook_credits), fetched when a
  // chapter opens and kept for the session; the sheet lists the items of one icon / footer row.
  const [creditsByChapter, setCreditsByChapter] = useState({})
  const [creditsRev, setCreditsRev] = useState(0)
  const [creditSheetItems, setCreditSheetItems] = useState(null)

  // Case image contribution modal (+5 Points on verification)
  const [contribTargetDisease, setContribTargetDisease] = useState(null)
  const [contribEntryType, setContribEntryType] = useState('clinical_image')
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

  const suggestDraft = useMemo(() => {
    void draftRev
    return readSuggestEditDraft(draftStorage(), annotationUserId)
  }, [annotationUserId, draftRev])
  const draftCount = suggestDraft.items.length

  function changeSuggestDraft(next) {
    writeSuggestEditDraft(draftStorage(), annotationUserId, next)
    setDraftRev((rev) => rev + 1)
  }

  function showToast(message, ms = 3200) {
    setContribToast(message)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setContribToast(''), ms)
  }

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

  const searchedChapters = useMemo(
    () => filterHandbookChapters(chaptersRaw, searchQuery, role),
    [chaptersRaw, searchQuery, role]
  )
  // Header Bookmark: show bookmarked chapters only.
  const visibleChapters = useMemo(
    () => (bookmarkedOnly ? searchedChapters.filter((ch) => annotationsState.bookmarks?.[ch.id]) : searchedChapters),
    [bookmarkedOnly, searchedChapters, annotationsState]
  )

  const effectiveActiveChapterId = visibleChapters.some((ch) => ch.id === activeChapterId)
    ? activeChapterId
    : (visibleChapters[0]?.id || '')

  // Credits of the open chapter: refetched each time it opens (and after a Dev test acceptance or a
  // credit profile change); the last result stays on screen meanwhile. Dev Guest: local items only.
  const creditUserId = profile?.id || ''
  useEffect(() => {
    const chapterKey = effectiveActiveChapterId
    if (!chapterKey) return undefined
    let active = true
    fetchHandbookCredits(supabase, chapterKey, {
      isDevGuest,
      userId: creditUserId,
      role,
      localRecords: isDevGuest ? getLocalUserContributions(creditUserId) : [],
    }).then((res) => {
      if (!active || (res.error && !res.items.length)) return
      setCreditsByChapter((prev) => ({ ...prev, [chapterKey]: res.items }))
    })
    return () => {
      active = false
    }
  }, [effectiveActiveChapterId, creditsRev, isDevGuest, creditUserId, role])

  useEffect(() => {
    const bump = () => setCreditsRev((rev) => rev + 1)
    window.addEventListener(PUBLIC_CREDIT_UPDATED_EVENT, bump)
    // Dev Guest credits come from the local list ("Mark accepted (Dev test)" updates it).
    if (isDevGuest) window.addEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, bump)
    return () => {
      window.removeEventListener(PUBLIC_CREDIT_UPDATED_EVENT, bump)
      window.removeEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, bump)
    }
  }, [isDevGuest])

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
    if (!lightboxImage && !mobileTocOpen && !notesDrawerOpen && !contribTargetDisease && !contribListOpen) return undefined
    function handleEsc(event) {
      if (event.key === 'Escape') {
        setLightboxImage(null)
        setMobileTocOpen(false)
        setNotesDrawerOpen(false)
        setContribTargetDisease(null)
        setContribListOpen(false)
      }
    }
    document.addEventListener('keydown', handleEsc)
    return () => document.removeEventListener('keydown', handleEsc)
  }, [lightboxImage, mobileTocOpen, notesDrawerOpen, contribTargetDisease, contribListOpen])

  // Detect mouse or touch text selections inside annotatable chapter paragraphs
  useEffect(() => {
    function evaluateSelection() {
      if (contribTargetDisease || lightboxImage || suggestEdit) return
      const sel = window.getSelection?.()
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return
      const range = sel.getRangeAt(0)
      if (!sel.toString() || sel.toString().trim().length < 2) return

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

      // Offsets in the book text only: the community-credit icons ([data-hb-credit]) are skipped.
      const startOffset = textOffsetWithin(startBlock, range.startContainer, range.startOffset)
      const endOffset = textOffsetWithin(startBlock, range.endContainer, range.endOffset)
      if (endOffset <= startOffset) return
      const selectedText = plainTextWithin(startBlock).slice(startOffset, endOffset)
      if (selectedText.trim().length < 2) return

      const rect = range.getBoundingClientRect()
      if (!rect || (rect.width === 0 && rect.height === 0)) return

      const diseaseId = startBlock.dataset.annDisease
      const matchedChapter = chaptersRaw.find((c) => c.id === diseaseId)

      const sectionKey = startBlock.dataset.annSection
      const existing = loadHandbookAnnotations(annotationUserId).highlights.find((h) => h.diseaseId === diseaseId
        && h.sectionKey === sectionKey && h.startOffset === startOffset && h.endOffset === endOffset)
      setFloatingToolbar({
        kind: 'selection',
        mode: existing ? 'edit' : 'create',
        id: existing?.id,
        diseaseId,
        diseaseTitleEn: matchedChapter?.title_en || '',
        diseaseTitleBn: matchedChapter?.title_bn || '',
        sectionKey,
        sectionLabel: startBlock.dataset.annLabel || '',
        lang: startBlock.dataset.annLang || language,
        startOffset,
        endOffset,
        text: selectedText,
        anchorTop: rect.top,
        anchorBottom: rect.bottom,
        anchorX: rect.left + rect.width / 2,
      })
      setToolbarMark(markState(existing))
      setToolbarPaletteOpen(false)
      setHlPlateOpen(false)
      setHlDraftOpacity(draftOpacityFor(existing))
      setToolbarNoteText(existing?.note || '')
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
        setToolbarPaletteOpen(false)
        setHlPlateOpen(false)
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
  }, [annotationUserId, chaptersRaw, contribTargetDisease, language, lightboxImage, suggestEdit])

  // Keeps the selection toolbar inside the viewport: above the selection, or below it when there is
  // no room; it wraps onto more rows on narrow screens (≤ 360 px) instead of being clipped.
  useLayoutEffect(() => {
    const el = floatingToolbarRef.current
    if (!el || !floatingToolbar) return
    const margin = 8
    el.style.left = `${margin}px`
    el.style.top = '0px'
    const width = el.offsetWidth
    const height = el.offsetHeight
    const viewportW = window.innerWidth
    const viewportH = window.innerHeight
    const left = Math.max(margin, Math.min(viewportW - width - margin, floatingToolbar.anchorX - width / 2))
    let top = floatingToolbar.anchorTop - height - margin
    if (top < margin) top = Math.min(viewportH - height - margin, floatingToolbar.anchorBottom + margin)
    el.style.left = `${left}px`
    el.style.top = `${Math.max(margin, top)}px`
  }, [floatingToolbar, toolbarNoteOpen, toolbarPaletteOpen, hlPlateOpen])

  // Escape closes an open colour plate first, then the toolbar. The listener exists only while the
  // toolbar is open and is removed with it.
  useEffect(() => {
    if (!floatingToolbar) return undefined
    function handleToolbarEsc(event) {
      if (event.key !== 'Escape') return
      if (hlPlateOpen || toolbarPaletteOpen) {
        setHlPlateOpen(false)
        setToolbarPaletteOpen(false)
        return
      }
      window.getSelection?.()?.removeAllRanges?.()
      setFloatingToolbar(null)
      setToolbarNoteOpen(false)
    }
    document.addEventListener('keydown', handleToolbarEsc)
    return () => document.removeEventListener('keydown', handleToolbarEsc)
  }, [floatingToolbar, hlPlateOpen, toolbarPaletteOpen])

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

  // Tapping a saved mark opens a small popover with only that mark's own actions.
  function handleOpenExistingHighlight(ann, rect) {
    window.getSelection?.()?.removeAllRanges?.()
    setFloatingToolbar({
      kind: 'mark',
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
      anchorTop: rect.top,
      anchorBottom: rect.bottom,
      anchorX: rect.left + rect.width / 2,
    })
    setToolbarMark(markState(ann))
    setToolbarPaletteOpen(false)
    setHlPlateOpen(false)
    setHlDraftOpacity(draftOpacityFor(ann))
    setToolbarNoteText(ann.note || '')
    setToolbarNoteOpen(false)
  }

  function sameSpanAs(target) {
    return (h) =>
      h.diseaseId === target.diseaseId &&
      h.sectionKey === target.sectionKey &&
      h.startOffset === target.startOffset &&
      h.endOffset === target.endOffset
  }

  function closeFloatingToolbar() {
    window.getSelection?.()?.removeAllRanges?.()
    setFloatingToolbar(null)
    setToolbarNoteOpen(false)
    setToolbarPaletteOpen(false)
    setHlPlateOpen(false)
  }

  // Saves the span with `nextMark`. A span left with no mark at all is deleted instead (Undo puts it back).
  function commitToolbarHighlight(nextMark, closeAfter = false) {
    if (!floatingToolbar) return
    const editingId = floatingToolbar.mode === 'edit' ? floatingToolbar.id : undefined
    // The record as it was (null when this creates it), for Undo.
    const before = editingId
      ? findHighlightAnnotation(annotationUserId, editingId)
      : (loadHandbookAnnotations(annotationUserId).highlights.find(sameSpanAs(floatingToolbar)) || null)

    if (isEmptyMark(nextMark)) {
      if (before) deleteHighlightWithHistory(before.id)
      if (closeAfter || floatingToolbar.kind === 'mark') closeFloatingToolbar()
      else setFloatingToolbar((prev) => (prev ? { ...prev, mode: 'create', id: undefined } : null))
      return
    }

    const updated = upsertHighlightAnnotation(annotationUserId, {
      id: editingId || before?.id,
      diseaseId: floatingToolbar.diseaseId,
      diseaseTitleEn: floatingToolbar.diseaseTitleEn,
      diseaseTitleBn: floatingToolbar.diseaseTitleBn,
      sectionKey: floatingToolbar.sectionKey,
      sectionLabel: floatingToolbar.sectionLabel,
      startOffset: floatingToolbar.startOffset,
      endOffset: floatingToolbar.endOffset,
      text: floatingToolbar.text,
      color: nextMark.color,
      opacity: nextMark.opacity,
      bold: nextMark.bold,
      underline: nextMark.underline,
      textColor: nextMark.textColor,
      note: nextMark.note,
      lang: floatingToolbar.lang,
    })

    const savedMatch = (editingId && updated.highlights.find((h) => h.id === editingId))
      || updated.highlights.find(sameSpanAs(floatingToolbar))
    if (savedMatch) setAnnotationHistory((history) => recordAnnotationChange(history, { before, after: savedMatch }))
    if (savedMatch && !closeAfter) {
      setFloatingToolbar((prev) => (prev ? { ...prev, mode: 'edit', id: savedMatch.id } : null))
    }

    if (closeAfter) closeFloatingToolbar()
  }

  // One toolbar / popover action (Highlight, Bold, Text colour, Remove …) applied and saved at once.
  function applyToolbarAction(action, value, closeAfter = false) {
    const next = applyMarkAction(toolbarMark, action, value)
    setToolbarMark(next)
    if (action === 'set-note' || action === 'delete-note') setToolbarNoteText(next.note)
    commitToolbarHighlight(next, closeAfter)
  }

  function rememberHighlight(prefs) {
    setHlPrefs(saveHighlightPrefs(prefs))
  }

  // Highlight plate: a swatch applies that colour at the slider's opacity (and becomes the default).
  function pickHighlightColor(colorId) {
    const opacity = normalizeHighlightOpacity(hlDraftOpacity)
    applyToolbarAction('set-highlight-color', { color: colorId, opacity })
    rememberHighlight({ color: colorId, opacity })
  }

  // Slider released: saved on the highlight (one Undo step), or only remembered when there is none yet.
  function commitHighlightOpacity(value) {
    const opacity = normalizeHighlightOpacity(value)
    setHlDraftOpacity(opacity)
    const color = toolbarMark.color !== 'none' ? toolbarMark.color : hlPrefs.color
    if (toolbarMark.color !== 'none' && opacity !== toolbarMark.opacity) {
      applyToolbarAction('set-highlight-opacity', opacity)
    }
    if (color !== hlPrefs.color || opacity !== hlPrefs.opacity) rememberHighlight({ color, opacity })
  }

  function deleteHighlightWithHistory(annotationId) {
    const before = findHighlightAnnotation(annotationUserId, annotationId)
    deleteHighlightAnnotation(annotationUserId, annotationId)
    if (before) setAnnotationHistory((history) => recordAnnotationChange(history, { before, after: null }))
  }

  // Undo / Redo touch only the one highlight record of that change (bookmarks, other notes and the
  // Suggest Edit draft stay as they are). scope = '' for the reader buttons, a section for the toolbar.
  function applyHistoryStep(direction, scope = '') {
    const taken = direction === 'redo' ? takeRedo(annotationHistory, scope) : takeUndo(annotationHistory, scope)
    if (!taken) return
    const change = annotationChangeToApply(taken.entry, direction)
    if (change?.type === 'delete') deleteHighlightAnnotation(annotationUserId, change.id)
    else if (change?.type === 'restore') restoreHighlightAnnotation(annotationUserId, change.record)
    setAnnotationHistory(taken.history)
    // Keep an open toolbar in step with the record it sits on.
    if (floatingToolbar && change) {
      const record = change.type === 'restore' ? change.record : null
      const sameRecord = record && (floatingToolbar.id === record.id || sameSpanAs(floatingToolbar)(record))
      if (sameRecord) {
        setFloatingToolbar((prev) => (prev ? { ...prev, mode: 'edit', id: record.id } : null))
        setToolbarMark(markState(record))
        setHlDraftOpacity(draftOpacityFor(record))
        setToolbarNoteText(record.note || '')
      } else if (change.type === 'delete' && floatingToolbar.id === change.id) {
        if (floatingToolbar.kind === 'mark') closeFloatingToolbar()
        else setFloatingToolbar((prev) => (prev ? { ...prev, mode: 'create', id: undefined } : null))
        setToolbarMark(markState(null))
        setToolbarNoteText('')
      }
    }
    showToast(t(direction === 'redo' ? 'handbookRedone' : 'handbookUndone'), 2200)
  }

  /** Selected text with the Handbook citation footer (chapter, section, anchor, content status). */
  function citedSelectionText() {
    if (!floatingToolbar?.text) return ''
    const chapter = chaptersRaw.find((c) => c.id === floatingToolbar.diseaseId) || null
    const titleEn = chapter?.title_en || floatingToolbar.diseaseTitleEn
    const titleBn = chapter?.title_bn || floatingToolbar.diseaseTitleBn
    const citation = buildHandbookCitation({
      chapterTitle: isBn ? (titleBn || titleEn) : titleEn,
      sectionLabel: floatingToolbar.sectionLabel,
      anchor: handbookAnchor(chapter || { id: floatingToolbar.diseaseId }, floatingToolbar.sectionKey),
      chapter,
    }, { verified: t('handbookCiteVerified'), provisional: t('handbookCiteProvisional') })
    return withHandbookCitation(floatingToolbar.text, citation)
  }

  async function handleCopySelection() {
    const text = citedSelectionText()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      showToast(t('handbookCopied'), 1800)
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const copied = document.execCommand?.('copy')
      area.remove()
      showToast(t(copied ? 'handbookCopied' : 'handbookCopyFailed'), 2200)
    }
  }

  // Share sheet of the device (phones, some desktops); the button is hidden where there is none.
  async function handleShareSelection() {
    const text = citedSelectionText()
    if (!text || typeof navigator === 'undefined' || typeof navigator.share !== 'function') return
    try {
      await navigator.share({ text })
    } catch {
      // Cancelled by the user, or not allowed here: nothing to do.
    }
  }

  function openSuggestEdit({ focusItemId = '', chapterId = '' } = {}) {
    setFloatingToolbar(null)
    setToolbarNoteOpen(false)
    setSuggestEdit({ focusItemId, chapterId: chapterId || effectiveActiveChapterId })
  }

  // Selection → Suggest Edit: appends a passage (chapter, section, offsets, language) to the draft.
  function handleSuggestEditFromSelection() {
    if (!floatingToolbar) return
    const chapter = chaptersRaw.find((c) => c.id === floatingToolbar.diseaseId)
    const titleEn = chapter?.title_en || floatingToolbar.diseaseTitleEn
    const titleBn = chapter?.title_bn || floatingToolbar.diseaseTitleBn
    const item = itemFromSelection({
      chapterId: floatingToolbar.diseaseId,
      chapterTitle: isBn ? (titleBn || titleEn) : titleEn,
      sectionKey: floatingToolbar.sectionKey,
      sectionLabel: floatingToolbar.sectionLabel,
      startOffset: floatingToolbar.startOffset,
      endOffset: floatingToolbar.endOffset,
      text: floatingToolbar.text,
      lang: floatingToolbar.lang,
    })
    changeSuggestDraft(appendItem(suggestDraft, item))
    window.getSelection?.()?.removeAllRanges?.()
    openSuggestEdit({ focusItemId: item.id, chapterId: floatingToolbar.diseaseId })
  }

  function handleSuggestEditSubmitted(result) {
    changeSuggestDraft({ items: [], sharedRef: null, shared: { refTitle: '', refAuthor: '' } })
    setProofFiles({})
    setSuggestEdit(null)
    const count = result.records?.length || 0
    showToast(t(pluralKey(result.local ? 'suggestEditSavedLocal' : 'suggestEditSubmitted', count, language), { n: isBn ? toBnDigits(count) : count }), 6500)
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

  function openContributionModal(chapter, defaultType = 'clinical_image') {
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
    showToast(t('handbookContribSuccessToast'), 6500)
  }

  const fontScale = FONT_SCALES[fontScaleIdx] || 1
  const bookmarkList = Object.values(annotationsState.bookmarks || {})
  const totalNotesCount = bookmarkList.length + (annotationsState.highlights?.length || 0)
  const num = (value) => (isBn ? toBnDigits(value) : String(value))
  const readerCanUndo = canUndo(annotationHistory)
  const readerCanRedo = canRedo(annotationHistory)
  const toolbarScope = floatingToolbar ? annotationScope({ diseaseId: floatingToolbar.diseaseId, sectionKey: floatingToolbar.sectionKey }) : ''
  const toolbarCanUndo = canUndo(annotationHistory, toolbarScope)
  const toolbarCanRedo = canRedo(annotationHistory, toolbarScope)
  const toolbarMarkItems = floatingToolbar?.kind === 'mark' ? markMenuItems(toolbarMark) : []
  const canShareSelection = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const currentChapter = chaptersRaw.find((ch) => ch.id === (suggestEdit?.chapterId || effectiveActiveChapterId)) || null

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
        <div className="pmx-hb-kicker-row">
          <span className="veterinary-kicker">{t('handbookEyebrow')}</span>
          <span className={`pmx-hb-role-badge ${clinicalUnlocked ? 'is-clinical' : 'is-farmer'}`}>
            {clinicalUnlocked ? <Stethoscope size={12} /> : <ShieldCheck size={12} />}
            <span>{clinicalUnlocked ? t('handbookClinicalRoleBadge') : t('handbookFarmerSafeBadge')}</span>
          </span>
        </div>

        {/* Title → Suggest Edit (draft badge) → Bookmark → My Contributions; never overlaps at 360 px. */}
        <div className="pmx-hb-title-line">
          <span className="pmx-hb-icon-badge" aria-hidden="true">
            <BookOpen size={20} />
          </span>
          <h1 id="handbook-page-title" className="pmx-hb-title" title={t('guidelinesTitle')}>{t('guidelinesTitle')}</h1>
          <div className="pmx-hb-header-actions" role="group" aria-label={t('handbookHeaderActionsLabel')}>
            <button
              type="button"
              className="pmx-hb-icon-btn"
              data-hb-action="suggest-edit"
              aria-label={draftCount > 0 ? `${t('suggestEditTitle')} — ${t(pluralKey('suggestEditBadgeLabel', draftCount, language), { n: num(draftCount) })}` : t('suggestEditTitle')}
              title={t('suggestEditTitle')}
              onClick={() => openSuggestEdit()}
            >
              <FilePenLine size={18} aria-hidden="true" />
              {draftCount > 0 && <span className="pmx-hb-icon-badge-count" data-hb="suggest-edit-badge" aria-hidden="true">{num(draftCount)}</span>}
            </button>
            <button
              type="button"
              className={`pmx-hb-icon-btn${bookmarkedOnly ? ' is-on' : ''}`}
              data-hb-action="bookmark-filter"
              aria-pressed={bookmarkedOnly}
              aria-label={t('handbookBookmarkedOnly')}
              title={t('handbookBookmarkedOnly')}
              onClick={() => setBookmarkedOnly((on) => !on)}
            >
              <Bookmark size={18} fill={bookmarkedOnly ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="pmx-hb-icon-btn"
              data-hb-action="my-contributions"
              aria-label={t('handbookMyContributionsHeading')}
              title={t('handbookMyContributionsHeading')}
              onClick={() => setContribListOpen(true)}
            >
              <ClipboardList size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
        <p className="pmx-hb-subtitle">{t('handbookSubtitle')}</p>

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

          <div className="pmx-hb-font-group" role="group" aria-label={t('handbookUndoRedoLabel')}>
            <button
              type="button"
              className="pmx-hb-tool-btn"
              data-hb-action="undo"
              disabled={!readerCanUndo}
              aria-disabled={!readerCanUndo}
              aria-label={t('handbookUndo')}
              title={t('handbookUndo')}
              onClick={() => applyHistoryStep('undo')}
            >
              <Undo2 size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="pmx-hb-tool-btn"
              data-hb-action="redo"
              disabled={!readerCanRedo}
              aria-disabled={!readerCanRedo}
              aria-label={t('handbookRedo')}
              title={t('handbookRedo')}
              onClick={() => applyHistoryStep('redo')}
            >
              <Redo2 size={15} aria-hidden="true" />
            </button>
          </div>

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
              <p>{bookmarkedOnly && !searchQuery ? t('handbookNoBookmarksYet') : t('handbookNoMatches')}</p>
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

              // Community credit icons: placed in the sections on screen, in the reader language.
              const chapterCredits = creditsByChapter[chapter.id] || NO_CREDITS
              const creditPlacement = chapterCredits.length
                ? placeCredits(chapterCredits, [
                    showOverview && { key: 'overview', text: isBn ? chapter.overview_bn : chapter.overview_en },
                    showOverview && clinicalUnlocked && (chapter.pathogenesis_en || chapter.pathogenesis_bn) && { key: 'pathogenesis', text: isBn ? chapter.pathogenesis_bn : chapter.pathogenesis_en },
                    showSigns && { key: 'clinical_signs', text: isBn ? chapter.clinical_signs_bn : chapter.clinical_signs_en },
                    showGallery && clinicalUnlocked && (chapter.pm_lesions_en || chapter.pm_lesions_bn) && { key: 'pm_lesions', text: isBn ? chapter.pm_lesions_bn : chapter.pm_lesions_en },
                    showTreatment && { key: 'farmer_guidelines', text: isBn ? chapter.farmer_guidelines_bn : chapter.farmer_guidelines_en },
                    showTreatment && clinicalUnlocked && (chapter.example_rx_en || chapter.example_rx_bn) && { key: 'example_rx', text: isBn ? chapter.example_rx_bn : chapter.example_rx_en },
                  ].filter(Boolean), language)
                : null
              const creditsFor = (_chapterId, key) => creditPlacement?.bySection[key] || NO_CREDITS

              return (
                <article
                  key={chapter.id}
                  id={`hb-chapter-${chapter.id}`}
                  data-chapter-id={chapter.id}
                  className="pmx-hb-chapter-card dark:bg-gray-800 dark:border-gray-700"
                >
                  <header className="pmx-hb-chapter-head">
                    <span className="pmx-hb-cat-chip">
                      {isBn ? catMeta?.labelBn : catMeta?.labelEn}
                    </span>
                    {/* Reader header: chapter title → Suggest Edit → Bookmark → My Contributions. */}
                    <div className="pmx-hb-chapter-title-row">
                      <h2 className="pmx-hb-chapter-title" title={isBn ? chapter.title_bn : chapter.title_en}>{isBn ? chapter.title_bn : chapter.title_en}</h2>
                      <div className="pmx-hb-header-actions" role="group" aria-label={t('handbookHeaderActionsLabel')}>
                        <button
                          type="button"
                          className="pmx-hb-icon-btn"
                          data-hb-action="chapter-suggest-edit"
                          aria-label={draftCount > 0 ? `${t('suggestEditTitle')} — ${t(pluralKey('suggestEditBadgeLabel', draftCount, language), { n: num(draftCount) })}` : t('suggestEditTitle')}
                          title={t('suggestEditTitle')}
                          onClick={() => openSuggestEdit({ chapterId: chapter.id })}
                        >
                          <FilePenLine size={17} aria-hidden="true" />
                          {draftCount > 0 && <span className="pmx-hb-icon-badge-count" aria-hidden="true">{num(draftCount)}</span>}
                        </button>
                        <button
                          type="button"
                          className={`pmx-hb-bookmark-btn${isBookmarked ? ' is-saved' : ''}`}
                          data-hb-action="chapter-bookmark"
                          aria-pressed={isBookmarked}
                          aria-label={t('handbookBookmarkChapter')}
                          title={t('handbookBookmarkChapter')}
                          onClick={() => toggleChapterBookmark(annotationUserId, chapter)}
                        >
                          <Bookmark size={16} fill={isBookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
                          <span>{isBookmarked ? t('handbookBookmarkedLabel') : t('handbookBookmarkSaveLabel')}</span>
                        </button>
                        <button
                          type="button"
                          className="pmx-hb-icon-btn"
                          data-hb-action="chapter-my-contributions"
                          aria-label={t('handbookMyContributionsHeading')}
                          title={t('handbookMyContributionsHeading')}
                          onClick={() => setContribListOpen(true)}
                        >
                          <ClipboardList size={17} aria-hidden="true" />
                        </button>
                      </div>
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
                          credits={creditsFor(chapter.id, 'overview')}
                          onOpenCredit={setCreditSheetItems}
                          t={t}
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
                              credits={creditsFor(chapter.id, 'pathogenesis')}
                              onOpenCredit={setCreditSheetItems}
                              t={t}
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
                          credits={creditsFor(chapter.id, 'clinical_signs')}
                          onOpenCredit={setCreditSheetItems}
                          t={t}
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
                              credits={creditsFor(chapter.id, 'pm_lesions')}
                              onOpenCredit={setCreditSheetItems}
                              t={t}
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
                            credits={creditsFor(chapter.id, 'farmer_guidelines')}
                            onOpenCredit={setCreditSheetItems}
                            t={t}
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
                                  credits={creditsFor(chapter.id, 'example_rx')}
                                  onOpenCredit={setCreditSheetItems}
                                  t={t}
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

                    {/* Case image contribution (+5 Points on verification). Text corrections go through
                        Suggest Edit (header button or the selection toolbar). */}
                    <CreditFooter t={t} language={language} items={chapterCredits} onOpen={setCreditSheetItems} />

                    <footer className="pmx-hb-contrib-bar dark:border-gray-700">
                      <span className="pmx-hb-contrib-reward">
                        <Award size={14} aria-hidden="true" />
                        <span>{t('handbookContribRewardHint')}</span>
                      </span>
                      <div className="pmx-hb-contrib-actions">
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
          role="dialog"
          aria-label={t('handbookHighlighterToolbarLabel')}
          data-hb="selection-toolbar"
        >
          {floatingToolbar.kind === 'mark' ? (
            <div className="pmx-hb-mark-popover" data-hb="mark-popover" data-hb-mark-id={floatingToolbar.id || ''}>
              {toolbarMarkItems.includes('highlight-colors') && (
                <HighlightPlate
                  t={t}
                  isBn={isBn}
                  color={toolbarMark.color}
                  previewColor={hlPrefs.color}
                  opacity={hlDraftOpacity}
                  onPick={pickHighlightColor}
                  onClear={() => applyToolbarAction('remove-highlight')}
                  onOpacityInput={setHlDraftOpacity}
                  onOpacityCommit={commitHighlightOpacity}
                />
              )}
              {toolbarMarkItems.includes('text-colors') && (
                <TextColorPlate t={t} textColor={toolbarMark.textColor} onPick={(id) => applyToolbarAction('text-color', id)} />
              )}
              <div className="pmx-hb-float-row">
                {toolbarMarkItems.includes('remove-bold') && (
                  <button type="button" className="pmx-hb-fmt-btn is-danger" data-hb-action="remove-bold" onClick={() => applyToolbarAction('remove-bold')}>
                    <Bold size={13} aria-hidden="true" />
                    <span>{t('handbookRemoveBold')}</span>
                  </button>
                )}
                {toolbarMarkItems.includes('remove-underline') && (
                  <button type="button" className="pmx-hb-fmt-btn is-danger" data-hb-action="remove-underline" onClick={() => applyToolbarAction('remove-underline')}>
                    <span style={{ textDecoration: 'underline' }} aria-hidden="true">U</span>
                    <span>{t('handbookRemoveUnderline')}</span>
                  </button>
                )}
                {toolbarMarkItems.includes('edit-note') && (
                  <button
                    type="button"
                    className={`pmx-hb-fmt-btn${toolbarNoteOpen ? ' is-on' : ''}`}
                    data-hb-action="edit-note"
                    aria-pressed={toolbarNoteOpen}
                    onClick={() => setToolbarNoteOpen((open) => !open)}
                  >
                    <StickyNote size={13} aria-hidden="true" />
                    <span>{t('handbookEditNote')}</span>
                  </button>
                )}
                {toolbarMarkItems.includes('delete-note') && (
                  <button type="button" className="pmx-hb-fmt-btn is-danger" data-hb-action="delete-note" onClick={() => applyToolbarAction('delete-note')}>
                    <Trash2 size={13} aria-hidden="true" />
                    <span>{t('handbookDeleteNote')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="pmx-hb-fmt-btn"
                  data-hb-action="close"
                  onClick={closeFloatingToolbar}
                  aria-label={t('close')}
                  title={t('close')}
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          ) : (
          <div className="pmx-hb-float-row">
            <button
              type="button"
              className={`pmx-hb-fmt-btn is-highlight${toolbarMark.color !== 'none' ? ' is-on' : ''}`}
              data-hb-action="highlight"
              aria-expanded={hlPlateOpen}
              aria-label={t('handbookHighlightBtn')}
              title={t('handbookHighlightBtn')}
              onClick={() => {
                setHlPlateOpen((open) => !open)
                setToolbarPaletteOpen(false)
                setToolbarNoteOpen(false)
              }}
            >
              <Highlighter size={13} aria-hidden="true" />
              <span>{t('handbookHighlightBtn')}</span>
              <span
                className="pmx-hb-fmt-swatch"
                style={{ backgroundColor: rgbaOf(highlightHex(toolbarMark.color !== 'none' ? toolbarMark.color : hlPrefs.color), toolbarMark.color !== 'none' ? toolbarMark.opacity : hlPrefs.opacity) }}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              className={`pmx-hb-fmt-btn${toolbarMark.bold ? ' is-on' : ''}`}
              data-hb-action="bold"
              aria-pressed={toolbarMark.bold}
              aria-label={t('handbookBoldToggle')}
              title={t('handbookBoldToggle')}
              onClick={() => applyToolbarAction('bold')}
            >
              <strong>B</strong>
            </button>

            <button
              type="button"
              className={`pmx-hb-fmt-btn is-text-color${toolbarMark.textColor ? ` is-on is-text-${toolbarMark.textColor}` : ''}`}
              data-hb-action="text-color"
              aria-expanded={toolbarPaletteOpen}
              aria-label={t('handbookTextColorBtn')}
              title={t('handbookTextColorBtn')}
              style={markStyle({ color: 'none', textColor: toolbarMark.textColor })}
              onClick={() => {
                setToolbarPaletteOpen((open) => !open)
                setHlPlateOpen(false)
                setToolbarNoteOpen(false)
              }}
            >
              <Baseline size={13} aria-hidden="true" />
              <span>{t('handbookTextColorBtn')}</span>
            </button>

            <button
              type="button"
              className={`pmx-hb-fmt-btn is-note-toggle${toolbarNoteOpen ? ' is-on' : ''}`}
              data-hb-action="sticky-note"
              aria-pressed={toolbarNoteOpen}
              title={t('handbookAddStickyNoteBtn')}
              onClick={() => {
                setToolbarNoteOpen((open) => !open)
                setHlPlateOpen(false)
                setToolbarPaletteOpen(false)
              }}
            >
              <StickyNote size={13} aria-hidden="true" />
              <span>{t('handbookAddStickyNoteBtn')}</span>
            </button>

            <span className="pmx-hb-float-sep" aria-hidden="true" />

            <button
              type="button"
              className="pmx-hb-fmt-btn"
              data-hb-action="copy"
              onClick={handleCopySelection}
              aria-label={t('handbookCopy')}
              title={t('handbookCopy')}
            >
              <Copy size={13} aria-hidden="true" />
            </button>

            {canShareSelection && (
              <button
                type="button"
                className="pmx-hb-fmt-btn"
                data-hb-action="share"
                onClick={handleShareSelection}
                aria-label={t('handbookShare')}
                title={t('handbookShare')}
              >
                <Share2 size={13} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="pmx-hb-fmt-btn is-suggest"
              data-hb-action="selection-suggest-edit"
              onClick={handleSuggestEditFromSelection}
              aria-label={t('suggestEditTitle')}
              title={t('suggestEditTitle')}
            >
              <FilePenLine size={13} aria-hidden="true" />
              <span>{t('suggestEditTitle')}</span>
            </button>

            <button
              type="button"
              className="pmx-hb-fmt-btn"
              data-hb-action="selection-undo"
              disabled={!toolbarCanUndo}
              aria-disabled={!toolbarCanUndo}
              onClick={() => applyHistoryStep('undo', toolbarScope)}
              aria-label={t('handbookUndo')}
              title={t('handbookUndo')}
            >
              <Undo2 size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="pmx-hb-fmt-btn"
              data-hb-action="selection-redo"
              disabled={!toolbarCanRedo}
              aria-disabled={!toolbarCanRedo}
              onClick={() => applyHistoryStep('redo', toolbarScope)}
              aria-label={t('handbookRedo')}
              title={t('handbookRedo')}
            >
              <Redo2 size={13} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="pmx-hb-fmt-btn"
              data-hb-action="close"
              onClick={closeFloatingToolbar}
              aria-label={t('close')}
              title={t('close')}
            >
              <X size={13} />
            </button>
          </div>
          )}

          {floatingToolbar.kind !== 'mark' && hlPlateOpen && (
            <HighlightPlate
              t={t}
              isBn={isBn}
              color={toolbarMark.color}
              previewColor={hlPrefs.color}
              opacity={hlDraftOpacity}
              onPick={pickHighlightColor}
              onClear={() => applyToolbarAction('remove-highlight')}
              onOpacityInput={setHlDraftOpacity}
              onOpacityCommit={commitHighlightOpacity}
            />
          )}

          {floatingToolbar.kind !== 'mark' && toolbarPaletteOpen && (
            <TextColorPlate t={t} textColor={toolbarMark.textColor} onPick={(id) => applyToolbarAction('text-color', id)} />
          )}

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
                  data-hb-action="save-note"
                  onClick={() => applyToolbarAction('set-note', toolbarNoteText, true)}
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
                              onClick={() => deleteHighlightWithHistory(hl.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          <p className="pmx-hb-drawer-quote">
                            <span className={markClassName(hl)} style={markStyle(hl)}>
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
                  {IMAGE_ENTRY_TYPES.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.id === 'pm_image' ? t('handbookContribTypePmImg') : t('handbookContribTypeClinicalImg')}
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
                <span>{t('handbookContribUploadLabel')} *</span>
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

      {/* Suggest Edit form (batch draft of passages) */}
      {suggestEdit && (
        <SuggestEditForm
          t={t}
          language={language}
          draft={suggestDraft}
          onDraftChange={changeSuggestDraft}
          proofFiles={proofFiles}
          onProofFilesChange={setProofFiles}
          chapters={chaptersRaw}
          clinicalUnlocked={clinicalUnlocked}
          currentChapter={currentChapter}
          focusItemId={suggestEdit.focusItemId}
          profile={profile}
          isDevGuest={isDevGuest}
          onClose={() => setSuggestEdit(null)}
          onSubmitted={handleSuggestEditSubmitted}
        />
      )}

      {/* Community credit: "Contributed by" for one icon (all its items) or one footer row */}
      {creditSheetItems && (
        <CreditSheet t={t} language={language} items={creditSheetItems} onClose={() => setCreditSheetItems(null)} />
      )}

      {/* Handbook → My Contributions (submitted passages and case images, with review status) */}
      {contribListOpen && createPortal(
        <div
          className="pmx-hb-drawer-backdrop is-right"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setContribListOpen(false)
          }}
        >
          <aside className="pmx-hb-notes-drawer dark:bg-gray-900 dark:text-gray-100" role="dialog" aria-modal="true" aria-label={t('handbookMyContributionsHeading')} data-hb="my-contributions">
            <header className="pmx-hb-drawer-head">
              <strong>{t('handbookMyContributionsHeading')}</strong>
              <button
                type="button"
                className="pmx-modal-close"
                onClick={() => setContribListOpen(false)}
                aria-label={t('close')}
              >
                <X size={18} />
              </button>
            </header>
            <p className="pmx-hb-drawer-empty">{t('handbookMyContributionsSub')}</p>
            <div className="pmx-hb-drawer-scroll">
              <MyContributionsPanel />
            </div>
          </aside>
        </div>,
        document.body
      )}

      {/* Toasts: contribution sent, Undone / Redone, Copied */}
      {contribToast && (
        <div className="points-toast pmx-hb-toast" role="status">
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
