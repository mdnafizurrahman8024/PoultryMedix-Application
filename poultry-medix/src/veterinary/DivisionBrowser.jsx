import { useMemo, useState } from 'react'
import { Map as MapIcon } from 'lucide-react'
import FoldSection from '../components/FoldSection.jsx'
import { RankedBars, ViewSwitch } from '../components/AnalysisView.jsx'
import { useAnalysisView } from '../components/useAnalysisView.js'
import { BD_64_DISTRICTS, BD_DIVISIONS, resolveDistrictRecord } from '../data/bangladeshLocations.js'

const toBn = (text) => String(text).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit])
const SEVERITY_RANK = { Critical: 4, High: 3, Moderate: 2, Watch: 1 }
const SEVERITY_COLOR = { Critical: '#dc2626', High: '#ea580c', Moderate: '#d97706', Watch: '#3b82f6' }

/**
 * Bangladesh's 8 divisions as cards, each opening the list of its districts (all 64 are listed;
 * districts without reports are shown quietly). The district alerts above keep only the 3 most
 * urgent. Chart view: affected farms per division.
 */
export default function DivisionBrowser({ districts, onSelectDistrict, t, language }) {
  const bn = language === 'bn'
  const num = (value) => (bn ? toBn(value) : String(value))
  const [view, setView] = useAnalysisView()
  const [openDivision, setOpenDivision] = useState('')

  const divisions = useMemo(() => {
    const byDistrict = new Map()
    for (const d of districts) {
      const record = resolveDistrictRecord(d.name)
      if (record) byDistrict.set(record.id, d)
    }
    return BD_DIVISIONS.map((division) => {
      const members = BD_64_DISTRICTS.filter((d) => d.divisionId === division.id).map((record) => ({ record, data: byDistrict.get(record.id) || null }))
      const reported = members.filter((m) => m.data)
      const worst = reported.reduce((best, m) => ((SEVERITY_RANK[m.data.severity] || 0) > (SEVERITY_RANK[best] || 0) ? m.data.severity : best), '')
      members.sort((a, b) => (b.data?.farms || 0) - (a.data?.farms || 0) || (bn ? a.record.nameBn.localeCompare(b.record.nameBn, 'bn') : a.record.nameEn.localeCompare(b.record.nameEn)))
      return {
        ...division,
        label: bn ? division.nameBn : division.nameEn,
        members,
        reportedCount: reported.length,
        farms: reported.reduce((sum, m) => sum + (m.data.farms || 0), 0),
        zoonotic: reported.some((m) => m.data.isZoonotic),
        worst,
      }
    })
  }, [districts, bn])

  const reportedDistricts = divisions.reduce((sum, d) => sum + d.reportedCount, 0)
  const active = divisions.find((d) => d.id === openDivision)

  return (
    <FoldSection
      id="divisions"
      icon={MapIcon}
      title={t('mapDivisionsTitle')}
      summary={t('mapDivisionsSummary', { count: num(reportedDistricts), total: num(BD_64_DISTRICTS.length) })}
    >
      <ViewSwitch view={view} onChange={setView} t={t} />
      {view === 'chart' ? (
        <RankedBars
          ariaLabel={t('mapDivisionsChart')}
          emptyText={t('mapCommunityNone')}
          rows={divisions.map((d) => ({
            id: d.id,
            label: d.label,
            value: d.farms,
            display: t('mapFarmsCount', { count: num(d.farms) }),
            tone: d.zoonotic ? 'alert' : undefined,
            onClick: () => { setView('list'); setOpenDivision(d.id) },
          }))}
        />
      ) : (
        <>
          <ul className="pm-division-grid">
            {divisions.map((d) => (
              <li key={d.id}>
                <button type="button" className="pm-division-card" aria-expanded={openDivision === d.id} onClick={() => setOpenDivision(openDivision === d.id ? '' : d.id)}>
                  <strong>{d.label}</strong>
                  <small>{t('mapDivisionReported', { count: num(d.reportedCount), total: num(d.members.length) })}</small>
                  {d.worst ? (
                    <span className="pm-sev"><i style={{ background: SEVERITY_COLOR[d.worst] }} />{t(`severity.${d.worst}`, d.worst)} · {t('mapFarmsCount', { count: num(d.farms) })}</span>
                  ) : (
                    <span className="pm-sev"><i style={{ background: '#94a3b8' }} />{t('mapNoReports')}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {active && (
            <ul className="pm-district-list" aria-label={active.label}>
              {active.members.map(({ record, data }) => (
                <li key={record.id}>
                  {data ? (
                    <button type="button" className="pm-district-row" onClick={() => onSelectDistrict(data)}>
                      <span>
                        <strong>{bn ? record.nameBn : record.nameEn}</strong>
                        <small>{t('mapFarmsCount', { count: num(data.farms) })}{data.isZoonotic ? ` · ⚠ ${t('zoonoticRiskShort')}` : ''}</small>
                      </span>
                      <span className="pm-sev"><i style={{ background: SEVERITY_COLOR[data.severity] || '#94a3b8' }} />{t(`severity.${data.severity}`, data.severity)}</span>
                    </button>
                  ) : (
                    <div className="pm-district-row is-quiet">
                      <span><strong>{bn ? record.nameBn : record.nameEn}</strong></span>
                      <span className="pm-sev">{t('mapNoReports')}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </FoldSection>
  )
}
