import { useState } from 'react'
import Icon from './Icon.jsx'
import './FoldSection.css'
import { explainDisease, fetchDiseaseEvidence, loadReferenceBundle, offlineDiseaseReference } from '../lib/diseaseReference.js'
import { explainModeFor } from '../lib/dxEvidence.js'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])

/**
 * Grounded reference for one differential (two-tier knowledge base).
 *   Tier 1: PoultryMedix Reference Book (the structured EN/BN reference, offline bundle).
 *   Tier 2: supporting textbooks, research papers and verified online authorities (+ PubMed).
 * Farmer mode shows plain farm steps; clinical modes (student / intern / vet) show the full reference.
 * /api/dx/evidence adds passages and NCBI-confirmed PubMed reviews (no AI quota); the AI explanation is
 * opt-in, may cite only the numbered sources, and its depth follows the server-verified role.
 */
// Clinical sections open by default for interns and registered vets; everyone else opens them with one tap.
const EXPANDED_ROLES = new Set(['intern', 'registered_vet'])

function RefSection({ title, open, children }) {
  return (
    <details className="dx-ref-section" open={open || undefined}>
      <summary>{title}</summary>
      <div className="dx-ref-section__body">{children}</div>
    </details>
  )
}

export default function DiseaseReferenceCard({ slug, t, language, symptoms = '', userRole = 'farmer', defaultOpen = false }) {
  const bn = language === 'bn'
  const [state, setState] = useState({ status: 'idle', reference: null, evidence: [], online: false })
  const [names, setNames] = useState({})
  const [explain, setExplain] = useState({ status: 'idle', narrative: null, dropped: 0, mode: null })
  const [mode, setMode] = useState(() => explainModeFor(userRole))
  const clinical = mode === 'clinical'
  const expanded = EXPANDED_ROLES.has(userRole)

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
      const live = await fetchDiseaseEvidence(slug, { userRole })
      if (live?.reference && Array.isArray(live.evidence)) {
        setState({ status: 'ready', reference: live.reference, evidence: live.evidence, online: true })
        if (live.mode) setMode(live.mode)
      }
    } catch {
      // Offline or signed out: the bundled reference and curated sources stay on screen.
    }
  }

  async function runExplain() {
    setExplain({ status: 'loading', narrative: null, dropped: 0, mode: null })
    try {
      const result = await explainDisease({ slug, text: symptoms, language, userRole })
      if (Array.isArray(result.evidence) && result.evidence.length) {
        setState((current) => ({ ...current, evidence: result.evidence, online: true }))
      }
      if (result.mode) setMode(result.mode)
      setExplain({ status: 'ready', narrative: result.narrative, dropped: result.droppedCitations?.length || 0, mode: result.mode })
    } catch {
      setExplain({ status: 'error', narrative: null, dropped: 0, mode: null })
    }
  }

  const ref = state.reference
  const text = ref ? (bn ? ref.bn : ref.en) : null
  const narrative = explain.narrative ? (bn ? explain.narrative.bn : explain.narrative.en) : null
  const num = (value) => (bn ? toBn(value) : String(value))
  // Citation markers use the same digits as the numbered source list.
  const cite = (line) => (bn ? String(line).replace(/\[[\d,\s–-]+\]/g, (marker) => toBn(marker)) : line)
  const list = (lines) => <ul>{lines.map((line) => <li key={line}>{cite(line)}</li>)}</ul>
  const similar = ref?.differentials?.map((s) => (bn ? names[s]?.name_bn : names[s]?.name_en) || s.replace(/_/g, ' ')).join(', ')

  return (
    <details className="dx-reference" open={defaultOpen || undefined} onToggle={(event) => event.currentTarget.open && load()}>
      <summary>
        <Icon name="book" size={14} />
        <span>{t('dxRefToggle')}</span>
      </summary>
      {state.status === 'loading' && <p className="rx-context-hint">{t('dxRefLoading')}</p>}
      {state.status === 'missing' && <p className="rx-context-hint">{t('dxRefMissing')}</p>}
      {text && (
        <div className={`dx-reference-body is-${mode}`}>
          <div className="dx-reference-badges">
            <span className="dx-ref-badge is-mode">{t(clinical ? 'dxRefModeClinical' : 'dxRefModeFarmer')}</span>
            <span className={`dx-ref-badge ${ref.review_status === 'vet_verified' ? 'is-verified' : 'is-draft'}`}>
              {t(ref.review_status === 'vet_verified' ? 'dxRefVerified' : 'dxRefDraft')}
            </span>
            {ref.report_urgently && <span className="dx-ref-badge is-urgent">{t('dxRefReport')}</span>}
            {ref.zoonotic && <span className="dx-ref-badge is-urgent">{t('dxRefZoonotic')}</span>}
            {ref.woah_listed && <span className="dx-ref-badge">{t('dxRefWoah')}</span>}
          </div>

          {/* What to do now stays in view; every other section is its own fold (UI/UX redesign step 4). */}
          <div className="dx-ref-now">
            <h6>{t('dxRefActions')}</h6>
            {list(text.actions)}
          </div>
          {clinical ? (
            <>
              <RefSection title={t('dxRefCause')} open={expanded}><p>{text.cause}</p></RefSection>
              <RefSection title={t('dxRefSpread')} open={expanded}><p>{text.spread}</p></RefSection>
              <RefSection title={t('dxRefSigns')} open={expanded}>{list(text.signs)}</RefSection>
              <RefSection title={t('dxRefLesions')} open={expanded}>{list(text.lesions)}</RefSection>
              <RefSection title={t('dxRefPrevention')} open={expanded}><p>{text.prevention}</p></RefSection>
              <RefSection title={t('dxRefCallVet')} open={expanded}><p>{text.call_vet}</p></RefSection>
            </>
          ) : (
            <>
              <RefSection title={t('dxRefCallVet')}><p>{text.call_vet}</p></RefSection>
              <RefSection title={t('dxRefSigns')}>{list(text.signs)}</RefSection>
              <RefSection title={t('dxRefPrevention')}><p>{text.prevention}</p></RefSection>
              <RefSection title={t('dxRefCause')}><p>{text.cause}</p></RefSection>
            </>
          )}
          {clinical && similar && <p className="dx-reference-also">{t('dxRefAlsoConsider')}: {similar}</p>}

          <RefSection title={`${t('dxRefSources')} (${num(state.evidence.length)})`} open={expanded}>
          <ol className="dx-reference-sources">
            {state.evidence.map((item) => (
              <li key={item.id} value={item.id} className={item.kbTier === 1 ? 'is-tier1' : ''}>
                <span className="dx-ref-id">[{num(item.id)}]</span>{' '}
                {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a> : <span>{item.title}</span>}
                {clinical && item.publisher && <span className="dx-ref-meta"> — {item.publisher}</span>}
                {item.locator && <span className="dx-ref-meta"> ({item.locator})</span>}
                {item.sourceType && <span className={`dx-ref-kind is-${item.sourceType}`}>{t(`dxRefType_${item.sourceType}`)}</span>}
                {clinical && item.snippet && <q className="dx-ref-snippet">{item.snippet.slice(0, 220)}…</q>}
              </li>
            ))}
          </ol>
          <p className="dx-reference-note">{t(state.online ? 'dxRefPubmedNote' : 'dxRefOffline')}</p>
          </RefSection>

          <div className="dx-reference-explain">
            <button type="button" className="diagnosis-reset" onClick={runExplain} disabled={explain.status === 'loading'}>
              <Icon name="spark" size={14} />
              <span>{t(explain.status === 'loading' ? 'dxRefExplaining' : 'dxRefExplainBtn')}</span>
            </button>
            <small>{t(clinical ? 'dxRefExplainHintClinical' : 'dxRefExplainHint')}</small>
          </div>
          {explain.status === 'error' && <p className="rx-alert is-warning">{t('dxRefExplainError')}</p>}
          {narrative && (
            <div className="dx-reference-narrative" aria-live="polite">
              <h6>{t('dxRefExplainTitle')}</h6>
              <p>{cite(narrative.summary)}</p>
              {narrative.pathophysiology && (<><h6>{t('dxRefPatho')}</h6><p>{cite(narrative.pathophysiology)}</p></>)}
              {narrative.differentials?.length > 0 && (<><h6>{t('dxRefDiffs')}</h6>{list(narrative.differentials)}</>)}
              {narrative.lesions?.length > 0 && (<><h6>{t('dxRefLesionCorr')}</h6>{list(narrative.lesions)}</>)}
              {narrative.confirm?.length > 0 && (<><h6>{t('dxRefConfirm')}</h6>{list(narrative.confirm)}</>)}
              {narrative.points?.length > 0 && (<><h6>{t(explain.mode === 'clinical' ? 'dxRefNextSteps' : 'dxRefActions')}</h6>{list(narrative.points)}</>)}
              {explain.dropped > 0 && <p className="dx-reference-note">{t('dxRefDropped', { count: num(explain.dropped) })}</p>}
            </div>
          )}
        </div>
      )}
    </details>
  )
}
