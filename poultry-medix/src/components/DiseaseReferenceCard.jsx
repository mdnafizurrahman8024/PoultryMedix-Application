import { useState } from 'react'
import Icon from './Icon.jsx'
import { explainDisease, fetchDiseaseEvidence, loadReferenceBundle, offlineDiseaseReference } from '../lib/diseaseReference.js'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

/**
 * Phase 6: grounded reference for one differential. Opens from the offline bundle at once, then
 * adds book passages and NCBI-confirmed PubMed reviews from /api/dx/evidence (no AI quota). The AI
 * narrative is opt-in and may cite only the numbered sources shown here.
 */
export default function DiseaseReferenceCard({ slug, t, language, symptoms = '' }) {
  const bn = language === 'bn'
  const [state, setState] = useState({ status: 'idle', reference: null, evidence: [], online: false })
  const [names, setNames] = useState({})
  const [explain, setExplain] = useState({ status: 'idle', narrative: null, dropped: 0 })

  async function load() {
    if (state.status !== 'idle') return
    setState((current) => ({ ...current, status: 'loading' }))
    const offline = await offlineDiseaseReference(slug).catch(() => null)
    loadReferenceBundle().then((bundle) => setNames(bundle.diseases)).catch(() => {})
    if (!offline) {
      setState({ status: 'missing', reference: null, evidence: [], online: false })
      return
    }
    setState({ status: 'ready', reference: offline.reference, evidence: offline.evidence, online: false })
    try {
      const live = await fetchDiseaseEvidence(slug)
      if (live?.reference && Array.isArray(live.evidence)) {
        setState({ status: 'ready', reference: live.reference, evidence: live.evidence, online: true })
      }
    } catch {
      // Offline or signed out: the bundled reference and curated sources stay on screen.
    }
  }

  async function runExplain() {
    setExplain({ status: 'loading', narrative: null, dropped: 0 })
    try {
      const result = await explainDisease({ slug, text: symptoms, language })
      if (Array.isArray(result.evidence) && result.evidence.length) {
        setState((current) => ({ ...current, evidence: result.evidence, online: true }))
      }
      setExplain({ status: 'ready', narrative: result.narrative, dropped: result.droppedCitations?.length || 0 })
    } catch {
      setExplain({ status: 'error', narrative: null, dropped: 0 })
    }
  }

  const ref = state.reference
  const text = ref ? (bn ? ref.bn : ref.en) : null
  const narrative = explain.narrative ? (bn ? explain.narrative.bn : explain.narrative.en) : null
  const num = (value) => (bn ? toBn(value) : String(value))
  // Citation markers use the same digits as the numbered source list.
  const cite = (line) => (bn ? String(line).replace(/\[[\d,\s–-]+\]/g, (marker) => toBn(marker)) : line)

  return (
    <details className="dx-reference" onToggle={(event) => event.currentTarget.open && load()}>
      <summary>
        <Icon name="book" size={14} />
        <span>{t('dxRefToggle')}</span>
      </summary>
      {state.status === 'loading' && <p className="rx-context-hint">{t('dxRefLoading')}</p>}
      {state.status === 'missing' && <p className="rx-context-hint">{t('dxRefMissing')}</p>}
      {text && (
        <div className="dx-reference-body">
          <div className="dx-reference-badges">
            <span className={`dx-ref-badge ${ref.review_status === 'vet_verified' ? 'is-verified' : 'is-draft'}`}>
              {t(ref.review_status === 'vet_verified' ? 'dxRefVerified' : 'dxRefDraft')}
            </span>
            {ref.report_urgently && <span className="dx-ref-badge is-urgent">{t('dxRefReport')}</span>}
            {ref.zoonotic && <span className="dx-ref-badge is-urgent">{t('dxRefZoonotic')}</span>}
            {ref.woah_listed && <span className="dx-ref-badge">{t('dxRefWoah')}</span>}
          </div>
          <dl>
            <dt>{t('dxRefCause')}</dt><dd>{text.cause}</dd>
            <dt>{t('dxRefSpread')}</dt><dd>{text.spread}</dd>
            <dt>{t('dxRefSigns')}</dt><dd><ul>{text.signs.map((line) => <li key={line}>{line}</li>)}</ul></dd>
            <dt>{t('dxRefLesions')}</dt><dd><ul>{text.lesions.map((line) => <li key={line}>{line}</li>)}</ul></dd>
            <dt>{t('dxRefActions')}</dt><dd><ul>{text.actions.map((line) => <li key={line}>{line}</li>)}</ul></dd>
            <dt>{t('dxRefPrevention')}</dt><dd>{text.prevention}</dd>
            <dt>{t('dxRefCallVet')}</dt><dd>{text.call_vet}</dd>
          </dl>
          {ref.differentials?.length > 0 && (
            <p className="dx-reference-also">{t('dxRefAlsoConsider')}: {ref.differentials.map((s) => (bn ? names[s]?.name_bn : names[s]?.name_en) || s.replace(/_/g, ' ')).join(', ')}</p>
          )}

          <h6>{t('dxRefSources')}</h6>
          <ol className="dx-reference-sources">
            {state.evidence.map((item) => (
              <li key={item.id} value={item.id}>
                <span className="dx-ref-id">[{num(item.id)}]</span>{' '}
                {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a> : <span>{item.title}</span>}
                {item.publisher && <span className="dx-ref-meta"> — {item.publisher}</span>}
                {item.locator && <span className="dx-ref-meta"> ({item.locator})</span>}
                {item.kind === 'pubmed' && <span className="dx-ref-kind">PubMed</span>}
                {item.snippet && <q className="dx-ref-snippet">{item.snippet.slice(0, 220)}…</q>}
              </li>
            ))}
          </ol>
          <p className="dx-reference-note">{t(state.online ? 'dxRefPubmedNote' : 'dxRefOffline')}</p>

          <div className="dx-reference-explain">
            <button type="button" className="diagnosis-reset" onClick={runExplain} disabled={explain.status === 'loading'}>
              <Icon name="spark" size={14} />
              <span>{t(explain.status === 'loading' ? 'dxRefExplaining' : 'dxRefExplainBtn')}</span>
            </button>
            <small>{t('dxRefExplainHint')}</small>
          </div>
          {explain.status === 'error' && <p className="rx-alert is-warning">{t('dxRefExplainError')}</p>}
          {narrative && (
            <div className="dx-reference-narrative" aria-live="polite">
              <h6>{t('dxRefExplainTitle')}</h6>
              <p>{cite(narrative.summary)}</p>
              {narrative.points?.length > 0 && <ul>{narrative.points.map((line) => <li key={line}>{cite(line)}</li>)}</ul>}
              {explain.dropped > 0 && <p className="dx-reference-note">{t('dxRefDropped', { count: num(explain.dropped) })}</p>}
            </div>
          )}
        </div>
      )}
    </details>
  )
}
