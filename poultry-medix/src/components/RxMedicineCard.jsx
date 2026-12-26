import { formatWithdrawalRow } from '../lib/rxAudit.js'
import { rxCategoryKey } from '../lib/rxUse.js'
import { medicineTier } from '../lib/stewardship.js'
import './FoldSection.css'
import './RxContextSheet.css'

const MATCH_KEYS = {
  trade_exact: 'rxMatch_trade',
  generic_exact: 'rxMatch_generic',
  combination_components: 'rxMatch_generic',
  fuzzy: 'rxMatch_fuzzy',
  ai_resolved: 'rxMatch_ai',
  online_resolved: 'rxMatch_online',
  none: 'rxMatch_none',
}

function WithdrawalCell({ row, tissue, t, language }) {
  if (!row) return null
  const restrictive = row.status === 'prohibited' || row.status === 'not_recommended' || row.status === 'banned'
  return (
    <div className={`rx-withdrawal-cell${restrictive ? ' is-restricted' : ''}`}>
      <span className="rx-withdrawal-tissue">{t(tissue === 'meat' ? 'rxTissueMeat' : 'rxTissueEgg')}</span>
      <strong>{formatWithdrawalRow(row, language)}</strong>
      {row.notes && <small>{row.notes}</small>}
    </div>
  )
}

const RESTRICTIVE = new Set(['prohibited', 'not_recommended', 'banned'])
const daysOf = (row) => Number(row?.days_max ?? row?.days_min ?? 0)

/** The strictest row per tissue across all antimicrobials in the medicine (restrictions win, then most days). */
function strictest(items, tissue) {
  let best = null
  for (const item of items) {
    const row = item.withdrawal?.[tissue]
    if (!row || (!item.relevantTissues.includes(tissue) && !RESTRICTIVE.has(row.status))) continue
    if (!best || (RESTRICTIVE.has(row.status) && !RESTRICTIVE.has(best.status)) || (RESTRICTIVE.has(row.status) === RESTRICTIVE.has(best.status) && daysOf(row) > daysOf(best))) best = row
  }
  return best
}

/** "Meat 7 days · Egg 5 days" at a glance; the full table opens below it. */
function WithdrawalChips({ items, t, language }) {
  const chips = ['meat', 'egg'].map((tissue) => [tissue, strictest(items, tissue)]).filter(([, row]) => row)
  if (chips.length === 0) return null
  return (
    <div className="rx-withdrawal-chips">
      {chips.map(([tissue, row]) => (
        <span key={tissue} className={`rx-withdrawal-chip${RESTRICTIVE.has(row.status) ? ' is-restricted' : ''}`}>
          {t(tissue === 'meat' ? 'rxTissueMeat' : 'rxTissueEgg')} <strong>{formatWithdrawalRow(row, language)}</strong>
        </span>
      ))}
    </div>
  )
}

/**
 * One audited medicine from /api/rx/extract or /api/rx/withdrawal (or the offline snapshot audit).
 */
export default function RxMedicineCard({ drug, t, language }) {
  const bn = language === 'bn'
  const generics = Array.isArray(drug.genericNames) ? drug.genericNames : []
  const lowLegibility = typeof drug.legibility === 'number' && drug.legibility < 0.7
  const method = drug.match?.method || 'none'
  const banned = drug.withdrawalStatus === 'banned_bd'
  const summary = drug.withdrawalSummary?.[bn ? 'bn' : 'en'] || drug.withdrawalPeriod
  const tier = medicineTier(drug)
  const tableRows = (drug.antimicrobials || []).filter((item) => item.status === 'kb_bd')

  return (
    <article className={`prescription-medicine-item rx-medicine-card${banned ? ' is-banned' : ''} dark:bg-gray-800/90 dark:border-gray-700`}>
      <div className="prescription-item-top">
        <div>
          <h5 className="prescription-item-tradename dark:text-white">
            {drug.nameBn ? `${drug.nameBn} (${drug.inputName})` : (drug.inputName || drug.tradeName)}{drug.strength ? ` · ${drug.strength}` : ''}
          </h5>
          <p className="prescription-item-generic dark:text-gray-300">
            <strong>{t('rxGenericLabel')}:</strong>{' '}
            {generics.length ? generics.join(' + ') : t('rxGenericUnknown')}
            {rxCategoryKey(drug.match?.category) && <span className="rx-category"> · {t(rxCategoryKey(drug.match.category))}</span>}
          </p>
          {drug.match?.companies?.length > 0 && (
            <p className="rx-companies dark:text-gray-400">{drug.match.companies.slice(0, 3).join(', ')}</p>
          )}
        </div>
        <span className={`prescription-status-pill rx-match-pill is-${method}`}>{t(MATCH_KEYS[method] || 'rxMatch_none')}</span>
      </div>

      {tier && <p className="rx-mia">{t('miaLabel')}: <strong>{t(`miaTiers.${tier}`)}</strong></p>}
      {tier === 'HPCIA' && !banned && <p className="rx-alert is-warning">{t('miaHighestWarn')}</p>}
      {lowLegibility && <p className="rx-alert is-warning">{t('rxLowLegibility')}</p>}

      {banned ? (
        <div className="prescription-banned-alert" role="alert">
          <strong>{bn ? 'নিষিদ্ধ (DGDA)' : 'BANNED (DGDA)'}</strong>
          <span>{(drug.alerts || []).find((item) => item.code === 'banned_dgda')?.[bn ? 'message_bn' : 'message_en'] || drug.bannedNote}</span>
        </div>
      ) : drug.withdrawalStatus === 'not_antimicrobial' ? (
        <p className="rx-alert is-info"><strong>{t('rxNotAntibiotic')}.</strong> {t('rxNotAntibioticBody')}</p>
      ) : (
        <div className="prescription-withdrawal-strip">
          {tableRows.length > 0 && <WithdrawalChips items={tableRows} t={t} language={language} />}
          {tableRows.length > 0 ? (
            <details className="rx-withdrawal-details">
              <summary>{t('rxWithdrawalDetails')}</summary>
            {tableRows.map((item) => (
              <div className="rx-withdrawal-block" key={item.slug}>
                {tableRows.length > 1 && <span className="badge-title">{item.genericName}</span>}
                <div className="rx-withdrawal-grid">
                  {item.relevantTissues.includes('meat') && <WithdrawalCell row={item.withdrawal?.meat} tissue="meat" t={t} language={language} />}
                  {item.relevantTissues.includes('egg') && <WithdrawalCell row={item.withdrawal?.egg} tissue="egg" t={t} language={language} />}
                  {!item.relevantTissues.includes('egg') && item.withdrawal?.egg && item.withdrawal.egg.status !== 'days' && item.withdrawal.egg.status !== 'zero' && (
                    <WithdrawalCell row={item.withdrawal.egg} tissue="egg" t={t} language={language} />
                  )}
                </div>
              </div>
            ))}
            {drug.jurisdiction && <span className="prescription-jurisdiction">{t('rxJurisdiction')}: {drug.jurisdiction}</span>}
            </details>
          ) : (
            <div className="prescription-withdrawal-badge meat">
              <span className="badge-title">{t('rxWithdrawalLabel')}</span>
              {drug.badge && <span className="prescription-online-badge">{bn ? 'অনলাইন রেফারেন্স — ভেট যাচাই বাকি' : drug.badge}</span>}
              <strong className="badge-val" style={{ whiteSpace: 'pre-line' }}>{summary || t('rxNoWithdrawal')}</strong>
            </div>
          )}
          {tableRows.length === 0 && drug.jurisdiction && <span className="prescription-jurisdiction">{t('rxJurisdiction')}: {drug.jurisdiction}</span>}
        </div>
      )}

      {(drug.alerts || []).filter((item) => item.code !== 'banned_dgda').map((item) => (
        <p key={item.code} className={`rx-alert is-${item.severity}`} role={item.severity === 'critical' ? 'alert' : undefined}>
          {bn ? item.message_bn : item.message_en}
        </p>
      ))}

      {drug.sources?.length > 0 && (
        <footer className="prescription-item-footer dark:text-gray-400">
          {drug.sources.map((source, sourceIndex) => (
            <span key={`${source.label}-${sourceIndex}`}>
              {sourceIndex > 0 && ' • '}
              {source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a> : source.label}
              {source.page ? `, p. ${source.page}` : ''}
            </span>
          ))}
        </footer>
      )}
    </article>
  )
}
