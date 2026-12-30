import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Award,
  BookOpen,
  CalendarCheck,
  ClipboardList,
  CreditCard,
  FileText,
  History,
  LogIn,
  Microscope,
  Plus,
  ScanLine,
  Stethoscope,
  Syringe,
  Ticket,
  Upload,
  X,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useLanguage } from '../context/useLanguage.js'
import { getDiagnosisDisplayTitle, getDiseaseDisplayLabel } from '../lib/oneHealthSurveillance.js'
import { bdPlaceLabel } from '../data/bangladeshLocations.js'
import { useUser } from '../context/user-context.js'
import { supabase } from '../lib/supabase.js'
import { requestSignIn } from '../lib/devAccess.js'
import { toAiAccessRole } from '../lib/aiServiceAdapter.js'
import { isBookingRef } from '../lib/consultCall.js'
import { openCallRoom } from '../lib/consultCallEvents.js'
import { CLINICAL_LOGS_UPDATED_EVENT, getClinicalLogs } from '../lib/clinicalLogsStore.js'
import { getVaccineActivityItems } from '../lib/vaccineManager.js'
import { getLocalUserContributions } from '../lib/bookContributionsStore.js'
import { getSheds, SHED_SPECIES } from '../lib/shedManager.js'
import { POULTRYMEDIX_POINTS_UPDATED_EVENT, getPointsWalletState, getReasonDisplayLabel, refreshPointsFromServer } from '../lib/pointsStore.js'
import { contributionStatusInfo, SUGGEST_EDIT_REWARD_POINTS } from '../lib/suggestEditDraft.js'
import { ACTIVITY_UPDATED_EVENT, importExistingActivityOnce, readActivity, recordActivity } from '../lib/activityStore.js'
import { HISTORY_UNDO_EVENT, clearPlan, hiddenOnDevice, isHidden, isWaiting, openUndo, startUndo, syncHidden, takeBack, waitingRemovals } from '../lib/historyRemoval.js'
import { useConsultCallApi } from './useConsultCallApi.js'
import {
  HISTORY_CHIPS,
  HISTORY_CHIP_LABEL_KEYS,
  HISTORY_EMPTY_KEYS,
  buildActivityTimeline,
  countByChip,
  fetchServerActivity,
  filterActivity,
  flockLogInsertPayload,
  flockLogItem,
  isFlockLogValid,
  refreshFromClinicalLogs,
  resolveHistoryMode,
  rowsFromPointTransactions,
  rowsFromVouchers,
  statusTone,
} from '../lib/activityHistory.js'
import { printablePrescription } from '../lib/prescriptionSync.js'
import { RecordDetailModal } from './ClinicalLog.jsx'
import AnalyticsView from '../components/analytics/AnalyticsView.jsx'
import './ActivityHistory.css'

const KIND_ICONS = {
  diagnosis: Microscope,
  rxscan: ScanLine,
  consult: Stethoscope,
  prescription: FileText,
  payment: CreditCard,
  voucher: Ticket,
  flockLog: ClipboardList,
  vaccine: Syringe,
  withdrawalBatch: CalendarCheck,
  contribution: Upload,
  bookFix: BookOpen,
  points: Award,
}

const toBnDigits = (value) => String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])
const todayKey = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const EMPTY_FLOCK_FORM = { flockLabel: '', species: 'Broiler', birds: '', observedOn: '', signs: '', outcome: '' }
const PAYMENT_METHOD_LABELS = { bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', upay: 'Upay', card: 'Card', cash: 'Cash' }

/**
 * "Graphical analysis" of the rows the chip shows (components/analytics/AnalyticsView.jsx): records
 * by type / status / over time everywhere; Payments adds method and amounts (৳), Flock & Health the
 * birds per log, Disease & Rx the conditions found. Real rows only.
 */
function historyAnalytics(chip, { t, titleOf, money, num }) {
  const fields = [
    { key: 'kind', label: t('anHistKind'), type: 'category', format: (k) => t(`historyKind_${k}`) },
    { key: 'status', label: t('anHistStatus'), type: 'category', get: (r) => r.status || 'saved', format: (k) => t(`historyStatus_${k}`) },
    { key: 'at', label: t('anHistDate'), type: 'date' },
  ]
  const byKind = { kind: 'pie', field: 'kind', title: t('anHistByKind') }
  const byStatus = { kind: 'bar', field: 'status', title: t('anHistByStatus') }
  const overTime = { kind: 'histogram', field: 'at', title: t('anHistOverTime') }
  if (chip === 'payments') {
    fields.push(
      { key: 'amount', label: t('anPayAmount'), type: 'number', get: (r) => (r.kind === 'payment' ? r.data?.amount : null), format: money },
      {
        key: 'method',
        label: t('anPayMethod'),
        type: 'category',
        get: (r) => (r.kind === 'voucher' ? 'voucher' : String(r.data?.method || '').trim().toLowerCase()),
        format: (k) => (k === 'voucher' ? t('anPayVoucher') : PAYMENT_METHOD_LABELS[k] || k),
      },
    )
    return {
      fields,
      summaryField: 'amount',
      charts: [
        { kind: 'pie', field: 'method', title: t('anPayByMethod') },
        { kind: 'bar', field: 'status', title: t('anPayByStatus') },
        { kind: 'histogram', field: 'amount', title: t('anPayAmounts'), where: (r) => r.kind === 'payment' },
        overTime,
      ],
    }
  }
  if (chip === 'flock') {
    fields.push({ key: 'birds', label: t('anBirds'), type: 'number', get: (r) => (Number(r.data?.birds) > 0 ? Number(r.data.birds) : null), format: num })
    return {
      fields,
      summaryField: 'birds',
      charts: [byKind, byStatus, { kind: 'histogram', field: 'birds', title: t('anFlockBirds'), where: (r) => Number(r.data?.birds) > 0 }, overTime],
    }
  }
  if (chip === 'dxrx') {
    fields.push({ key: 'condition', label: t('anHistCondition'), type: 'category', get: titleOf })
    return {
      fields,
      charts: [byKind, { kind: 'bar', field: 'condition', title: t('anHistByCondition'), where: (r) => r.kind === 'diagnosis' }, byStatus, overTime],
    }
  }
  return { fields, charts: [byKind, byStatus, overTime] }
}

/**
 * Activity & History hub (footer tab "History" / "ইতিহাস", docs/ROLE_NAVIGATION_SPEC.md): the user's
 * real activity, newest first, with chips All / Disease & Rx / Payments / Flock & Health /
 * Contributions. Aggregation and filters live in lib/activityHistory.js (unit-tested).
 */
export default function ActivityHistory() {
  const { t, language } = useLanguage()
  const { profile, isDevGuest, role } = useUser()
  const locale = language === 'bn' ? 'bn-BD' : 'en-GB'
  const mode = resolveHistoryMode({ userId: profile?.id, isDevGuest })
  const userId = mode === 'server' ? String(profile.id) : ''

  const [chip, setChip] = useState('all')
  const [localItems, setLocalItems] = useState(() => {
    importExistingActivityOnce({
      clinicalLogs: getClinicalLogs('all'),
      vaccineItems: getVaccineActivityItems(),
      bookContributions: getLocalUserContributions(''),
    })
    return readActivity()
  })
  const [clinicalLogs, setClinicalLogs] = useState(() => getClinicalLogs('all'))
  const [wallet, setWallet] = useState(() => getPointsWalletState())
  const [server, setServer] = useState({ rows: [], failed: [], loading: false })
  const [selected, setSelected] = useState(null)
  const [flockFormOpen, setFlockFormOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const { slotsApi } = useConsultCallApi({ profileId: profile?.id || '', isDevGuest })
  const [bookings, setBookings] = useState([])
  const [hidden, setHidden] = useState(() => hiddenOnDevice(userId))
  const [removing, setRemoving] = useState(null) // { plan, single }
  // Taken out in this visit or waiting for their minute; stays out until the next visit reads the lists afresh.
  const [removed, setRemoved] = useState(() => waitingRemovals({ userId }))
  const [undo, setUndo] = useState(() => openUndo({ userId }))

  useEffect(() => {
    const refresh = () => {
      setLocalItems(readActivity())
      setClinicalLogs(getClinicalLogs('all'))
      setWallet(getPointsWalletState())
    }
    const events = [ACTIVITY_UPDATED_EVENT, CLINICAL_LOGS_UPDATED_EVENT, POULTRYMEDIX_POINTS_UPDATED_EVENT, 'storage']
    events.forEach((name) => window.addEventListener(name, refresh))
    return () => events.forEach((name) => window.removeEventListener(name, refresh))
  }, [])

  useEffect(() => {
    if (!selected) return undefined
    const closeOnEscape = (event) => { if (event.key === 'Escape') setSelected(null) }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [selected])

  useEffect(() => {
    const read = () => {
      setUndo(openUndo({ userId }))
      setRemoved((all) => new Set([...all, ...waitingRemovals({ userId })]))
    }
    read()
    window.addEventListener(HISTORY_UNDO_EVENT, read)
    return () => window.removeEventListener(HISTORY_UNDO_EVENT, read)
  }, [userId])

  const loadServer = useCallback(async () => {
    if (!userId) return
    setServer((current) => ({ ...current, loading: true }))
    const result = await fetchServerActivity(supabase, userId)
    setServer({ ...result, loading: false })
  }, [userId])

  useEffect(() => {
    if (!userId) return undefined
    let active = true
    fetchServerActivity(supabase, userId).then((result) => { if (active) setServer({ ...result, loading: false }) })
    return () => { active = false }
  }, [userId])

  // What this person hid before, and which consultations are not over yet.
  useEffect(() => {
    let active = true
    if (userId) syncHidden(supabase, userId).then((keys) => { if (active) setHidden(keys) })
    slotsApi?.listMyBookings().then((res) => { if (active && res.ok) setBookings(res.rows) }).catch(() => {})
    return () => { active = false }
  }, [userId, slotsApi])

  const allRows = useMemo(() => {
    const walletRows = [
      ...(mode === 'sandbox' ? rowsFromPointTransactions(wallet.transactions, { source: 'sandbox' }) : []),
      ...(mode === 'device' ? [] : rowsFromVouchers(wallet.unlockedRewards)),
    ]
    return buildActivityTimeline({
      local: refreshFromClinicalLogs(localItems, clinicalLogs),
      server: mode === 'server' ? server.rows : [],
      wallet: walletRows,
    })
  }, [localItems, clinicalLogs, wallet, server.rows, mode])
  const rows = useMemo(() => allRows.filter((row) => !isHidden(row, hidden) && !isWaiting(row, removed)), [allRows, hidden, removed])

  const counts = useMemo(() => countByChip(rows), [rows])
  const visible = useMemo(() => filterActivity(rows, chip), [rows, chip])
  const num = (value) => (language === 'bn' ? toBnDigits(value) : String(value))
  const analytics = historyAnalytics(chip, {
    t,
    titleOf: (row) => rowTitle(row),
    money: (n) => `৳${Number(n).toLocaleString(locale, { maximumFractionDigits: 2 })}`,
    num: (n) => Number(n).toLocaleString(locale, { maximumFractionDigits: 1 }),
  })
  const fmtDay = (value) => {
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? `${value}T12:00:00` : value)
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  }
  const fmtWhen = (value) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  }

  function rowTitle(row) {
    if ((row.kind === 'points' || row.kind === 'voucher') && row.data?.reason) return getReasonDisplayLabel(row.data.reason, language)
    if (row.kind === 'diagnosis' && row.title) return getDiagnosisDisplayTitle(row.title, row.data?.titleBn, language, t)
    if (row.data?.surveillance) return getDiseaseDisplayLabel(row.title, language, t)
    if (language === 'bn' && row.data?.titleBn) return row.data.titleBn
    return row.title || t(`historyKind_${row.kind}`)
  }

  function rowDetail(row) {
    const d = row.data || {}
    if (row.kind === 'withdrawalBatch') {
      const parts = [
        d.birds ? t('historyBirds', { count: num(d.birds) }) : '',
        d.lastDay ? t('historyBatchLastDay', { date: fmtDay(d.lastDay) }) : '',
        d.safeFrom ? t('historyBatchSafeFrom', { date: fmtDay(d.safeFrom) }) : t('historyBatchNoSafeDate'),
      ]
      return parts.filter(Boolean).join(' · ')
    }
    if (row.kind === 'flockLog') {
      return [d.birds ? t('historyBirds', { count: num(d.birds) }) : '', d.species, row.detail].filter(Boolean).join(' · ')
    }
    if (row.kind === 'points') return t('historyPointsEarnedDetail', { count: num(Math.abs(d.amount || 0)) })
    if (row.kind === 'voucher') return [t('historyVoucherDetail', { count: num(Math.abs(d.amount || 0)) }), d.voucherCode].filter(Boolean).join(' · ')
    if (row.kind === 'rxscan' && d.mode === 'search' && language === 'bn' && d.detailBn) return d.detailBn
    if (d.surveillance && row.detail) {
      const [district, upazila] = row.detail.split(', ')
      return bdPlaceLabel(district, upazila, language)
    }
    return row.detail
  }

  // Reviewed submissions (Contribute reports, Handbook Suggest Edit passages) show the review status:
  // Pending review / Accepted · +5 / Rejected / Needs revision. Field reports kept only on this device
  // (status 'saved') are not reviewed and keep their plain label.
  function isReviewedRow(row) {
    return row.kind === 'bookFix' || (row.kind === 'contribution' && row.status !== 'saved')
  }

  function statusLabel(row) {
    if (row.kind === 'points') return `+${num(Math.abs(row.data?.amount || 0))}`
    if (isReviewedRow(row)) {
      const info = contributionStatusInfo(row.status)
      const label = t(info.labelKey)
      return info.key === 'accepted' ? `${label} · +${num(SUGGEST_EDIT_REWARD_POINTS)}` : label
    }
    return t(`historyStatus_${row.status || 'saved'}`)
  }

  // History → Contributions: pull fresh review statuses and the server points balance (no polling).
  function selectChip(id) {
    setChip(id)
    if (id === 'contrib' && userId) {
      loadServer()
      refreshPointsFromServer(supabase, { userId, language })
    }
  }

  function askRemove(list, single) {
    setNotice('')
    setRemoving({ plan: clearPlan(list, { bookings }), single })
  }

  function removeNow(plan) {
    startUndo(plan, { userId })
    setRemoving(null)
  }

  function undoRemoval() {
    const before = waitingRemovals({ userId })
    takeBack({ userId })
    const still = waitingRemovals({ userId })
    setRemoved((all) => new Set([...all].filter((k) => still.has(k) || !before.has(k))))
    setNotice(t('hdUndone'))
  }

  function openRow(row) {
    // A final prescription opens as the full document (PDF, share); a draft only shows its details.
    if (row.kind === 'prescription' && row.data?.record) {
      setSelected({ record: printablePrescription(row.data.record, t('rxNotStated')) })
      return
    }
    const logId = row.data?.logId
    const record = logId ? clinicalLogs.find((log) => String(log.id) === String(logId)) : null
    if (record) setSelected({ record })
    else setSelected({ row })
  }

  async function saveFlockLog(form) {
    if (mode === 'server') {
      const { error } = await supabase.from('clinical_flock_logs').insert(flockLogInsertPayload(userId, form))
      if (!error) {
        setNotice(t('historyFlockSavedSynced'))
        await loadServer()
        return
      }
      recordActivity(flockLogItem(form))
      setNotice(t('historyFlockSavedDeviceOnly'))
      return
    }
    recordActivity(flockLogItem(form))
    setNotice(t('historyFlockSavedDevice'))
  }

  return (
    <div className="veterinary-page pm-history bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white">
      <section className="veterinary-page-heading">
        <span className="veterinary-kicker">{t('historyHubKicker')}</span>
        <h1>{t('historyHubTitle')}</h1>
        <p>{t('historyHubIntro')}</p>
      </section>

      {mode === 'device' && (
        <div className="pm-history-signin" role="note">
          <span>{t('historyGuestSignIn')}</span>
          <button type="button" onClick={() => requestSignIn('history')}>
            <LogIn size={16} aria-hidden="true" /> {t('signIn')}
          </button>
        </div>
      )}
      {mode === 'sandbox' && <p className="pm-history-note">{t('historyDevGuestNote')}</p>}
      {mode === 'server' && server.failed.length > 0 && <p className="pm-history-note is-alert" role="status">{t('historySyncPartial')}</p>}

      <div className="pm-history-chips" role="group" aria-label={t('historyHubTitle')}>
        {HISTORY_CHIPS.map((id) => (
          <button
            key={id}
            type="button"
            className={`pm-history-chip${chip === id ? ' is-active' : ''}`}
            aria-pressed={chip === id}
            onClick={() => selectChip(id)}
          >
            <span>{t(HISTORY_CHIP_LABEL_KEYS[id])}</span>
            <small>{num(counts[id] || 0)}</small>
          </button>
        ))}
      </div>

      {chip === 'flock' && (
        <div className="pm-history-actions">
          <button type="button" className="pm-history-add" onClick={() => { setNotice(''); setFlockFormOpen(true) }}>
            <Plus size={16} aria-hidden="true" /> {t('historyAddFlockLog')}
          </button>
        </div>
      )}
      {undo && <UndoBar key={undo.until} undo={undo} num={num} t={t} onUndo={undoRemoval} onOver={() => { setUndo(null); setNotice(t('hdDone')) }} />}
      {notice && <p className="pm-history-note" role="status">{notice}</p>}
      {server.loading && <p className="pm-history-note" role="status">{t('historySyncLoading')}</p>}

      <AnalyticsView
        id="history"
        records={visible}
        fields={analytics.fields}
        charts={analytics.charts}
        summaryField={analytics.summaryField}
        emptyText={t('anHistEmpty')}
        table={visible.length === 0 ? (
        <div className="pm-history-empty">
          <History size={28} aria-hidden="true" />
          <strong>{t('historyEmptyTitle')}</strong>
          <p>{t(HISTORY_EMPTY_KEYS[chip])}</p>
        </div>
      ) : (
        <ul className="pm-history-list">
          {visible.map((row) => {
            const RowIcon = KIND_ICONS[row.kind] || History
            const tone = statusTone(row.status)
            return (
              <li key={row.id}>
                <button type="button" className="pm-history-row" onClick={() => openRow(row)}>
                  <span className="pm-history-row__icon"><RowIcon size={20} aria-hidden="true" /></span>
                  <span className="pm-history-row__main">
                    <small className="pm-history-row__kind">{t(`historyKind_${row.kind}`)}</small>
                    <strong className="pm-history-row__title">{rowTitle(row)}</strong>
                    {rowDetail(row) && <span className="pm-history-row__detail">{rowDetail(row)}</span>}
                  </span>
                  <span className="pm-history-row__side">
                    <span className={`pm-history-pill is-${tone}`}>{statusLabel(row)}</span>
                    <time dateTime={row.at}>{fmtWhen(row.at)}</time>
                  </span>
                </button>
                {(row.kind === 'consult' || row.kind === 'payment') && isBookingRef(row.data?.trxId) && (
                  <button
                    type="button"
                    className="pm-history-call-room"
                    data-action="open-call-room"
                    onClick={() => openCallRoom(row.data.trxId)}
                  >
                    {t('callRoomOpenBtn')}
                  </button>
                )}
                <button type="button" className="pm-history-remove" data-action="remove-record" aria-label={t('hdRemoveItem', { title: rowTitle(row) })} onClick={() => askRemove([row], true)}>
                  <Trash2 size={15} aria-hidden="true" /> {t('hdRemove')}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      />

      {visible.length > 0 && (
        <div className="pm-history-foot">
          <button type="button" className="pm-history-remove" data-action="clear-list" onClick={() => askRemove(visible, false)}><Trash2 size={15} aria-hidden="true" /> {t('hdClear')}</button>
        </div>
      )}
      {removing && <RemoveDialog {...removing} num={num} t={t} onCancel={() => setRemoving(null)} onConfirm={() => removeNow(removing.plan)} />}

      {selected?.record && (
        <RecordDetailModal
          record={selected.record}
          locale={language === 'bn' ? 'bn-BD' : 'en-BD'}
          language={language}
          labels={{
            popupBlocked: t('historyPopupBlocked'),
            pdfSaveHint: t('historyPdfOpened'),
            viewDetails: t('historyViewDetails'),
            downloadPdf: t('historyDownloadPdf'),
            share: t('historyShare'),
          }}
          t={t}
          userRole={toAiAccessRole(role)}
          onClose={() => setSelected(null)}
          onStatus={setNotice}
        />
      )}
      {selected?.row && (
        <ActivityDetailSheet
          row={selected.row}
          title={rowTitle(selected.row)}
          detail={rowDetail(selected.row)}
          status={statusLabel(selected.row)}
          tone={statusTone(selected.row.status)}
          when={fmtWhen(selected.row.at)}
          fmtDay={fmtDay}
          num={num}
          t={t}
          onClose={() => setSelected(null)}
        />
      )}
      {flockFormOpen && (
        <FlockLogForm
          t={t}
          language={language}
          onCancel={() => setFlockFormOpen(false)}
          onSave={async (form) => { await saveFlockLog(form); setFlockFormOpen(false) }}
        />
      )}
    </div>
  )
}

/** The minute in which a deletion can be undone. */
function UndoBar({ undo, num, t, onUndo, onOver }) {
  const [now, setNow] = useState(() => Date.now())
  const left = Math.max(0, Math.ceil((undo.until - now) / 1000))
  const overRef = useRef(onOver)
  useEffect(() => { overRef.current = onOver })
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => { if (left === 0) overRef.current() }, [left])
  return createPortal(
    <div className="pm-history-undo" data-history-undo={left}>
      <span id="pm-undo-text">{t('hdUndoBar', { count: num(undo.count), secs: num(left) })}</span>
      <button type="button" autoFocus aria-describedby="pm-undo-text" data-action="undo-remove" onClick={onUndo}><Undo2 size={16} aria-hidden="true" /> {t('hdUndo')}</button>
    </div>,
    document.body
  )
}

function RemoveDialog({ plan, single, num, t, onCancel, onConfirm }) {
  const { gone, hidden, kept } = plan
  const nothing = !gone.length && !hidden.length
  const count = num(gone.length + hidden.length)
  let text = ''
  if (single) text = t(nothing ? `hdBlock_${kept[0].reason}` : gone.length ? 'hdAskDelete' : 'hdAskHide')
  else if (!nothing) text = t(hidden.length ? 'hdAskClear' : 'hdAskClearGone', { count })
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])
  return createPortal(
    <div className="history-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
      <section className="pm-history-sheet" role="alertdialog" aria-modal="true" aria-labelledby="pm-remove-title" aria-describedby="pm-remove-text">
        <h2 id="pm-remove-title">{t(single ? 'hdRemove' : 'hdClear')}</h2>
        <p id="pm-remove-text">{[text, kept.length && !single ? t('hdKept', { count: num(kept.length) }) : ''].filter(Boolean).join(' ')}</p>
        <div className="pm-history-form__actions">
          <button type="button" className="pm-history-btn-secondary" autoFocus onClick={onCancel}>{t(nothing ? 'close' : 'hdNo')}</button>
          {!nothing && <button type="button" className="pm-history-btn-danger" data-action="confirm-remove" onClick={onConfirm}>{t('hdYes')}</button>}
        </div>
      </section>
    </div>,
    document.body
  )
}

function ActivityDetailSheet({ row, title, detail, status, tone, when, fmtDay, num, t, onClose }) {
  const d = row.data || {}
  const fields = []
  if (row.kind === 'withdrawalBatch') {
    if (d.birds) fields.push([t('historyFieldBirds'), num(d.birds)])
    if (d.start) fields.push([t('historyFieldStart'), fmtDay(d.start)])
    if (d.lastDay) fields.push([t('historyFieldLastDay'), fmtDay(d.lastDay)])
    fields.push([t('historyFieldSafeFrom'), d.safeFrom ? fmtDay(d.safeFrom) : t('historyBatchNoSafeDate')])
  } else if (row.kind === 'flockLog') {
    if (d.observedOn) fields.push([t('historyFieldObservedOn'), fmtDay(d.observedOn)])
    if (d.species) fields.push([t('historyFieldSpecies'), d.species])
    if (d.birds) fields.push([t('historyFieldBirds'), num(d.birds)])
    if (row.detail) fields.push([t('historyFieldSigns'), row.detail])
    if (d.outcome) fields.push([t('historyFieldOutcome'), d.outcome])
    if (d.notes) fields.push([t('historyFieldVetNotes'), d.notes])
  } else if (row.kind === 'vaccine') {
    if (d.shedName) fields.push([t('historyFieldShed'), d.shedName])
    if (d.givenOn) fields.push([t('historyFieldGivenOn'), fmtDay(d.givenOn)])
  } else if (row.kind === 'voucher' && d.voucherCode) {
    fields.push([t('historyFieldVoucher'), d.voucherCode])
  } else if (row.kind === 'prescription') {
    if (d.rxCode) fields.push([t('rxVerificationIdLabel'), d.rxCode])
    if (d.preparedByName) fields.push([t('rxPreparedByLabel'), d.preparedByName])
    if (d.bookingId) fields.push([t('mfsBookingRefLabel'), d.bookingId])
    ;(d.medications || []).forEach((m, i) => fields.push([
      `${num(i + 1)}. ${m.name}`,
      [m.dosage, m.route, m.frequency, [m.duration, m.durationType].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || t('rxNotStated'),
    ]))
  } else if (row.kind === 'bookFix' && d.feedback) {
    fields.push([t('historyFieldFeedback'), d.feedback])
  }
  fields.push([t('historyFieldSource'), t(`historySource_${row.source || 'device'}`)])

  return createPortal(
    <div className="history-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="pm-history-sheet" role="dialog" aria-modal="true" aria-labelledby="pm-history-sheet-title">
        <header>
          <div>
            <span className="veterinary-kicker">{t(`historyKind_${row.kind}`)}</span>
            <h2 id="pm-history-sheet-title">{title}</h2>
            <small>{when}</small>
          </div>
          <button type="button" className="history-modal-close-btn" aria-label={t('close')} onClick={onClose}><X size={19} /></button>
        </header>
        <span className={`pm-history-pill is-${tone}`}>{status}</span>
        {detail && row.kind !== 'flockLog' && row.kind !== 'withdrawalBatch' && <p>{detail}</p>}
        <dl>
          {fields.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      </section>
    </div>,
    document.body
  )
}

function FlockLogForm({ t, language, onCancel, onSave }) {
  const sheds = useMemo(() => getSheds(), [])
  const [form, setForm] = useState(() => ({
    ...EMPTY_FLOCK_FORM,
    observedOn: todayKey(),
    flockLabel: sheds[0]?.name || '',
    species: sheds[0]?.species || 'Broiler',
    birds: sheds[0]?.birdCount ? String(sheds[0].birdCount) : '',
  }))
  const [saving, setSaving] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }))

  async function submit(event) {
    event.preventDefault()
    if (!isFlockLogValid(form)) {
      setShowErrors(true)
      return
    }
    setSaving(true)
    try {
      await onSave(form)
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div className="history-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
      <form className="pm-history-sheet pm-history-form" role="dialog" aria-modal="true" aria-labelledby="pm-flock-form-title" onSubmit={submit}>
        <header>
          <div>
            <span className="veterinary-kicker">{t('historyChipFlock')}</span>
            <h2 id="pm-flock-form-title">{t('historyAddFlockLog')}</h2>
          </div>
          <button type="button" className="history-modal-close-btn" aria-label={t('close')} onClick={onCancel}><X size={19} /></button>
        </header>
        <label>
          {t('historyFieldFlock')}
          <input value={form.flockLabel} onChange={update('flockLabel')} list="pm-flock-sheds" maxLength={120} required aria-invalid={showErrors && !form.flockLabel.trim()} />
          <datalist id="pm-flock-sheds">{sheds.map((shed) => <option key={shed.id} value={shed.name} />)}</datalist>
        </label>
        <div className="pm-history-form__row">
          <label>
            {t('historyFieldSpecies')}
            <select value={form.species} onChange={update('species')}>
              {SHED_SPECIES.map((item) => <option key={item.id} value={item.id}>{language === 'bn' ? item.labelBn : item.labelEn}</option>)}
            </select>
          </label>
          <label>
            {t('historyFieldBirds')}
            <input type="number" inputMode="numeric" min="1" max="1000000" value={form.birds} onChange={update('birds')} />
          </label>
        </div>
        <label>
          {t('historyFieldObservedOn')}
          <input type="date" value={form.observedOn} max={todayKey()} onChange={update('observedOn')} />
        </label>
        <label>
          {t('historyFieldSigns')}
          <textarea rows={3} value={form.signs} onChange={update('signs')} maxLength={5000} required aria-invalid={showErrors && !form.signs.trim()} placeholder={t('historyFlockSignsPlaceholder')} />
        </label>
        <label>
          {t('historyFieldOutcome')} <small>({t('historyOptional')})</small>
          <textarea rows={2} value={form.outcome} onChange={update('outcome')} maxLength={5000} />
        </label>
        {showErrors && !isFlockLogValid(form) && <p className="pm-history-note is-alert" role="alert">{t('historyFlockRequired')}</p>}
        <div className="pm-history-form__actions">
          <button type="button" className="pm-history-btn-secondary" onClick={onCancel}>{t('cancel')}</button>
          <button type="submit" className="pm-history-add" disabled={saving}>{saving ? t('pleaseWait') : t('historySaveFlockLog')}</button>
        </div>
      </form>
    </div>,
    document.body
  )
}
