import { useCallback, useEffect, useRef, useState } from 'react'
import Dashboard from './Dashboard.jsx'
import OnboardingScreen from './OnboardingScreen.jsx'
import AuthScreen from './AuthScreen.jsx'
import { useLanguage } from './context/useLanguage.js'
import { supabase } from './lib/supabase.js'
import './App.css'
import { useUser } from './context/user-context.js'
import {
  classifyAuthError,
  clearPendingOAuthRole,
  fetchAuthenticatedProfile,
  fetchVerifiedSupervisors,
  isPhoneAuthEmailAlias,
  isValidSixDigitOtp,
  parsePhoneOrEmailIdentity,
  readPendingOAuthRole,
  resolveAuthCredentialsFromIdentity,
  savePendingOAuthRole,
  savePostLoginOnboardingProfile,
  syncProfileAfterSignup,
  toAppUserRole,
  toDbUserRole,
  validatePasswordStrengthAndMatch,
  validateRoleSignupMetadata,
} from './lib/roleAccessControl.js'
import GatewaySandboxView from './veterinary/GatewaySandboxView.jsx'

const INITIAL_FORM_VALUES = {
  fullName: '',
  backupEmail: '',
  phone: '',
  preferredLanguage: 'en',
  district: '',
  upazila: '',
  unionName: '',
  latitude: null,
  longitude: null,
  locationSource: '',
  preciseLocationConsent: false,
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
  clinicPhonePublic: false,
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
    enterGuest,
    resumeDevGuest,
    applyAuthenticatedProfile,
    clearAuthSession,
  } = useUser()

  const [selectedRole, setSelectedRole] = useState(() => readPendingOAuthRole() || role || 'FARMER')
  const [welcomeGateOpen, setWelcomeGateOpen] = useState(true)
  const [authFlowView, setAuthFlowView] = useState('credentials')
  const [identity, setIdentity] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [otpEmail, setOtpEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [recoveryIdentity, setRecoveryIdentity] = useState('')
  const [recoveryChannel, setRecoveryChannel] = useState('email')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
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
  const isRecoveryModeRef = useRef(false)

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
        backupEmail: prev.backupEmail || profileRow?.backup_email || meta.backup_email || '',
        phone: prev.phone || profileRow?.phone || session.user.phone || '',
        district: prev.district || profileRow?.district || '',
        upazila: prev.upazila || profileRow?.upazila || '',
        unionName: prev.unionName || profileRow?.union_name || '',
        ...(prev.latitude == null && ['map_pin', 'gps'].includes(profileRow?.location_source)
          ? {
              latitude: profileRow.latitude ?? null,
              longitude: profileRow.longitude ?? null,
              locationSource: profileRow.location_source,
            }
          : {}),
        preciseLocationConsent: prev.preciseLocationConsent || Boolean(profileRow?.precise_location_consent),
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
    const hasRecoveryUrlHint = typeof window !== 'undefined' && (
      window.location.hash.includes('type=recovery') ||
      window.location.search.includes('type=recovery')
    )

    supabase.auth.getSession().then(async ({ data, error }) => {
      if (error) {
        console.error('Unable to restore the Supabase session.', error)
        if (mounted) setAuthInitializing(false)
        return
      }
      if (mounted && data.session) {
        if (hasRecoveryUrlHint || isRecoveryModeRef.current) {
          isRecoveryModeRef.current = true
          setWelcomeGateOpen(false)
          setAuthFlowView('recovery_set_password')
          setStatus({ type: 'info', key: 'authEnterNewPasswordNotice' })
        } else {
          await hydrateAuthenticatedSession(data.session)
        }
      } else if (mounted && !data.session) {
        setPendingOnboardingUser(null)
        if (!resumeDevGuest()) clearAuthSession()
      }
      if (mounted) setAuthInitializing(false)
    }).catch((error) => {
      console.error('Unable to restore the Supabase session.', error)
      if (mounted) setAuthInitializing(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return
      setAuthInitializing(false)
      if (event === 'PASSWORD_RECOVERY') {
        isRecoveryModeRef.current = true
        setWelcomeGateOpen(false)
        setAuthFlowView('recovery_set_password')
        setStatus({ type: 'info', key: 'authEnterNewPasswordNotice' })
        return
      }
      if (session) {
        if (isRecoveryModeRef.current) return
        hydrateAuthenticatedSession(session)
      } else {
        isRecoveryModeRef.current = false
        setPendingOnboardingUser(null)
        if (event !== 'INITIAL_SESSION' || !resumeDevGuest()) clearAuthSession()
      }
    })
    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [clearAuthSession, hydrateAuthenticatedSession, resumeDevGuest])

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
      const pwdCheck = validatePasswordStrengthAndMatch({
        password,
        confirmPassword,
        minLength: 6,
        requireConfirm: true,
      })
      if (!pwdCheck.ok) {
        setStatus({ type: 'error', key: pwdCheck.errorKey })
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
          clearPendingOAuthRole()
          setStatus({ type: 'success', key: 'accountCreated' })
        } else if (creds.mode === 'email') {
          setOtpEmail(creds.authEmail)
          setOtpCode('')
          setAuthFlowView('verify_signup_otp')
          setStatus({ type: 'success', key: 'authSignupOtpSent' })
        } else {
          clearPendingOAuthRole()
          setStatus({ type: 'success', key: 'accountCreated' })
        }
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
      setStatus({ type: 'error', key: classifyAuthError(error) })
    } finally {
      setLoading(false)
    }
  }

  async function handleVerifyEmailOtp(event) {
    event.preventDefault()
    setStatus({ type: '', key: '' })
    const parsed = parsePhoneOrEmailIdentity(otpEmail)
    if (parsed.mode !== 'email') {
      setStatus({ type: 'error', key: 'authInvalidEmail' })
      return
    }
    if (!isValidSixDigitOtp(otpCode)) {
      setStatus({ type: 'error', key: 'authOtpInvalidOrExpired' })
      return
    }
    setLoading(true)
    try {
      let result = await supabase.auth.verifyOtp({
        email: parsed.value,
        token: otpCode.trim(),
        type: 'signup',
      })
      if (result.error) {
        result = await supabase.auth.verifyOtp({
          email: parsed.value,
          token: otpCode.trim(),
          type: 'email',
        })
      }
      if (result.error) throw result.error
      setOtpCode('')
      setAuthFlowView('credentials')
      await hydrateAuthenticatedSession(result.data?.session)
      setStatus({ type: 'success', key: 'signedIn' })
    } catch (error) {
      setStatus({ type: 'error', key: classifyAuthError(error) })
    } finally {
      setLoading(false)
    }
  }

  async function handleResendSignupOtp() {
    setStatus({ type: '', key: '' })
    const parsed = parsePhoneOrEmailIdentity(otpEmail)
    if (parsed.mode !== 'email') {
      setStatus({ type: 'error', key: 'authInvalidEmail' })
      return
    }
    setLoading(true)
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: parsed.value,
      })
      if (error) throw error
      setStatus({ type: 'success', key: 'authEmailOtpSent' })
    } catch (error) {
      setStatus({ type: 'error', key: classifyAuthError(error) })
    } finally {
      setLoading(false)
    }
  }

  async function handleRequestPasswordReset(event) {
    event?.preventDefault?.()
    setStatus({ type: '', key: '' })
    const parsed = parsePhoneOrEmailIdentity(recoveryIdentity)
    if (parsed.mode === 'invalid') {
      setStatus({ type: 'error', key: parsed.errorKey || 'authInvalidEmailOrPhone' })
      return
    }
    setLoading(true)
    try {
      if (parsed.mode === 'phone') {
        const { error } = await supabase.auth.signInWithOtp({
          phone: parsed.value,
          options: { shouldCreateUser: false },
        })
        if (error) throw error
        setRecoveryChannel('phone')
        setRecoveryIdentity(parsed.value)
        setOtpCode('')
        setAuthFlowView('forgot_verify_otp')
        setStatus({ type: 'success', key: 'authRecoveryPhoneOtpSent' })
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(parsed.value, {
          redirectTo: window.location.origin,
        })
        if (error) throw error
        setRecoveryChannel('email')
        setRecoveryIdentity(parsed.value)
        setOtpCode('')
        setAuthFlowView('forgot_verify_otp')
        setStatus({ type: 'success', key: 'authRecoveryOtpSent' })
      }
    } catch (error) {
      setStatus({ type: 'error', key: classifyAuthError(error) })
    } finally {
      setLoading(false)
    }
  }

  async function handleVerifyRecoveryOtp(event) {
    event.preventDefault()
    setStatus({ type: '', key: '' })
    const parsed = parsePhoneOrEmailIdentity(recoveryIdentity)
    if (parsed.mode === 'invalid') {
      setStatus({ type: 'error', key: parsed.errorKey || 'authInvalidEmailOrPhone' })
      return
    }
    if (!isValidSixDigitOtp(otpCode)) {
      setStatus({ type: 'error', key: 'authOtpInvalidOrExpired' })
      return
    }
    setLoading(true)
    try {
      isRecoveryModeRef.current = true
      const verifyPayload = parsed.mode === 'phone' || recoveryChannel === 'phone'
        ? { phone: parsed.value, token: otpCode.trim(), type: 'sms' }
        : { email: parsed.value, token: otpCode.trim(), type: 'recovery' }
      const { error } = await supabase.auth.verifyOtp(verifyPayload)
      if (error) {
        isRecoveryModeRef.current = false
        throw error
      }
      setNewPassword('')
      setConfirmNewPassword('')
      setOtpCode('')
      setAuthFlowView('recovery_set_password')
      setStatus({ type: 'success', key: 'authRecoveryVerifiedEnterPwd' })
    } catch (error) {
      setStatus({ type: 'error', key: classifyAuthError(error) })
    } finally {
      setLoading(false)
    }
  }

  async function handleUpdateRecoveryPassword(event) {
    event.preventDefault()
    setStatus({ type: '', key: '' })
    const pwdCheck = validatePasswordStrengthAndMatch({
      password: newPassword,
      confirmPassword: confirmNewPassword,
      minLength: 6,
      requireConfirm: true,
    })
    if (!pwdCheck.ok) {
      setStatus({ type: 'error', key: pwdCheck.errorKey })
      return
    }
    setLoading(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      isRecoveryModeRef.current = false
      setNewPassword('')
      setConfirmNewPassword('')
      setAuthFlowView('credentials')
      setStatus({ type: 'success', key: 'authPasswordUpdatedSuccess' })
      const { data } = await supabase.auth.getSession()
      if (data?.session) {
        await hydrateAuthenticatedSession(data.session)
      }
    } catch (error) {
      setStatus({ type: 'error', key: classifyAuthError(error) })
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
        preferredLanguage: formValues.preferredLanguage || language,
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
    } catch (error) {
      setStatus({ type: 'error', key: classifyAuthError(error) })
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
        options: {
          redirectTo: window.location.origin,
          queryParams: { prompt: 'select_account' },
        },
      })
      if (error) throw error
    } catch (error) {
      const mapped = classifyAuthError(error)
      setStatus({ type: 'error', key: mapped === 'authError' ? 'authGoogleOAuthUnavailable' : mapped })
    } finally {
      setLoading(false)
    }
  }

  // Dev Guest on a local dev server (full access for testing), read-only Guest Preview elsewhere.
  function continueAsGuest() {
    setUserName('')
    setWelcomeGateOpen(false)
    enterGuest()
  }

  async function handleSignOutOnboarding() {
    isRecoveryModeRef.current = false
    setPendingOnboardingUser(null)
    clearPendingOAuthRole()
    setAuthFlowView('credentials')
    setWelcomeGateOpen(true)
    await supabase.auth.signOut({ scope: 'local' }).catch(() => null) // this browser only, not the person's phone
    clearAuthSession()
  }

  if (authInitializing) {
    return (
      <main className="auth-initializing bg-white dark:bg-gray-900 text-gray-900 dark:text-white" role="status">
        <span className="auth-spinner auth-spinner--dark" />{t('pleaseWait')}
      </main>
    )
  }

  if (isLoggedIn && !pendingOnboardingUser && authFlowView !== 'recovery_set_password') {
    const derivedLoc =
      profile?.farm_location ||
      ([profile?.union_name, profile?.upazila, profile?.district].filter(Boolean).join(', ')) ||
      ([formValues.unionName, formValues.upazila, formValues.district].filter(Boolean).join(', '))
    return (
      <Dashboard
        onLogout={() => {
          isRecoveryModeRef.current = false
          setPendingOnboardingUser(null)
          setAuthFlowView('credentials')
          setWelcomeGateOpen(true)
          clearAuthSession()
        }}
        onRequestSignIn={() => {
          // Leave Guest Preview and open the sign-in / sign-up screen directly.
          setIsSignUp(false)
          setAuthFlowView('credentials')
          setStatus({ type: '', key: '' })
          setWelcomeGateOpen(false)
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
          setIsSignUp(true) // picking a role opens a new account (same as the phone)
          setAuthFlowView('credentials')
          setStatus({ type: '', key: '' })
          setWelcomeGateOpen(false)
        }}
        onSignInRequested={() => {
          setIsSignUp(false)
          setAuthFlowView('credentials')
          setStatus({ type: '', key: '' })
          setWelcomeGateOpen(false)
        }}
        onContinueAsGuest={continueAsGuest}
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
      authFlowView={authFlowView}
      onSetAuthFlowView={(nextView) => {
        if (nextView === 'credentials') {
          isRecoveryModeRef.current = false
        }
        setAuthFlowView(nextView)
        setStatus({ type: '', key: '' })
      }}
      isSignUp={isSignUp}
      onToggleSignUp={(next) => {
        setIsSignUp(typeof next === 'boolean' ? next : !isSignUp)
        setAuthFlowView('credentials')
        setConfirmPassword('')
        setStatus({ type: '', key: '' })
      }}
      identity={identity}
      onIdentityChange={setIdentity}
      password={password}
      onPasswordChange={setPassword}
      confirmPassword={confirmPassword}
      onConfirmPasswordChange={setConfirmPassword}
      otpEmail={otpEmail}
      onOtpEmailChange={setOtpEmail}
      otpCode={otpCode}
      onOtpCodeChange={setOtpCode}
      recoveryIdentity={recoveryIdentity}
      onRecoveryIdentityChange={setRecoveryIdentity}
      newPassword={newPassword}
      onNewPasswordChange={setNewPassword}
      confirmNewPassword={confirmNewPassword}
      onConfirmNewPasswordChange={setConfirmNewPassword}
      onboardingEmail={
        pendingOnboardingUser?.email && !isPhoneAuthEmailAlias(pendingOnboardingUser.email)
          ? pendingOnboardingUser.email
          : ''
      }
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
      loading={loading}
      postLoginOnboarding={Boolean(pendingOnboardingUser)}
      onSubmit={handleSubmit}
      onVerifyEmailOtp={handleVerifyEmailOtp}
      onResendSignupOtp={handleResendSignupOtp}
      onRequestPasswordReset={handleRequestPasswordReset}
      onVerifyRecoveryOtp={handleVerifyRecoveryOtp}
      onUpdateRecoveryPassword={handleUpdateRecoveryPassword}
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
