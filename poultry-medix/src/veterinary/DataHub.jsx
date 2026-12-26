import { useEffect, useMemo, useRef, useState } from 'react'
import { requestSignIn } from '../lib/devAccess.js'
import { supabase } from '../lib/supabase.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import Icon from '../components/Icon.jsx'
import VoiceRecorder from '../components/VoiceRecorder.jsx'
import { OptionalFold, StepHeader, StepNav } from '../components/StepFlow.jsx'
import { refreshPointsFromServer } from '../lib/pointsStore.js'
import { resolveAdminCentroid } from '../lib/geoLocation.js'
import { SHED_SPECIES, getSheds } from '../lib/shedManager.js'
import { localDigits, pluralKey } from '../lib/plural.js'
import { readActivity, recordActivity } from '../lib/activityStore.js'
import { contributionStatusInfo } from '../lib/suggestEditDraft.js'
import {
  CONTRIBUTE_LIMITS,
  approximatePoint,
  bytesToMb,
  checkContributionFile,
  contributionFingerprint,
  formatClipDuration,
  groupContributionFiles,
  hasContributionLocation,
  isDuplicateFingerprint,
  needsFlockLabel,
  readContributeFingerprints,
  saveContributeFingerprint,
  shedToFlockFields,
  summarizeContributionMedia,
} from '../lib/contributeForm.js'
import { signCodesOf } from '../lib/dxSigns.js'
import { getLiveLocation } from '../lib/liveLocation.js'
import { loadReferenceBundle } from '../lib/diseaseReference.js'
import { withEnglishMedicineName } from '../lib/medicineNamesBn.js'
import ContributeLocationField from '../components/ContributeLocationField.jsx'
import { dataHubTopics, supportedUploadTypes } from './dataHubTopics.js'

const FILE_ERROR_KEYS = {
  unsupported: 'dataHubUnsupportedFile',
  fileTooLarge: 'dataHubFileTooLarge',
  maxPhotos: 'ctbMaxPhotos',
  maxClips: 'ctbMaxClips',
  maxFiles: 'dataHubMaxFiles',
  totalTooLarge: 'dataHubTotalTooLarge',
}
const fileKey = (file) => `${file.name}-${file.size}-${file.lastModified || 0}`
const isSupportedUpload = (file) => supportedUploadTypes.has(String(file?.type || '').split(';')[0])

function browserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

/** Dev Guest (local-test bypass) reports saved on this device instead of Supabase. */
function readLocalContributeSubmissions() {
  return readActivity()
    .filter((item) => item.kind === 'contribution' && item.data?.localContribute)
    .slice(0, 5)
    .map((item) => ({ id: item.id, topic: item.data.topic || item.title, created_at: item.at, status: item.status || 'pending' }))
}
const antimicrobialTopicSet = new Set(['Antibiotic Prescribing Patterns', 'Bacterial Culture & AST Results'])
const clinicalSignsTopic = 'Clinical Signs & Symptoms'
const generationOptions = ['Not recorded', '1st Gen', '2nd Gen', '3rd Gen', '4th Gen', '5th Gen']
const initialBirdInformation = {
  flockLabel: '',
  birdType: '',
  age: '',
  ageUnit: 'weeks',
  speciesBreed: '',
  sex: '',
  farmType: '',
  productionSystem: '',
  flockSize: '',
  flockDensity: '',
  humanEntryRestricted: false,
  disinfectantUsed: false,
  cleanSurroundings: false,
  previousIllness: '',
  morbidityRate: '',
  mortalityRate: '',
  vaccinationHistory: '',
  feedSources: [],
  waterSource: '',
  wasteManagement: '',
  observedOn: todayISODate(),
}

function ChoiceField({ legend, name, options, value, onChange }) {
  return (
    <fieldset className="bird-choice-field dark:border-gray-700 dark:text-gray-100">
      <legend>{legend}</legend>
      <div className="bird-choice-options">
        {options.map(({ value: optionValue, label }) => (
          <label key={optionValue}>
            <input type="radio" name={name} value={optionValue} checked={value === optionValue} onChange={onChange} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function todayISODate() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function safeExtension(file) {
  const extension = file.name.split('.').pop()?.toLocaleLowerCase().replace(/[^a-z0-9]/g, '')
  return extension || 'bin'
}

export default function DataHub() {
  const { t, language } = useLanguage()
  const num = (value) => localDigits(value, language)
  const { role, profile, isDevGuest } = useUser()
  const fileInput = useRef(null)
  const imageCameraInput = useRef(null)
  const imageGalleryInput = useRef(null)
  const audioFileInput = useRef(null)
  const videoCameraInput = useRef(null)
  const audioRefs = useRef(new Map())
  const [topic, setTopic] = useState(dataHubTopics[0])
  const [notes, setNotes] = useState('')
  const [birdInformation, setBirdInformation] = useState(initialBirdInformation)
  const [step, setStep] = useState(0)
  const formRef = useRef(null)
  const [clinicalSigns, setClinicalSigns] = useState('')
  const [outcome, setOutcome] = useState('')
  const [veterinarianNotes, setVeterinarianNotes] = useState('')
  const [files, setFiles] = useState([])
  // Clip lengths in seconds by file key (recorder time, or read from the file when the browser can).
  const [clipSeconds, setClipSeconds] = useState({})
  const [playingKey, setPlayingKey] = useState('')
  const [sheds] = useState(() => getSheds())
  const [shedId, setShedId] = useState('')
  // Mandatory location (District + Upazila, or GPS / map pin); starts from the profile's area.
  const initialLocation = () => (getLiveLocation().point?.district ? {
    // Where the contributor is now; the fields can be changed before sending.
    district: getLiveLocation().point.district,
    upazila: getLiveLocation().point.upazila,
    latitude: getLiveLocation().point.lat,
    longitude: getLiveLocation().point.lng,
    source: 'gps',
  } : {
    district: profile?.district || '',
    upazila: profile?.upazila || '',
    latitude: null,
    longitude: null,
    source: profile?.district && profile?.upazila ? 'profile' : '',
  })
  const [contribLocation, setContribLocation] = useState(initialLocation)
  const locationReady = hasContributionLocation(contribLocation)
  const [disease, setDisease] = useState('')
  const [diseaseNames, setDiseaseNames] = useState([])
  useEffect(() => {
    loadReferenceBundle().then((bundle) => setDiseaseNames(Object.values(bundle.diseases))).catch(() => {})
  }, [])
  const [antibioticClass, setAntibioticClass] = useState('')
  const [antibioticName, setAntibioticName] = useState('')
  const [generation, setGeneration] = useState('Not recorded')
  const [submissions, setSubmissions] = useState([])
  const [localRevision, setLocalRevision] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(!isDevGuest)
  const [historyError, setHistoryError] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [toastError, setToastError] = useState('')

  const contributeSteps = [
    { id: 'flock', label: t('contributeStep1') },
    { id: 'media', label: t('contributeStep2') },
    { id: 'location', label: t('contributeStep3') },
  ]
  // Interns and registered vets see the optional details open; others open them with a tap.
  const expandOptional = role === 'INTERN_VET' || role === 'REGISTERED_VET'
  const showAntimicrobialFields = antimicrobialTopicSet.has(topic)
  const isClinicalSignsTopic = topic === clinicalSignsTopic
  const media = useMemo(() => summarizeContributionMedia(files), [files])
  const fileGroups = useMemo(() => groupContributionFiles(files), [files])
  // Local preview URLs for photo thumbnails and sound players; released when the list changes.
  const previewUrls = useMemo(() => files.map((file) => (/^(image|audio)\//.test(file.type) ? URL.createObjectURL(file) : '')), [files])
  useEffect(() => () => previewUrls.forEach((url) => url && URL.revokeObjectURL(url)), [previewUrls])
  const flockNeeded = needsFlockLabel({ flockLabel: birdInformation.flockLabel, files })
  const ownerId = profile?.id || (isDevGuest ? 'dev-guest' : '')
  const localSubmissions = useMemo(() => {
    void localRevision
    return isDevGuest ? readLocalContributeSubmissions() : []
  }, [isDevGuest, localRevision])
  const historyItems = isDevGuest ? localSubmissions : submissions
  const speciesLabel = (species) => {
    const match = SHED_SPECIES.find((item) => item.id === species)
    return match ? (language === 'bn' ? match.labelBn : match.labelEn) : String(species || '')
  }

  useEffect(() => {
    if (!toastError) return undefined
    const timer = window.setTimeout(() => setToastError(''), 3500)
    return () => window.clearTimeout(timer)
  }, [toastError])

  function updateBirdInformation(field, value) {
    setBirdInformation((current) => ({ ...current, [field]: value }))
  }

  function updateBirdChecklist(field, value, checked) {
    setBirdInformation((current) => ({
      ...current,
      [field]: checked
        ? [...current[field], value]
        : current[field].filter((item) => item !== value),
    }))
  }

  // "Other / Manual entry" leaves the current values alone; a shed fills only fields this form has.
  function pickShed(id) {
    setShedId(id)
    const shed = sheds.find((item) => item.id === id)
    if (!shed) return
    const fields = shedToFlockFields(shed, { speciesLabel: speciesLabel(shed.species), dayWord: t('ctbShedDay') })
    setBirdInformation((current) => ({ ...current, ...fields }))
  }

  async function refreshSubmissions() {
    if (isDevGuest) {
      setLocalRevision((rev) => rev + 1)
      return
    }
    setLoadingHistory(true)
    const { data, error: historyError } = await supabase
      .from('clinical_submissions')
      .select('id, topic, created_at, status')
      .order('created_at', { ascending: false })
      .limit(5)
    setLoadingHistory(false)
    if (historyError) {
      setHistoryError(t('dataHubLoadError'))
      throw historyError
    }
    setHistoryError('')
    setSubmissions(data || [])
  }

  useEffect(() => {
    if (isDevGuest) return undefined
    let active = true
    async function loadHistory() {
      const { data, error: historyError } = await supabase
        .from('clinical_submissions')
        .select('id, topic, created_at, status')
        .order('created_at', { ascending: false })
        .limit(5)
      if (!active) return
      setLoadingHistory(false)
      if (historyError) setHistoryError(t('dataHubLoadError'))
      else setSubmissions(data || [])
    }
    loadHistory()
    return () => { active = false }
  }, [t, isDevGuest])

  // Photos and clips are appended; each kind has its own cap and every attachment shares 15 MB.
  function selectFiles(selectedFiles, { seconds = {} } = {}) {
    setError('')
    setSuccess('')
    const combined = [...files]
    let blocked = ''
    for (const file of Array.from(selectedFiles || [])) {
      const reason = checkContributionFile(combined, file, { isSupported: isSupportedUpload })
      if (reason === 'duplicate') continue
      if (reason) {
        blocked = blocked || t(FILE_ERROR_KEYS[reason])
        continue
      }
      combined.push(file)
    }
    if (blocked) setToastError(blocked)
    if (fileInput.current) fileInput.current.value = ''
    if (combined.length === files.length) return
    setFiles(combined)
    const known = Object.entries(seconds).filter(([, value]) => Number.isFinite(value) && value > 0)
    if (known.length) setClipSeconds((current) => ({ ...current, ...Object.fromEntries(known) }))
  }

  function removeFile(index) {
    const key = files[index] ? fileKey(files[index]) : ''
    if (key) audioRefs.current.get(key)?.pause()
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))
  }

  // One clip plays at a time.
  function toggleClip(key) {
    audioRefs.current.forEach((element, elementKey) => {
      if (elementKey !== key && !element.paused) element.pause()
    })
    const element = audioRefs.current.get(key)
    if (!element) return
    if (playingKey === key && !element.paused) {
      element.pause()
      setPlayingKey('')
      return
    }
    element.play().then(() => setPlayingKey(key)).catch(() => setPlayingKey(''))
  }

  // Step 1 checks its own fields; leaving step 2 checks the flock rule (identifier OR a photo / clip).
  function stepError(index) {
    if (index === 0 && showAntimicrobialFields && (!antibioticClass.trim() || !antibioticName.trim())) return { step: 0, message: t('dataHubAntimicrobialRequired') }
    if (index === 1 && flockNeeded) return { step: 0, message: t('clinicalFlockRequired') }
    return null
  }

  function goToStep(index, message = '') {
    setStep(Math.max(0, Math.min(contributeSteps.length - 1, index)))
    setError(message)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function goNext() {
    const problem = stepError(step)
    if (problem) {
      if (problem.step !== step) goToStep(problem.step, problem.message)
      else setError(problem.message)
      return
    }
    setSuccess('')
    goToStep(step + 1)
  }

  // Enter in a field moves to the next step; only the last step sends the contribution.
  function handleFormSubmit(event) {
    if (step < contributeSteps.length - 1) {
      event.preventDefault()
      goNext()
      return
    }
    submitContribution(event)
  }

  function resetForm() {
    audioRefs.current.forEach((element) => element.pause())
    setTopic(dataHubTopics[0])
    setNotes('')
    setBirdInformation({ ...initialBirdInformation, observedOn: todayISODate() })
    setClinicalSigns('')
    setOutcome('')
    setVeterinarianNotes('')
    setFiles([])
    setClipSeconds({})
    setPlayingKey('')
    setShedId('')
    setDisease('')
    setAntibioticClass('')
    setAntibioticName('')
    setGeneration('Not recorded')
    setContribLocation(initialLocation())
  }

  async function submitContribution(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    setToastError('')
    if (!locationReady) {
      setToastError(t('ctbLocationMissing'))
      return
    }
    if (showAntimicrobialFields && (!antibioticClass.trim() || !antibioticName.trim())) {
      goToStep(0, t('dataHubAntimicrobialRequired'))
      return
    }
    if (flockNeeded) {
      goToStep(0, t('clinicalFlockRequired'))
      return
    }
    const normalizedBirdInformation = {
      ...birdInformation,
      flockLabel: birdInformation.flockLabel.trim(),
      speciesBreed: birdInformation.speciesBreed.trim(),
      previousIllness: birdInformation.previousIllness.trim(),
      vaccinationHistory: birdInformation.vaccinationHistory.trim(),
      wasteManagement: birdInformation.wasteManagement.trim(),
    }
    const clinicalObservation = isClinicalSignsTopic ? {
      signs: clinicalSigns.trim(),
      outcome: outcome.trim(),
      veterinarianNotes: veterinarianNotes.trim(),
    } : null
    const lexicon = await import('../data/dxSignLexicon.json').then((module) => module.default || module).catch(() => null)
    const submissionNotes = JSON.stringify({
      poultryBirdInformation: normalizedBirdInformation,
      clinicalObservation,
      // What the research totals read once a reviewer has verified the report.
      disease: disease.trim(),
      signCodes: signCodesOf(lexicon, isClinicalSignsTopic ? clinicalSigns : '', notes),
      notes: notes.trim(),
      location: {
        district: contribLocation.district || '',
        upazila: contribLocation.upazila || '',
        source: contribLocation.source || (contribLocation.latitude != null ? 'map_pin' : 'admin_select'),
      },
    })
    if (submissionNotes.length > 5000) {
      setError(t('dataHubNotesTooLong'))
      return
    }
    // Only an identical repeat is blocked (last 20 sent reports of this user, on this device).
    const storage = browserStorage()
    const fingerprint = contributionFingerprint({
      topic,
      fields: {
        ...normalizedBirdInformation,
        ...(clinicalObservation || {}),
        notes,
        ...(disease.trim() ? { disease: disease.trim() } : {}),
        antibioticClass: showAntimicrobialFields ? antibioticClass : '',
        antibioticName,
        generation: showAntimicrobialFields ? generation : '',
      },
      location: contribLocation,
      files,
    })
    if (isDuplicateFingerprint(readContributeFingerprints(storage, ownerId), fingerprint)) {
      setError(t('ctbDuplicateReport'))
      return
    }

    // TEMPORARY LOCAL-TEST BYPASS: the Dev Guest saves the report on this device, never to Supabase,
    // and no points are added (points come only from the database trigger on verification).
    if (isDevGuest) {
      recordActivity({
        id: `ctb-local-${Date.now().toString(36)}`,
        kind: 'contribution',
        title: t(`dataHubTopicsMap.${topic}`, topic),
        detail: normalizedBirdInformation.flockLabel,
        status: 'pending',
        data: { localContribute: true, topic, attachments: files.length },
      })
      saveContributeFingerprint(storage, ownerId, fingerprint)
      resetForm()
      setLocalRevision((rev) => rev + 1)
      goToStep(0)
      setSuccess(t('ctbSubmittedPending'))
      return
    }

    setLoading(true)
    const uploadedPaths = []
    let submissionSaved = false
    try {
      const { data: sessionResult, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const userId = sessionResult.session?.user?.id
      if (!userId) {
        requestSignIn('data-hub')
        throw new Error(t('dataHubSignInRequired'))
      }

      const location = approximatePoint(contribLocation, resolveAdminCentroid(contribLocation.district, contribLocation.upazila))
      for (const file of files) {
        const path = `${userId}/${crypto.randomUUID()}.${safeExtension(file)}`
        const { error: uploadError } = await supabase.storage
          .from('clinical-submissions')
          .upload(path, file, { contentType: file.type, upsert: false })
        if (uploadError) throw uploadError
        uploadedPaths.push(path)
      }

      const { error: insertError } = await supabase
        .from('clinical_submissions')
        .insert({
          user_id: userId,
          topic,
          notes: submissionNotes,
          attachment_paths: uploadedPaths,
          antibiotic_class: showAntimicrobialFields ? antibioticClass.trim() : null,
          antibiotic_name: withEnglishMedicineName(antibioticName) || null,
          antibiotic_generation: showAntimicrobialFields && generation !== 'Not recorded' ? generation : null,
          latitude: location?.latitude ?? null,
          longitude: location?.longitude ?? null,
        })
      if (insertError) throw insertError
      submissionSaved = true
      saveContributeFingerprint(storage, ownerId, fingerprint)
      resetForm()
      goToStep(0)
      setSuccess(t('ctbSubmittedPending'))
      // Points arrive only when a reviewer verifies the report (database trigger): sync the real balance.
      if (profile?.id) refreshPointsFromServer(supabase, { userId: profile.id, language })
      await refreshSubmissions()
    } catch (submitError) {
      if (submissionSaved) {
        setError(t('dataHubSavedHistoryError'))
      } else {
        if (uploadedPaths.length) {
          try {
            const { error: cleanupError } = await supabase.storage.from('clinical-submissions').remove(uploadedPaths)
            if (cleanupError) {
              setError(`${t('dataHubSubmitError')} ${t('dataHubCleanupError')}`)
              return
            }
          } catch {
            setError(`${t('dataHubSubmitError')} ${t('dataHubCleanupError')}`)
            return
          }
        }
        setError(submitError.message || t('dataHubSubmitError'))
      }
    } finally {
      setLoading(false)
    }
  }

  const photoSection = (
    <section className="pm-ctb-book pm-ctb-media" aria-labelledby="ctb-photo-heading" data-ctb="photos">
      <h2 id="ctb-photo-heading"><Icon name="image" size={16} /> {t('ctbPhotoHeading')} <em>{t('ctbOptionalTag')}</em></h2>
      <p className="pm-ctb-counter" data-ctb="photo-counter">{t(pluralKey('ctbPhotoCounter', media.photos.count, language), { count: num(media.photos.count), max: num(CONTRIBUTE_LIMITS.maxPhotos), mb: num(bytesToMb(media.photos.bytes)) })}</p>
      {fileGroups.photos.length > 0 && (
        <ul className="pm-ctb-thumbs">
          {fileGroups.photos.map(({ file, index }) => (
            <li key={fileKey(file)}>
              <img src={previewUrls[index]} alt={file.name} />
              <button type="button" aria-label={t('removeFile', { name: file.name })} title={t('removeFile', { name: file.name })} onClick={() => removeFile(index)}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="upload-type-category-actions">
        <button className="upload-type-action upload-type-action--live" type="button" aria-label={t('useLiveCamera')} onClick={() => imageCameraInput.current?.click()}><Icon name="camera" size={15} /><span>{t('ctbCamera')}</span></button>
        <button className="upload-type-action upload-type-action--upload" type="button" onClick={() => imageGalleryInput.current?.click()}><Icon name="upload" size={15} /><span>{t('ctbGallery')}</span></button>
      </div>
    </section>
  )
  const audioSection = (
    <section className="pm-ctb-book pm-ctb-media" aria-labelledby="ctb-audio-heading" data-ctb="sound">
      <h2 id="ctb-audio-heading"><Icon name="mic" size={16} /> {t('ctbAudioHeading')} <em>{t('ctbOptionalTag')}</em></h2>
      <p className="pm-ctb-counter" data-ctb="clip-counter">{t(pluralKey('ctbClipCounter', media.clips.count, language), { count: num(media.clips.count), max: num(CONTRIBUTE_LIMITS.maxClips), mb: num(bytesToMb(media.clips.bytes)) })}</p>
      <p className="pm-ctb-hint">{t('ctbSoundHint')}</p>
      {fileGroups.sounds.length > 0 && (
        <ul className="pm-ctb-clips" data-ctb="clips">
          {fileGroups.sounds.map(({ file, index }, clipIndex) => {
            const key = fileKey(file)
            const playing = playingKey === key
            const label = t('ctbClipLabel', { n: num(clipIndex + 1) })
            return (
              <li className="pm-ctb-audio-item pm-ctb-clip" key={key} data-ctb-clip={clipIndex + 1}>
                <button type="button" className="pm-ctb-clip__play" aria-pressed={playing} aria-label={`${playing ? t('pauseRecording') : t('ctbPlayRecording')}: ${label}`} title={playing ? t('pauseRecording') : t('ctbPlayRecording')} onClick={() => toggleClip(key)}>
                  <Icon name={playing ? 'pause' : 'play'} size={16} />
                </button>
                <span className="pm-ctb-clip__meta">
                  <strong>{label}</strong>
                  <small data-ctb="clip-meta">{formatClipDuration(clipSeconds[key])} · {bytesToMb(file.size)} MB</small>
                </span>
                <audio
                  ref={(element) => {
                    if (element) audioRefs.current.set(key, element)
                    else audioRefs.current.delete(key)
                  }}
                  src={previewUrls[index]}
                  preload="metadata"
                  onLoadedMetadata={(event) => {
                    const seconds = event.currentTarget.duration
                    if (Number.isFinite(seconds) && seconds > 0) setClipSeconds((current) => (current[key] ? current : { ...current, [key]: seconds }))
                  }}
                  onEnded={() => setPlayingKey((current) => (current === key ? '' : current))}
                  onPause={() => setPlayingKey((current) => (current === key ? '' : current))}
                  hidden
                />
                <button type="button" className="pm-ctb-clip__remove" aria-label={t('removeFile', { name: label })} title={t('removeFile', { name: label })} onClick={() => removeFile(index)}><Icon name="remove" size={16} /></button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="upload-type-category-actions">
        {/* MediaRecorder: the browser asks for the microphone only when Record is tapped. Each kept
            recording is appended as a new clip (max 3). */}
        <VoiceRecorder compact showPreview hideSendNow confirmLabel={t('ctbUseRecording')} buttonLabel={t('ctbRecord')} buttonAriaLabel={t('recordLiveAudio')} onAudioReady={(blob, info) => {
          const type = (blob.type || 'audio/webm').split(';')[0]
          const extension = type.includes('mp4') ? 'm4a' : type.includes('mpeg') ? 'mp3' : 'webm'
          const file = new File([blob], `contribution-audio-${Date.now()}.${extension}`, { type })
          selectFiles([file], { seconds: { [fileKey(file)]: info?.seconds } })
        }} />
        <button className="upload-type-action upload-type-action--upload" type="button" onClick={() => audioFileInput.current?.click()}><Icon name="upload" size={15} /><span>{t('ctbAudioFile')}</span></button>
      </div>
    </section>
  )
  const limitMb = bytesToMb(CONTRIBUTE_LIMITS.maxTotalBytes).replace(/\.0$/, '')
  // '1 photo' / '2 photos' in English; one form and Bengali digits in Bangla.
  const countText = (baseKey, n) => t(pluralKey(baseKey, n, language), { n: num(n) })
  const attachedLine = media.others.count > 0
    ? t('ctbAttachedLineOthers', { photos: countText('ctbNPhotos', media.photos.count), clips: countText('ctbNClips', media.clips.count), others: countText('ctbNOtherFiles', media.others.count), mb: num(bytesToMb(media.totalBytes)), limit: num(limitMb) })
    : t('ctbAttachedLine', { photos: countText('ctbNPhotos', media.photos.count), clips: countText('ctbNClips', media.clips.count), mb: num(bytesToMb(media.totalBytes)), limit: num(limitMb) })

  return (
    <div className="veterinary-page data-hub-page bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white">
      {toastError && <div className="data-hub-toast" role="alert">{toastError}</div>}
      <section className="veterinary-page-heading">
        <span className="veterinary-kicker">{t('veterinaryToolsEyebrow')}</span>
        <h1>{t('dataHubTitle')}</h1>
        <p>{t('dataHubDescription')}</p>
      </section>

      <form ref={formRef} className="data-hub-form bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" onSubmit={handleFormSubmit} noValidate>
        {/* Three short steps: Flock & signs → Photos & audio → Location. State lives here, so nothing
            typed is lost when moving between steps. */}
        <StepHeader steps={contributeSteps} current={step} onSelect={goToStep} language={language} ariaLabel={t('contributeStepsLabel')} />
        <input ref={fileInput} className="visually-hidden-input" type="file" multiple accept="image/jpeg,image/png,image/webp,audio/*,application/pdf,video/mp4,video/webm,video/quicktime" onChange={(event) => selectFiles(event.target.files)} aria-label={t('multimodalUploadTitle')} />
        <input ref={imageCameraInput} className="visually-hidden-input" type="file" accept="image/*" capture="environment" onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} aria-label={t('useLiveCamera')} />
        <input ref={imageGalleryInput} className="visually-hidden-input" type="file" accept="image/*" multiple onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} aria-label={t('ctbGallery')} />
        <input ref={audioFileInput} className="visually-hidden-input" type="file" accept="audio/*" multiple onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} aria-label={t('ctbAudioFile')} />
        <input ref={videoCameraInput} className="visually-hidden-input" type="file" accept="video/*" capture="environment" onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} aria-label={t('useLiveCamera')} />

        {step === 0 && (
          <section aria-labelledby="contribute-step-title">
            <h2 className="pm-step-title" id="contribute-step-title">{contributeSteps[0].label}</h2>
            {/* Saved shed: fills the flock identifier and matching flock fields; everything stays editable. */}
            <label className="veterinary-field pm-ctb-shed" data-ctb="shed">
              <span>{t('ctbSelectShed')}</span>
              <select data-ctb="shed-select" value={shedId} onChange={(event) => pickShed(event.target.value)}>
                <option value="">{t('ctbShedManual')}</option>
                {sheds.map((shed) => <option key={shed.id} value={shed.id}>{`${shed.name} - ${speciesLabel(shed.species)}`}</option>)}
              </select>
              <small className="pm-ctb-hint" data-ctb="shed-hint">{sheds.length ? t('ctbShedHelper') : t('ctbShedNone')}</small>
            </label>
            <div className="data-hub-field-grid">
              <label className="veterinary-field"><span>{t('clinicalFlockLabel')}</span><input data-ctb="flock-label" maxLength={120} value={birdInformation.flockLabel} onChange={(event) => updateBirdInformation('flockLabel', event.target.value)} placeholder={t('clinicalFlockPlaceholder')} /></label>
              <label className="veterinary-field"><span>{t('clinicalDate')}</span><input type="date" value={birdInformation.observedOn} onChange={(event) => updateBirdInformation('observedOn', event.target.value)} /></label>
            </div>
            <label className="veterinary-field">
              <span>{t('dataHubTopic')}</span>
              <select data-ctb="topic" value={topic} onChange={(event) => setTopic(event.target.value)}>
                {dataHubTopics.map((value) => <option value={value} key={value}>{t(`dataHubTopicsMap.${value}`, value)}</option>)}
              </select>
            </label>
            <ChoiceField
              legend={t('birdType')}
              name="bird-type"
              value={birdInformation.birdType}
              onChange={(event) => updateBirdInformation('birdType', event.target.value)}
              options={[
                { value: 'meat', label: t('birdTypeMeat') },
                { value: 'egg', label: t('birdTypeEgg') },
                { value: 'dual-purpose', label: t('birdTypeDual') },
              ]}
            />
            <div className="data-hub-field-grid bird-age-grid">
              <label className="veterinary-field"><span>{t('birdAge')}</span><input data-ctb="age" type="number" min="0" max="10000" step="1" value={birdInformation.age} onChange={(event) => updateBirdInformation('age', event.target.value)} /></label>
              <label className="veterinary-field"><span>{t('birdAgeUnit')}</span><select value={birdInformation.ageUnit} onChange={(event) => updateBirdInformation('ageUnit', event.target.value)}><option value="days">{t('days')}</option><option value="weeks">{t('weeks')}</option></select></label>
              <label className="veterinary-field"><span>{t('speciesBreed')}</span><input data-ctb="species" maxLength={160} value={birdInformation.speciesBreed} onChange={(event) => updateBirdInformation('speciesBreed', event.target.value)} /></label>
            </div>
            <ChoiceField
              legend={t('farmType')}
              name="farm-type"
              value={birdInformation.farmType}
              onChange={(event) => updateBirdInformation('farmType', event.target.value)}
              options={[
                { value: 'commercial', label: t('commercial') },
                { value: 'backyard', label: t('backyard') },
              ]}
            />
            <div className="data-hub-field-grid">
              <label className="veterinary-field"><span>{t('flockSize')}</span><input data-ctb="flock-size" type="number" min="0" step="1" value={birdInformation.flockSize} onChange={(event) => updateBirdInformation('flockSize', event.target.value)} /></label>
            </div>
            <OptionalFold title={t('contributeMoreOptional')} hint={t('contributeMoreHint1')} open={expandOptional}>
              <ChoiceField
                legend={t('sex')}
                name="bird-sex"
                value={birdInformation.sex}
                onChange={(event) => updateBirdInformation('sex', event.target.value)}
                options={[
                  { value: 'male', label: t('male') },
                  { value: 'female', label: t('female') },
                  { value: 'mixed', label: t('mixed') },
                ]}
              />
              <ChoiceField
                legend={t('productionSystem')}
                name="production-system"
                value={birdInformation.productionSystem}
                onChange={(event) => updateBirdInformation('productionSystem', event.target.value)}
                options={[
                  { value: 'cage', label: t('cageSystem') },
                  { value: 'deep-litter', label: t('deepLitter') },
                  { value: 'free-range', label: t('freeRange') },
                ]}
              />
              <div className="data-hub-field-grid">
                <label className="veterinary-field"><span>{t('flockDensity')}</span><input type="number" min="0" step="0.01" value={birdInformation.flockDensity} onChange={(event) => updateBirdInformation('flockDensity', event.target.value)} placeholder={t('flockDensityUnit')} /></label>
              </div>
              <fieldset className="bird-choice-field">
                <legend>{t('biosecurityLevel')}</legend>
                <div className="bird-choice-options">
                  {[
                    ['humanEntryRestricted', t('humanEntryRestricted')],
                    ['disinfectantUsed', t('disinfectantUsed')],
                    ['cleanSurroundings', t('cleanSurroundings')],
                  ].map(([field, label]) => (
                    <label key={field}><input type="checkbox" checked={birdInformation[field]} onChange={(event) => updateBirdInformation(field, event.target.checked)} /><span>{label}</span></label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="bird-choice-field">
                <legend>{t('feedSources')}</legend>
                <div className="bird-choice-options">
                  {[
                    ['household-waste', t('householdWaste')],
                    ['crop-residue', t('cropResidue')],
                    ['commercial-feed', t('commercialFeed')],
                  ].map(([value, label]) => (
                    <label key={value}><input type="checkbox" checked={birdInformation.feedSources.includes(value)} onChange={(event) => updateBirdChecklist('feedSources', value, event.target.checked)} /><span>{label}</span></label>
                  ))}
                </div>
              </fieldset>
              <label className="veterinary-field"><span>{t('waterSource')}</span><select value={birdInformation.waterSource} onChange={(event) => updateBirdInformation('waterSource', event.target.value)}><option value="">{t('selectWaterSource')}</option><option value="surface">{t('surfaceWater')}</option><option value="light-tubewell">{t('lightTubewell')}</option><option value="deep-tubewell">{t('deepTubewell')}</option></select></label>
              <label className="veterinary-field"><span>{t('wasteManagement')}</span><textarea maxLength={500} rows="3" value={birdInformation.wasteManagement} onChange={(event) => updateBirdInformation('wasteManagement', event.target.value)} /></label>
            </OptionalFold>
            {isClinicalSignsTopic && (
              <section className="clinical-observation-fields dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700" aria-labelledby="clinical-observation-heading">
                <h2 id="clinical-observation-heading">{t('clinicalSigns')}</h2>
                <label className="veterinary-field"><span>{t('clinicalSigns')}</span><textarea required maxLength={3000} rows="4" value={clinicalSigns} onChange={(event) => setClinicalSigns(event.target.value)} placeholder={t('clinicalSignsPlaceholder')} /></label>
                <label className="veterinary-field"><span>{t('clinicalOutcome')}</span><textarea maxLength={1000} rows="2" value={outcome} onChange={(event) => setOutcome(event.target.value)} placeholder={t('clinicalOutcomePlaceholder')} /></label>
                <label className="veterinary-field"><span>{t('clinicalVetNotes')}</span><textarea maxLength={1000} rows="2" value={veterinarianNotes} onChange={(event) => setVeterinarianNotes(event.target.value)} placeholder={t('clinicalVetNotesPlaceholder')} /></label>
              </section>
            )}
            {showAntimicrobialFields && (
              <section className="antimicrobial-data-fields">
                <h2>{t('dataHubAntimicrobialHeading')}</h2>
                <div className="data-hub-field-grid">
                  <label className="veterinary-field"><span>{t('dataHubDrugClass')}</span><input maxLength={120} value={antibioticClass} onChange={(event) => setAntibioticClass(event.target.value)} placeholder={t('dataHubDrugClassPlaceholder')} /></label>
                  <label className="veterinary-field"><span>{t('dataHubDrugName')}</span><input maxLength={120} value={antibioticName} onChange={(event) => setAntibioticName(event.target.value)} placeholder={t('dataHubDrugNamePlaceholder')} /></label>
                  <label className="veterinary-field"><span>{t('dataHubGeneration')}</span><select value={generation} onChange={(event) => setGeneration(event.target.value)}>{generationOptions.map((value) => <option key={value} value={value}>{t(`generationsMap.${value}`, value)}</option>)}</select></label>
                </div>
              </section>
            )}
            <section className="antimicrobial-data-fields" data-ctb="disease-medicine">
              <h2>{t(showAntimicrobialFields ? 'ctbDiseaseHeading' : 'ctbDiseaseMedicineHeading')}</h2>
              <p className="pm-ctb-hint">{t('ctbDiseaseMedicineHint')}</p>
              <div className="data-hub-field-grid">
                <label className="veterinary-field">
                  <span>{t('ctbDisease')}</span>
                  <input data-ctb="disease" list="ctb-diseases" maxLength={160} value={disease} onChange={(event) => setDisease(event.target.value)} placeholder={t('ctbDiseasePlaceholder')} />
                  <datalist id="ctb-diseases">{diseaseNames.map((item) => <option key={item.name_en} value={(language === 'bn' ? item.name_bn : '') || item.name_en} />)}</datalist>
                </label>
                {!showAntimicrobialFields && <label className="veterinary-field"><span>{t('ctbMedicine')}</span><input data-ctb="medicine" maxLength={120} value={antibioticName} onChange={(event) => setAntibioticName(event.target.value)} placeholder={t('ctbMedicinePlaceholder')} /></label>}
              </div>
            </section>
            <OptionalFold title={t('contributeMoreOptional')} hint={t('contributeMoreHint2')} open={expandOptional}>
              <label className="veterinary-field"><span>{t('previousIllness')}</span><input maxLength={300} value={birdInformation.previousIllness} onChange={(event) => updateBirdInformation('previousIllness', event.target.value)} /></label>
              <div className="data-hub-field-grid">
                <label className="veterinary-field"><span>{t('morbidityRate')}</span><input type="number" min="0" max="100" step="0.01" value={birdInformation.morbidityRate} onChange={(event) => updateBirdInformation('morbidityRate', event.target.value)} /></label>
                <label className="veterinary-field"><span>{t('mortalityRate')}</span><input type="number" min="0" max="100" step="0.01" value={birdInformation.mortalityRate} onChange={(event) => updateBirdInformation('mortalityRate', event.target.value)} /></label>
              </div>
              <label className="veterinary-field"><span>{t('vaccinationHistory')}</span><input maxLength={500} value={birdInformation.vaccinationHistory} onChange={(event) => updateBirdInformation('vaccinationHistory', event.target.value)} /></label>
            </OptionalFold>
          </section>
        )}

        {step === 1 && (
          <section aria-labelledby="contribute-step-title">
            <h2 className="pm-step-title" id="contribute-step-title">{contributeSteps[1].label}</h2>
            <p className="pm-ctb-hint">{t('ctbMediaIntro')}</p>
            {photoSection}
            {audioSection}
            <OptionalFold title={t('ctbOtherFiles')} hint={t('ctbOtherFilesHint')} open={fileGroups.others.length > 0}>
              <div className="upload-type-grid">
                <div className="upload-type-category upload-type-category--documents">
                  <div className="upload-type-category-heading"><Icon name="pdf" size={17} /><strong>{t('uploadDocuments')}</strong></div>
                  <div className="upload-type-category-actions">
                    <button className="upload-type-action upload-type-action--upload" type="button" onClick={() => fileInput.current?.click()}><Icon name="upload" size={15} /><span>{t('uploadShort')}</span></button>
                    <button className="upload-type-action upload-type-action--live" type="button" aria-label={t('useLiveCamera')} onClick={() => imageCameraInput.current?.click()}><Icon name="camera" size={15} /><span>{t('liveShort')}</span></button>
                  </div>
                </div>
                <div className="upload-type-category upload-type-category--video">
                  <div className="upload-type-category-heading"><Icon name="video" size={17} /><strong>{t('uploadVideos')}</strong></div>
                  <div className="upload-type-category-actions">
                    <button className="upload-type-action upload-type-action--upload" type="button" onClick={() => fileInput.current?.click()}><Icon name="upload" size={15} /><span>{t('uploadShort')}</span></button>
                    <button className="upload-type-action upload-type-action--live" type="button" aria-label={t('useLiveCamera')} onClick={() => videoCameraInput.current?.click()}><Icon name="camera" size={15} /><span>{t('liveShort')}</span></button>
                  </div>
                </div>
              </div>
              {fileGroups.others.length > 0 && <ul className="data-hub-file-list">{fileGroups.others.map(({ file, index }) => <li key={fileKey(file)}><span><Icon name={file.type.startsWith('video/') ? 'video' : 'pdf'} size={15} />{file.name}</span><button type="button" aria-label={t('removeFile', { name: file.name })} onClick={() => removeFile(index)}><Icon name="remove" size={16} /></button></li>)}</ul>}
            </OptionalFold>
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby="contribute-step-title">
            <h2 className="pm-step-title" id="contribute-step-title">{contributeSteps[2].label}</h2>
            <label className="veterinary-field">
              <span>{t('ctbDescription')} <em className="pm-ctb-optional">{t('ctbOptionalTag')}</em></span>
              <textarea maxLength={3000} rows="4" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t('dataHubNotesPlaceholder')} />
            </label>
            <ContributeLocationField value={contribLocation} onChange={(next) => { setContribLocation(next); setToastError('') }} t={t} language={language} />
            <p className="pm-ctb-hint">{t('approximateLocationPrivacy')}</p>
            <p className="pm-ctb-attached" data-ctb="attached-total">{attachedLine}</p>
            <p className="pm-ctb-points" data-ctb="points-note"><Icon name="check" size={14} /> {t('ctbPointsNote')}</p>
          </section>
        )}
        {error && <p className="veterinary-error" role="alert">{error}</p>}
        {success && <p className="veterinary-success" role="status" data-ctb="success">{success}</p>}
        <StepNav
          current={step}
          total={contributeSteps.length}
          onBack={() => goToStep(step - 1)}
          onNext={goNext}
          backLabel={t('stepBack')}
          nextLabel={t('stepNext')}
          submit={(
            <button className="veterinary-primary-button" type="submit" disabled={loading || !locationReady} title={locationReady ? undefined : t('ctbLocationMissing')}>
              {loading ? <span className="ai-spinner" /> : <Icon name="database" size={17} />}
              {loading ? t('dataHubSubmitting') : t('dataHubSubmit')}
            </button>
          )}
        />
      </form>

      <section className="recent-contributions dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700" aria-labelledby="recent-contributions-title">
        <div className="veterinary-section-heading"><span className="veterinary-section-icon"><Icon name="chart" size={18} /></span><div><h2 id="recent-contributions-title">{t('recentContributions')}</h2><p>{t('recentContributionsPrivacy')}</p><p className="pm-ctb-points">{t('ctbPointsNote')}</p></div></div>
        {loadingHistory ? <p className="veterinary-hint">{t('dataHubHistoryLoading')}</p> : historyError ? <p className="veterinary-error" role="alert">{historyError}</p> : historyItems.length === 0 ? <p className="veterinary-hint">{t('dataHubHistoryEmpty')}</p> : (
          <ul className="contribution-list">{historyItems.map((submission) => {
            const status = contributionStatusInfo(submission.status)
            return (
              <li key={submission.id} data-ctb-status={status.key}>
                <span><strong>{t(`dataHubTopicsMap.${submission.topic}`, submission.topic)}</strong><small>{new Date(submission.created_at).toLocaleDateString()}</small></span>
                <span className="pm-ctb-status-group">
                  <span className={`submission-status pm-status-chip is-${status.tone}`}>{t(status.labelKey)}</span>
                  {status.points > 0 && <span className="pm-points-chip">+{status.points}</span>}
                </span>
              </li>
            )
          })}</ul>
        )}
      </section>
    </div>
  )
}
