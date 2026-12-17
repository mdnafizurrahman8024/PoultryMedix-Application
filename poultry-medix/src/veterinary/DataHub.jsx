import { useEffect, useMemo, useRef, useState } from 'react'
import { requestSignIn } from '../lib/devAccess.js'
import { supabase } from '../lib/supabase.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import Icon from '../components/Icon.jsx'
import VoiceRecorder from '../components/VoiceRecorder.jsx'
import { OptionalFold, StepHeader, StepNav } from '../components/StepFlow.jsx'
import { awardContributionPoints } from '../lib/pointsStore.js'
import { resolveAdminCentroid } from '../lib/geoLocation.js'
import {
  EMPTY_BOOK_REFERENCE,
  approximatePoint,
  groupContributionFiles,
  hasContributionContent,
  hasContributionLocation,
  isBookReferenceIncomplete,
  needsFlockLabel,
  normalizeBookReference,
  showBookFieldsFirst,
} from '../lib/contributeForm.js'
import ContributeLocationField from '../components/ContributeLocationField.jsx'
import { dataHubTopics, supportedUploadTypes } from './dataHubTopics.js'

const maxFileBytes = 8 * 1024 * 1024
const maxTotalBytes = 15 * 1024 * 1024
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

export default function DataHub({ onContributionSubmitted }) {
  const { t, language } = useLanguage()
  const { role, profile } = useUser()
  const fileInput = useRef(null)
  const imageCameraInput = useRef(null)
  const imageGalleryInput = useRef(null)
  const audioFileInput = useRef(null)
  const videoCameraInput = useRef(null)
  const [topic, setTopic] = useState(dataHubTopics[0])
  const [notes, setNotes] = useState('')
  const [birdInformation, setBirdInformation] = useState(initialBirdInformation)
  const [step, setStep] = useState(0)
  const formRef = useRef(null)
  const [clinicalSigns, setClinicalSigns] = useState('')
  const [outcome, setOutcome] = useState('')
  const [veterinarianNotes, setVeterinarianNotes] = useState('')
  const [files, setFiles] = useState([])
  // Mandatory location (District + Upazila, or GPS / map pin); starts from the profile's area.
  const [contribLocation, setContribLocation] = useState(() => ({
    district: profile?.district || '',
    upazila: profile?.upazila || '',
    latitude: null,
    longitude: null,
    source: profile?.district && profile?.upazila ? 'profile' : '',
  }))
  const [book, setBook] = useState(EMPTY_BOOK_REFERENCE)
  const locationReady = hasContributionLocation(contribLocation)
  const bookFirst = showBookFieldsFirst(role)
  const [antibioticClass, setAntibioticClass] = useState('')
  const [antibioticName, setAntibioticName] = useState('')
  const [generation, setGeneration] = useState('Not recorded')
  const [submissions, setSubmissions] = useState([])
  const [loading, setLoading] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [toastError, setToastError] = useState('')

  const contributeSteps = [
    { id: 'evidence', label: t('contributeStep1') },
    { id: 'flock', label: t('contributeStep2') },
    { id: 'location', label: t('contributeStep3') },
  ]
  // Interns and registered vets see the optional details open; others open them with a tap.
  const expandOptional = role === 'INTERN_VET' || role === 'REGISTERED_VET'
  const showAntimicrobialFields = antimicrobialTopicSet.has(topic)
  const isClinicalSignsTopic = topic === clinicalSignsTopic
  const totalBytes = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files])
  const fileGroups = useMemo(() => groupContributionFiles(files), [files])
  // Local preview URLs for photo thumbnails and sound players; released when the list changes.
  const previewUrls = useMemo(() => files.map((file) => (/^(image|audio)\//.test(file.type) ? URL.createObjectURL(file) : '')), [files])
  useEffect(() => () => previewUrls.forEach((url) => url && URL.revokeObjectURL(url)), [previewUrls])
  const flockNeeded = needsFlockLabel({ clinicalSignsTopic: isClinicalSignsTopic, flockLabel: birdInformation.flockLabel, files, book })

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

  async function refreshSubmissions() {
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
    let active = true
    async function loadHistory() {
      setLoadingHistory(true)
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
  }, [t])

  function selectFiles(selectedFiles) {
    setError('')
    setSuccess('')
    const incoming = Array.from(selectedFiles || [])
    const combined = [...files]
    for (const file of incoming) {
      if (!supportedUploadTypes.has(file.type)) {
        setError(t('dataHubUnsupportedFile'))
        continue
      }
      if (file.size > maxFileBytes) {
        setError(t('dataHubFileTooLarge'))
        continue
      }
      if (combined.length >= 4) {
        setError(t('dataHubMaxFiles'))
        continue
      }
      if (combined.some((item) => item.name === file.name && item.size === file.size)) continue
      combined.push(file)
    }
    if (combined.reduce((sum, file) => sum + file.size, 0) > maxTotalBytes) {
      setError(t('dataHubTotalTooLarge'))
      return
    }
    setFiles(combined)
    if (fileInput.current) fileInput.current.value = ''
  }

  function removeFile(index) {
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))
  }

  // Checks only what the current step asks for.
  function stepError(index) {
    if (index === 0 && isBookReferenceIncomplete(book)) return t('contributeBookIncomplete')
    if (index === 1 && flockNeeded) return t('clinicalFlockRequired')
    if (index === 1 && showAntimicrobialFields && (!antibioticClass.trim() || !antibioticName.trim())) return t('dataHubAntimicrobialRequired')
    return ''
  }

  function goToStep(index) {
    setStep(Math.max(0, Math.min(contributeSteps.length - 1, index)))
    setError('')
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function goNext() {
    const message = stepError(step)
    if (message) {
      setError(message)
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

  async function submitContribution(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    setToastError('')
    if (!locationReady) {
      setToastError(t('ctbLocationMissing'))
      return
    }
    const bookReference = normalizeBookReference(book)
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
    const submissionNotes = JSON.stringify({
      poultryBirdInformation: normalizedBirdInformation,
      clinicalObservation,
      notes: notes.trim(),
      bookReference,
      location: {
        district: contribLocation.district || '',
        upazila: contribLocation.upazila || '',
        source: contribLocation.source || (contribLocation.latitude != null ? 'map_pin' : 'admin_select'),
      },
    })
    if (isBookReferenceIncomplete(book)) {
      setStep(0)
      setError(t('contributeBookIncomplete'))
      return
    }
    if (!hasContributionContent({ files, book: bookReference, description: `${isClinicalSignsTopic ? clinicalSigns : ''} ${notes}` })) {
      setStep(0)
      setError(t('ctbContentRequired'))
      return
    }
    if (flockNeeded) {
      setStep(1)
      setError(t('clinicalFlockRequired'))
      return
    }
    if (submissionNotes.length > 5000) {
      setError(t('dataHubNotesTooLong'))
      return
    }
    if (showAntimicrobialFields && (!antibioticClass.trim() || !antibioticName.trim())) {
      setStep(1)
      setError(t('dataHubAntimicrobialRequired'))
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
          antibiotic_name: showAntimicrobialFields ? antibioticName.trim() : null,
          antibiotic_generation: showAntimicrobialFields && generation !== 'Not recorded' ? generation : null,
          latitude: location?.latitude ?? null,
          longitude: location?.longitude ?? null,
        })
      if (insertError) throw insertError
      submissionSaved = true
      const award = awardContributionPoints({
        userId: profile?.id || '',
        role,
        reason: role === 'FARMER' ? 'verified_outbreak_report' : (role === 'REGISTERED_VET' ? 'grand_round_session' : 'case_challenge_completed'),
        referenceId: `dh-${topic}-${Date.now()}`,
        source: 'research-hub',
        title: topic,
        detail: [antibioticName.trim() || birdInformation.birdType, birdInformation.speciesBreed]
          .filter(Boolean)
          .join(' · '),
      })
      onContributionSubmitted?.(award)

      setNotes('')
      setBirdInformation({ ...initialBirdInformation, observedOn: todayISODate() })
      setStep(0)
      setClinicalSigns('')
      setOutcome('')
      setVeterinarianNotes('')
      setFiles([])
      setAntibioticClass('')
      setAntibioticName('')
      setGeneration('Not recorded')
      setBook(EMPTY_BOOK_REFERENCE)
      setSuccess(t('dataHubSubmitted'))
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

  const updateBook = (field, value) => setBook((current) => ({ ...current, [field]: value }))
  const bookFields = (
    <section className="pm-ctb-book" aria-labelledby="ctb-book-heading">
      <h2 id="ctb-book-heading"><Icon name="book" size={16} /> {t('ctbBookHeading')} <em>{t('ctbOptionalTag')}</em></h2>
      <p className="pm-ctb-hint">{t('ctbBookHint')}</p>
      <div className="data-hub-field-grid">
        <label className="veterinary-field"><span>{t('ctbBookTitle')}</span><input maxLength={200} value={book.title} onChange={(event) => updateBook('title', event.target.value)} /></label>
        <label className="veterinary-field"><span>{t('ctbBookEdition')}</span><input maxLength={60} value={book.edition} onChange={(event) => updateBook('edition', event.target.value)} /></label>
        <label className="veterinary-field"><span>{t('ctbBookPage')}</span><input maxLength={20} inputMode="numeric" value={book.page} onChange={(event) => updateBook('page', event.target.value)} /></label>
      </div>
      <label className="veterinary-field"><span>{t('ctbBookCorrected')}</span><textarea maxLength={1500} rows="3" value={book.correctedText} onChange={(event) => updateBook('correctedText', event.target.value)} placeholder={t('ctbBookCorrectedPlaceholder')} /></label>
    </section>
  )

  const photoSection = (
    <section className="pm-ctb-book pm-ctb-media" aria-labelledby="ctb-photo-heading" data-ctb="photos">
      <h2 id="ctb-photo-heading"><Icon name="image" size={16} /> {t('ctbPhotoHeading')} <em>{t('ctbOptionalTag')}</em></h2>
      {fileGroups.photos.length > 0 && (
        <ul className="pm-ctb-thumbs">
          {fileGroups.photos.map(({ file, index }) => (
            <li key={`${file.name}-${file.size}`}>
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
      <p className="pm-ctb-hint">{t('ctbSoundHint')}</p>
      {fileGroups.sounds.map(({ file, index }) => (
        <div className="pm-ctb-audio-item" key={`${file.name}-${file.size}`}>
          <audio controls preload="metadata" src={previewUrls[index]} aria-label={file.name} />
          <button type="button" aria-label={t('removeFile', { name: file.name })} title={t('removeFile', { name: file.name })} onClick={() => removeFile(index)}><Icon name="remove" size={16} /></button>
        </div>
      ))}
      <div className="upload-type-category-actions">
        {/* MediaRecorder: the browser asks for the microphone only when Record is tapped. */}
        <VoiceRecorder compact showPreview hideSendNow confirmLabel={t('ctbUseRecording')} buttonLabel={t('ctbRecord')} buttonAriaLabel={t('recordLiveAudio')} onAudioReady={(blob) => {
          const type = (blob.type || 'audio/webm').split(';')[0]
          const extension = type.includes('mp4') ? 'm4a' : type.includes('mpeg') ? 'mp3' : 'webm'
          selectFiles([new File([blob], `contribution-audio-${Date.now()}.${extension}`, { type })])
        }} />
        <button className="upload-type-action upload-type-action--upload" type="button" onClick={() => audioFileInput.current?.click()}><Icon name="upload" size={15} /><span>{t('ctbAudioFile')}</span></button>
      </div>
    </section>
  )

  return (
    <div className="veterinary-page data-hub-page bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white">
      {toastError && <div className="data-hub-toast" role="alert">{toastError}</div>}
      <section className="veterinary-page-heading">
        <span className="veterinary-kicker">{t('veterinaryToolsEyebrow')}</span>
        <h1>{t('dataHubTitle')}</h1>
        <p>{t('dataHubDescription')}</p>
      </section>

      <form ref={formRef} className="data-hub-form bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" onSubmit={handleFormSubmit} noValidate>
        {/* Three short steps instead of one long form (UI/UX redesign step 5); state lives here, so
            nothing typed is lost when moving between steps. */}
        <StepHeader steps={contributeSteps} current={step} onSelect={goToStep} language={language} ariaLabel={t('contributeStepsLabel')} />

        {step === 0 && (
          <section aria-labelledby="contribute-step-title">
            <h2 className="pm-step-title" id="contribute-step-title">{contributeSteps[0].label}</h2>
            <p className="pm-ctb-hint">{t('ctbEvidenceIntro')}</p>
            <input ref={fileInput} className="visually-hidden-input" type="file" multiple accept="image/jpeg,image/png,image/webp,audio/*,application/pdf,video/mp4,video/webm,video/quicktime" onChange={(event) => selectFiles(event.target.files)} aria-label={t('multimodalUploadTitle')} />
            <input ref={imageCameraInput} className="visually-hidden-input" type="file" accept="image/*" capture="environment" onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} aria-label={t('useLiveCamera')} />
            <input ref={imageGalleryInput} className="visually-hidden-input" type="file" accept="image/*" multiple onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} aria-label={t('ctbGallery')} />
            <input ref={audioFileInput} className="visually-hidden-input" type="file" accept="audio/*" multiple onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} aria-label={t('ctbAudioFile')} />
            <input ref={videoCameraInput} className="visually-hidden-input" type="file" accept="video/*" capture="environment" onChange={(event) => { selectFiles(event.target.files); event.target.value = '' }} aria-label={t('useLiveCamera')} />
            {/* Vet Student / Intern / Registered Vet: book reference & errata first. */}
            {bookFirst && bookFields}
            {photoSection}
            {audioSection}
            {!bookFirst && bookFields}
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
              {fileGroups.others.length > 0 && <ul className="data-hub-file-list">{fileGroups.others.map(({ file, index }) => <li key={`${file.name}-${file.size}`}><span><Icon name={file.type.startsWith('video/') ? 'video' : 'pdf'} size={15} />{file.name}</span><button type="button" aria-label={t('removeFile', { name: file.name })} onClick={() => removeFile(index)}><Icon name="remove" size={16} /></button></li>)}</ul>}
            </OptionalFold>
            <p className="upload-size-note">{t('dataHubFileLimits', { count: files.length, size: (totalBytes / (1024 * 1024)).toFixed(1) })}</p>
          </section>
        )}

        {step === 1 && (
          <section aria-labelledby="contribute-step-title">
            <h2 className="pm-step-title" id="contribute-step-title">{contributeSteps[1].label}</h2>
            <label className="veterinary-field">
              <span>{t('dataHubTopic')}</span>
              <select value={topic} onChange={(event) => setTopic(event.target.value)}>
                {dataHubTopics.map((value) => <option value={value} key={value}>{t(`dataHubTopicsMap.${value}`, value)}</option>)}
              </select>
            </label>
            <div className="data-hub-field-grid">
              <label className="veterinary-field"><span>{t('clinicalFlockLabel')}</span><input maxLength={120} value={birdInformation.flockLabel} onChange={(event) => updateBirdInformation('flockLabel', event.target.value)} placeholder={t('clinicalFlockPlaceholder')} /></label>
              <label className="veterinary-field"><span>{t('clinicalDate')}</span><input type="date" value={birdInformation.observedOn} onChange={(event) => updateBirdInformation('observedOn', event.target.value)} /></label>
            </div>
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
              <label className="veterinary-field"><span>{t('birdAge')}</span><input type="number" min="0" max="10000" step="1" value={birdInformation.age} onChange={(event) => updateBirdInformation('age', event.target.value)} /></label>
              <label className="veterinary-field"><span>{t('birdAgeUnit')}</span><select value={birdInformation.ageUnit} onChange={(event) => updateBirdInformation('ageUnit', event.target.value)}><option value="days">{t('days')}</option><option value="weeks">{t('weeks')}</option></select></label>
              <label className="veterinary-field"><span>{t('speciesBreed')}</span><input maxLength={160} value={birdInformation.speciesBreed} onChange={(event) => updateBirdInformation('speciesBreed', event.target.value)} /></label>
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
              <label className="veterinary-field"><span>{t('flockSize')}</span><input type="number" min="0" step="1" value={birdInformation.flockSize} onChange={(event) => updateBirdInformation('flockSize', event.target.value)} /></label>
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

        {step === 2 && (
          <section aria-labelledby="contribute-step-title">
            <h2 className="pm-step-title" id="contribute-step-title">{contributeSteps[2].label}</h2>
            <label className="veterinary-field">
              <span>{t('ctbDescription')} <em className="pm-ctb-optional">{t('ctbOptionalTag')}</em></span>
              <textarea maxLength={3000} rows="4" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t('dataHubNotesPlaceholder')} />
            </label>
            <ContributeLocationField value={contribLocation} onChange={(next) => { setContribLocation(next); setToastError('') }} t={t} language={language} />
            <p className="pm-ctb-hint">{t('approximateLocationPrivacy')}</p>
          </section>
        )}
        {error && <p className="veterinary-error" role="alert">{error}</p>}
        {success && <p className="veterinary-success" role="status">{success}</p>}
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
        <div className="veterinary-section-heading"><span className="veterinary-section-icon"><Icon name="chart" size={18} /></span><div><h2 id="recent-contributions-title">{t('recentContributions')}</h2><p>{t('recentContributionsPrivacy')}</p></div></div>
        {loadingHistory ? <p className="veterinary-hint">{t('dataHubHistoryLoading')}</p> : historyError ? <p className="veterinary-error" role="alert">{historyError}</p> : submissions.length === 0 ? <p className="veterinary-hint">{t('dataHubHistoryEmpty')}</p> : (
          <ul className="contribution-list">{submissions.map((submission) => (
            <li key={submission.id}><span><strong>{t(`dataHubTopicsMap.${submission.topic}`, submission.topic)}</strong><small>{new Date(submission.created_at).toLocaleDateString()}</small></span><span className={`submission-status submission-status--${submission.status}`}>{t(`submission_${submission.status}`)}</span></li>
          ))}</ul>
        )}
      </section>
    </div>
  )
}
