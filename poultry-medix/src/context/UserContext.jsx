import { useCallback, useMemo, useState } from 'react'
import { USER_ROLES, UserContext } from './user-context.js'
import { toAppUserRole, toDbUserRole } from '../lib/roleAccessControl.js'

const roleStorageKey = 'poultry-medix-user-role'
const isDevEnvironment = import.meta.env.DEV === true

function getStoredDevRole() {
  if (!isDevEnvironment) return null
  try {
    const storedRole = localStorage.getItem(roleStorageKey)
    return USER_ROLES.includes(storedRole) ? storedRole : null
  } catch (error) {
    console.error('Unable to restore the saved user role.', error)
    return null
  }
}

export function UserProvider({ children }) {
  const [userContext, setUserContext] = useState({
    isLoggedIn: false,
    role: getStoredDevRole(),
    profile: null,
  })

  const setRole = useCallback((nextRole) => {
    if (!isDevEnvironment) return
    const normalized = toAppUserRole(nextRole)
    if (!USER_ROLES.includes(normalized)) return
    setUserContext((current) => ({ ...current, role: normalized }))
    try {
      localStorage.setItem(roleStorageKey, normalized)
    } catch (error) {
      console.error('Unable to save the selected development role.', error)
    }
  }, [])

  const applyAuthenticatedProfile = useCallback((profileRow, fallbackDbRole = 'farmer') => {
    const resolvedDbRole = toDbUserRole(profileRow?.role || fallbackDbRole)
    const resolvedAppRole = toAppUserRole(resolvedDbRole)
    setUserContext((current) => ({
      ...current,
      isLoggedIn: true,
      role: resolvedAppRole,
      profile: profileRow ? { ...profileRow, role: resolvedDbRole, appRole: resolvedAppRole } : current.profile,
    }))
  }, [])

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
    setUserContext((current) => ({
      isLoggedIn: false,
      role: isDevEnvironment ? current.role : null,
      profile: null,
    }))
  }, [])

  const value = useMemo(() => ({
    ...userContext,
    dbRole: userContext.role ? toDbUserRole(userContext.role) : null,
    isDevMode: isDevEnvironment,
    setRole,
    setLoggedIn,
    applyAuthenticatedProfile,
    updateAuthenticatedProfile,
    clearAuthSession,
  }), [applyAuthenticatedProfile, clearAuthSession, setLoggedIn, setRole, updateAuthenticatedProfile, userContext])

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>
}
