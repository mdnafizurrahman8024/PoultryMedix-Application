import { useCallback, useEffect, useState } from 'react'
import Dashboard from './Dashboard.jsx'
import OnboardingScreen from './OnboardingScreen.jsx'
import AuthScreen from './AuthScreen.jsx'
import { useLanguage } from './context/useLanguage.js'
import { supabase } from './lib/supabase.js'
import './App.css'
import { useUser } from './context/user-context.js'
import {
  clearPendingOAuthRole,
  fetchAuthenticatedProfile,
  fetchVerifiedSupervisors,
  readPendingOAuthRole,
  resolveAuthCredentialsFromIdentity,
  savePendingOAuthRole,
  savePostLoginOnboardingProfile,
  syncProfileAfterSignup,
  toAppUserRole,
  toDbUserRole,
  validateRoleSignupMetadata,
} from './lib/roleAccessControl.js'
import GatewaySandboxView from './veterinary/GatewaySandboxView.jsx'

const INITIAL_FORM_VALUES = {
  fullName: '',
  phone: '',
  preferredLanguage: 'en',
  district: '',
  upazila: '',
  farmType: '',
  farmName: '',
  approxFlockSize: '',
  shedType: '',
  universityName: '',
  studentId: '',
  academicYearSemester: '',
  clinicalInterestTags: [],
  internId: '',
  supervisorId: '',
  manualSupervisor: false,
  manualSupervisorName: '',
  manualSupervisorDesignationOrg: '',
  manualSupervisorBvcNo: '',
  manualSupervisorContact: '',
  internPlacementLocation: '',
  bvcRegNo: '',
  academicDegrees: '',
  designation: '',
  clinicDetails: '',
  consultationFeeBdt: 500,
  consultationScheduleNote: '',
  avatarFile: null,
  studentIdCardFile: null,
  bvcCertificateFile: null,
  digitalSignatureFile: null,
}

function AuthApp() {
  const { language, setLanguage, t } = useLanguage()
  const {
    isLoggedIn,
    role,
    profile,
    isDevMode,
    setRole,
    setLoggedIn,
    applyAuthenticatedProfile,
    clearAuthSession,
  } = useUser()

  const [selectedRole, setSelectedRole] = useState(() => readPendingOAuthRole() || role || 'FARMER')
  const [welcomeGateOpen, setWelcomeGateOpen] = useState(true)
  const [identity, setIdentity] = useState('')
  const [password, setPassword] = useState('')
  const [formValues, setFormValues] = useState(() => ({ ...INITIAL_FORM_VALUES, preferredLanguage: language || 'en' }))
  const [supervisorSearch, setSupervisorSearch] = useState('')
  const [supervisorsState, setSupervisorsState] = useState({ queryKey: '', supervisors: [] })
  const [remember, setRemember] = useState(true)
  const [shareData, setShareData] = useState(false)
  const [isSignUp, setIsSignUp] = useState(false)
  const [status, setStatus] = useState({ type: '', key: '' })
  const [loading, setLoading] = useState(false)
  const [authInitializing, setAuthInitializing] = useState(true)
  const [pendingOnboardingUser, setPendingOnboardingUser] = useState(null)
  const [userName, setUserName] = useState('')

  const handleFieldChange = useCallback((field, value) => {
    setFormValues((prev) => ({ ...prev, [field]: value }))
  }, [])

  const handleFileChange = useCallback((field, file) => {
    setFormValues((prev) => ({ ...prev, [field]: file }))
  }, [])

  const hydrateAuthenticatedSession = useCallback(async (session) => {
    if (!session?.user) {
      setPendingOnboardingUser(null)
      clearAuthSession()
      return
    }
    const profileRow = await fetchAuthenticatedProfile(supabase, session.user)
    const meta = session.user.user_metadata || {}
    const hasCompletedProfile = Boolean(
      profileRow?.onboarding_completed === true ||
      meta.onboarding_completed === true ||
      meta.bvc_reg_no ||
      meta.student_id ||
      meta.intern_id ||
      meta.farm_type
    )
    const needsPostLoginOnboarding = Boolean(
      (profileRow && profileRow.onboarding_completed === false) ||
      (!profileRow && !hasCompletedProfile)
    )

    if (needsPostLoginOnboarding) {
      const preferredRole = readPendingOAuthRole() || (profileRow?.role ? toAppUserRole(profileRow.role) : toAppUserRole(meta.role || 'farmer'))
      setSelectedRole(preferredRole)
      setPendingOnboardingUser(session.user)
      setWelcomeGateOpen(false)
      setFormValues((prev) => ({
        ...prev,
        fullName: prev.fullName || profileRow?.full_name || meta.full_name || '',
        phone: prev.phone || profileRow?.phone || session.user.phone || '',
        district: prev.district || profileRow?.district || '',
        upazila: prev.upazila || profileRow?.upazila || '',
      }))
      return
    }

    clearPendingOAuthRole()
    setPendingOnboardingUser(null)
    setWelcomeGateOpen(false)

    if (profileRow) {
      applyAuthenticatedProfile(profileRow)
      setUserName(profileRow.full_name || meta.full_name || '')
      return
    }

    const fallbackDbRole = meta.role ? toDbUserRole(meta.role) : 'farmer'
    applyAuthenticatedProfile(null, fallbackDbRole)
    setUserName(meta.full_name || '')
  }, [applyAuthenticatedProfile, clearAuthSession])

  useEffect(() => {
    let mounted = true

    supabase.auth.getSession().then(async ({ data, error }) => {
      if (error) {
        console.error('Unable to restore the Supabase session.', error)
        if (mounted) setAuthInitializing(false)
        return
      }
      if (mounted && data.session) {
        await hydrateAuthenticatedSession(data.session)
      } else if (mounted && !data.session) {
        setPendingOnboardingUser(null)
        clearAuthSession()
      }
      if (mounted) setAuthInitializing(false)
    }).catch((error) => {
      console.error('Unable to restore the Supabase session.', error)
      if (mounted) setAuthInitializing(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return
      setAuthInitializing(false)
      if (session) {
        hydrateAuthenticatedSession(session)
      } else {
        setPendingOnboardingUser(null)
        clearAuthSession()
      }
    })
    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [clearAuthSession, hydrateAuthenticatedSession])

  const shouldLoadSupervisors = Boolean((isSignUp || pendingOnboardingUser) && selectedRole === 'INTERN_VET')
  const supervisorQueryKey = `${shouldLoadSupervisors}:${selectedRole}:${supervisorSearch}`
  const supervisorsLoading = Boolean(shouldLoadSupervisors && supervisorsState.queryKey !== supervisorQueryKey)
  const supervisorsList = supervisorsState.queryKey === supervisorQueryKey ? supervisorsState.supervisors : []

  useEffect(() => {
    if (!shouldLoadSupervisors) return undefined
    let cancelled = false
    fetchVerifiedSupervisors(supabase, supervisorSearch).then((res) => {
      if (cancelled) return
      setSupervisorsState({
        queryKey: supervisorQueryKey,
        supervisors: res.ok ? res.supervisors : [],
      })
    })
    return () => {
      cancelled = true
    }
  }, [shouldLoadSupervisors, supervisorSearch, supervisorQueryKey])

  function mapAuthError(error) {
    const code = error?.code || ''
    const message = error?.message?.toLowerCase() || ''
    if (
      message.includes('failed to fetch') ||
      message.includes('network') ||
      message.includes('timeout') ||
      message.includes('502') ||
      message.includes('503') ||
      message.includes('econnrefused')
    ) {
      return 'authSupabaseWakingRetry'
    }
    if (code === 'invalid_credentials' || message.includes('invalid login credentials')) return 'authIncorrectPassword'
    if (code === 'user_already_exists' || message.includes('already registered') || message.includes('already been registered')) return 'authEmailExists'
    if (code === 'weak_password' || message.includes('password should be')) return 'authWeakPassword'
    if (message.includes('rate limit')) return 'authRateLimit'
    return 'authError'
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setStatus({ type: '', key: '' })

    const creds = resolveAuthCredentialsFromIdentity(identity)
    if (creds.mode === 'invalid') {
      setStatus({ type: 'error', key: creds.errorKey || 'authInvalidEmailOrPhone' })
      return
    }

    let validatedMeta = null
    if (isSignUp) {
      if (password.length < 8) {
        setStatus({ type: 'error', key: 'authWeakPassword' })
        return
      }
      const roleCheck = validateRoleSignupMetadata({
        ...formValues,
        preferredLanguage: formValues.preferredLanguage || language,
        role: selectedRole,
        identity,
        researchConsent: shareData,
        enforceExtendedRequired: true,
        requireIdentity: true,
      })
      if (!roleCheck.ok) {
        setStatus({ type: 'error', key: roleCheck.errorKey })
        return
      }
      validatedMeta = roleCheck
    }

    setLoading(true)

    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email: creds.authEmail,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: validatedMeta.metadata,
          },
        })
        if (error) throw error
        if (data.session?.user) {
          const hasMedia = Boolean(
            formValues.avatarFile ||
            formValues.studentIdCardFile ||
            formValues.bvcCertificateFile ||
            formValues.digitalSignatureFile
          )
          if (hasMedia) {
            const mediaSave = await savePostLoginOnboardingProfile(supabase, data.session.user, {
              ...formValues,
              preferredLanguage: formValues.preferredLanguage || language,
              role: selectedRole,
              researchConsent: shareData,
            })
            if (mediaSave.ok && mediaSave.profile) {
              applyAuthenticatedProfile(mediaSave.profile, mediaSave.dbRole)
              setUserName(validatedMeta.metadata.full_name)
              clearPendingOAuthRole()
              setStatus({ type: 'success', key: 'accountCreated' })
              return
            }
          }
          const profileRow = await syncProfileAfterSignup(supabase, data.session.user, validatedMeta.metadata)
          applyAuthenticatedProfile(profileRow || { id: data.session.user.id, ...validatedMeta.metadata }, validatedMeta.dbRole)
          setUserName(validatedMeta.metadata.full_name)
        }
        clearPendingOAuthRole()
        setStatus({ type: 'success', key: 'accountCreated' })
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: creds.authEmail,
          password,
        })
        if (error) throw error
        await hydrateAuthenticatedSession(data.session)
        setStatus({ type: 'success', key: 'signedIn' })
      }
    } catch (error) {
      setStatus({ type: 'error', key: mapAuthError(error) })
    } finally {
      setLoading(false)
    }
  }

  async function handleCompletePostLoginOnboarding(event) {
    event.preventDefault()
    if (!pendingOnboardingUser) return
    setStatus({ type: '', key: '' })
    setLoading(true)
    try {
      const result = await savePostLoginOnboardingProfile(supabase, pendingOnboardingUser, {
        ...formValues,
        role: selectedRole,
        researchConsent: shareData,
      })
      if (!result.ok) {
        setStatus({ type: 'error', key: result.errorKey || 'authError' })
        return
      }
      setPendingOnboardingUser(null)
      applyAuthenticatedProfile(result.profile, result.dbRole)
      setUserName(result.profile?.full_name || formValues.fullName)
      setStatus({ type: 'success', key: 'signedIn' })
    } catch {
      setStatus({ type: 'error', key: 'authError' })
    } finally {
      setLoading(false)
    }
  }

  async function handleGoogleSignIn() {
    setStatus({ type: '', key: '' })
    savePendingOAuthRole(selectedRole)
    setLoading(true)
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
      if (error) throw error
    } catch (error) {
      setStatus({ type: 'error', key: mapAuthError(error) })
    } finally {
      setLoading(false)
    }
  }

  function continueAsGuest() {
    if (!isDevMode) return
    setRole('FARMER')
    setUserName('Guest')
    setWelcomeGateOpen(false)
    setLoggedIn(true)
  }

  async function handleSignOutOnboarding() {
    setPendingOnboardingUser(null)
    clearPendingOAuthRole()
    setWelcomeGateOpen(true)
    await supabase.auth.signOut().catch(() => null)
    clearAuthSession()
  }

  if (authInitializing) {
    return (
      <main className="auth-initializing bg-white dark:bg-gray-900 text-gray-900 dark:text-white" role="status">
        <span className="auth-spinner auth-spinner--dark" />{t('pleaseWait')}
      </main>
    )
  }

  if (isLoggedIn && !pendingOnboardingUser) {
    const derivedLoc =
      profile?.farm_location ||
      (profile?.upazila && profile?.district ? `${profile.upazila}, ${profile.district}` : '') ||
      (formValues.upazila && formValues.district ? `${formValues.upazila}, ${formValues.district}` : '')
    return (
      <Dashboard
        onLogout={() => {
          setPendingOnboardingUser(null)
          setWelcomeGateOpen(true)
          clearAuthSession()
        }}
        initialName={userName || profile?.full_name || (identity.includes('@') ? identity.split('@')[0] : '')}
        initialLocation={derivedLoc}
      />
    )
  }

  if (welcomeGateOpen) {
    return (
      <OnboardingScreen
        onRoleSelected={(pickedRole) => {
          if (pickedRole) {
            setSelectedRole(pickedRole)
            savePendingOAuthRole(pickedRole)
          }
          setStatus({ type: '', key: '' })
          setWelcomeGateOpen(false)
        }}
        onSignInRequested={() => {
          setIsSignUp(false)
          setStatus({ type: '', key: '' })
          setWelcomeGateOpen(false)
        }}
        onContinueAsGuest={isDevMode ? continueAsGuest : undefined}
      />
    )
  }

  return (
    <AuthScreen
      language={language}
      setLanguage={setLanguage}
      selectedRole={selectedRole}
      onBackToWelcomeGate={() => {
        setStatus({ type: '', key: '' })
        setWelcomeGateOpen(true)
      }}
      isSignUp={isSignUp}
      onToggleSignUp={(next) => {
        setIsSignUp(typeof next === 'boolean' ? next : !isSignUp)
        setStatus({ type: '', key: '' })
      }}
      identity={identity}
      onIdentityChange={setIdentity}
      password={password}
      onPasswordChange={setPassword}
      remember={remember}
      onRememberChange={setRemember}
      shareData={shareData}
      onShareDataChange={setShareData}
      formValues={formValues}
      onFieldChange={handleFieldChange}
      onFileChange={handleFileChange}
      supervisorsList={supervisorsList}
      supervisorsLoading={supervisorsLoading}
      supervisorSearch={supervisorSearch}
      onSupervisorSearchChange={setSupervisorSearch}
      status={status}
      onSetStatus={setStatus}
      loading={loading}
      isDevMode={isDevMode}
      postLoginOnboarding={Boolean(pendingOnboardingUser)}
      onSubmit={handleSubmit}
      onCompleteOnboarding={handleCompletePostLoginOnboarding}
      onGoogleSignIn={handleGoogleSignIn}
      onContinueAsGuest={continueAsGuest}
      onSignOutOnboarding={handleSignOutOnboarding}
      t={t}
    />
  )
}

function App() {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search)
    const gatewaySessionId = params.get('pmx_gateway_sim')
    const gatewayNonce = params.get('nonce')
    if (gatewaySessionId && gatewayNonce) {
      return <GatewaySandboxView sessionId={gatewaySessionId} nonce={gatewayNonce} />
    }
  }
  return <AuthApp />
}

export default App
