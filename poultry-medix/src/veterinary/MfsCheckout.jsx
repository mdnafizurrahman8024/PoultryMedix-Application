import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  FlaskConical,
  Landmark,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react'
import DocWatermark from '../components/DocWatermark.jsx'
import { useLanguage } from '../context/useLanguage.js'
import { toLocaleDigits } from '../lib/doctorsStore.js'
import {
  MFS_POLL_INTERVAL_MS,
  buildSimulatedSms,
  canShowMfsSimulator,
  fetchPaymentMethods,
  initialMfsCheckoutState,
  maskSenderNumber,
  mfsCheckoutReducer,
  mfsErrorKey,
  normalizeTransactionId,
  recheckMfsPayment,
  shouldAutoRecheck,
  simulateMfsSms,
  submitMfsPayment,
} from '../lib/mfsPaymentsApp.js'
import './Telemedicine.css'
import './MfsCheckout.css'

const FIELD_ERROR_KEYS = {
  sender_invalid: 'mfsFieldSenderInvalid',
  trx_invalid: 'mfsFieldTrxInvalid',
  method_required: 'mfsFieldMethodRequired',
}

/**
 * Personal MFS / bank checkout panel (docs/MFS_PAYMENTS.md). The payer picks a method the server
 * lists, sends the money from their own app, then enters their sender number and TrxID; the owner
 * approves it in the admin panel. Calls onPending(payment) once when the payment waits for that, and
 * onVerified(payment, { wasPending }) once when it is verified.
 */
export default function MfsCheckout({
  purpose = 'telemedicine',
  bookingId,
  doctorId = '',
  amountBdt,
  birds = 0,
  preferredMethod = '',
  onPending,
  onVerified,
  onBusyChange,
  onClose,
}) {
  const { t, language } = useLanguage()
  const isBn = language === 'bn'
  const [state, dispatch] = useReducer(
    mfsCheckoutReducer,
    { amountBdt, preferredMethod },
    initialMfsCheckoutState
  )
  const [copied, setCopied] = useState(false)
  const [simulatorAllowed, setSimulatorAllowed] = useState(false)
  const [simulateNote, setSimulateNote] = useState('')
  const [loadNonce, setLoadNonce] = useState(0)
  const notifiedRef = useRef({ pending: '', verified: '' })
  const wasPendingRef = useRef(false)

  const digits = useCallback((value) => toLocaleDigits(value, language), [language])
  const method = state.methods.find((m) => m.id === state.methodId) || null
  const isBank = method?.kind === 'bank'
  const methodLabel = method ? t(`mfsMethod_${method.id}`, method.label) : ''
  const busy = state.phase === 'submitting' || state.rechecking

  useEffect(() => {
    onBusyChange?.(state.phase === 'submitting')
  }, [state.phase, onBusyChange])

  // Load the configured methods (the server lists only those with an account).
  useEffect(() => {
    let cancelled = false
    fetchPaymentMethods(purpose === 'telemedicine' ? { bookingId } : {}).then((res) => {
      if (cancelled) return
      if (!res.ok) dispatch({ type: 'methods_failed', code: res.code })
      else dispatch({ type: 'methods_loaded', methods: res.methods, accountName: res.accountName, autoVerify: res.autoVerify, amountBdt: purpose === 'telemedicine' ? res.amountBdt : 0 })
    })
    canShowMfsSimulator().then((allowed) => {
      if (!cancelled) setSimulatorAllowed(Boolean(allowed))
    })
    return () => {
      cancelled = true
    }
  }, [loadNonce, purpose, bookingId])

  // Tell the parent once per payment: held as pending, then verified.
  useEffect(() => {
    const id = state.payment?.id || ''
    if (state.phase === 'pending' && id && notifiedRef.current.pending !== id) {
      notifiedRef.current.pending = id
      wasPendingRef.current = true
      onPending?.(state.payment)
    }
    if (state.phase === 'verified' && state.payment && notifiedRef.current.verified !== (id || 'verified')) {
      notifiedRef.current.verified = id || 'verified'
      onVerified?.(state.payment, { wasPending: wasPendingRef.current })
    }
  }, [state.phase, state.payment, onPending, onVerified])

  const pendingPaymentId = state.payment?.id || ''
  const runRecheck = useCallback(async () => {
    if (!pendingPaymentId) return
    dispatch({ type: 'recheck' })
    const outcome = await recheckMfsPayment(pendingPaymentId)
    dispatch({ type: 'result', outcome })
  }, [pendingPaymentId])

  // Automatic re-check every 10 s for 2 minutes while waiting for the SMS.
  useEffect(() => {
    if (state.phase !== 'pending' || state.pollExpired || !state.payment?.id) return undefined
    const timer = window.setTimeout(() => {
      if (!shouldAutoRecheck(state)) {
        dispatch({ type: 'poll_expired' })
        return
      }
      runRecheck()
    }, MFS_POLL_INTERVAL_MS)
    return () => window.clearTimeout(timer)
  }, [state, runRecheck])

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy || !method) return
    dispatch({ type: 'submit' })
    const outcome = await submitMfsPayment({
      purpose,
      bookingId,
      doctorId,
      amountBdt: state.amountBdt,
      birds,
      method: method.id,
      senderNumber: state.senderNumber,
      transactionId: state.transactionId,
    })
    dispatch({ type: 'result', outcome })
  }

  async function handleCopy() {
    if (!method?.account) return
    try {
      await navigator.clipboard.writeText(method.account)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  async function handleSimulate() {
    if (!method) return
    setSimulateNote('')
    const sms = buildSimulatedSms({
      method: method.id,
      amountBdt: state.payment?.amountBdt || state.amountBdt,
      senderNumber: state.payment?.senderNumber || state.senderNumber,
      transactionId: state.payment?.transactionId || state.transactionId,
    })
    const res = await simulateMfsSms(sms.text, sms.from)
    setSimulateNote(res.ok ? t('mfsDevSimulateSent') : t('mfsDevSimulateFailed', { code: res.code || 'error' }))
    if (res.ok && state.phase === 'pending') runRecheck()
  }

  const errorText = state.code && ['error', 'failed', 'load_error'].includes(state.phase)
    ? t(mfsErrorKey(state.code), { amount: digits(state.amountBdt), note: state.payment?.note || '' })
    : ''
  const trxPreview = normalizeTransactionId(state.transactionId)
  const canSimulateFromForm = simulatorAllowed && trxPreview.length >= 6 && ['form', 'error', 'failed'].includes(state.phase)

  return (
    <div className="pmx-mfs-checkout pmx-receipt-sheet--watermarked" data-phase={state.phase}>
      <DocWatermark caption={isBn ? 'পোল্ট্রিমেডিক্স • নিরাপদ পেমেন্ট' : 'PoultryMedix • Secure Payment'} />

      <div className="pmx-mfs-amount">
        <span>{t('mfsAmountToPay')}</span>
        <strong>৳ {digits(state.amountBdt)}</strong>
      </div>

      {state.phase === 'loading' && (
        <p className="pmx-mfs-muted" role="status">
          <RefreshCw size={14} className="pmx-spin-icon" aria-hidden="true" /> {t('mfsLoadingMethods')}
        </p>
      )}

      {state.phase === 'unavailable' && (
        <div className="pmx-mfs-state is-neutral" role="status">
          <Clock size={18} aria-hidden="true" />
          <div>
            <strong>{t('mfsNotSetUpTitle')}</strong>
            <p>{t('mfsNotSetUpDesc')}</p>
            {onClose && (
              <div>
                <button type="button" className="pmx-secondary-btn" onClick={onClose}>{t('close')}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {state.phase === 'load_error' && (
        <div className="pmx-mfs-state is-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <div>
            <strong>{t('mfsLoadErrorTitle')}</strong>
            <p>{errorText}</p>
            <button
              type="button"
              className="pmx-secondary-btn"
              onClick={() => {
                dispatch({ type: 'reload' })
                setLoadNonce((n) => n + 1)
              }}
            >
              <RefreshCw size={14} aria-hidden="true" /> {t('mfsTryAgain')}
            </button>
          </div>
        </div>
      )}

      {['form', 'submitting', 'error', 'failed'].includes(state.phase) && (
        <form className="pmx-mfs-form" onSubmit={handleSubmit} noValidate>
          <fieldset className="pmx-mfs-step" disabled={state.phase === 'submitting'}>
            <legend>{t('mfsStepChoose')}</legend>
            <div className="pmx-mfs-methods" role="radiogroup" aria-label={t('mfsStepChoose')}>
              {state.methods.map((m) => (
                <label key={m.id} className={`pmx-mfs-method is-${m.id}${m.id === state.methodId ? ' is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="pmx-mfs-method"
                    value={m.id}
                    checked={m.id === state.methodId}
                    onChange={() => dispatch({ type: 'select_method', methodId: m.id })}
                  />
                  <span className="pmx-mfs-method-mark" aria-hidden="true">
                    {m.kind === 'bank' ? <Landmark size={15} /> : <Smartphone size={15} />}
                  </span>
                  <span className="pmx-mfs-method-text">
                    <strong>{t(`mfsMethod_${m.id}`, m.label)}</strong>
                    <small>{m.kind === 'bank' ? t('mfsBankSubtitle') : t('mfsActionSendMoney')}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {method && (
            <div className={`pmx-mfs-step pmx-mfs-recipient is-${method.id}`}>
              <p className="pmx-mfs-step-title">{t('mfsStepSend', { amount: digits(state.amountBdt) })}</p>
              <p className="pmx-mfs-instruction">
                {isBank
                  ? t('mfsBankInstruction', { amount: digits(state.amountBdt) })
                  : t('mfsSendMoneyInstruction', { method: methodLabel, amount: digits(state.amountBdt) })}
              </p>
              <div className="pmx-mfs-account-row">
                <code className={isBank ? 'is-bank' : ''}>{method.account}</code>
                <button type="button" className="pmx-secondary-btn pmx-mfs-copy" onClick={handleCopy}>
                  <Copy size={13} aria-hidden="true" />
                  {copied ? t('mfsCopied') : (isBank ? t('mfsCopyDetails') : t('mfsCopyNumber'))}
                </button>
              </div>
              {state.accountName && (
                <p className="pmx-mfs-muted">{t('mfsAccountName')}: <strong>{state.accountName}</strong></p>
              )}
              <p className="pmx-mfs-safety">
                <Lock size={12} aria-hidden="true" /> {t('mfsNeverSharePin')}
              </p>
            </div>
          )}

          {method && (
            <div className="pmx-mfs-step">
              <p className="pmx-mfs-step-title">{t('mfsStepConfirm')}</p>
              <label className="telemedicine-field">
                <span>{isBank ? t('mfsBankSenderLabel') : t('mfsSenderLabel', { method: methodLabel })}</span>
                <input
                  type={isBank ? 'text' : 'tel'}
                  inputMode={isBank ? 'text' : 'numeric'}
                  autoComplete="off"
                  maxLength={isBank ? 40 : 17}
                  placeholder={isBank ? t('mfsBankSenderPlaceholder') : '01XXXXXXXXX'}
                  value={state.senderNumber}
                  aria-invalid={Boolean(state.fieldErrors.senderNumber)}
                  onChange={(event) => dispatch({ type: 'edit_field', field: 'senderNumber', value: event.target.value })}
                />
                {state.fieldErrors.senderNumber && (
                  <small className="pmx-mfs-field-error">
                    {t(isBank ? 'mfsFieldBankSenderInvalid' : FIELD_ERROR_KEYS[state.fieldErrors.senderNumber])}
                  </small>
                )}
              </label>
              <label className="telemedicine-field">
                <span>{t('mfsTrxLabel')}</span>
                <input
                  type="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={40}
                  placeholder={t('mfsTrxPlaceholder')}
                  value={state.transactionId}
                  aria-invalid={Boolean(state.fieldErrors.transactionId)}
                  onChange={(event) => dispatch({ type: 'edit_field', field: 'transactionId', value: event.target.value.toUpperCase() })}
                />
                {state.fieldErrors.transactionId ? (
                  <small className="pmx-mfs-field-error">{t(FIELD_ERROR_KEYS[state.fieldErrors.transactionId])}</small>
                ) : (
                  <small className="pmx-field-hint">{t('mfsTrxHint')}</small>
                )}
              </label>
            </div>
          )}

          {errorText && (
            <div className={`pmx-checkout-error${state.phase === 'failed' ? ' pmx-mfs-failed' : ''}`} role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <span>
                {state.phase === 'failed' && <strong>{t('mfsFailedTitle')} </strong>}
                {errorText}
              </span>
            </div>
          )}

          {canSimulateFromForm && (
            <DevSimulateButton label={t('mfsDevSimulateBtn')} onClick={handleSimulate} note={simulateNote} />
          )}

          <div className="pmx-checkout-actions">
            {onClose && (
              <button type="button" className="pmx-secondary-btn" onClick={onClose} disabled={state.phase === 'submitting'}>
                {t('cancel')}
              </button>
            )}
            <button type="submit" className="pmx-primary-submit-btn" disabled={!method || state.phase === 'submitting'}>
              {state.phase === 'submitting'
                ? <><RefreshCw size={15} className="pmx-spin-icon" aria-hidden="true" /> {t('mfsVerifying')}</>
                : <><ShieldCheck size={15} aria-hidden="true" /> {t('mfsSubmitBtn')}</>}
            </button>
          </div>
        </form>
      )}

      {state.phase === 'pending' && (
        <div className="pmx-mfs-state is-pending" role="status" aria-live="polite">
          <Clock size={18} aria-hidden="true" />
          <div>
            <strong>{t('mfsPendingTitle')}</strong>
            <p>
              {t('mfsPendingDesc', {
                trx: state.payment?.transactionId || trxPreview,
                amount: digits(state.payment?.amountBdt || state.amountBdt),
                sender: maskSenderNumber(state.payment?.senderNumber || state.senderNumber, state.payment?.method || state.methodId),
              })}
            </p>
            <p className="pmx-mfs-muted">
              {state.pollExpired
                ? t({ course: 'mfsPendingStoppedCourse', workshop: 'mfsPendingStoppedSeat' }[purpose] || 'mfsPendingStopped')
                : (
                  <>
                    <RefreshCw size={12} className="pmx-spin-icon" aria-hidden="true" /> {t('mfsPendingAuto')}
                  </>
                )}
            </p>
            {state.note && <p className="pmx-mfs-field-error">{t(mfsErrorKey(state.note))}</p>}
            <div className="pmx-checkout-actions" style={{ justifyContent: 'flex-start' }}>
              <button type="button" className="pmx-primary-submit-btn" onClick={runRecheck} disabled={state.rechecking}>
                <RefreshCw size={14} className={state.rechecking ? 'pmx-spin-icon' : ''} aria-hidden="true" />
                {state.rechecking ? t('mfsVerifying') : t('mfsRecheckBtn')}
              </button>
              {onClose && (
                <button type="button" className="pmx-secondary-btn" onClick={onClose}>
                  {t('mfsCloseCheckLater')}
                </button>
              )}
            </div>
            {simulatorAllowed && (
              <DevSimulateButton label={t('mfsDevSimulateBtn')} onClick={handleSimulate} note={simulateNote} />
            )}
          </div>
        </div>
      )}

      {state.phase === 'verified' && (
        <div className="pmx-mfs-state is-verified" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <div>
            <strong>{t('mfsVerifiedTitle')}</strong>
            <p>
              {t({ course: 'mfsVerifiedCourseDesc', workshop: 'mfsVerifiedSeatDesc' }[purpose] || 'mfsVerifiedDesc', {
                trx: state.payment?.transactionId || trxPreview,
                amount: digits(state.payment?.amountBdt || state.amountBdt),
              })}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

function DevSimulateButton({ label, onClick, note }) {
  return (
    <div className="pmx-mfs-dev">
      <button type="button" className="pmx-mfs-dev-btn" onClick={onClick}>
        <FlaskConical size={13} aria-hidden="true" /> {label}
      </button>
      {note && <small>{note}</small>}
    </div>
  )
}
