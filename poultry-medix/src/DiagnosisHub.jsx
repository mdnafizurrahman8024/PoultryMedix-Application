import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Info, MapPin, Stethoscope } from 'lucide-react'
import { supabase } from './lib/supabase.js'
import { runSmartDiagnosisPipeline, findLocalClinicalMatches, scanPrescription, confirmPrescriptionMedicines, searchMedicineWithdrawal, canonicalDiseaseName } from './lib/ai.js'
import { auditMedicineOffline, autocompleteMedicinesOffline, classifyMedicineOffline } from './lib/knowledgeBase.js'
import { saveDiagnosisLog, savePrescriptionLog } from './lib/clinicalLogsStore.js'
import { recordActivity } from './lib/activityStore.js'
import { isLocalDevGuestAllowed, requestSignIn } from './lib/devAccess.js'
import { getSheds, POULTRYMEDIX_SHEDS_UPDATED_EVENT } from './lib/shedManager.js'
import { getReportAiFallbackNote, toAiAccessRole } from './lib/aiServiceAdapter.js'
import { groundedExplanation } from './lib/diseaseReference.js'
import { getVerifiedVeterinarySources } from './lib/veterinarySources.js'
import { readAttachmentAsDataUrl } from './lib/bookingContextHelper.js'
import { awardWeeklyClinicalLogPoints } from './lib/pointsStore.js'
import { requestTelemedicineReferral } from './lib/uloDirectory.js'
import {
  assessDiagnosisEscalation,
  buildUrgentUloAdvisoryText,
  buildUloGoogleMapsSearchUrl,
  detectBrowserGeoLocationLabel,
  resolveFarmUpazilaDistrict,
} from './lib/clinicalEscalationHelper.js'
import { useLanguage } from './context/useLanguage.js'
import { useUser } from './context/user-context.js'
import Icon from './components/Icon.jsx'
import VoiceRecorder from './components/VoiceRecorder.jsx'
import { ENABLE_AUDIO_DIAGNOSIS } from './config/features.js'
import AiSafetyBanner from './components/AiSafetyBanner.jsx'
import RxContextSheet, { RxPurposePrompt } from './components/RxContextSheet.jsx'
import { isRxContextComplete, isRxContextReusable, loadRxContext, rxLocationLabel, saveRxContext, toRxContextPayload } from './lib/rxContext.js'
import RxMedicineCard from './components/RxMedicineCard.jsx'
import RxConfirmStep from './components/RxConfirmStep.jsx'
import RxSafeDates from './components/RxSafeDates.jsx'
import FoldSection from './components/FoldSection.jsx'
import './components/RxScanLayout.css'
import DxResultPanel, { DxImageRejection } from './components/DxResultPanel.jsx'
import EthicalCareBar from './veterinary/EthicalCareBar.jsx'
import { saveHistoryEntry, saveLocalPrescriptionAttachment, saveUnifiedLog } from './veterinary/historyStore.js'
import useSpeechToText from './hooks/useSpeechToText.js'

const maxFileSize = 8 * 1024 * 1024

function deduplicatePredictions(preds) {
  if (!Array.isArray(preds)) return []
  const map = new Map()
  for (const item of preds) {
    const rawName = item?.disease || item?.className || item?.label || ''
    if (!rawName) continue
    const norm = (typeof canonicalDiseaseName === 'function' ? canonicalDiseaseName(rawName) : rawName) || rawName
    const key = norm.toLowerCase().replace(/[^a-z0-9]/g, '')
    const conf = typeof item.confidence === 'number'
      ? item.confidence
      : parseFloat(item.percentage) / 100 || 0
    const existing = map.get(key)
    if (!existing || conf > existing.confidence) {
      map.set(key, {
        ...item,
        disease: norm,
        confidence: conf,
        percentage: item.percentage || `${(conf * 100).toFixed(1)}%`,
        score: conf,
      })
    }
  }
  return Array.from(map.values()).sort((a, b) => b.confidence - a.confidence)
}

function mergeSources(...sourceArrays) {
  const seen = new Set()
  const result = []
  for (const arr of sourceArrays) {
    if (!Array.isArray(arr)) continue
    for (const item of arr) {
      if (!item) continue
      const key = typeof item === 'object' ? (item.url || item.title) : item
      if (!seen.has(key)) {
        seen.add(key)
        result.push(item)
      }
    }
  }
  return result
}

const RX_MISSING_KEY = 'poultrymedix:rx-missing-medicines'

/**
 * "Not in database": one concise card instead of stacked warnings — no withdrawal or ban status is
 * guessed. Actions: search by generic name, scan the packet, or note the medicine for review.
 */
function RxNotFoundCard({ name, t, onSearchGeneric, onScanPacket }) {
  const [reported, setReported] = useState(false)
  function report() {
    try {
      const list = JSON.parse(localStorage.getItem(RX_MISSING_KEY) || '[]')
      const next = [{ name, at: new Date().toISOString() }, ...(Array.isArray(list) ? list : [])].slice(0, 50)
      localStorage.setItem(RX_MISSING_KEY, JSON.stringify(next))
    } catch { /* storage unavailable */ }
    setReported(true)
  }
  return (
    <div className="rx-notfound" role="status">
      <h5>{name ? `${name} — ${t('rxNotFoundTitle')}` : t('rxNotFoundTitle')}</h5>
      <p>{t('rxNotFoundBody')}</p>
      <div className="rx-context-chips">
        <button type="button" className="rx-context-chip" onClick={onSearchGeneric}><Icon name="search" size={14} /> {t('rxNotFoundGeneric')}</button>
        <button type="button" className="rx-context-chip" onClick={onScanPacket}><Icon name="camera" size={14} /> {t('rxNotFoundScan')}</button>
        <button type="button" className="rx-context-chip" onClick={report} disabled={reported}>
          <Icon name={reported ? 'check' : 'alert'} size={14} /> {reported ? t('rxNotFoundReported') : t('rxNotFoundReport')}
        </button>
      </div>
    </div>
  )
}

export default function DiagnosisHub({
  weatherCity = '',
  smartOpen,
  onToggleSmart,
  prescriptionOpen,
  onTogglePrescription,
  // 'smart' | 'prescription': show only that tool, open, as a focused page from the Home tool grid.
  only,
  // 'scan' | 'search': which Rx checker tab opens first (Withdrawal / Dose cards open on drug search).
  initialRxMode = 'scan',
}) {
  const { t, language } = useLanguage()
  const { role, profile } = useUser()
  const [internalSmartOpen, setInternalSmartOpen] = useState(true)
  const [internalRxOpen, setInternalRxOpen] = useState(false)
  const isSmartOpen = typeof smartOpen === 'boolean' ? smartOpen : internalSmartOpen
  const isRxOpen = typeof prescriptionOpen === 'boolean' ? prescriptionOpen : internalRxOpen

  function handleToggleSmart() {
    if (onToggleSmart) onToggleSmart()
    else setInternalSmartOpen((prev) => !prev)
  }

  function handleToggleRx() {
    if (onTogglePrescription) onTogglePrescription()
    else setInternalRxOpen((prev) => !prev)
  }
  const imageInput = useRef(null)
  const imageCameraInput = useRef(null)
  const audioInput = useRef(null)
  const prescriptionInput = useRef(null)
  const prescriptionCameraInput = useRef(null)
  const [image, setImage] = useState(null)
  const [audio, setAudio] = useState(null)
  const [audioNoticeOpen, setAudioNoticeOpen] = useState(false)
  const [prescription, setPrescription] = useState(null)
  const [symptoms, setSymptoms] = useState('')
  const [answer, setAnswer] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [historyWarning, setHistoryWarning] = useState('')
  const [modelWarning, setModelWarning] = useState('')
  const [, setClinicalLogs] = useState([])
  const [reportModalOpen, setReportModalOpen] = useState(false)
  const [dxResult, setDxResult] = useState(null)
  const [dxRejection, setDxRejection] = useState('')
  const [currentReport, setCurrentReport] = useState(null)

  useEffect(() => {
    if (!reportModalOpen) return undefined
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setReportModalOpen(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [reportModalOpen])
  const modalOpenedAtRef = useRef(0)
  const [prescriptionLoading, setPrescriptionLoading] = useState(false)
  const [prescriptionError, setPrescriptionError] = useState('')
  const [prescriptionResult, setPrescriptionResult] = useState(null)
  const [prescriptionPreview, setPrescriptionPreview] = useState(null)
  const [rxContext, setRxContext] = useState(() => loadRxContext())
  // Flock sheet: { purpose: 'scan', file } | { purpose: 'search', query } | { purpose: 'edit' } | null
  const [rxSheet, setRxSheet] = useState(null)
  // Antibiotic search waiting for "used on a flock" / "just viewing info": { query } | null
  const [rxPurpose, setRxPurpose] = useState(null)
  const [drugInfoOnly, setDrugInfoOnly] = useState(false)
  const [drugSuggestions, setDrugSuggestions] = useState([])
  const suggestSeq = useRef(0)
  const [rxMode, setRxMode] = useState(initialRxMode === 'search' ? 'search' : 'scan')
  const [rxDraft, setRxDraft] = useState(null)
  const [rxConfirming, setRxConfirming] = useState(false)
  const [drugQuery, setDrugQuery] = useState('')
  const [drugSearchLoading, setDrugSearchLoading] = useState(false)
  const [drugSearchError, setDrugSearchError] = useState('')
  const [drugSearchResult, setDrugSearchResult] = useState(null)
  const [saveMessage, setSaveMessage] = useState('')
  const [shedsList, setShedsList] = useState(() => getSheds())
  const [selectedShedId, setSelectedShedId] = useState(() => getSheds()[0]?.id || '')
  const [quickBirdType, setQuickBirdType] = useState('Broiler')
  const [quickFlockCount, setQuickFlockCount] = useState('')
  const [quickAgeDays, setQuickAgeDays] = useState('')
  const [geoLocationCity, setGeoLocationCity] = useState('')
  const [imagePhotoDataUrl, setImagePhotoDataUrl] = useState('')
  const speech = useSpeechToText({ language, value: symptoms, onChange: setSymptoms, onError: (key) => setError(t(key)) })

  useEffect(() => {
    function syncSheds() {
      const next = getSheds()
      setShedsList(next)
      setSelectedShedId((prev) => (prev && next.some((s) => s.id === prev) ? prev : ''))
    }
    window.addEventListener(POULTRYMEDIX_SHEDS_UPDATED_EVENT, syncSheds)
    window.addEventListener('storage', syncSheds)
    return () => {
      window.removeEventListener(POULTRYMEDIX_SHEDS_UPDATED_EVENT, syncSheds)
      window.removeEventListener('storage', syncSheds)
    }
  }, [])

  /** Uploads the prescription image to the user's private folder before the scan (signed-in users). */
  async function uploadPrescriptionImage(file, recordId) {
    try {
      const { data } = await supabase.auth.getSession()
      const user = data.session?.user
      if (!user) return null
      const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const storagePath = `${user.id}/prescription-scans/${recordId}-${safeFileName}`
      const { error: uploadError } = await supabase.storage.from('clinical-submissions').upload(storagePath, file, { contentType: file.type, upsert: false })
      if (uploadError) throw uploadError
      return storagePath
    } catch (uploadError) {
      console.error('Unable to upload the prescription image.', uploadError)
      return null
    }
  }

  /** Device history. The gateway writes the database row (prescription_analysis_logs) itself. */
  async function savePrescriptionAnalysis(file, result, recordId, storagePath) {
    const medicines = Array.isArray(result.medicines) ? result.medicines : []
    const summary = medicines.map((medicine) => medicine.inputName || medicine.tradeName || medicine.genericNames?.join(', ')).filter(Boolean).join(', ') || 'Prescription scan: no medicine identified'
    let imageUrl = storagePath || ''
    if (!imageUrl) {
      try {
        imageUrl = await saveLocalPrescriptionAttachment(file, recordId)
      } catch (attachmentError) {
        console.error('Unable to save prescription attachment to device history.', attachmentError)
      }
    }
    const databaseSaved = Boolean(result.saved)

    saveUnifiedLog('PRESCRIPTION_SCAN', {
      summary,
      fileName: file.name,
      imageUrl,
      transcription: result.transcription || '',
      drugs: medicines.map((medicine) => ({
        name: medicine.inputName || medicine.tradeName,
        genericNames: medicine.genericNames || [],
        withdrawalPeriod: medicine.withdrawalStatus === 'banned_bd'
          ? 'BANNED (DGDA)'
          : medicine.withdrawalSummary?.en || medicine.withdrawalPeriod || 'Data not found in current guidelines.',
        withdrawalStatus: medicine.withdrawalStatus || 'not_found',
        jurisdiction: medicine.jurisdiction || null,
        sources: (medicine.sources || []).map(({ label, url, provider, jurisdiction }) => ({ label, url, provider, jurisdiction })),
      })),
      sources: (result.sources || []).map(({ label, url, provider }) => ({ label, url, provider })),
      databaseSaved,
    }, recordId)

    savePrescriptionLog({
      id: recordId,
      source: 'image_scan',
      fileName: file.name,
      district: rxContext.location?.district || profile?.district || profile?.farm_location || '',
      transcription: result.transcription || '',
      medications: medicines,
      advice: result.transcription || 'Extracted via Prescription Image Analyzer',
    })

    setSaveMessage(databaseSaved ? t('rxSavedCloud') : t('rxSavedDevice'))
  }

  /** Writes the confirmed flock details, then continues the scan / search that asked for them. */
  function confirmRxSheet(next) {
    const pending = rxSheet
    setRxContext(next)
    saveRxContext(next)
    setRxSheet(null)
    if (pending?.purpose === 'scan' && pending.file) runPrescriptionAnalysis(pending.file, next)
    if (pending?.purpose === 'search' && pending.query) runSearch(pending.query, true, next)
  }

  function cancelRxSheet() {
    // A photo stays staged: its Analyze button opens the flock questions again.
    setRxSheet(null)
  }

  function cancelRxPurpose() {
    setRxPurpose(null)
  }

  /** Search-box suggestions from the verified offline database only (latest keystroke wins). */
  function updateDrugQuery(value) {
    setDrugQuery(value)
    const seq = ++suggestSeq.current
    if (value.trim().length < 2) {
      setDrugSuggestions([])
      return
    }
    autocompleteMedicinesOffline(value)
      .then((list) => { if (seq === suggestSeq.current) setDrugSuggestions(list) })
      .catch(() => { if (seq === suggestSeq.current) setDrugSuggestions([]) })
  }

  function searchByGeneric() {
    suggestSeq.current += 1
    setDrugQuery('')
    setDrugSuggestions([])
    setDrugSearchResult(null)
    const input = document.querySelector('.rx-ui-search input')
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    input?.focus()
  }

  /** History hub (Disease & Rx): the medicine check the user was just shown. */
  function recordDrugCheck(query, result) {
    if (!result) return
    const generics = Array.isArray(result.genericNames) ? result.genericNames.join(', ') : ''
    recordActivity({
      id: `rxcheck-${crypto.randomUUID()}`,
      kind: 'rxscan',
      title: result.inputName || result.tradeName || query,
      detail: [generics, result.withdrawalStatus === 'banned_bd' ? 'BANNED (DGDA)' : (result.withdrawalSummary?.en || result.withdrawalPeriod || '')].filter(Boolean).join(' · '),
      status: 'saved',
      data: { mode: 'search', query, withdrawalStatus: result.withdrawalStatus || '', detailBn: result.withdrawalSummary?.bn || '', offline: Boolean(result.offline) },
    })
  }

  /**
   * Search: ordinary medicines open at once with no questions; an antibiotic / antimicrobial (from
   * the verified database) first asks "used on a flock" or "just viewing info".
   */
  async function runDrugSearch(picked) {
    const query = String(typeof picked === 'string' ? picked : drugQuery).trim()
    if (query.length < 2 || drugSearchLoading) return
    suggestSeq.current += 1
    setDrugSuggestions([])
    if (typeof picked === 'string') setDrugQuery(picked)
    const kind = await classifyMedicineOffline(query).catch(() => 'unknown')
    if (kind === 'antimicrobial') setRxPurpose({ query })
    else runSearch(query, false)
  }

  function chooseSearchPurpose(query, flock) {
    setRxPurpose(null)
    if (!flock) return runSearch(query, false)
    if (isRxContextReusable(rxContext)) return runSearch(query, true, rxContext)
    setRxSheet({ purpose: 'search', query })
  }

  /** flockUse: logged for antibiotic-use surveillance with the flock details; else info only. */
  async function runSearch(query, flockUse, context = rxContext) {
    setRxMode('search')
    setDrugInfoOnly(!flockUse)
    setDrugSearchLoading(true)
    setDrugSearchError('')
    setDrugSearchResult(null)
    const productionType = flockUse ? context.productionType : ''
    try {
      const response = await searchMedicineWithdrawal(query, flockUse
        ? { context: toRxContextPayload(context, language) }
        : { infoOnly: true, context: { platform: 'web', appLanguage: language === 'bn' ? 'bn' : 'en' } })
      setDrugSearchResult(response.result)
      if (flockUse) recordDrugCheck(query, response.result)
    } catch (searchError) {
      // No connection, or an older server without info-only lookups: the same verified offline
      // database answers instead (no online references, nothing logged).
      if (searchError instanceof TypeError || (!flockUse && searchError?.status === 400)) {
        const offline = await auditMedicineOffline(query, { productionType })
        setDrugSearchResult(offline)
        if (flockUse) recordDrugCheck(query, offline)
      } else {
        setDrugSearchError(searchError?.message || t('rxSearchFailed'))
      }
    } finally {
      setDrugSearchLoading(false)
    }
  }

  function handlePrescriptionSelect(file) {
    const acceptedFile = acceptFile(file, 'prescription')
    if (prescriptionPreview) {
      URL.revokeObjectURL(prescriptionPreview)
    }
    setPrescription(acceptedFile)
    setPrescriptionResult(null)
    setPrescriptionError('')
    setSaveMessage('')
    if (acceptedFile && acceptedFile.type.startsWith('image/')) {
      const url = URL.createObjectURL(acceptedFile)
      setPrescriptionPreview(url)
    } else {
      setPrescriptionPreview(null)
    }
    if (acceptedFile) {
      setRxMode('scan')
      if (rxDraft) cancelPrescriptionDraft()
      // Photo first, then the flock questions (skipped when reused for the session), then the scan.
      startPrescriptionAnalysis(acceptedFile)
    }
  }

  function startPrescriptionAnalysis(file) {
    if (!file) return
    if (isRxContextReusable(rxContext)) runPrescriptionAnalysis(file, rxContext)
    else setRxSheet({ purpose: 'scan', file })
  }

  function removePrescription() {
    if (prescriptionPreview) {
      URL.revokeObjectURL(prescriptionPreview)
    }
    setPrescription(null)
    setPrescriptionPreview(null)
    setPrescriptionResult(null)
    setPrescriptionError('')
    if (rxDraft) cancelPrescriptionDraft()
    if (prescriptionInput.current) prescriptionInput.current.value = ''
    if (prescriptionCameraInput.current) prescriptionCameraInput.current.value = ''
  }

  async function runPrescriptionAnalysis(file = prescription, context = rxContext) {
    if (!file) return
    if (!isRxContextComplete(context)) {
      setRxSheet({ purpose: 'scan', file })
      return
    }
    setPrescriptionLoading(true)
    setPrescriptionError('')

    const recordId = crypto.randomUUID()
    let storagePath = null
    try {
      storagePath = await uploadPrescriptionImage(file, recordId)
      // Step 1: read the prescription; the user confirms the names before anything is audited.
      const result = await scanPrescription(file, language, { context: toRxContextPayload(context, language), confirmFirst: true })
      if (result.stage === 'confirm') {
        setRxDraft({ ...result, recordId, storagePath, file })
      } else {
        // No medicine could be read: nothing to confirm.
        if (storagePath) await supabase.storage.from('clinical-submissions').remove([storagePath]).catch(() => {})
        setPrescriptionResult(result)
      }
    } catch (scanError) {
      if (storagePath) await supabase.storage.from('clinical-submissions').remove([storagePath]).catch(() => {})
      setPrescriptionError(scanError?.message || (language === 'bn' ? 'প্রেসক্রিপশন বিশ্লেষণ সম্পন্ন করা যায়নি।' : 'Prescription analysis could not be completed.'))
    } finally {
      setPrescriptionLoading(false)
    }
  }

  /** Step 2: confirmed names → audit + log, then device history. */
  async function confirmPrescriptionDraft(lines) {
    if (!rxDraft) return
    setRxConfirming(true)
    setPrescriptionError('')
    const { recordId, file } = rxDraft
    let { storagePath } = rxDraft
    try {
      const result = await confirmPrescriptionMedicines({
        medicines: lines.map(({ name, strength, ocrName, legibility, aiGenerics, suggestedName, suggestedGenerics }) => ({ name: name.trim(), strength, ocrName, legibility, aiGenerics, suggestedName, suggestedGenerics })),
        context: toRxContextPayload(rxContext, language),
        transcription: rxDraft.transcription,
        fileName: rxDraft.fileName,
        recordId,
        imagePath: storagePath,
      })
      if (storagePath && !result.saved) {
        await supabase.storage.from('clinical-submissions').remove([storagePath]).catch(() => {})
        storagePath = null
      }
      setRxDraft(null)
      setPrescriptionResult(result)
      await savePrescriptionAnalysis(file, result, recordId, storagePath)
    } catch (confirmError) {
      setPrescriptionError(confirmError?.message || t('rxSearchFailed'))
    } finally {
      setRxConfirming(false)
    }
  }

  async function cancelPrescriptionDraft() {
    if (rxDraft?.storagePath) await supabase.storage.from('clinical-submissions').remove([rxDraft.storagePath]).catch(() => {})
    setRxDraft(null)
  }

  function handleDiagnosisImageSelect(file) {
    const valid = acceptFile(file, 'image')
    setImage(valid)
    setDxRejection('')
    setImagePhotoDataUrl('')
    if (valid) {
      readAttachmentAsDataUrl(valid)
        .then((url) => setImagePhotoDataUrl(url || ''))
        .catch(() => setImagePhotoDataUrl(''))
    }
  }

  function acceptFile(file, expected) {
    setError('')
    if (!file) return null
    const imageTypes = ['image/jpeg', 'image/png']
    const isValid = expected === 'audio'
      ? file.type.startsWith('audio/')
      : expected === 'prescription'
        ? file.type === 'application/pdf' || imageTypes.includes(file.type)
        : imageTypes.includes(file.type)
    if (!isValid) {
      setError(t(expected === 'audio' ? 'audioFormatError' : expected === 'prescription' ? 'prescriptionFormatError' : 'imageFormatError'))
      return null
    }
    if (file.size > maxFileSize) {
      setError(t('aiFileTooLarge'))
      return null
    }
    return file
  }

  async function submitDiagnosis(event) {
    event.preventDefault()
    speech.stop()
    const files = [image, audio].filter(Boolean)
    const symptomText = symptoms.trim()
    if (!symptomText && !image && !audio) {
      setError(t('aiInputRequired'))
      return
    }
    setError('')
    setModelWarning('')
    setAnswer(null)
    setLoading(true)

    const taggedShed = shedsList.find((item) => item.id === selectedShedId) || null

    try {
      const { data, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const accessToken = data.session?.access_token
      if (!accessToken && !isLocalDevGuestAllowed()) {
        requestSignIn('diagnosis')
        throw new Error(t('aiSignInRequired'))
      }

      const resolvedBirdType = taggedShed?.species || quickBirdType || 'Broiler'
      const resolvedFlockCount = taggedShed?.birdCount || quickFlockCount || ''
      const resolvedAgeDays = taggedShed?.currentAgeDays ?? (quickAgeDays || '')

      // 1. Phase 5 pipeline: pixel gate → on-device model guardrail → gateway relevance check →
      //    differentials from the diseases table + biosecurity alerts. A rejected photo stops here
      //    with a polite EN/BN message and NO disease scores.
      setDxResult(null)
      setDxRejection('')
      let dx = null
      let visualResult = null
      const dxContext = {
        species: String(resolvedBirdType).toLowerCase(),
        ageDays: resolvedAgeDays === '' ? null : Number(resolvedAgeDays),
        flockSize: resolvedFlockCount === '' ? null : Number(resolvedFlockCount),
        district: taggedShed?.district || '',
      }
      if (image || symptomText) {
        try {
          dx = await runSmartDiagnosisPipeline({
            text: symptomText,
            imageFile: image,
            context: dxContext,
            appLanguage: language,
            accessToken,
            onModelWarning: (modelError) => setModelWarning(`${t('visualModelUnavailable')} ${modelError.message}`),
          })
        } catch (pipelineError) {
          if (image) throw pipelineError
          console.warn('[smart-diagnosis] Gateway unavailable, using the built-in sign index.', pipelineError)
          setModelWarning(pipelineError.message)
        }
      }
      if (dx?.status === 'rejected') {
        setDxRejection(dx.reason)
        setLoading(false)
        return
      }
      if (dx?.status === 'ok') {
        setDxResult({ ...dx, context: dxContext })
        if (dx.imageModel?.top) visualResult = { label: dx.imageModel.top.disease, confidence: dx.imageModel.top.confidence, predictions: [dx.imageModel.top] }
      }

      const localMatches = !dx && symptomText ? findLocalClinicalMatches(symptomText) : []

      // Derive the disease ranking (match levels, never raw classifier scores)
      let rankedPredictions = []
      let topDisease = 'Avian Health Screening'
      let topConfidence = 'Screened'

      if (dx?.differentials?.length) {
        rankedPredictions = dx.differentials.map((item) => ({
          disease: item.name_en,
          confidence: item.score,
          percentage: `${Math.round(item.score * 100)}%`,
          matchedSigns: item.matchedSigns,
          score: item.score,
          level: item.level,
        }))
        topDisease = dx.differentials[0].name_en
        topConfidence = t(`dxLevel_${dx.differentials[0].level}`)
      } else if (dx?.status === 'ok') {
        topDisease = dx.imageModel?.status === 'healthy' ? 'No disease signs detected' : 'Clinical Symptom Evaluation'
        topConfidence = 'Observational'
      } else if (localMatches.length) {
        rankedPredictions = deduplicatePredictions(localMatches.map((m) => ({
          disease: m.disease,
          confidence: m.score,
          percentage: `${Math.round(m.score * 100)}%`,
          matchedSigns: m.matchedSigns,
          score: m.score,
        })))
        topDisease = rankedPredictions[0].disease
        topConfidence = rankedPredictions[0].percentage
      } else if (audio) {
        // No audio classifier is trained yet: record the observation without inventing a score.
        topDisease = 'Flock Respiratory Audio Observation'
        topConfidence = 'Audio recorded (not classified)'
      } else if (symptomText) {
        topDisease = 'Clinical Symptom Evaluation'
        topConfidence = 'Observational'
      }

      const reportId = crypto.randomUUID()
      const photoAttachments = image && imagePhotoDataUrl
        ? [{
            id: `diag-photo-${reportId.slice(0, 8)}`,
            fileName: image.name,
            mimeType: image.type || 'image/jpeg',
            sizeBytes: image.size || 0,
            dataUrl: imagePhotoDataUrl,
          }]
        : []
      const initialReport = {
        id: reportId,
        createdAt: new Date().toISOString(),
        topDisease,
        topConfidence,
        predictions: rankedPredictions,
        isDxMatch: Boolean(dx?.differentials?.length),
        dx: dx?.status === 'ok' ? dx : null,
        visualResult,
        symptoms: symptomText,
        hasImage: Boolean(image),
        hasAudio: Boolean(audio),
        hasText: Boolean(symptomText),
        imageName: image?.name || '',
        audioName: audio?.name || '',
        photoAttachments,
        shedId: taggedShed?.id || '',
        shedName: taggedShed?.name || '',
        shedDistrict: taggedShed?.district || '',
        shedUpazila: taggedShed?.upazila || '',
        birdType: resolvedBirdType,
        flockCount: resolvedFlockCount,
        birdAgeDays: resolvedAgeDays,
        explanation: '',
        explanationLoading: true,
        explanationFallback: false,
        sources: getVerifiedVeterinarySources(topDisease),
      }

      if (!profile?.farm_location && !taggedShed?.district && !weatherCity && !geoLocationCity) {
        detectBrowserGeoLocationLabel().then((detected) => {
          if (detected) setGeoLocationCity(detected)
        })
      }

      // 2. Open Diagnostic Report Window IMMEDIATELY & populate main-page answer card
      modalOpenedAtRef.current = Date.now()
      setCurrentReport(initialReport)
      setReportModalOpen(true)
      setLoading(false)

      saveDiagnosisLog({
        id: reportId,
        shedId: taggedShed?.id || '',
        shedName: taggedShed?.name || '',
        primaryDisease: topDisease,
        confidencePercent: topConfidence,
        inputModalities: [image && 'image', audio && 'audio', symptomText && 'text'].filter(Boolean),
        guidanceSummary: `Screened condition: ${topDisease} (${topConfidence})`,
        breakdown: rankedPredictions,
        district: taggedShed?.district || profile?.farm_location || '',
      })
      awardWeeklyClinicalLogPoints({
        supabaseClient: supabase,
        userId: profile?.id || '',
        role,
        shedName: taggedShed?.name || '',
        language,
      })

      const initialAnswer = {
        topDisease,
        answer: `${topDisease}: Initial screening complete (${topConfidence}). Review the full breakdown in the open report window.`,
        predictions: rankedPredictions.map((p) => ({
          disease: p.disease,
          overall_probability: p.percentage,
          breakdown: {
            clinical_sign_match: p.matchedSigns?.length ? p.percentage : 'N/A',
            image_match: visualResult ? p.percentage : 'N/A',
            audio_match: audio ? 'Received' : 'N/A',
          },
        })),
        differential_diagnosis: `Screened condition: ${topDisease} (${topConfidence})`,
        sources: initialReport.sources,
        visualResult,
      }
      setAnswer(initialAnswer)

      // 3. Guidance & biosecurity advice from the grounded disease reference (Phase 6): no AI call,
      //    so it costs no quota; the citation-checked AI narrative is opt-in on the result card.
      groundedExplanation({
        slug: dx?.differentials?.[0]?.slug,
        name: topDisease,
        language,
        fallback: dx?.summary || getReportAiFallbackNote(language),
      }).then((aiResult) => {
        try {
          const explanationText = aiResult?.explanation || getReportAiFallbackNote(language)
          const aiSources = aiResult?.sources || getVerifiedVeterinarySources(topDisease)
          const isFallback = Boolean(aiResult?.isFallback)

          setCurrentReport((prev) => {
            if (!prev || prev.id !== reportId) return prev
            return {
              ...prev,
              explanation: explanationText,
              explanationLoading: false,
              explanationFallback: isFallback,
              sources: mergeSources(prev.sources, aiSources, getVerifiedVeterinarySources(topDisease)),
            }
          })

          const fullAnswer = {
            topDisease,
            answer: explanationText,
            predictions: rankedPredictions.map((p) => ({
              disease: p.disease,
              overall_probability: p.percentage,
              breakdown: {
                clinical_sign_match: p.matchedSigns?.length ? p.percentage : 'N/A',
                image_match: visualResult ? p.percentage : 'N/A',
                audio_match: audio ? 'Received' : 'N/A',
              },
            })),
            differential_diagnosis: explanationText,
            sources: mergeSources(initialReport.sources, aiSources, getVerifiedVeterinarySources(topDisease)),
            visualResult,
          }
          setAnswer(fullAnswer)

          setClinicalLogs((logs) => [...logs, {
            type: 'Smart Diagnosis',
            summary: symptomText || explanationText.slice(0, 140),
            createdAt: new Date().toISOString(),
          }])

          saveDiagnosisLog({
            id: reportId,
            shedId: taggedShed?.id || '',
            shedName: taggedShed?.name || '',
            primaryDisease: topDisease,
            confidencePercent: topConfidence,
            inputModalities: [image && 'image', audio && 'audio', symptomText && 'text'].filter(Boolean),
            guidanceSummary: explanationText,
            breakdown: rankedPredictions,
            district: taggedShed?.district || profile?.farm_location || '',
          })

          saveUnifiedLog('SMART_DIAGNOSIS', {
            symptoms: symptomText,
            summary: symptomText || explanationText.slice(0, 140),
            answer: explanationText,
            predictions: fullAnswer.predictions,
            differential_diagnosis: explanationText,
            files: files.map(({ name }) => name),
          })

          try {
            saveHistoryEntry('diagnosis', {
              id: reportId,
              createdAt: initialReport.createdAt,
              summary: `${topDisease} (${topConfidence}) - ${symptomText.slice(0, 80) || 'Flock triage'}`,
              answer: explanationText,
              predictions: fullAnswer.predictions,
              differential_diagnosis: explanationText,
              sources: fullAnswer.sources,
              visualResult,
              files: files.map(({ name }) => name),
            })
            setHistoryWarning('')
          } catch (historyError) {
            console.error('Unable to save Smart Diagnosis history.', historyError)
            setHistoryWarning(t('historySaveError'))
          }
        } catch (secondaryError) {
          console.warn('[smart-diagnosis] Secondary report update error:', secondaryError)
        }
      }).catch((aiError) => {
        console.warn('[smart-diagnosis] Background AI explanation error:', aiError)
        setCurrentReport((prev) => {
          if (!prev || prev.id !== reportId) return prev
          return {
            ...prev,
            explanation: getReportAiFallbackNote(language),
            explanationLoading: false,
            explanationFallback: true,
          }
        })
      })
    } catch (requestError) {
      setError(requestError.message || t('aiRequestFailed'))
      setLoading(false)
    }
  }

  function resetForm() {
    setDxResult(null)
    setDxRejection('')
    setSymptoms('')
    setImage(null)
    setImagePhotoDataUrl('')
    setAudio(null)
    if (prescriptionPreview) {
      URL.revokeObjectURL(prescriptionPreview)
    }
    setPrescription(null)
    setPrescriptionPreview(null)
    setPrescriptionResult(null)
    setPrescriptionError('')
    setReportModalOpen(false)
    setCurrentReport(null)
    setAnswer(null)
    setError('')
    setModelWarning('')
    if (imageInput.current) imageInput.current.value = ''
    if (imageCameraInput.current) imageCameraInput.current.value = ''
    if (audioInput.current) audioInput.current.value = ''
    if (prescriptionInput.current) prescriptionInput.current.value = ''
    if (prescriptionCameraInput.current) prescriptionCameraInput.current.value = ''
  }

  function resolveCurrentEscalationContext() {
    if (!currentReport) return { isUrgent: false, locationLabel: '', mapsUrl: '', advisory: '' }
    const escalation = assessDiagnosisEscalation({
      topDisease: currentReport.topDisease,
      diagnosisSummary: currentReport.explanation,
      symptoms: currentReport.symptoms,
      predictions: currentReport.predictions,
      severity: currentReport.severity,
    })
    let localProfileLoc
    try {
      localProfileLoc = localStorage.getItem('poultry-profile-location') || ''
    } catch {
      localProfileLoc = ''
    }
    const locationLabel = resolveFarmUpazilaDistrict({
      profileLocation: profile?.farm_location || localProfileLoc,
      shedDistrict: currentReport.shedDistrict || profile?.district || '',
      shedUpazila: currentReport.shedUpazila || profile?.upazila || '',
      weatherCity,
      geoCity: geoLocationCity,
    })
    return {
      ...escalation,
      locationLabel,
      mapsUrl: buildUloGoogleMapsSearchUrl(locationLabel),
      advisory: buildUrgentUloAdvisoryText(locationLabel, language),
    }
  }

  function handleEscalateToTelemedicine() {
    if (!currentReport) return
    const ctx = resolveCurrentEscalationContext()
    setReportModalOpen(false)
    const summaryConcern = `${currentReport.topDisease} (${currentReport.topConfidence})${currentReport.symptoms ? `: ${currentReport.symptoms}` : ''}`
    requestTelemedicineReferral({
      concern: summaryConcern,
      diagnosis: `${currentReport.topDisease} (${currentReport.topConfidence})`,
      confidence: currentReport.topConfidence,
      symptoms: currentReport.symptoms || '',
      birdType: currentReport.birdType || 'Broiler',
      flockCount: currentReport.flockCount || '',
      birdAgeDays: currentReport.birdAgeDays || '',
      shedId: currentReport.shedId || '',
      shedName: currentReport.shedName || '',
      district: currentReport.shedDistrict || profile?.district || '',
      upazila: currentReport.shedUpazila || profile?.upazila || ctx.locationLabel,
      photos: currentReport.photoAttachments || [],
    })
  }

  function renderUrgentClinicalCard() {
    const ctx = resolveCurrentEscalationContext()
    if (!ctx.isUrgent) return null
    return (
      <section
        className={`pmx-urgent-escalation-card is-${ctx.riskLevel} dark:bg-red-950/40 dark:border-red-800`}
        role="alert"
        aria-label={t('escalationCardHeading')}
      >
        <div className="pmx-urgent-esc-head">
          <AlertTriangle size={18} aria-hidden="true" />
          <strong>{t('escalationCardHeading')}</strong>
          <span className="pmx-urgent-esc-loc">{ctx.locationLabel}</span>
        </div>
        <p className="pmx-urgent-esc-copy">{ctx.advisory}</p>
        <div className="pmx-urgent-esc-actions">
          <a
            href={ctx.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="pmx-urgent-ulo-map-btn"
          >
            <MapPin size={15} aria-hidden="true" />
            <span>{t('escalationFindUloBtn')}</span>
          </a>
          <button
            type="button"
            className="pmx-urgent-telemed-btn"
            onClick={handleEscalateToTelemedicine}
          >
            <Stethoscope size={15} aria-hidden="true" />
            <span>{t('escalationConsultOnlineBtn')}</span>
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className={`diagnosis-hub bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white${only ? ' is-focused' : ''}`} aria-labelledby={only ? undefined : 'diagnosis-hub-title'}>
      {only !== 'prescription' && <AiSafetyBanner />}
      <div className="diagnosis-hub-heading">
        <div className="diagnosis-heading-icon"><Icon name="stethoscope" size={20} /></div>
        <div className="diagnosis-heading-copy">
          <span className="diagnosis-kicker">{t('diagnosisHubEyebrow')}</span>
          <h2 id="diagnosis-hub-title">{t('diagnosisHubTitle')}</h2>
          <p>{t('diagnosisHubDescription')}</p>
        </div>
      </div>

      {only !== 'prescription' && <form onSubmit={submitDiagnosis}>
        <section
          className={`diagnosis-tool-card diagnosis-smart-card bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700${isSmartOpen ? '' : ' is-collapsed'}`}
          aria-labelledby="smart-diagnosis-title"
        >
          <button
            type="button"
            className="diagnosis-accordion-trigger dark:text-white"
            aria-expanded={isSmartOpen}
            aria-controls="smart-diagnosis-panel"
            onClick={handleToggleSmart}
          >
            <div className="diagnosis-accordion-lead">
              <span className="diagnosis-section-icon"><Icon name="spark" size={18} /></span>
              <div className="diagnosis-accordion-copy">
                <span className="diagnosis-section-kicker dark:text-gray-200 dark:font-semibold">{t('sectionOne')}</span>
                <h3 id="smart-diagnosis-title" className="dark:text-white dark:font-bold">{t('smartDiagnosis')}</h3>
                <p className="dark:text-gray-200">{t('smartDiagnosisDescription')}</p>
              </div>
            </div>
            <div className="home-accordion-meta">
              <span
                className={`home-status-pill ${
                  loading
                    ? 'home-status-pill--warn'
                    : currentReport
                    ? 'home-status-pill--ok'
                    : (symptoms.trim() || image || audio)
                    ? 'home-status-pill--warn'
                    : 'home-status-pill--ok'
                }`}
              >
                {loading
                  ? (language === 'bn' ? 'বিশ্লেষণ চলছে...' : 'Analyzing...')
                  : currentReport
                  ? `${currentReport.topDisease} (${currentReport.topConfidence})`
                  : (symptoms.trim() || image || audio)
                  ? (language === 'bn' ? 'তথ্য প্রস্তুত' : 'Input Ready')
                  : (language === 'bn' ? 'এআই প্রস্তুত' : 'AI Ready')}
              </span>
              <Icon className={`home-accordion-chevron${isSmartOpen ? ' is-open' : ''}`} name="chevron" size={17} />
            </div>
          </button>

          {isSmartOpen && (
            <div id="smart-diagnosis-panel" className="diagnosis-accordion-panel">
              {shedsList.length > 0 && (
                <div className="mb-3">
                  <label className="diagnosis-symptom-label dark:text-gray-100 dark:font-semibold" htmlFor="diagnosis-shed-select">
                    {language === 'bn' ? 'নিবন্ধিত শেড সংযুক্ত করুন (ঐচ্ছিক)' : 'Associate Registered Shed (Optional)'}
                  </label>
                  <select
                    id="diagnosis-shed-select"
                    className="diagnosis-symptom-input dark:bg-gray-900 dark:text-white dark:border-gray-600"
                    style={{ padding: '8px 10px', fontSize: '12.5px' }}
                    value={selectedShedId}
                    onChange={(event) => setSelectedShedId(event.target.value)}
                  >
                    <option value="">
                      {language === 'bn' ? '-- সাধারণ / অনির্ধারিত শেড --' : '-- General / Unassigned Flock --'}
                    </option>
                    {shedsList.map((shed) => (
                      <option key={shed.id} value={shed.id}>
                        {shed.name} · {shed.species} · {shed.birdCount} {language === 'bn' ? 'পাখি' : 'birds'} ({language === 'bn' ? `দিন ${shed.currentAgeDays}` : `Day ${shed.currentAgeDays}`})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {!selectedShedId && (
                <div className="pmx-diag-quick-flock-grid">
                  <label className="diagnosis-symptom-label dark:text-gray-100">
                    <span>{t('birdType')}</span>
                    <select
                      className="diagnosis-symptom-input dark:bg-gray-900 dark:text-white dark:border-gray-600"
                      style={{ padding: '7px 9px', fontSize: '12px' }}
                      value={quickBirdType}
                      onChange={(e) => setQuickBirdType(e.target.value)}
                    >
                      {['Broiler', 'Layer', 'Sonali', 'Duck', 'Native'].map((bType) => (
                        <option key={bType} value={bType}>{t(`birdTypes.${bType}`, bType)}</option>
                      ))}
                    </select>
                  </label>
                  <label className="diagnosis-symptom-label dark:text-gray-100">
                    <span>{t('flockSize')}</span>
                    <input
                      type="number"
                      min="1"
                      className="diagnosis-symptom-input dark:bg-gray-900 dark:text-white dark:border-gray-600"
                      style={{ padding: '7px 9px', fontSize: '12px' }}
                      value={quickFlockCount}
                      onChange={(e) => setQuickFlockCount(e.target.value)}
                      placeholder="e.g. 500"
                    />
                  </label>
                  <label className="diagnosis-symptom-label dark:text-gray-100">
                    <span>{t('age')} ({t('days')})</span>
                    <input
                      type="number"
                      min="1"
                      className="diagnosis-symptom-input dark:bg-gray-900 dark:text-white dark:border-gray-600"
                      style={{ padding: '7px 9px', fontSize: '12px' }}
                      value={quickAgeDays}
                      onChange={(e) => setQuickAgeDays(e.target.value)}
                      placeholder="e.g. 21"
                    />
                  </label>
                </div>
              )}
              <label className="diagnosis-symptom-label dark:text-gray-100 dark:font-semibold" htmlFor="diagnosis-symptoms">{t('symptomsLabel')}</label>
          <div className="diagnosis-textarea-wrap">
            <textarea
              id="diagnosis-symptoms"
              className="diagnosis-symptom-input dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
              value={symptoms}
              onChange={(event) => setSymptoms(event.target.value)}
              placeholder={t('symptomsPlaceholder')}
              rows="3"
            />
            <button className={`diagnosis-textarea-mic${speech.listening ? ' is-listening' : ''}`} type="button" aria-label={t(speech.listening ? 'stopVoiceTyping' : 'startVoiceTyping')} aria-pressed={speech.listening} onClick={() => { setError(''); speech.start() }} disabled={loading}><Icon name="mic" size={16} /></button>
          </div>
          <div className="diagnosis-attachment-grid diagnosis-media-grid">
          <section className="diagnosis-attachment" aria-labelledby="diagnosis-image-title">
            <div className="diagnosis-input-card-heading dark:text-gray-100">
              <span className="attachment-icon attachment-icon--image"><Icon name="image" size={19} /></span>
              <div><h3 id="diagnosis-image-title" className="dark:text-white dark:font-bold">{t('flockImageTitle')}</h3><p className="dark:text-gray-200">{image?.name || t('flockImageDescription')}</p></div>
              {image && <button className="remove-attachment" type="button" aria-label={t('removeImage')} onClick={() => { setImage(null); setImagePhotoDataUrl(''); if (imageInput.current) imageInput.current.value = ''; if (imageCameraInput.current) imageCameraInput.current.value = '' }}><Icon name="remove" size={16} /></button>}
            </div>
            <div className="diagnosis-input-options">
              <input ref={imageInput} className="visually-hidden-input" type="file" accept="image/jpeg,image/png" aria-label={t('uploadImage')} onChange={(event) => handleDiagnosisImageSelect(event.target.files?.[0])} />
              <input ref={imageCameraInput} className="visually-hidden-input" type="file" accept="image/jpeg,image/png" capture="environment" aria-label={t('useLiveCamera')} onChange={(event) => handleDiagnosisImageSelect(event.target.files?.[0])} />
              <button className={`diagnosis-input-option dark:text-gray-100 dark:border-gray-600 dark:hover:bg-gray-700${image ? ' has-file' : ''}`} type="button" aria-label={t('uploadImage')} onClick={() => imageInput.current?.click()}>
                <Icon name="upload" size={15} /><span>{t('uploadShort')}</span>
              </button>
              <button className="diagnosis-input-option dark:text-gray-100 dark:border-gray-600 dark:hover:bg-gray-700" type="button" aria-label={t('useLiveCamera')} onClick={() => imageCameraInput.current?.click()}>
                <Icon name="camera" size={15} /><span>{t('liveShort')}</span>
              </button>
            </div>
          </section>

          <section className="diagnosis-attachment" aria-labelledby="diagnosis-audio-title">
            <div className="diagnosis-input-card-heading dark:text-gray-100">
              <span className="attachment-icon attachment-icon--audio"><Icon name="mic" size={19} /></span>
              <div><h3 id="diagnosis-audio-title" className="dark:text-white dark:font-bold">{t('audioObservationTitle')}</h3><p className="dark:text-gray-200">{audio?.name || t('audioObservationDescription')}</p></div>
              {audio && <button className="remove-attachment" type="button" aria-label={t('removeAudio')} onClick={() => { setAudio(null); if (audioInput.current) audioInput.current.value = '' }}><Icon name="remove" size={16} /></button>}
            </div>
            <div className="upload-type-category-actions diagnosis-smart-audio-actions">
              {ENABLE_AUDIO_DIAGNOSIS ? (
                <>
                  <input ref={audioInput} className="visually-hidden-input" type="file" accept="audio/*" aria-label={t('uploadAudioFile')} onChange={(event) => { setAudio(acceptFile(event.target.files?.[0], 'audio')); event.target.value = '' }} />
                  <button className="upload-type-action upload-type-action--upload" type="button" aria-label={t('uploadAudioFile')} onClick={() => audioInput.current?.click()}>
                    <Icon name="upload" size={15} /><span>{t('uploadShort')}</span>
                  </button>
                  <VoiceRecorder compact buttonLabel={t('liveShort')} buttonAriaLabel={t('recordLiveAudio')} onAudioReady={(blob) => setAudio(new File([blob], `flock-audio-${Date.now()}.webm`, { type: blob.type || 'audio/webm' }))} />
                </>
              ) : (
                <>
                  <button className="upload-type-action upload-type-action--upload" type="button" aria-label={t('uploadAudioFile')} aria-describedby="diagnosis-audio-notice" onClick={() => setAudioNoticeOpen(true)}>
                    <Icon name="upload" size={15} /><span>{t('uploadShort')}</span>
                  </button>
                  <button className="upload-type-action" type="button" aria-label={t('recordLiveAudio')} aria-describedby="diagnosis-audio-notice" onClick={() => setAudioNoticeOpen(true)}>
                    <Icon name="mic" size={15} /><span>{t('liveShort')}</span>
                  </button>
                </>
              )}
            </div>
            {!ENABLE_AUDIO_DIAGNOSIS && audioNoticeOpen && (
              <p id="diagnosis-audio-notice" className="diagnosis-audio-notice" role="status">
                <Icon name="mic" size={15} />
                <span>{t('audioDiagnosisUnavailable')}</span>
              </p>
            )}
          </section>
          </div>

          <p className="diagnosis-accuracy-note"><Icon name="spark" size={15} />{t('accuracyTip')}</p>
          {error && <p className="diagnosis-error" role="alert">{error}</p>}
          {modelWarning && <p className="diagnosis-warning" role="status">{modelWarning}</p>}
          {historyWarning && <p className="diagnosis-warning" role="status">{historyWarning}</p>}

          <div className="diagnosis-actions">
            <button className="diagnosis-submit" type="submit" disabled={loading || !(symptoms.trim() || image || audio)}>
              {loading ? <span className="ai-spinner" /> : <Icon name="stethoscope" size={17} />}
              {loading ? t('analyzing') : t('analyzeFlock')}
            </button>
            {(image || audio || prescription || symptoms || answer || currentReport) && <button className="diagnosis-reset" type="button" onClick={resetForm}>{t('clearForm')}</button>}
          </div>

          {dxRejection && <DxImageRejection reason={dxRejection} t={t} onRemovePhoto={() => { setImage(null); setImagePhotoDataUrl(''); setDxRejection('') }} />}
          {dxResult && <DxResultPanel result={dxResult} t={t} language={language} onEscalate={handleEscalateToTelemedicine} symptoms={symptoms.trim()} userRole={toAiAccessRole(role)} hideConsult={role === 'REGISTERED_VET'} />}

          {currentReport && (
            <>
              <div style={{ marginTop: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderRadius: '12px', background: '#f0fdf4', border: '1px solid #bbf7d0', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Icon name="spark" size={16} />
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#166534' }}>
                    {language === 'bn' ? 'সর্বশেষ স্ক্রীনিং রিপোর্ট:' : 'Latest Screening Report:'} <strong>{currentReport.topDisease}</strong> ({currentReport.topConfidence})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    modalOpenedAtRef.current = Date.now()
                    setReportModalOpen(true)
                  }}
                  className="diagnosis-glass-button"
                  style={{ padding: '5px 12px', fontSize: '11px', fontWeight: 700, color: '#15803d', borderColor: '#86efac', background: '#ffffff', cursor: 'pointer' }}
                >
                  <Icon name="spark" size={13} />
                  <span>{language === 'bn' ? 'রিপোর্ট উইন্ডো খুলুন' : 'Open Report Window'}</span>
                </button>
              </div>
              {renderUrgentClinicalCard()}
              <EthicalCareBar
                compact
                prefillConcern={`${currentReport.topDisease} (${currentReport.topConfidence})${symptoms.trim() ? `: ${symptoms.trim()}` : ''}`}
                district={currentReport.shedDistrict || ''}
              />
            </>
          )}
            </div>
          )}
        </section>
      </form>}

      {only !== 'smart' && <section
        className={`diagnosis-tool-card diagnosis-prescription-card bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700${isRxOpen ? '' : ' is-collapsed'}`}
        aria-labelledby="prescription-info-title"
      >
        <button
          type="button"
          className="diagnosis-accordion-trigger dark:text-gray-100"
          aria-expanded={isRxOpen}
          aria-controls="prescription-analyzer-panel"
          onClick={handleToggleRx}
        >
          <div className="diagnosis-accordion-lead">
            <span className="diagnosis-section-icon"><Icon name="pill" size={18} /></span>
            <div className="diagnosis-accordion-copy">
              <span className="diagnosis-section-kicker dark:text-gray-300">{t('sectionTwo')}</span>
              <h3 id="prescription-info-title" className="dark:text-gray-100">{t('prescriptionWithdrawal')}</h3>
              <p className="dark:text-gray-300">{t('prescriptionWithdrawalDescription')}</p>
            </div>
          </div>
          <div className="home-accordion-meta">
            <span
              className={`home-status-pill ${
                prescriptionLoading
                  ? 'home-status-pill--warn'
                  : prescriptionResult?.medicines?.length > 0
                  ? 'home-status-pill--ok'
                  : prescription
                  ? 'home-status-pill--warn'
                  : ''
              }`}
            >
              {prescriptionLoading
                ? (language === 'bn' ? 'স্ক্যান চলছে...' : 'Scanning...')
                : prescriptionResult?.medicines?.length > 0
                ? (language === 'bn' ? `${prescriptionResult.medicines.length}টি ওষুধ বিশ্লেষিত` : `${prescriptionResult.medicines.length} Medicine${prescriptionResult.medicines.length > 1 ? 's' : ''} Analyzed`)
                : prescription
                ? (language === 'bn' ? 'ফাইল প্রস্তুত' : 'File Ready')
                : (language === 'bn' ? 'ওষুধ ও উইথড্রয়াল' : 'Rx & Withdrawal')}
            </span>
            <Icon className={`home-accordion-chevron${isRxOpen ? ' is-open' : ''}`} name="chevron" size={17} />
          </div>
        </button>

        {isRxOpen && (
          <div id="prescription-analyzer-panel" className="diagnosis-accordion-panel">
        {/* Same order as Disease Check: folded safety note, folded "How it checks", the two photo
            tiles, then the full-width medicine search. Flock questions open in a sheet when needed. */}
        <div className="rx-ui-safety rx-ui-safety--top"><AiSafetyBanner /></div>
        <FoldSection id="rx-how" icon={Info} title={t('rxUiHowChecksTitle')} summary={t('rxUiHowSummary')} className="rx-ui-fold">
          <p className="rx-context-hint">{t('rxUiHowBody')}</p>
          <p className="rx-dates-prompt"><Icon name="calculator" size={15} /> <span>{t('rxDatesPrompt')}</span></p>
        </FoldSection>

        <div className="rx-ui-actions-card">
          <div className="rx-ui-actions rx-ui-grid2" role="group" aria-label={t('rxUiActionsTitle')}>
            <button type="button" className="rx-ui-action" onClick={() => prescriptionCameraInput.current?.click()}>
              <span className="rx-ui-badge rx-ui-badge--scan" aria-hidden="true"><Icon name="camera" size={19} /></span>
              <span className="rx-ui-action__text"><strong>{t('takePhotoScan')}</strong><small>{t('rxUiScanSub')}</small></span>
            </button>
            <button type="button" className="rx-ui-action" onClick={() => prescriptionInput.current?.click()}>
              <span className="rx-ui-badge rx-ui-badge--upload" aria-hidden="true"><Icon name="upload" size={19} /></span>
              <span className="rx-ui-action__text"><strong>{t('rxUiUploadTitle')}</strong><small>{t('rxUiUploadSub')}</small></span>
            </button>
          </div>

          {/* Always mounted: the Scan / Upload tiles open them. */}
          <input
            ref={prescriptionInput}
            className="visually-hidden-input"
            type="file"
            accept="application/pdf,.pdf,image/jpeg,image/png,image/webp"
            aria-label={t('uploadPrescription')}
            onChange={(event) => {
              handlePrescriptionSelect(event.target.files?.[0])
              event.target.value = ''
            }}
          />
          <input
            ref={prescriptionCameraInput}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            aria-label={t('useLiveCamera')}
            onChange={(event) => {
              handlePrescriptionSelect(event.target.files?.[0])
              event.target.value = ''
            }}
          />

          {isRxContextReusable(rxContext) && (
            <p className="rx-session-flock">
              <Icon name="bird" size={15} />
              <span>{t('rxSheetUsing')}: {[t(`rxPrescriber_${rxContext.prescribedBy}`), t(`rxProduction_${rxContext.productionType}`), rxLocationLabel(rxContext.location, language)].filter(Boolean).join(' · ')}</span>
              <button type="button" className="rx-sheet-link" onClick={() => setRxSheet({ purpose: 'edit' })}>{t('rxSheetEdit')}</button>
            </p>
          )}

          <div className="rx-ui-search">
            <form className="rx-search-form" onSubmit={(event) => { event.preventDefault(); runDrugSearch() }} role="search">
              <input
                type="search"
                value={drugQuery}
                maxLength={120}
                placeholder={t('rxSearchPlaceholder')}
                aria-label={t('rxModeSearch')}
                aria-autocomplete="list"
                aria-expanded={drugSuggestions.length > 0}
                aria-controls="rx-suggest-list"
                autoComplete="off"
                onChange={(event) => updateDrugQuery(event.target.value)}
                onBlur={() => setDrugSuggestions([])}
                onKeyDown={(event) => { if (event.key === 'Escape') setDrugSuggestions([]) }}
              />
              <button type="submit" className="diagnosis-submit" disabled={drugSearchLoading || drugQuery.trim().length < 2}>
                {drugSearchLoading ? <span className="ai-spinner" /> : <Icon name="search" size={16} />}
                <span>{t('rxSearchButton')}</span>
              </button>
            </form>
            {drugSuggestions.length > 0 && (
              <ul className="rx-suggest" id="rx-suggest-list" role="listbox" aria-label={t('rxModeSearch')}>
                {drugSuggestions.map((item) => (
                  <li key={`${item.kind}:${item.name}`} role="option" aria-selected="false">
                    {/* mousedown (not click) so the input's blur does not close the list first */}
                    <button type="button" onMouseDown={(event) => { event.preventDefault(); runDrugSearch(item.name) }}>
                      <Icon name={item.kind === 'brand' ? 'pill' : 'search'} size={15} />
                      <span className="rx-suggest__name">
                        {item.name}
                        {item.kind === 'brand' && item.genericNames?.length > 0 && <small>{item.genericNames.join(' + ')}</small>}
                      </span>
                      {item.banned
                        ? <span className="rx-suggest__tag is-banned">{t('rxSuggestBanned')}</span>
                        : item.antimicrobial && <span className="rx-suggest__tag">{t('rxSuggestAntibiotic')}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="rx-context-hint">{t('rxSearchHint')}</p>
          </div>

          {rxMode === 'scan' && prescription && (
            <div className="prescription-staged-box rx-ui-inline-panel dark:bg-gray-900/60 dark:border-gray-700">
              <div className="prescription-preview-row">
                <div className="prescription-preview-thumb">
                  {prescriptionPreview ? (
                    <img src={prescriptionPreview} alt={prescription.name} className="prescription-preview-img" />
                  ) : (
                    <div className="prescription-preview-doc-icon">
                      <Icon name="pdf" size={24} />
                    </div>
                  )}
                </div>
                <div className="prescription-preview-meta">
                  <span className="prescription-preview-filename" title={prescription.name}>
                    {prescription.name}
                  </span>
                  <span className="prescription-preview-filesize">
                    {(prescription.size / 1024).toFixed(1)} KB • {prescription.type.startsWith('image/') ? (language === 'bn' ? 'প্রেসক্রিপশন ছবি' : 'Prescription Image') : 'PDF Document'}
                  </span>
                </div>
                <button
                  type="button"
                  className="prescription-remove-btn"
                  onClick={removePrescription}
                  aria-label={language === 'bn' ? 'ছবি সরিয়ে ফেলুন' : 'Remove prescription image'}
                  title={language === 'bn' ? 'ছবি সরিয়ে ফেলুন' : 'Remove image'}
                >
                  ✕
                </button>
              </div>

              {!prescriptionLoading && !rxDraft && !prescriptionResult && (
                <div className="prescription-action-row">
                  <button type="button" className="diagnosis-submit prescription-analyze-btn" onClick={() => startPrescriptionAnalysis(prescription)}>
                    <Icon name="stethoscope" size={17} />
                    <span>{language === 'bn' ? 'প্রেসক্রিপশন বিশ্লেষণ করুন' : 'Analyze Prescription'}</span>
                  </button>
                </div>
              )}

              {prescriptionLoading && (
                <div className="prescription-rag-loading" role="status" style={{ marginTop: '10px' }}>
                  <span className="ai-spinner" />
                  <span>
                    {language === 'bn'
                      ? 'AI ভিশন মডেল ও স্থানীয় ড্রাগ উইথড্রয়াল ডাটাবেস যাচাই করা হচ্ছে…'
                      : 'Reading prescription and extracting drug withdrawal periods…'}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {rxMode === 'search' && drugSearchError && <p className="diagnosis-error" role="alert">{drugSearchError}</p>}
        {rxMode === 'search' && drugSearchResult && (
          <div className="prescription-inline-card dark:bg-gray-900/90 dark:border-gray-700">
            <div className="prescription-inline-header">
              <h4 className="prescription-inline-title dark:text-white">{t('rxUiSearchResultTitle')}</h4>
            </div>
            <div className="prescription-medicines-list">
              {drugSearchResult.offline && <p className="rx-alert is-info">{t('rxOfflineResult')}</p>}
              {drugSearchResult.withdrawalStatus === 'unknown_drug' ? (
                <RxNotFoundCard
                  name={drugSearchResult.inputName || drugSearchResult.tradeName || drugQuery}
                  t={t}
                  onSearchGeneric={searchByGeneric}
                  onScanPacket={() => prescriptionCameraInput.current?.click()}
                />
              ) : (
                <>
                  <RxMedicineCard drug={drugSearchResult} t={t} language={language} />
                  {drugInfoOnly && drugSearchResult.antimicrobials?.length > 0 && (
                    <p className="rx-info-note">
                      <span>{t('rxInfoOnlyNote')}</span>
                      <button type="button" className="rx-sheet-link" onClick={() => chooseSearchPurpose(drugSearchResult.inputName || drugQuery, true)}>{t('rxPurposeFlock')}</button>
                    </p>
                  )}
                  <RxSafeDates medicines={[drugSearchResult]} productionType={drugInfoOnly ? '' : rxContext.productionType} t={t} language={language} />
                </>
              )}
            </div>
          </div>
        )}

        {rxMode === 'scan' && (<>
        {rxDraft && (
          <RxConfirmStep
            key={rxDraft.recordId}
            draft={rxDraft}
            loading={rxConfirming}
            onConfirm={confirmPrescriptionDraft}
            onCancel={cancelPrescriptionDraft}
            t={t}
          />
        )}

        {prescriptionError && (
          <p className="diagnosis-error" role="alert" style={{ marginTop: '12px' }}>
            {prescriptionError}
          </p>
        )}

        {prescriptionResult && (
          <div className="prescription-inline-card dark:bg-gray-900/90 dark:border-gray-700">
            <div className="prescription-inline-header">
              <div>
                <span className="prescription-kicker">
                  {t('rxResultKicker')}
                </span>
                <h4 className="prescription-inline-title dark:text-white">
                  {language === 'bn' ? 'ওষুধের উইথড্রয়াল ও প্রত্যাহার তথ্য' : 'Drug Withdrawal & Residue Safety'}
                </h4>
              </div>
              <button
                type="button"
                className="prescription-clear-btn"
                onClick={removePrescription}
              >
                ✕ {language === 'bn' ? 'নতুন স্ক্যান / সাফ করুন' : 'Clear / New Scan'}
              </button>
            </div>

            {/* Never folded: a banned medicine is flagged above the list as well as on its own card. */}
            {prescriptionResult.medicines?.some((drug) => drug.withdrawalStatus === 'banned_bd') && (
              <p className="rx-alert is-critical rx-ui-banned-summary" role="alert">
                <Icon name="alert" size={15} /> <span>{t('rxUiBannedSummary')}</span>
              </p>
            )}

            {prescriptionResult.transcription && (
              <p className="prescription-transcription-note dark:text-gray-300 dark:bg-gray-800/80">
                <Icon name="book" size={14} />
                <span>{prescriptionResult.transcription}</span>
              </p>
            )}

            {prescriptionResult.medicines?.length > 0 && (
              <h5 className="rx-ui-results-title">
                {t('rxUiResultsTitle')} <span className="rx-ui-count">{prescriptionResult.medicines.length}</span>
              </h5>
            )}

            <div className="prescription-medicines-list">
              {prescriptionResult.medicines?.length === 0 && (
                <p className="prescription-item-indications dark:text-gray-300">
                  {prescriptionResult.message || (language === 'bn' ? 'কোনো ওষুধের নাম নির্ভরযোগ্যভাবে পড়া যায়নি। আরও পরিষ্কার ছবি দিন।' : 'No medicine names could be reliably identified. Please try a clearer image.')}
                </p>
              )}
              {prescriptionResult.medicines?.map((drug, index) => (drug.withdrawalStatus === 'unknown_drug' ? (
                <RxNotFoundCard
                  key={`${drug.inputName || drug.tradeName}-${index}`}
                  name={drug.inputName || drug.tradeName || ''}
                  t={t}
                  onSearchGeneric={searchByGeneric}
                  onScanPacket={() => prescriptionCameraInput.current?.click()}
                />
              ) : (
                <RxMedicineCard key={`${drug.inputName || drug.tradeName}-${index}`} drug={drug} t={t} language={language} />
              )))}
              {prescriptionResult.medicines?.some((drug) => drug.withdrawalStatus !== 'unknown_drug') && (
                <RxSafeDates medicines={prescriptionResult.medicines.filter((drug) => drug.withdrawalStatus !== 'unknown_drug')} productionType={rxContext.productionType} t={t} language={language} />
              )}
            </div>

            <EthicalCareBar
              compact
              prefillConcern={prescriptionResult.medicines?.map((m) => m.inputName || m.tradeName).filter(Boolean).join(', ')}
            />
          </div>
        )}
        </>)}

        {rxSheet && (
          <RxContextSheet
            initial={rxContext}
            onConfirm={confirmRxSheet}
            onCancel={cancelRxSheet}
            t={t}
            language={language}
            profile={profile}
            sheds={shedsList}
          />
        )}
        {rxPurpose && (
          <RxPurposePrompt
            t={t}
            onFlock={() => chooseSearchPurpose(rxPurpose.query, true)}
            onInfo={() => chooseSearchPurpose(rxPurpose.query, false)}
            onCancel={cancelRxPurpose}
          />
        )}
          </div>
        )}
      </section>}

      {reportModalOpen && currentReport && createPortal(
        <div
          className="diagnosis-report-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && Date.now() - modalOpenedAtRef.current > 400) {
              setReportModalOpen(false)
            }
          }}
        >
          <section
            className="diagnosis-report-modal dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700"
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-modal-title"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Fixed Header */}
            <div className="diagnosis-report-header dark:bg-gray-800 dark:border-gray-700">
              <div>
                <span className="diagnosis-section-kicker dark:text-gray-300">
                  {language === 'bn' ? 'ক্লিনিকাল ট্রায়াজ রিপোর্ট' : 'CLINICAL TRIAGE REPORT'}
                </span>
                <h3 id="report-modal-title" className="dark:text-white" style={{ margin: '2px 0 0', fontSize: '15px', fontWeight: 800 }}>
                  {language === 'bn' ? 'ফ্লক স্বাস্থ্য স্ক্রীনিং ফলাফল' : 'Flock Health Screening'}
                </h3>
              </div>
              <button
                className="dark:text-gray-100 dark:hover:bg-gray-700 dark:focus:bg-gray-700"
                type="button"
                onClick={() => setReportModalOpen(false)}
                aria-label={language === 'bn' ? 'রিপোর্ট উইন্ডো বন্ধ করুন' : 'Close diagnostic report'}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center' }}
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="diagnosis-report-body">
              <div className="diagnosis-report-badge-list">
                {currentReport.hasImage && (
                  <span className="diagnosis-report-badge">
                    <Icon name="image" size={12} />
                    <span>{currentReport.imageName || (language === 'bn' ? 'ফ্লকের ছবি' : 'Flock Image')}</span>
                  </span>
                )}
                {currentReport.hasAudio && (
                  <span className="diagnosis-report-badge">
                    <Icon name="mic" size={12} />
                    <span>{currentReport.audioName || (language === 'bn' ? 'ফ্লকের অডিও' : 'Flock Audio')}</span>
                  </span>
                )}
                {currentReport.hasText && (
                  <span className="diagnosis-report-badge">
                    <Icon name="spark" size={12} />
                    <span>{language === 'bn' ? 'বর্ণিত লক্ষণ' : 'Symptoms Noted'}</span>
                  </span>
                )}
              </div>

              {/* 1. Primary Diagnosis Card */}
              <div className="diagnosis-report-top-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#166534' }}>
                    {language === 'bn' ? 'শনাক্তকৃত প্রধান রোগ' : 'Primary Condition Detected'}
                  </span>
                  <span style={{ fontSize: '13px', fontWeight: 800, color: '#15803d' }}>
                    {currentReport.topConfidence}
                  </span>
                </div>
                <h4 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0f172a' }}>
                  {currentReport.topDisease}
                </h4>
                <p style={{ margin: '3px 0 0', fontSize: '10px', color: '#475569' }}>
                  {currentReport.hasImage
                    ? (language === 'bn' ? 'অন-ডিভাইস এজ ভিশন মডেল (i4VE4hlCa) দ্বারা বিশ্লেষিত।' : 'Calculated client-side via Google Teachable Machine edge vision model (i4VE4hlCa).')
                    : (language === 'bn' ? 'লোকাল পোল্ট্রি প্যাথোজেন এবং লক্ষণ সূচকের সাথে যাচাইকৃত।' : 'Screened against local clinical poultry pathogen and symptom indices.')}
                </p>
              </div>

              {renderUrgentClinicalCard()}

              {currentReport.dx?.alerts?.filter((item) => item.severity === 'critical').map((item) => (
                <p key={item.code} className="rx-alert is-critical">{language === 'bn' ? item.message_bn : item.message_en}</p>
              ))}

              {/* 2. Confidence Breakdown (micro-scrollable list) */}
              {currentReport.predictions?.length > 0 && (
                <div className="diagnosis-report-breakdown">
                  <h5 style={{ margin: '0 0 8px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748b' }}>
                    {currentReport.isDxMatch ? t('dxMatchHeading') : (language === 'bn' ? 'সম্ভাব্য রোগের শতকরা হার (% স্কোর)' : 'Confidence Breakdown (% Score)')}
                  </h5>
                  <div className="diagnosis-report-breakdown-list">
                    {deduplicatePredictions(currentReport.predictions).map((pred) => {
                      const pct = typeof pred.confidence === 'number'
                        ? Math.min(100, Math.max(0, Math.round(pred.confidence * 100)))
                        : parseInt(pred.percentage, 10) || 0
                      return (
                        <div key={pred.disease} className="diagnosis-report-breakdown-row">
                          <span style={{ minWidth: '110px', fontWeight: 600, fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={pred.disease}>
                            {pred.disease}
                          </span>
                          <div className="diagnosis-report-progress-bar-bg">
                            <div className="diagnosis-report-progress-bar-fill" style={{ width: `${pct}%` }} />
                          </div>
                          <span style={{ minWidth: '45px', textAlign: 'right', fontWeight: 700, fontSize: '11px' }}>
                            {pred.percentage || `${pct}%`}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* 3. AI Clinical Guidance & Biosecurity Advice */}
              <div className="diagnosis-report-ai-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginBottom: '6px' }}>
                  <Icon name="spark" size={15} />
                  <h5 style={{ margin: 0, fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {language === 'bn' ? 'ভেটেরিনারি গাইডলাইন ও খামার জৈবনিরাপত্তা পরামর্শ' : 'Veterinary Guidance & Farm Biosecurity Advice'}
                  </h5>
                </div>

                {currentReport.explanationLoading ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 0', fontSize: '12px', color: '#64748b' }}>
                    <span className="ai-spinner" />
                    <span>{language === 'bn' ? 'ফ্লকের তথ্য পর্যালোচনা করা হচ্ছে এবং জৈবনিরাপত্তা পরামর্শ প্রস্তুত করা হচ্ছে…' : 'Analyzing flock findings and preparing biosecurity guidance…'}</span>
                  </div>
                ) : (
                  <div style={{ fontSize: '11.5px', lineHeight: 1.55, whiteSpace: 'pre-line' }}>
                    <p style={{ margin: 0 }}>{currentReport.explanation}</p>
                    {currentReport.explanationFallback && (
                      <p style={{ margin: '6px 0 0', fontWeight: 600, color: '#b45309' }}>
                        {getReportAiFallbackNote(language)}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 4. Verified Reference Sources (Authentic peer-reviewed literature & portals only; NO YouTube) */}
              {currentReport.sources?.length > 0 && (
                <div className="diagnosis-report-sources-card">
                  <span style={{ fontSize: '10px', fontWeight: 700, color: '#475569', display: 'block', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {language === 'bn' ? 'যাচাইকৃত ভেটেরিনারি রেফারেন্স সোর্স:' : 'Verified Veterinary Reference Sources:'}
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    {currentReport.sources.map((source, sIdx) => {
                      const isObj = typeof source === 'object' && source !== null
                      const title = isObj ? source.title : source
                      const url = isObj ? source.url : null
                      const provider = isObj ? source.provider : null
                      if (url) {
                        return (
                          <a
                            key={url || sIdx}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: '#047857', fontWeight: 600, textDecoration: 'underline' }}
                          >
                            <span>{title} {provider ? `(${provider})` : ''}</span>
                            <Icon name="arrow" size={9} />
                          </a>
                        )
                      }
                      return <span key={sIdx} style={{ fontSize: '11px', color: '#64748b' }}>{title}</span>
                    })}
                  </div>
                </div>
              )}

              {/* 5. Veterinary Safety Notice */}
              <div className="diagnosis-report-disclaimer">
                <strong>{language === 'bn' ? 'জরুরি ভেটেরিনারি নোটিশ:' : 'Veterinary Safety Notice:'}</strong>{' '}
                {language === 'bn'
                  ? 'এটি একটি প্রাথমিক স্ক্রীনিং এইড, কোনো চিকিৎসা প্রেসক্রিপশন নয়। এএমআর (AMR) নীতি অনুসারে কোনো অ্যান্টিবায়োটিক প্রয়োগ করবেন না। সঠিক পরীক্ষা ও ব্যবস্থাপনার জন্য রেজিস্টার্ড ভেটেরিনারি চিকিৎসকের পরামর্শ নিন।'
                  : 'This diagnostic screening aid is designed for early flock triage only. Automated AI does NOT provide antibiotic prescriptions or treatment dosages under AMR stewardship guidelines. Please consult a registered veterinarian or local livestock officer for clinical examination and prescription.'}
              </div>

              <EthicalCareBar
                prefillConcern={`${currentReport.topDisease} (${currentReport.topConfidence})${symptoms.trim() ? `: ${symptoms.trim()}` : ''}`}
                onBeforeAction={() => setReportModalOpen(false)}
              />
            </div>

            {/* Fixed Footer */}
            <div className="diagnosis-report-footer dark:bg-gray-900 dark:border-gray-700">
              <button
                type="button"
                className="diagnosis-glass-button dark:text-gray-100 dark:border-gray-600 dark:hover:bg-gray-700"
                style={{ padding: '6px 14px', fontSize: '11px', fontWeight: 600 }}
                onClick={() => setReportModalOpen(false)}
              >
                {language === 'bn' ? 'রিপোর্ট বন্ধ করুন' : 'Close Report'}
              </button>
            </div>
          </section>
        </div>,
        document.body
      )}



      {saveMessage && <p className="diagnosis-save-message" role="status">{saveMessage}</p>}
    </section>
  )
}
