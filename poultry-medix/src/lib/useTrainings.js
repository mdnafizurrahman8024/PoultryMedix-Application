import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { supabase } from './supabase.js'
import { useUser } from '../context/user-context.js'
import { toDbUserRole } from './roleAccessControl.js'
import { devTrainings, getTrainingState, refreshTrainings, serverTrainings, subscribeTrainings } from './trainingStore.js'

/** The trainings of the current person: { rows, status, code, canPost, api, role, refresh }. */
export function useTrainings() {
  const { role, profile, isDevGuest, isGuestPreview } = useUser()
  const dbRole = toDbUserRole(role)
  const signedIn = isDevGuest || Boolean(profile?.id && !isGuestPreview)
  const scope = `${isDevGuest ? 'dev' : signedIn ? profile.id : 'guest'}|${dbRole}`
  const api = useMemo(() => (isDevGuest ? devTrainings(dbRole, serverTrainings(supabase, { signedIn: false })) : serverTrainings(supabase, { signedIn })), [isDevGuest, dbRole, signedIn])
  const state = useSyncExternalStore(subscribeTrainings, getTrainingState, getTrainingState)
  const mine = state.scope === scope ? state : { rows: [], status: 'loading', code: '', canPost: false }
  const refresh = useMemo(() => () => refreshTrainings(api, scope), [api, scope])

  useEffect(() => {
    refresh()
  }, [refresh])

  return { ...mine, api, role: dbRole, signedIn, refresh }
}
