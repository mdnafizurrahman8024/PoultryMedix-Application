/**
 * App wiring for the MFS payment client (src/lib/mfsPayments.js): the Supabase access token for
 * signed-in users, `x-pm-dev-guest: 1` for a local Dev Guest, and the payment API base URL used by
 * the other /api/payments calls. Also keeps stored "Payment pending" records in step with the server.
 */
import { useEffect, useState } from 'react'
import { configureMfsPayments, fetchPaymentMethods, getMfsPayment, PAYMENT_STATUS_FAILED, PAYMENT_STATUS_VERIFIED } from './mfsPayments.js'
import { getAiAccessToken } from './aiServiceAdapter.js'
import { isLocalDevGuestAllowed, isLocalTestBypassActive } from './devAccess.js'
import { getPendingMfsPaymentRecords, updatePaymentRecordsByPaymentId } from './clinicalLogsStore.js'
import { DEFAULT_CONSULT_FEES } from './consultFees.js'
import { PAYMENT_API_BASE_URL } from './paymentAdapter.js'
import { supabase } from './supabase.js'

configureMfsPayments({
  getAccessToken: getAiAccessToken,
  isDevGuestAllowed: () => isLocalDevGuestAllowed(),
  // import.meta.env.DEV is the literal false in production builds, so the simulator is stripped there.
  canSimulateSms: () => Boolean(import.meta.env.DEV) && isLocalTestBypassActive(),
  rpc: (name, args) => supabase.rpc(name, args),
  baseUrl: PAYMENT_API_BASE_URL,
})

export * from './mfsPayments.js'

let knownFees = DEFAULT_CONSULT_FEES

/** The fees set in the admin panel; the starting ones until they are known. */
export function useConsultFees() {
  const [fees, setFees] = useState(knownFees)
  useEffect(() => {
    let live = true
    fetchPaymentMethods().then((res) => {
      if (!res.ok || !res.consultationFees) return
      knownFees = res.consultationFees
      if (live) setFees(knownFees)
    })
    return () => { live = false }
  }, [])
  return fees
}

/** Patch for stored booking / receipt records once the server says the payment is verified. */
export function verifiedRecordPatch(payment) {
  return {
    paymentStatus: PAYMENT_STATUS_VERIFIED,
    verifiedAt: payment?.verifiedAt || new Date().toISOString(),
    paymentStatusKey: 'mfsStatusVerified',
  }
}

let syncInFlight = null

/**
 * Looks up every stored pending MFS payment once and updates the records the server now reports as
 * verified (or failed). Returns the payment ids that became verified. Never throws.
 */
export function syncPendingMfsPayments() {
  if (syncInFlight) return syncInFlight
  syncInFlight = (async () => {
    const verified = []
    try {
      const ids = [...new Set(getPendingMfsPaymentRecords().map((item) => String(item.paymentId)))]
      for (const id of ids.slice(0, 10)) {
        const outcome = await getMfsPayment(id)
        if (outcome.state === 'verified') {
          updatePaymentRecordsByPaymentId(id, verifiedRecordPatch(outcome.payment))
          verified.push(id)
        } else if (outcome.state === 'failed') {
          updatePaymentRecordsByPaymentId(id, { paymentStatus: PAYMENT_STATUS_FAILED, paymentStatusKey: 'mfsStatusFailed' })
        }
      }
    } catch {
      // Offline or signed out: try again later.
    } finally {
      syncInFlight = null
    }
    return verified
  })()
  return syncInFlight
}
