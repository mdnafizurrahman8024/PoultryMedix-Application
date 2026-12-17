import { useEffect, useMemo, useState } from 'react'
import { Info, Medal, RefreshCw, UserRoundPen } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { useLanguage } from '../context/useLanguage.js'
import {
  LEADERBOARD_LIMIT,
  LEADERBOARD_PERIODS,
  LEADERBOARD_ROLES,
  devLeaderboardRow,
  mapLeaderboard,
} from '../lib/contributorCredit.js'
import { fetchLeaderboard, requestOpenPublicCredit } from '../lib/contributorCreditStore.js'
import { refreshPointsFromServer } from '../lib/pointsStore.js'
import './ContributorCredit.css'

function LeaderboardRow({ t, row, pinned = false }) {
  return (
    <li
      className={`pmx-lb-row${row.isMe ? ' is-me' : ''}${row.isAnonymous ? ' is-anonymous' : ''}${pinned ? ' is-pinned' : ''}`}
      data-lb-row=""
      data-rank={row.rank}
      data-lb={row.isMe ? 'me' : undefined}
    >
      <span className={`pmx-lb-rank${row.medal ? ` is-medal-${row.medal}` : ''}`} aria-label={t('lbRankLabel', { n: row.rankText })}>
        {row.medal ? <Medal size={18} aria-hidden="true" /> : `#${row.rankText}`}
      </span>
      <span className="pmx-lb-who">
        <span className="pmx-lb-name">
          <strong>{row.label}</strong>
          {row.isMe && <span className="pmx-lb-you-chip">{t('lbYou')}</span>}
        </span>
        <small>
          {[row.roleKey ? t(row.roleKey) : '', row.district, row.acceptedKey ? t(row.acceptedKey, { n: row.acceptedText }) : '']
            .filter(Boolean)
            .join(' · ')}
        </small>
      </span>
      <span className="pmx-lb-points">{row.pointsText}</span>
    </li>
  )
}

/**
 * Points Wallet → Leaderboard (every role). Signed in: leaderboard RPC with period / role filters;
 * the caller's own row is highlighted, or pinned below the list when outside the top 50.
 * Dev Guest / signed out: only the person's own test row — other people are never invented.
 */
export default function LeaderboardPanel({ wallet, userId = '' }) {
  const { t, language } = useLanguage()
  const isRemote = wallet?.mode === 'remote'
  const [period, setPeriod] = useState('all')
  const [role, setRole] = useState('')
  const [rev, setRev] = useState(0)
  const [state, setState] = useState({ loading: isRemote, rows: null, notReady: false, error: '' })

  useEffect(() => {
    if (!isRemote) return undefined
    let active = true
    fetchLeaderboard(supabase, { period, role, limit: LEADERBOARD_LIMIT }).then((res) => {
      if (active) setState({ loading: false, rows: res.rows, notReady: res.notReady, error: res.error })
    })
    // Keep the header balance in step with the board.
    refreshPointsFromServer(supabase, { userId, language })
    return () => {
      active = false
    }
  }, [isRemote, period, role, rev, userId, language])

  const board = useMemo(
    () => mapLeaderboard(state.rows || [], { language, limit: LEADERBOARD_LIMIT }),
    [state.rows, language]
  )

  function reload(next = {}) {
    setState((current) => ({ ...current, loading: true }))
    if (next.period !== undefined) setPeriod(next.period)
    if (next.role !== undefined) setRole(next.role)
    if (next.refresh) setRev((r) => r + 1)
  }

  const devRow = devLeaderboardRow(wallet?.total || 0, language)

  return (
    <div className="pmx-wallet-tab-panel pmx-lb" data-pw-panel="leaderboard">
      <div className="pmx-lb-filters" role="group" aria-label={t('walletTopLeaderboard')}>
        <div className="pmx-lb-chip-row" role="radiogroup" aria-label={t('lbPeriodLabel')}>
          {LEADERBOARD_PERIODS.map((p) => (
            <button
              key={p.value}
              type="button"
              role="radio"
              aria-checked={period === p.value}
              className={`pmx-lb-chip${period === p.value ? ' is-active' : ''}`}
              data-lb-period={p.value}
              disabled={!isRemote}
              onClick={() => period !== p.value && reload({ period: p.value })}
            >
              {t(p.labelKey)}
            </button>
          ))}
          <span className="pmx-lb-chip-sep" aria-hidden="true" />
          {LEADERBOARD_ROLES.map((r) => (
            <button
              key={r.dataKey}
              type="button"
              role="radio"
              aria-checked={role === r.value}
              className={`pmx-lb-chip${role === r.value ? ' is-active' : ''}`}
              data-lb-role={r.dataKey}
              disabled={!isRemote}
              onClick={() => role !== r.value && reload({ role: r.value })}
            >
              {t(r.labelKey)}
            </button>
          ))}
        </div>
        {isRemote && (
          <button
            type="button"
            className="pmx-credit-btn is-icon pmx-lb-refresh"
            data-lb="refresh"
            aria-label={t('lbRefresh')}
            title={t('lbRefresh')}
            disabled={state.loading}
            onClick={() => reload({ refresh: true })}
          >
            <RefreshCw size={16} aria-hidden="true" className={state.loading ? 'is-spinning' : undefined} />
          </button>
        )}
      </div>

      {!isRemote ? (
        <>
          <ul className="pmx-lb-list">
            <li className="pmx-lb-row is-me" data-lb-row="" data-rank="" data-lb="me">
              <span className="pmx-lb-rank" aria-hidden="true">—</span>
              <span className="pmx-lb-who">
                <span className="pmx-lb-name">
                  <strong>{t('lbDevRow')}</strong>
                  <span className="pmx-lb-you-chip">{t('lbYou')}</span>
                </span>
              </span>
              <span className="pmx-lb-points">{devRow.pointsText}</span>
            </li>
          </ul>
          <p className="pmx-lb-note" role="note"><Info size={14} aria-hidden="true" /> {t('lbDevNote')}</p>
        </>
      ) : state.loading && !state.rows ? (
        <p className="points-popover-empty">{t('pleaseWait')}</p>
      ) : state.notReady ? (
        <p className="pmx-lb-note is-warn" role="status">{t('lbServerNotReady')}</p>
      ) : state.error ? (
        <p className="pmx-lb-note is-warn" role="alert">{t('lbLoadError')}</p>
      ) : board.isEmpty ? (
        <p className="pmx-lb-empty" data-lb="empty">{t('lbEmpty')}</p>
      ) : (
        <>
          <ol className={`pmx-lb-list${state.loading ? ' is-loading' : ''}`} aria-busy={state.loading || undefined}>
            {board.rows.map((row) => <LeaderboardRow key={`${row.rank}-${row.label}-${row.isMe}`} t={t} row={row} />)}
          </ol>
          {board.mePinned && board.me && (
            <>
              <div className="pmx-lb-divider" role="separator"><span>{t('lbYourRank')}</span></div>
              <ul className="pmx-lb-list">
                <LeaderboardRow t={t} row={board.me} pinned />
              </ul>
            </>
          )}
        </>
      )}

      <footer className="pmx-lb-footer">
        <span>{t('lbFooterNote')}</span>
        <button type="button" className="pmx-lb-link" data-lb="edit-credit" onClick={requestOpenPublicCredit}>
          <UserRoundPen size={14} aria-hidden="true" />
          <span>{t('lbEditCredit')}</span>
        </button>
      </footer>
    </div>
  )
}
