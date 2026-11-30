import { useCallback, useEffect, useRef, useState } from 'react'
import Dashboard from './Dashboard.jsx'
import AuthScreen from './AuthScreen.jsx'
import { useLanguage } from './context/useLanguage.js'
import { supabase } from './lib/supabase.js'
import './App.css'
import { useUser } from './context/user-context.js'
import {
  clearPendingOAuthRole,
  fetchAuthenticatedProfile,
  fetchVerifiedSupervisors,
  parsePhoneOrEmailIdentity,
  readPendingOAuthRole,
  savePendingOAuthRole,
  savePostLoginOnboardingProfile,
  syncProfileAfterSignup,
  toAppUserRole,
  toDbUserRole,
  validateRoleSignupMetadata,
} from './lib/roleAccessControl.js'
import GatewaySandboxView from './veterinary/GatewaySandboxView.jsx'

const languages = [
  ['en', 'English', 'EN'],
  ['bn', 'বাংলা', 'BN'],
]

const INITIAL_FORM_VALUES = {
  fullName: '',
  phone: '',
  district: '',
  upazila: '',
  farmType: '',
  farmName: '',
  approxFlockSize: '',
  universityName: '',
  studentId: '',
  academicYearSemester: '',
  clinicalInterestTags: [],
  internId: '',
  supervisorId: '',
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
  const [identity, setIdentity] = useState('')
  const [password, setPassword] = useState('')
  const [formValues, setFormValues] = useState(INITIAL_FORM_VALUES)
  const [supervisorSearch, setSupervisorSearch] = useState('')
  const [supervisorsState, setSupervisorsState] = useState({ queryKey: '', supervisors: [] })
  const [remember, setRemember] = useState(true)
  const [shareData, setShareData] = useState(false)
  const [authMode, setAuthMode] = useState('password')
  const [isSignUp, setIsSignUp] = useState(false)
  const [otp, setOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [status, setStatus] = useState({ type: '', key: '' })
  const [loading, setLoading] = useState(false)
  const [authInitializing, setAuthInitializing] = useState(true)
  const [pendingOnboardingUser, setPendingOnboardingUser] = useState(null)
  const [userName, setUserName] = useState('')
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false)
  const languageMenuRef = useRef(null)

  const handleFieldChange = useCallback((field, value) => {
    setFormValues((prev) => ({ ...prev, [field]: value }))
  }, [])

  const handleFileChange = useCallback((field, file) => {
    setFormValues((prev) => ({ ...prev, [field]: file }))
  }, [])

  const handleSelectRole = useCallback((nextRole) => {
    setSelectedRole(nextRole)
    savePendingOAuthRole(nextRole)
    setStatus({ type: '', key: '' })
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

  useEffect(() => {
    function closeLanguageMenu(event) {
      if (languageMenuRef.current && !languageMenuRef.current.contains(event.target)) {
        setLanguageMenuOpen(false)
      }
    }

    function closeLanguageMenuOnEscape(event) {
      if (event.key === 'Escape') setLanguageMenuOpen(false)
    }

    document.addEventListener('mousedown', closeLanguageMenu)
    document.addEventListener('keydown', closeLanguageMenuOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeLanguageMenu)
      document.removeEventListener('keydown', closeLanguageMenuOnEscape)
    }
  }, [])

  const isPhone = authMode === 'phone'

  function mapAuthError(error) {
    const code = error?.code || ''
    const message = error?.message?.toLowerCase() || ''
    if (code === 'invalid_credentials' || message.includes('invalid login credentials')) return 'authIncorrectPassword'
    if (code === 'user_already_exists' || message.includes('already registered') || message.includes('already been registered')) return 'authEmailExists'
    if (code === 'weak_password' || message.includes('password should be')) return 'authWeakPassword'
    if (message.includes('rate limit')) return 'authRateLimit'
    return 'authError'
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setStatus({ type: '', key: '' })
    let validatedMeta = null

    if (isSignUp) {
      if (password.length < 8) {
        setStatus({ type: 'error', key: 'authWeakPassword' })
        return
      }
      const roleCheck = validateRoleSignupMetadata({
        ...formValues,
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
      if (isPhone && otpSent) {
        const parsedPhone = parsePhoneOrEmailIdentity(identity)
        const { data, error } = await supabase.auth.verifyOtp({
          phone: parsedPhone.mode === 'phone' ? parsedPhone.value : identity.trim(),
          token: otp.trim(),
          type: 'sms',
        })
        if (error) throw error
        await hydrateAuthenticatedSession(data.session)
        setStatus({ type: 'success', key: 'signedIn' })
      } else if (isPhone) {
        const parsedPhone = parsePhoneOrEmailIdentity(identity)
        if (parsedPhone.mode !== 'phone') {
          setStatus({ type: 'error', key: 'authInvalidEmailOrPhone' })
          setLoading(false)
          return
        }
        savePendingOAuthRole(selectedRole)
        const { error } = await supabase.auth.signInWithOtp({
          phone: parsedPhone.value,
          options: {
            shouldCreateUser: true,
            data: { role: toDbUserRole(selectedRole) },
          },
        })
        if (error) throw error
        setOtpSent(true)
        setStatus({ type: 'success', key: 'otpSent' })
      } else if (isSignUp) {
        const signUpPayload = validatedMeta.identityMode === 'phone'
          ? { phone: validatedMeta.resolvedPhone, password, options: { data: validatedMeta.metadata } }
          : {
              email: validatedMeta.resolvedEmail,
              password,
              options: {
                emailRedirectTo: window.location.origin,
                data: validatedMeta.metadata,
              },
            }

        const { data, error } = await supabase.auth.signUp(signUpPayload)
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
        const parsedId = parsePhoneOrEmailIdentity(identity)
        const credentials = parsedId.mode === 'phone'
          ? { phone: parsedId.value }
          : { email: parsedId.mode === 'email' ? parsedId.value : identity.trim() }
        const { data, error } = await supabase.auth.signInWithPassword({
          ...credentials,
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

  function switchMode(mode) {
    setAuthMode(mode)
    setIsSignUp(false)
    setOtpSent(false)
    setOtp('')
    setStatus({ type: '', key: '' })
  }

  function continueAsGuest() {
    if (!isDevMode) return
    setRole('FARMER')
    setUserName('Guest')
    setLoggedIn(true)
  }

  async function handleSignOutOnboarding() {
    setPendingOnboardingUser(null)
    clearPendingOAuthRole()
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
          clearAuthSession()
        }}
        initialName={userName || profile?.full_name || (identity.includes('@') ? identity.split('@')[0] : '')}
        initialLocation={derivedLoc}
      />
    )
  }

  return (
    <AuthScreen
      language={language}
      languages={languages}
      setLanguage={setLanguage}
      languageMenuOpen={languageMenuOpen}
      setLanguageMenuOpen={setLanguageMenuOpen}
      languageMenuRef={languageMenuRef}
      selectedRole={selectedRole}
      onSelectRole={handleSelectRole}
      isSignUp={isSignUp}
      onToggleSignUp={(next) => {
        setIsSignUp(typeof next === 'boolean' ? next : !isSignUp)
        setAuthMode('password')
        setOtpSent(false)
        setStatus({ type: '', key: '' })
      }}
      authMode={authMode}
      onSwitchMode={switchMode}
      identity={identity}
      onIdentityChange={setIdentity}
      password={password}
      onPasswordChange={setPassword}
      otp={otp}
      onOtpChange={setOtp}
      otpSent={otpSent}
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
