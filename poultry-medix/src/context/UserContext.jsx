import { useCallback, useEffect, useMemo, useState } from 'react'
import { USER_ROLES, UserContext } from './user-context.js'
import { toAppUserRole, toDbUserRole } from '../lib/roleAccessControl.js'
import { isDevRoleSwitcherAllowed, isLocalDevGuestAllowed } from '../lib/devAccess.js'
import { supabase } from '../lib/supabase.js'
import { setPointsSession } from '../lib/pointsStore.js'

const roleStorageKey = 'poultry-medix-user-role'
const devGuestKey = 'poultry-medix-dev-guest'

/** Dev Guest stays in the app after a page refresh (dev server only), like the phone test build. */
function rememberDevGuest(on) {
  if (!isLocalDevGuestAllowed()) return
  try {
    if (on) localStorage.setItem(devGuestKey, '1')
    else localStorage.removeItem(devGuestKey)
  } catch { /* private window: it is just not remembered */ }
}

function readStoredDevRole() {
  try {
    const storedRole = localStorage.getItem(roleStorageKey)
    return USER_ROLES.includes(storedRole) ? storedRole : null
  } catch {
    return null
  }
}

/**
 * guestMode:
 *   null      – signed in, or not in the app yet
 *   'dev'     – "Continue as Guest (Dev Mode)": Vite dev server on this PC / LAN only. Every role and
 *               AI feature works without signing in (see lib/devAccess.js and the gateway's dev-guest rule).
 *   'preview' – production Guest Preview: browse screens and public information; clinical, AI and
 *               prescription actions ask the visitor to sign in or create an account.
 */
export function UserProvider({ children }) {
  const [userContext, setUserContext] = useState({
    isLoggedIn: false,
    role: null,
    profile: null,
    guestMode: null,
  })
  const [authEmail, setAuthEmail] = useState('')
  const canSwitchDevRole = isDevRoleSwitcherAllowed(authEmail) || (userContext.guestMode === 'dev' && isLocalDevGuestAllowed())

  // Track the signed-in Supabase email so the development role switcher can be locked to the admin account.
  useEffect(() => {
    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) setAuthEmail(data.session?.user?.email || '')
    }).catch(() => null)
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthEmail(session?.user?.email || '')
    })
    return () => {
      mounted = false
      data?.subscription?.unsubscribe()
    }
  }, [])

  // The chosen development role (persisted across reloads). It is applied only while
  // canSwitchDevRole is true, so it has no effect for any other account or in production.
  const [devRoleOverride, setDevRoleOverride] = useState(readStoredDevRole)

  const setRole = useCallback((nextRole) => {
    if (!canSwitchDevRole) return
    const normalized = toAppUserRole(nextRole)
    if (!USER_ROLES.includes(normalized)) return
    setDevRoleOverride(normalized)
    try {
      localStorage.setItem(roleStorageKey, normalized)
    } catch (error) {
      console.error('Unable to save the selected development role.', error)
    }
  }, [canSwitchDevRole])

  const applyAuthenticatedProfile = useCallback((profileRow, fallbackDbRole = 'farmer') => {
    const resolvedDbRole = toDbUserRole(profileRow?.role || fallbackDbRole)
    const resolvedAppRole = toAppUserRole(resolvedDbRole)
    rememberDevGuest(false)
    setUserContext((current) => ({
      ...current,
      isLoggedIn: true,
      guestMode: null,
      role: resolvedAppRole,
      profile: profileRow ? { ...profileRow, role: resolvedDbRole, appRole: resolvedAppRole } : current.profile,
    }))
  }, [])

  /** Enters Dev Guest on a local dev server, otherwise the read-only Guest Preview. */
  const enterGuest = useCallback(() => {
    rememberDevGuest(true)
    setUserContext({
      isLoggedIn: true,
      guestMode: isLocalDevGuestAllowed() ? 'dev' : 'preview',
      role: 'FARMER',
      profile: null,
    })
  }, [])

  /** Back into Dev Guest after a refresh. False when there is nothing to resume. */
  const resumeDevGuest = useCallback(() => {
    if (!isLocalDevGuestAllowed()) return false
    try {
      if (localStorage.getItem(devGuestKey) !== '1') return false
    } catch {
      return false
    }
    enterGuest()
    return true
  }, [enterGuest])

  const setLoggedIn = useCallback((isLoggedIn) => {
    setUserContext((current) => ({ ...current, isLoggedIn }))
  }, [])

  const updateAuthenticatedProfile = useCallback((nextProfileFields) => {
    if (!nextProfileFields || typeof nextProfileFields !== 'object') return
    setUserContext((current) => ({
      ...current,
      profile: {
        ...(current.profile || {}),
        ...nextProfileFields,
        role: current.profile?.role || toDbUserRole(current.role),
        appRole: current.role || toAppUserRole(current.profile?.role || 'farmer'),
      },
    }))
  }, [])

  const clearAuthSession = useCallback(() => {
    rememberDevGuest(false)
    setDevRoleOverride(null) // the next account opens in its own role
    try {
      localStorage.removeItem(roleStorageKey)
      localStorage.removeItem('poultry-profile-avatar') // the next person must not see this photo
    } catch { /* nothing was kept */ }
    setUserContext({
      isLoggedIn: false,
      role: null,
      profile: null,
      guestMode: null,
    })
  }, [])

  const effectiveRole = canSwitchDevRole && userContext.isLoggedIn && devRoleOverride ? devRoleOverride : userContext.role

  // Points have one source for every screen: tell the points store who is signed in (or that this is
  // the Dev Guest sandbox) before any screen reads a balance.
  const pointsUserId = userContext.profile?.id || ''
  const pointsInitialTotal = userContext.profile?.total_points ?? null
  const pointsDevGuest = userContext.guestMode === 'dev'
  useMemo(() => {
    setPointsSession({ userId: pointsUserId, isDevGuest: pointsDevGuest, initialTotal: pointsInitialTotal })
  }, [pointsUserId, pointsDevGuest, pointsInitialTotal])

  const value = useMemo(() => ({
    ...userContext,
    role: effectiveRole,
    dbRole: effectiveRole ? toDbUserRole(effectiveRole) : null,
    isGuest: Boolean(userContext.guestMode),
    isDevGuest: userContext.guestMode === 'dev',
    isGuestPreview: userContext.guestMode === 'preview',
    // True only on the Vite dev server for the admin account or a local Dev Guest (see lib/devAccess.js).
    isDevMode: canSwitchDevRole,
    canSwitchDevRole,
    authEmail,
    setRole,
    setLoggedIn,
    enterGuest,
    resumeDevGuest,
    applyAuthenticatedProfile,
    updateAuthenticatedProfile,
    clearAuthSession,
  }), [applyAuthenticatedProfile, authEmail, canSwitchDevRole, clearAuthSession, effectiveRole, enterGuest, resumeDevGuest, setLoggedIn, setRole, updateAuthenticatedProfile, userContext])

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>
}
