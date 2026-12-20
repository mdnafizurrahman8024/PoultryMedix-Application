import { MapPinned, ShieldCheck } from 'lucide-react'
import { SEPARATION_STANDARD_IDS, WOAH_SITE_PRINCIPLE } from '../../lib/provisionalLectureStandards.js'
import { badgeKey, normalizeStandard, ringValueLabel, standardRings } from '../../lib/biosecurityRadar.js'
import './planner.css'

/** Status badge for one figure: FAO/WOAH Verified · BD Lecture / BD Policy — Provisional · Needs Vet Review. */
export function SourceBadge({ status, standard, t }) {
  const key = badgeKey(status, standard)
  return <span className={`fp-badge is-${status}`}>{t(key)}</span>
}

const VISUAL_R = { core: 30, amber: 58, gate: 88, commercial: 122, breeder: 156 }

/**
 * Separation & zone radar: GREEN shed core → AMBER transition → RED gate → commercial ring →
 * breeder / hatchery / PS / GPS ring, for the selected standard. Ring sizes are a diagram, not to
 * scale; the real distances are in the list under it (each with its source badge).
 */
export default function BiosecurityRadar({ t, hasAlert, showRadar, standard, onStandardChange, onOpenMap }) {
  const std = normalizeStandard(standard)
  const rings = standardRings(std)
  const gate = rings.find((r) => r.kind === 'gate')
  const commercial = rings.filter((r) => r.kind === 'commercial')
  const breeder = rings.filter((r) => r.kind === 'breeder')
  const ringText = (list) => list.map((r) => [ringValueLabel(r, std), t(`fpRing_${std}_${r.id}`)].filter(Boolean).join(' ')).join(' · ')
  const gateText = gate ? [ringValueLabel(gate, std), t(`fpRing_${std}_${gate.id}`)].filter(Boolean).join(' ') : ''

  return (
    <figure className="blueprint-svg-card fp-radar-card" style={{ margin: 0 }}>
      <figcaption className="blueprint-svg-caption">
        <span>{t('fpRadarTitle')}</span>
        <strong>{t('fpRadarZones')}</strong>
      </figcaption>

      <div className="fp-seg fp-radar-toggle" role="radiogroup" aria-label={t('fpStandardLabel')}>
        {SEPARATION_STANDARD_IDS.map((id) => (
          <button key={id} type="button" role="radio" aria-checked={std === id} className={std === id ? 'is-active' : undefined} onClick={() => onStandardChange(id)}>
            {t(`fpStandard_${id}`)}
          </button>
        ))}
      </div>
      <p className="fp-radar-note">{t(`fpStandardNote_${std}`)}</p>

      {showRadar && (
        <svg viewBox="0 0 360 360" className="blueprint-svg-canvas fp-radar-svg" role="img" aria-label={t('fpRadarTitle')}>
          <circle cx="180" cy="180" r={VISUAL_R.breeder} fill="rgba(241, 245, 249, 0.9)" stroke="#475569" strokeWidth="1.3" strokeDasharray="5 4" />
          <circle cx="180" cy="180" r={VISUAL_R.commercial} fill="rgba(254, 242, 242, 0.6)" stroke="#dc2626" strokeWidth="1.3" strokeDasharray="4 3" />
          <circle cx="180" cy="180" r={VISUAL_R.gate} fill="rgba(254, 226, 226, 0.85)" stroke="#b91c1c" strokeWidth="1.8" />
          <circle cx="180" cy="180" r={VISUAL_R.amber} fill="rgba(254, 243, 199, 0.95)" stroke="#d97706" strokeWidth="1.8" />
          <circle cx="180" cy="180" r={VISUAL_R.core} fill={hasAlert ? '#dcfce7' : '#bbf7d0'} stroke="#15803d" strokeWidth="2.5" />
          <line x1="20" y1="180" x2="340" y2="180" stroke="#cbd5e1" strokeWidth="1" strokeDasharray="2 3" />
          <line x1="180" y1="20" x2="180" y2="340" stroke="#cbd5e1" strokeWidth="1" strokeDasharray="2 3" />

          <text x="180" y="178" textAnchor="middle" fontSize="9" fontWeight="800" fill="#14532d">{t('fpRadarGreen')}</text>
          <text x="180" y="189" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#166534">{t('fpRadarShed')}</text>
          <text x="180" y="138" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#92400e">{t('fpRadarAmber')}</text>
          <text x="180" y="108" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#991b1b">{t('fpRadarRed')}</text>
          <text x="180" y="119" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#991b1b">{gateText}</text>
          <text x="180" y="72" textAnchor="middle" fontSize="8" fontWeight="700" fill="#b91c1c">{ringText(commercial)}</text>
          <text x="180" y="38" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#334155">{ringText(breeder)}</text>
          <text x="180" y="350" textAnchor="middle" fontSize="7.5" fontWeight="600" fill="#64748b">{t('fpRadarNotToScale')}</text>
        </svg>
      )}

      <ul className="fp-ring-list">
        {rings.map((r) => (
          <li key={r.id} className={`is-${r.kind}`}>
            <span className="fp-ring-dot" aria-hidden="true" />
            <div>
              <strong>{ringValueLabel(r, std) || t('fpRingNoDistance')}</strong> · {t(`fpRing_${std}_${r.id}`)}
              <SourceBadge status={r.status} standard={std} t={t} />
              <small>{r.note}</small>
            </div>
          </li>
        ))}
        <li className="is-principle">
          <ShieldCheck size={14} aria-hidden="true" />
          <div>
            <strong>{t('fpWoahPrinciple')}</strong>
            <SourceBadge status={WOAH_SITE_PRINCIPLE.status} standard={std} t={t} />
            <small>{WOAH_SITE_PRINCIPLE.source_label}</small>
          </div>
        </li>
      </ul>

      <button type="button" className="fp-neighbor-btn" onClick={onOpenMap}>
        <MapPinned size={16} aria-hidden="true" />
        <span>{t('fpSeeNeighborMap')}</span>
      </button>
    </figure>
  )
}
