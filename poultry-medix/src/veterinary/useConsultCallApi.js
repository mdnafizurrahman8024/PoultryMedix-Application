import { useMemo } from 'react'
import { supabase } from '../lib/supabase.js'
import { createConsultCallApi } from '../lib/consultCallApi.js'
import { createConsultSlotsApi } from '../lib/consultSlotsApi.js'
import { createLocalVetSlotsStore } from '../lib/localVetSlots.js'
import { isUuid } from '../lib/vetDirectory.js'

/**
 * The call API (202612260001) and the slot API for the signed-in user, or the Dev Guest's local
 * simulation (no Supabase call). `enabled` is false for a signed-out visitor / Guest Preview.
 */
export function useConsultCallApi({ role = '', profileId = '', isDevGuest = false, isGuestPreview = false } = {}) {
  const userId = isUuid(profileId) ? profileId : ''
  const isVetRole = role === 'REGISTERED_VET'
  const isInternRole = role === 'INTERN_VET'
  const enabled = Boolean(isDevGuest || (userId && !isGuestPreview))
  const local = useMemo(() => (isDevGuest ? createLocalVetSlotsStore({ seedVetIds: [] }) : null), [isDevGuest])
  const callApi = useMemo(
    () => (enabled
      ? createConsultCallApi({
          client: supabase,
          isDevGuest,
          local,
          isVetRole: () => isVetRole,
          isInternRole: () => isInternRole,
          userId,
        })
      : null),
    [enabled, isDevGuest, local, userId, isVetRole, isInternRole]
  )
  const slotsApi = useMemo(
    () => (enabled ? createConsultSlotsApi({ client: supabase, isDevGuest, local }) : null),
    [enabled, isDevGuest, local]
  )
  return { callApi, slotsApi, enabled, userId }
}
