import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { previewMedicineOffline } from '../lib/knowledgeBase.js'
import { suggestMedicineName } from '../lib/ai.js'

const MAX_LINES = 12

function genericText(names) {
  return (names || []).filter(Boolean).join(' + ')
}

/** The brand / generic this name matched, or why it did not. */
function MatchLabel({ line, t }) {
  const preview = line.preview
  if (!preview || line.checking) return <span className="rx-confirm-preview">{t('rxPreviewChecking')}</span>
  if (preview.method === 'trade_exact') {
    return (
      <span className="rx-confirm-preview is-matched">
        {t('rxPreviewBrand', { brand: preview.matchedName })}
        {preview.genericNames?.length > 0 && <> → {t('rxPreviewGenericOf', { generic: genericText(preview.genericNames) })}</>}
      </span>
    )
  }
  if (preview.method === 'online') {
    return <span className="rx-confirm-preview is-fuzzy">{t('rxPreviewOnline', { name: preview.matchedName, generic: genericText(preview.genericNames), source: preview.source })}</span>
  }
  if (preview.method === 'generic_exact' || preview.method === 'combination_components') {
    return <span className="rx-confirm-preview is-matched">{t('rxPreviewGeneric', { generic: preview.matchedName || genericText(preview.genericNames) })}</span>
  }
  const hasSuggestions = preview.suggestions?.length || preview.onlineSuggestions?.length
  if (hasSuggestions) return <span className="rx-confirm-preview is-fuzzy">{t('rxPreviewTypo')}</span>
  if (line.aiGenerics?.length && line.name === line.ocrName) return <span className="rx-confirm-preview is-fuzzy">{t('rxPreviewAi', { generic: genericText(line.aiGenerics) })}</span>
  if (line.onlineChecking) return <span className="rx-confirm-preview">{t('rxPreviewOnlineChecking')}</span>
  return <span className="rx-confirm-preview">{t('rxPreviewNone')}</span>
}

function SuggestionChips({ line, onAccept, t }) {
  const preview = line.preview
  if (!preview || line.checking || preview.method === 'online' || preview.method === 'trade_exact' || preview.method === 'generic_exact' || preview.method === 'combination_components') return null
  const local = preview.suggestions || []
  const online = preview.onlineSuggestions || []
  if (!local.length && !online.length) return null
  const chip = (item, isOnline) => {
    const name = item.nameBn ? `${item.nameBn} · ${item.name}` : item.name // read or typed in Bangla
    const label = item.kind === 'brand' && item.genericNames?.length
      ? t('rxSuggestBrand', { brand: name, generic: genericText(item.genericNamesBn || item.genericNames) })
      : t('rxSuggestGeneric', { generic: name })
    return (
      <button key={`${isOnline ? 'o' : 'l'}-${item.kind}-${item.name}`} type="button" className={`rx-suggest-chip${isOnline ? ' is-online' : ''}`} onClick={() => onAccept(item, isOnline)} title={t('rxSuggestUse')}>
        <Icon name="check" size={13} />
        <span>{label}</span>
        {isOnline && <small>{t('rxSuggestOnlineSource', { source: item.source })}</small>}
      </button>
    )
  }
  return (
    <div className="rx-suggest">
      <span className="rx-suggest-label">{t('rxSuggestLabel')}</span>
      <div className="rx-suggest-chips">
        {local.map((item) => chip(item, false))}
        {online.map((item) => chip(item, true))}
      </div>
      {online.length > 0 && <small className="rx-suggest-note">{t('rxSuggestOnlineNote')}</small>}
    </div>
  )
}

/**
 * Confirmation step after prescription OCR: the user checks each medicine name the scan read,
 * corrects handwriting slips (one tap on a suggestion), removes wrong lines or adds missing ones,
 * then confirms. Each row shows the brand and generic it matched in the Bangladesh database;
 * names not in it get online suggestions (RxNorm / openFDA) before anything is audited.
 */
export default function RxConfirmStep({ draft, onConfirm, onCancel, loading, t }) {
  const [lines, setLines] = useState(() => draft.lines.map((line, index) => ({ ...line, ocrName: line.name, key: `ocr-${index}` })))
  const timers = useRef({})
  const requests = useRef({})
  const nextKey = useRef(0)

  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), [])

  function updateLine(key, patch) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }

  function editName(key, name) {
    updateLine(key, { name, checking: true, onlineChecking: false })
    clearTimeout(timers.current[key])
    const request = (requests.current[key] || 0) + 1
    requests.current[key] = request
    timers.current[key] = setTimeout(async () => {
      const preview = name.trim().length >= 3 ? await previewMedicineOffline(name) : { method: 'none', suggestions: [] }
      if (requests.current[key] !== request) return
      const needsOnline = preview.method === 'none' && name.trim().length >= 4
      updateLine(key, { preview, checking: false, onlineChecking: needsOnline })
      if (!needsOnline) return
      try {
        const result = await suggestMedicineName(name.trim())
        if (requests.current[key] !== request) return
        updateLine(key, { preview: { ...preview, onlineSuggestions: result?.preview?.onlineSuggestions || [] }, onlineChecking: false })
      } catch {
        if (requests.current[key] === request) updateLine(key, { onlineChecking: false })
      }
    }, 350)
  }

  function acceptSuggestion(key, item, isOnline) {
    if (isOnline) {
      // Not in the BD database: keep the online result as the preview and remember its generic
      // so the audit can check that generic.
      requests.current[key] = (requests.current[key] || 0) + 1
      clearTimeout(timers.current[key])
      updateLine(key, {
        name: item.name,
        checking: false,
        onlineChecking: false,
        suggestedName: item.name,
        suggestedGenerics: item.genericNames || [],
        preview: { method: 'online', kind: item.kind, matchedName: item.name, genericNames: item.genericNames || [], source: item.source, suggestions: [] },
      })
      return
    }
    editName(key, item.name)
  }

  function addLine() {
    nextKey.current += 1
    setLines((current) => [...current, { key: `new-${nextKey.current}`, name: '', strength: '', ocrName: null, legibility: null, aiGenerics: [], preview: { method: 'none', suggestions: [] } }])
  }

  const usable = lines.filter((line) => line.name.trim().length >= 2)

  return (
    <div className="rx-confirm-step">
      <div className="rx-confirm-header">
        <h4>{t('rxConfirmTitle')}</h4>
        <p>{t('rxConfirmHint')}</p>
      </div>
      {draft.transcription && (
        <details className="rx-confirm-transcription">
          <summary>{t('rxConfirmShowText')}</summary>
          <p>{draft.transcription}</p>
        </details>
      )}
      {lines.length === 0 && <p className="rx-context-hint">{t('rxConfirmEmpty')}</p>}
      <ol className="rx-confirm-list">
        {lines.map((line, index) => {
          const unclear = typeof line.legibility === 'number' && line.legibility < 0.7 && line.name === line.ocrName
          return (
            <li key={line.key} className={`rx-confirm-row${unclear ? ' is-unclear' : ''}`}>
              <span className="rx-confirm-index">{index + 1}</span>
              <div className="rx-confirm-fields">
                <input
                  type="text"
                  value={line.name}
                  maxLength={120}
                  aria-label={`${t('rxConfirmName')} ${index + 1}`}
                  placeholder={t('rxConfirmName')}
                  onChange={(event) => editName(line.key, event.target.value)}
                />
                <input
                  type="text"
                  className="rx-confirm-strength"
                  value={line.strength || ''}
                  maxLength={80}
                  aria-label={`${t('rxConfirmStrength')} ${index + 1}`}
                  placeholder={t('rxConfirmStrength')}
                  onChange={(event) => updateLine(line.key, { strength: event.target.value })}
                />
                <MatchLabel line={line} t={t} />
                <SuggestionChips line={line} onAccept={(item, isOnline) => acceptSuggestion(line.key, item, isOnline)} t={t} />
                {unclear && <span className="rx-confirm-unclear">{t('rxLowLegibility')}</span>}
                {line.ocrName && line.name !== line.ocrName && <span className="rx-confirm-original">{t('rxConfirmOriginal', { name: line.ocrName })}</span>}
              </div>
              <button type="button" className="rx-confirm-remove" aria-label={t('rxConfirmRemove')} title={t('rxConfirmRemove')} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}>
                <Icon name="close" size={15} />
              </button>
            </li>
          )
        })}
      </ol>
      <p className="rx-dates-prompt"><Icon name="calculator" size={15} /> <span>{t('rxDatesPrompt')}</span></p>
      <div className="rx-confirm-actions">
        {lines.length < MAX_LINES && (
          <button type="button" className="rx-context-chip" onClick={addLine}><Icon name="plus" size={14} /> {t('rxConfirmAdd')}</button>
        )}
        <span className="rx-confirm-spacer" />
        <button type="button" className="diagnosis-reset" onClick={onCancel} disabled={loading}>{t('rxConfirmCancel')}</button>
        <button type="button" className="diagnosis-submit" onClick={() => onConfirm(usable)} disabled={loading || usable.length === 0}>
          {loading ? <span className="ai-spinner" /> : <Icon name="check" size={16} />}
          <span>{t('rxConfirmButton', { count: usable.length })}</span>
        </button>
      </div>
    </div>
  )
}
