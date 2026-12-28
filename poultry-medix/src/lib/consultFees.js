/**
 * Consultation fee by flock size. The amounts are set in the admin panel (payment_settings, migration
 * 202701060001); the ones here are the starting values, used until the database has answered and by the
 * local Dev Guest. Android twin: lib/features/care/consult_fees.dart.
 */
export const DEFAULT_CONSULT_FEES = Object.freeze([
  Object.freeze({ upTo: 500, fee: 500 }),
  Object.freeze({ upTo: 1000, fee: 750 }),
  Object.freeze({ upTo: 2000, fee: 1000 }),
  Object.freeze({ upTo: null, fee: 1500 }),
])

/** The database's list, or null when it is not a complete list of tiers. */
export function readConsultFees(raw) {
  if (!Array.isArray(raw) || !raw.length) return null
  const tiers = raw.map((x) => ({ upTo: x?.upTo === null ? null : Number(x?.upTo), fee: Number(x?.fee) }))
  const ok = tiers.every((x, i) => Number.isInteger(x.fee) && x.fee > 0
    && (i === tiers.length - 1 ? x.upTo === null : Number.isInteger(x.upTo) && x.upTo > (tiers[i - 1]?.upTo ?? 0)))
  return ok ? tiers : null
}

/** "১,২০০" → 1200; 0 when it is not a number of birds. */
export function birdCount(value) {
  const n = Number(String(value ?? '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/[,\s]/g, ''))
  return Number.isInteger(n) && n > 0 ? n : 0
}

/** Position of the tier a flock falls in; the first one while the number of birds is unknown. */
export function consultFeeTier(birds, tiers = DEFAULT_CONSULT_FEES) {
  const n = birdCount(birds)
  if (!n) return 0
  return tiers.findIndex((x) => x.upTo === null || n <= x.upTo)
}

export const consultFee = (birds, tiers = DEFAULT_CONSULT_FEES) => tiers[consultFeeTier(birds, tiers)].fee

/** [from, to] of a tier, to null for "and more". */
export const consultFeeRange = (index, tiers = DEFAULT_CONSULT_FEES) => [index ? tiers[index - 1].upTo + 1 : 1, tiers[index].upTo]
