import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Award,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Coins,
  FilePen,
  FlaskConical,
  GraduationCap,
  HeartHandshake,
  Map as MapIcon,
  Printer,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Ticket,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'
import { toDbUserRole } from '../lib/roleAccessControl.js'
import LeaderboardPanel from './LeaderboardPanel.jsx'
import { findDoctorProfile, getDoctorsDirectory, resolveSelfDoctor } from '../lib/doctorsStore.js'
import {
  OFFICIAL_CASE_CHALLENGES,
  POULTRYMEDIX_POINTS_UPDATED_EVENT,
  REG_VET_REDEEM_CATALOG,
  STUDENT_INTERN_REDEEM_CATALOG,
  calculatePointDiscountForConsultation,
  formatPointsValue,
  getPointEarnRows,
  getPointsWalletState,
  redeemRoleSyncedPoints,
  refreshPointsFromServer,
  submitOfficialCaseChallengeAnswer,
} from '../lib/pointsStore.js'

// Icon of each "Ways to earn" row (by earning reason); other reasons get the flask.
const EARN_ROW_ICONS = {
  verified_outbreak_report: MapIcon,
  weekly_clinical_log: ClipboardList,
  handbook_contribution_approved: BookOpen,
  case_challenge_completed: Brain,
  intern_rx_cosigned: FilePen,
  telemedicine_consultation_completed: Stethoscope,
  reg_vet_rx_cosign: FilePen,
  handbook_review_approved: BookOpen,
  grand_round_session: Trophy,
}

function makeRedeemRefId(itemId) {
  return `${itemId}-${Date.now()}`
}

function buildCertificateHtml({ holderName, roleLabel, challengeTitle, voucherCode, issuedAt }) {
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>PoultryMedix Verified Digital Certificate</title>
  <style>
    @page { size: A4 landscape; margin: 14mm; }
    body { font-family: Georgia, "Times New Roman", serif; margin: 0; padding: 28px; color: #143624; background: #f8fbf9; }
    .cert-frame { border: 6px double #166534; padding: 36px; border-radius: 14px; background: #ffffff; text-align: center; }
    .kicker { font-family: system-ui, sans-serif; font-size: 11px; letter-spacing: 0.14em; font-weight: 800; color: #15803d; text-transform: uppercase; }
    h1 { font-size: 30px; margin: 10px 0 6px; color: #0f172a; }
    .recipient { font-size: 26px; font-weight: 700; color: #166534; margin: 14px 0; border-bottom: 1px solid #cbd5e1; display: inline-block; padding: 0 28px 6px; }
    p { font-family: system-ui, sans-serif; font-size: 14px; color: #334155; max-width: 640px; margin: 8px auto; line-height: 1.55; }
    .meta { display: flex; justify-content: space-between; margin-top: 32px; font-family: system-ui, sans-serif; font-size: 12px; color: #475569; border-top: 1px solid #e2e8f0; padding-top: 14px; }
  </style>
</head>
<body>
  <div class="cert-frame">
    <div class="kicker">PoultryMedix Clinical Academy · Verified Stewardship Credential</div>
    <h1>Certificate of Clinical Competency</h1>
    <p>This officially certifies that</p>
    <div class="recipient">${esc(holderName)}</div>
    <p><strong>${esc(roleLabel)}</strong> has successfully completed official PoultryMedix Case Challenges & Antimicrobial Stewardship assessments (${esc(challengeTitle)}).</p>
    <div class="meta">
      <span><strong>Verification Code:</strong> ${esc(voucherCode)}</span>
      <span><strong>Issued:</strong> ${esc(new Date(issuedAt).toLocaleDateString())}</span>
    </div>
  </div>
  <script>window.addEventListener('load', () => window.print())</script>
</body>
</html>`
}

export default function PointsWalletModal({
  initialTab = 'redeem',
  onNavigateView,
  onClose,
}) {
  const { t, language } = useLanguage()
  const { role, profile, isDevGuest } = useUser()
  const isBn = language === 'bn'
  const dbRole = toDbUserRole(role || 'FARMER')
  const userId = profile?.id || ''

  // Two top tabs: My points (redeem / earn / challenges / ledger) | Leaderboard (every role).
  const [topTab, setTopTab] = useState(initialTab === 'leaderboard' ? 'leaderboard' : 'points')
  // Farmers have no case challenges: their earning list is the "Ways to earn" tab.
  const [tab, setTab] = useState(() => {
    if (initialTab === 'leaderboard') return 'redeem'
    return dbRole === 'farmer' && initialTab === 'challenges' ? 'earn' : initialTab
  })
  const earnRows = useMemo(() => getPointEarnRows(dbRole), [dbRole])
  const [walletRev, setWalletRev] = useState(0)
  const [challengeAnswers, setChallengeAnswers] = useState({})
  const [challengeFeedback, setChallengeFeedback] = useState({})
  const [actionMessage, setActionMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [busyId, setBusyId] = useState('')

  const wallet = useMemo(() => {
    void walletRev
    return getPointsWalletState({ userId })
  }, [userId, walletRev])

  useEffect(() => {
    function sync() {
      setWalletRev((r) => r + 1)
    }
    window.addEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, sync)
    return () => window.removeEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, sync)
  }, [])

  // Signed-in: fresh balance (profiles.total_points) and ledger (point_transactions) on open.
  useEffect(() => {
    refreshPointsFromServer(supabase, { userId, language })
  }, [userId, language])

  useEffect(() => {
    function handleEsc(e) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleEsc)
    return () => document.removeEventListener('keydown', handleEsc)
  }, [onClose])

  const ledgerRows = wallet.transactions
  const discountQuote = calculatePointDiscountForConsultation({
    pointsBalance: wallet.total,
    enabled: true,
  })

  const matchedDoctorForVet = useMemo(() => {
    if (dbRole !== 'reg_vet') return null
    return findDoctorProfile(
      { name: profile?.full_name, regNo: profile?.bvc_reg_no },
      getDoctorsDirectory()
    ) || resolveSelfDoctor(profile, { isDevGuest })
  }, [dbRole, profile, isDevGuest])

  async function handleRedeemCatalogItem(item) {
    if (busyId) return
    setActionMessage('')
    setActionError('')
    setBusyId(item.id)
    try {
      const res = await redeemRoleSyncedPoints({
        supabaseClient: supabase,
        userId,
        role: dbRole,
        amount: item.pointsCost,
        reason: item.reason,
        referenceId: makeRedeemRefId(item.id),
        title: isBn ? item.titleBn : item.titleEn,
        detail: item.reason === 'sponsor_vet_student' && matchedDoctorForVet
          ? `Mentor: ${matchedDoctorForVet.name}`
          : '',
        targetDoctor: matchedDoctorForVet,
        requiresChallengePass: Boolean(item.requiresChallengePass),
        language,
      })
      if (res.ok) {
        setWalletRev((r) => r + 1)
        setActionMessage(
          t('walletRedeemSuccessToast', {
            item: isBn ? item.titleBn : item.titleEn,
            code: res.rewardUnlock?.voucherCode || '',
          })
        )
      }
    } catch (err) {
      setActionError(err?.message || t('pleaseWait'))
    } finally {
      setBusyId('')
    }
  }

  async function handleSolveChallenge(challenge) {
    const picked = challengeAnswers[challenge.id]
    if (picked === undefined || busyId) return
    setBusyId(challenge.id)
    setActionError('')
    try {
      const res = await submitOfficialCaseChallengeAnswer({
        supabaseClient: supabase,
        userId,
        role: dbRole,
        challengeId: challenge.id,
        selectedIndex: picked,
        language,
      })
      setWalletRev((r) => r + 1)
      setChallengeFeedback((prev) => ({
        ...prev,
        [challenge.id]: res,
      }))
    } catch (err) {
      setActionError(err?.message || t('pleaseWait'))
    } finally {
      setBusyId('')
    }
  }

  // A "Ways to earn" row opens the screen where that action happens (or the wallet's own tab).
  function openEarnRow(row) {
    if (row.walletTab) {
      setTab(row.walletTab)
      return
    }
    onClose()
    onNavigateView?.(row.view, { vetCircleTab: row.vetCircleTab })
  }

  function handlePrintCertificate(unlock) {
    const holder = profile?.full_name || (dbRole === 'intern_vet' ? 'Intern Doctor' : 'Veterinary Student')
    const roleLabel = dbRole === 'intern_vet' ? 'Intern Doctor' : 'Veterinary Student'
    const html = buildCertificateHtml({
      holderName: holder,
      roleLabel,
      challengeTitle: unlock.title,
      voucherCode: unlock.voucherCode,
      issuedAt: unlock.unlockedAt,
    })
    const popup = window.open('', '_blank')
    if (!popup) return
    popup.opener = null
    popup.document.open()
    popup.document.write(html)
    popup.document.close()
  }

  return createPortal(
    <div
      className="pmx-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="pmx-wallet-modal dark:bg-gray-900 dark:text-gray-100 dark:border-gray-700"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pmx-wallet-title"
      >
        <header className="pmx-wallet-header dark:border-gray-700">
          <div className="pmx-wallet-hero-left">
            <span className="pmx-wallet-star-badge" aria-hidden="true">
              <Coins size={20} />
            </span>
            <div>
              <span className="veterinary-kicker">{t('walletModalKicker')}</span>
              <h2 id="pmx-wallet-title">{t('walletModalTitle')}</h2>
            </div>
          </div>

          <div className="pmx-wallet-hero-right">
            <div className="pmx-wallet-balance-pill">
              <strong>{formatPointsValue(wallet.total)}</strong>
              <span>{t('points')}</span>
            </div>
            <button
              type="button"
              className="pmx-modal-close dark:bg-gray-800 dark:border-gray-700 dark:text-gray-200"
              aria-label={t('close')}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="pmx-wallet-policy-strip">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>{t('walletZeroForumPolicyNote')}</span>
        </div>
        <p className="pmx-wallet-source-note" role="note">
          {wallet.mode === 'remote' ? t('walletSourceServer') : wallet.mode === 'sandbox' ? t('walletSourceSandbox') : t('walletSourceGuest')}
          {wallet.mode === 'remote' && wallet.error && <> {t('walletSourceOffline')}</>}
        </p>

        <div className="pmx-wallet-toptabs" role="tablist" aria-label={t('walletModalTitle')}>
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'points'}
            className={`pmx-wallet-toptab${topTab === 'points' ? ' is-active' : ''}`}
            data-pw-tab="points"
            onClick={() => setTopTab('points')}
          >
            <Coins size={15} aria-hidden="true" />
            <span>{t('walletTopPoints')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'leaderboard'}
            className={`pmx-wallet-toptab${topTab === 'leaderboard' ? ' is-active' : ''}`}
            data-pw-tab="leaderboard"
            onClick={() => setTopTab('leaderboard')}
          >
            <Trophy size={15} aria-hidden="true" />
            <span>{t('walletTopLeaderboard')}</span>
          </button>
        </div>

        {topTab === 'leaderboard' ? (
          <div className="pmx-wallet-body">
            <LeaderboardPanel wallet={wallet} userId={userId} />
          </div>
        ) : (<>
        <nav className="pmx-wallet-tabs" role="tablist" aria-label={t('walletModalTitle')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'redeem'}
            className={`pmx-wallet-tab${tab === 'redeem' ? ' is-active' : ''}`}
            onClick={() => setTab('redeem')}
          >
            <Ticket size={14} aria-hidden="true" />
            <span>{t('walletTabRedeem')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'earn'}
            className={`pmx-wallet-tab${tab === 'earn' ? ' is-active' : ''}`}
            onClick={() => setTab('earn')}
          >
            <TrendingUp size={14} aria-hidden="true" />
            <span>{t('walletTabWaysToEarn')}</span>
          </button>
          {dbRole !== 'farmer' && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'challenges'}
              className={`pmx-wallet-tab${tab === 'challenges' ? ' is-active' : ''}`}
              onClick={() => setTab('challenges')}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>{t('walletTabChallenges')}</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ledger'}
            className={`pmx-wallet-tab${tab === 'ledger' ? ' is-active' : ''}`}
            onClick={() => setTab('ledger')}
          >
            <BookOpen size={14} aria-hidden="true" />
            <span>{t('walletTabLedger')} ({ledgerRows.length})</span>
          </button>
        </nav>

        <div className="pmx-wallet-body">
          {actionMessage && <p className="pmx-vc-toast" role="status">{actionMessage}</p>}
          {actionError && <p className="pmx-hb-form-error" role="alert">{actionError}</p>}

          {tab === 'redeem' && (
            <div className="pmx-wallet-tab-panel">
              {dbRole === 'farmer' && (
                <article className="pmx-wallet-catalog-card dark:bg-gray-800 dark:border-gray-700">
                  <div className="pmx-wallet-card-head">
                    <strong>{t('walletFarmerDiscountTitle')}</strong>
                    <span className="pmx-wallet-cost-chip">100 pts = ৳ 50 off</span>
                  </div>
                  <p>{t('walletFarmerDiscountDesc')}</p>
                  <div className="pmx-wallet-card-foot">
                    <span>
                      {discountQuote.canApply
                        ? t('walletFarmerEligibleNote', { bdt: discountQuote.discountBdt, pts: discountQuote.pointsToRedeem })
                        : t('pointsDiscountMinHint')}
                    </span>
                    <button
                      type="button"
                      className="pmx-primary-submit-btn"
                      onClick={() => {
                        onClose()
                        onNavigateView?.('telemedicine')
                      }}
                    >
                      <Stethoscope size={15} aria-hidden="true" />
                      <span>{t('walletGoBookDiscountBtn')}</span>
                    </button>
                  </div>
                </article>
              )}

              {(dbRole === 'vet_student' || dbRole === 'intern_vet') && (
                <div className="pmx-wallet-catalog-grid">
                  {STUDENT_INTERN_REDEEM_CATALOG.map((item) => {
                    const needsChallenge = item.requiresChallengePass && wallet.completedChallenges.length === 0
                    const affordable = wallet.total >= item.pointsCost
                    return (
                      <article key={item.id} className="pmx-wallet-catalog-card dark:bg-gray-800 dark:border-gray-700">
                        <div className="pmx-wallet-card-head">
                          <strong>{isBn ? item.titleBn : item.titleEn}</strong>
                          <span className="pmx-wallet-cost-chip">{item.pointsCost} pts</span>
                        </div>
                        <p>{isBn ? item.descBn : item.descEn}</p>
                        <div className="pmx-wallet-card-foot">
                          <small>
                            {needsChallenge
                              ? t('walletNeedQuizForCertHint')
                              : item.discountBdt
                                ? `${t('walletFeeWaiverLabel')}: ৳ ${item.discountBdt}`
                                : t('walletVerifiedCredLabel')}
                          </small>
                          <button
                            type="button"
                            className="pmx-primary-submit-btn"
                            disabled={!affordable || needsChallenge || busyId === item.id}
                            onClick={() => handleRedeemCatalogItem(item)}
                          >
                            <GraduationCap size={14} aria-hidden="true" />
                            <span>{t('walletRedeemNowBtn')}</span>
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}

              {dbRole === 'reg_vet' && (
                <div className="pmx-wallet-catalog-grid">
                  {REG_VET_REDEEM_CATALOG.map((item) => {
                    const affordable = wallet.total >= item.pointsCost
                    return (
                      <article key={item.id} className="pmx-wallet-catalog-card dark:bg-gray-800 dark:border-gray-700">
                        <div className="pmx-wallet-card-head">
                          <strong>{isBn ? item.titleBn : item.titleEn}</strong>
                          <span className="pmx-wallet-cost-chip">{item.pointsCost} pts</span>
                        </div>
                        <p>{isBn ? item.descBn : item.descEn}</p>
                        <div className="pmx-wallet-card-foot">
                          {item.reason === 'sponsor_vet_student' && matchedDoctorForVet && (
                            <small>
                              <HeartHandshake size={12} style={{ display: 'inline', marginRight: 4 }} aria-hidden="true" />
                              {matchedDoctorForVet.sponsoredStudentsCount || 0} {t('walletStudentsSponsoredUnit')}
                            </small>
                          )}
                          <button
                            type="button"
                            className="pmx-primary-submit-btn"
                            disabled={!affordable || busyId === item.id}
                            onClick={() => handleRedeemCatalogItem(item)}
                          >
                            <Award size={14} aria-hidden="true" />
                            <span>{t('walletRedeemNowBtn')}</span>
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}

              {wallet.unlockedRewards.length > 0 && (
                <div className="pmx-wallet-unlocked-section">
                  <h3>{t('walletUnlockedPassesTitle')}</h3>
                  <ul className="pmx-wallet-unlocked-list">
                    {wallet.unlockedRewards.map((rw) => (
                      <li key={`${rw.id}-${rw.voucherCode}`} className="dark:bg-gray-800 dark:border-gray-700">
                        <div>
                          <strong>{rw.title}</strong>
                          <small>{rw.voucherCode} · -{rw.pointsSpent} pts</small>
                        </div>
                        {rw.reason === 'digital_certificate' && (
                          <button
                            type="button"
                            className="pmx-secondary-btn"
                            onClick={() => handlePrintCertificate(rw)}
                          >
                            <Printer size={13} aria-hidden="true" />
                            <span>{t('walletPrintCertBtn')}</span>
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {tab === 'challenges' && (
            <div className="pmx-wallet-tab-panel">
              {dbRole !== 'farmer' && (
                <div className="pmx-wallet-catalog-grid">
                  {OFFICIAL_CASE_CHALLENGES.map((ch) => {
                    const alreadyDone = wallet.completedChallenges.includes(ch.id)
                    const fb = challengeFeedback[ch.id]
                    const options = isBn ? ch.optionsBn : ch.optionsEn
                    return (
                      <article key={ch.id} className="pmx-wallet-catalog-card dark:bg-gray-800 dark:border-gray-700">
                        <div className="pmx-wallet-card-head">
                          <strong>{isBn ? ch.titleBn : ch.titleEn}</strong>
                          <span className="pmx-wallet-cost-chip is-plus">
                            {alreadyDone ? t('walletChallengeSolvedBadge') : '+5 pts'}
                          </span>
                        </div>
                        <p>{isBn ? ch.promptBn : ch.promptEn}</p>
                        <div className="pmx-challenge-options">
                          {options.map((optText, idx) => (
                            <label key={idx} className="pmx-challenge-option">
                              <input
                                type="radio"
                                name={`challenge-${ch.id}`}
                                checked={challengeAnswers[ch.id] === idx}
                                disabled={alreadyDone}
                                onChange={() => setChallengeAnswers((p) => ({ ...p, [ch.id]: idx }))}
                              />
                              <span>{optText}</span>
                            </label>
                          ))}
                        </div>
                        {fb && (
                          <div className={`pmx-challenge-feedback ${fb.passed ? 'is-pass' : 'is-retry'}`}>
                            <CheckCircle2 size={13} aria-hidden="true" />
                            <span>{fb.takeaway}{fb.passed && fb.awaitingServer && <><br />{t('walletChallengeServerNote')}</>}</span>
                          </div>
                        )}
                        <div className="pmx-wallet-card-foot">
                          <button
                            type="button"
                            className="pmx-primary-submit-btn"
                            disabled={alreadyDone || challengeAnswers[ch.id] === undefined || busyId === ch.id}
                            onClick={() => handleSolveChallenge(ch)}
                          >
                            <span>{alreadyDone ? t('walletChallengeSolvedBadge') : t('walletSubmitChallengeBtn')}</span>
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'earn' && (
            <div className="pmx-wallet-tab-panel">
              <p className="pmx-wallet-earn-intro">{t('walletWaysToEarnIntro')}</p>
              <ul className="pmx-wallet-earn-list">
                {earnRows.map((row) => {
                  const RowIcon = EARN_ROW_ICONS[row.reason] || FlaskConical
                  return (
                    <li key={row.reason}>
                      <button
                        type="button"
                        className="pmx-wallet-earn-row dark:bg-gray-800 dark:border-gray-700"
                        data-reason={row.reason}
                        onClick={() => openEarnRow(row)}
                      >
                        <span className="pmx-wallet-earn-icon" aria-hidden="true"><RowIcon size={18} /></span>
                        <span className="pmx-wallet-earn-label">{row.labelKey ? t(row.labelKey) : row.label}</span>
                        <span className="pmx-wallet-cost-chip is-plus">+{row.points} pts</span>
                        <ChevronRight className="pmx-wallet-earn-chevron" size={18} aria-hidden="true" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {tab === 'ledger' && (
            <div className="pmx-wallet-tab-panel">
              {ledgerRows.length === 0 ? (
                <p className="points-popover-empty">{t('pointsEmptyNote')}</p>
              ) : (
                <ul className="pmx-wallet-ledger-list">
                  {ledgerRows.map((tx) => {
                    const amt = Number(tx.amount ?? tx.points) || 0
                    const isCredit = amt > 0
                    return (
                      <li key={tx.id} className="pmx-wallet-ledger-row dark:bg-gray-800 dark:border-gray-700">
                        <div>
                          <strong>{tx.title || tx.reason}</strong>
                          <small>
                            {[tx.reason, tx.reference_id, tx.created_at ? new Date(tx.created_at).toLocaleString() : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        </div>
                        <span className={`pmx-ledger-amt ${isCredit ? 'is-credit' : 'is-debit'}`}>
                          {isCredit ? `+${amt}` : amt}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
        </>)}
      </section>
    </div>,
    document.body
  )
}
