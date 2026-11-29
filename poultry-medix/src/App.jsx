import { useEffect, useRef, useState } from 'react'
import { Globe } from 'lucide-react'
import Dashboard from './Dashboard.jsx'
import Icon from './components/Icon.jsx'
import { useLanguage } from './context/useLanguage.js'
import { supabase } from './lib/supabase.js'
import { getCountries } from './data/countries.js'
import './App.css'
import ThemeToggle from './components/ThemeToggle.jsx'
import OnboardingScreen from './OnboardingScreen.jsx'
import { USER_ROLES, useUser } from './context/user-context.js'
import {
  fetchAuthenticatedProfile,
  fetchVerifiedSupervisors,
  syncProfileAfterSignup,
  toDbUserRole,
  validateRoleSignupMetadata,
} from './lib/roleAccessControl.js'
import GatewaySandboxView from './veterinary/GatewaySandboxView.jsx'

const languages = [
  ['en', 'English', 'EN'],
  ['bn', 'বাংলা', 'BN'],
]

function BrandMark({ compact = false }) {
  return (
    <img className={`brand-mark${compact ? ' brand-mark--compact' : ''}`} src="/images/logo.png" alt="" />
  )
}

function AuthApp() {
  const { language, setLanguage, t } = useLanguage()
  const {
    isLoggedIn,
    role,
    isDevMode,
    setRole,
    setLoggedIn,
    applyAuthenticatedProfile,
    clearAuthSession,
  } = useUser()
  const [selectedRole, setSelectedRole] = useState(() => role || 'FARMER')
  const [roleSelectionComplete, setRoleSelectionComplete] = useState(false)
  const [identity, setIdentity] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [farmLocation, setFarmLocation] = useState('')
  const [universityName, setUniversityName] = useState('')
  const [studentId, setStudentId] = useState('')
  const [internId, setInternId] = useState('')
  const [supervisorId, setSupervisorId] = useState('')
  const [supervisorSearch, setSupervisorSearch] = useState('')
  const [supervisorsState, setSupervisorsState] = useState({ queryKey: '', supervisors: [] })
  const [bvcRegNo, setBvcRegNo] = useState('')
  const [clinicDetails, setClinicDetails] = useState('')
  const [location, setLocation] = useState('')
  const [remember, setRemember] = useState(true)
  const [shareData, setShareData] = useState(false)
  const [authMode, setAuthMode] = useState('password')
  const [isSignUp, setIsSignUp] = useState(false)
  const [otp, setOtp] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [status, setStatus] = useState({ type: '', key: '' })
  const [loading, setLoading] = useState(false)
  const [authInitializing, setAuthInitializing] = useState(true)
  const [userName, setUserName] = useState('')
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false)
  const languageMenuRef = useRef(null)

  useEffect(() => {
    let mounted = true

    async function hydrateAuthenticatedSession(session) {
      if (!session?.user) {
        if (mounted) clearAuthSession()
        return
      }
      const profileRow = await fetchAuthenticatedProfile(supabase, session.user)
      if (!mounted) return

      if (profileRow) {
        applyAuthenticatedProfile(profileRow)
        setUserName(profileRow.full_name || session.user.user_metadata?.full_name || '')
        return
      }

      // Production fallback strictly uses DB/user_metadata role without localStorage overrides
      const metaRole = session.user.user_metadata?.role
      const fallbackDbRole = metaRole ? toDbUserRole(metaRole) : 'farmer'
      applyAuthenticatedProfile(null, fallbackDbRole)
      setUserName(session.user.user_metadata?.full_name || '')
    }

    supabase.auth.getSession().then(async ({ data, error }) => {
      if (error) {
        console.error('Unable to restore the Supabase session.', error)
        if (mounted) setAuthInitializing(false)
        return
      }
      if (mounted && data.session) {
        await hydrateAuthenticatedSession(data.session)
      } else if (mounted && !data.session) {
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
        clearAuthSession()
      }
    })
    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [applyAuthenticatedProfile, clearAuthSession])

  const supervisorQueryKey = `${isSignUp}:${selectedRole}:${supervisorSearch}`
  const supervisorsLoading = Boolean(isSignUp && selectedRole === 'INTERN_VET' && supervisorsState.queryKey !== supervisorQueryKey)
  const supervisorsList = supervisorsState.queryKey === supervisorQueryKey ? supervisorsState.supervisors : []

  useEffect(() => {
    if (!isSignUp || selectedRole !== 'INTERN_VET') return undefined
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
  }, [isSignUp, selectedRole, supervisorSearch, supervisorQueryKey])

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
  const countries = getCountries(language)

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
      const email = identity.trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setStatus({ type: 'error', key: 'authInvalidEmail' })
        return
      }
      if (password.length < 8) {
        setStatus({ type: 'error', key: 'authWeakPassword' })
        return
      }
      const roleCheck = validateRoleSignupMetadata({
        role: selectedRole,
        fullName,
        phone,
        farmLocation: farmLocation || location,
        universityName,
        studentId,
        internId,
        supervisorId,
        bvcRegNo,
        clinicDetails,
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
        const { error } = await supabase.auth.verifyOtp({
          phone: identity.trim(),
          token: otp.trim(),
          type: 'sms',
        })
        if (error) throw error
        setStatus({ type: 'success', key: 'signedIn' })
        setLoggedIn(true)
      } else if (isPhone) {
        const { error } = await supabase.auth.signInWithOtp({
          phone: identity.trim(),
          options: { shouldCreateUser: false },
        })
        if (error) throw error
        setOtpSent(true)
        setStatus({ type: 'success', key: 'otpSent' })
      } else if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email: identity.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: validatedMeta.metadata,
          },
        })
        if (error) throw error
        if (data.session?.user) {
          const profileRow = await syncProfileAfterSignup(supabase, data.session.user, validatedMeta.metadata)
          applyAuthenticatedProfile(profileRow || { id: data.session.user.id, ...validatedMeta.metadata }, validatedMeta.dbRole)
          setUserName(validatedMeta.metadata.full_name)
        }
        setStatus({ type: 'success', key: 'accountCreated' })
      } else {
        const identityValue = identity.trim()
        const credentials = /^[+]?[0-9][\d\s()-]*$/.test(identityValue)
          ? { phone: identityValue }
          : { email: identityValue }
        const { data, error } = await supabase.auth.signInWithPassword({
          ...credentials,
          password,
        })
        if (error) throw error
        const profileRow = await fetchAuthenticatedProfile(supabase, data.user)
        applyAuthenticatedProfile(profileRow, profileRow?.role || toDbUserRole(data.user.user_metadata?.role || 'farmer'))
        setStatus({ type: 'success', key: 'signedIn' })
        setUserName(profileRow?.full_name || data.user.user_metadata?.full_name || '')
      }
    } catch (error) {
      setStatus({ type: 'error', key: mapAuthError(error) })
    } finally {
      setLoading(false)
    }
  }

  async function handleGoogleSignIn() {
    setStatus({ type: '', key: '' })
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
    if (!role) setRole(selectedRole || 'FARMER')
    setUserName('Guest')
    setLoggedIn(true)
  }

  if (authInitializing) {
    return <main className="auth-initializing bg-white dark:bg-gray-900 text-gray-900 dark:text-white" role="status"><span className="auth-spinner auth-spinner--dark" />{t('pleaseWait')}</main>
  }

  if (isLoggedIn) {
    return <Dashboard
      onLogout={() => {
        clearAuthSession()
        setRoleSelectionComplete(false)
      }}
      initialName={userName || (identity.includes('@') ? identity.split('@')[0] : '')}
      initialLocation={farmLocation || (location ? new Intl.DisplayNames([language], { type: 'region' }).of(location) : '')}
    />
  }

  if (!roleSelectionComplete && (!isDevMode || !role)) {
    return <OnboardingScreen onRoleSelected={(pickedRole) => {
      if (pickedRole) setSelectedRole(pickedRole)
      setRoleSelectionComplete(true)
    }} />
  }

  return (
    <main className="app-shell md:text-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white">
      <section className="story-panel bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white" aria-label={t('brand')}>
        <div className="story-topline">
          <a className="brand" href="#home" aria-label={t('brand')}>
            <BrandMark />
            <span>Poultry<span className="brand-accent">Medix</span></span>
          </a>
        </div>

        <div className="story-content">
          <div className="eyebrow"><Icon name="userCheck" size={15} /> {t('visionKicker')}</div>
          <h1>{t('visionTitle')}</h1>
          <p className="story-description">{t('visionDescription')}</p>

          <div className="flock-art" aria-hidden="true">
            <div className="sun-disc" />
            <div className="field field-back" />
            <div className="field field-front" />
            <div className="coop">
              <div className="coop-roof" />
              <div className="coop-body"><span /><span /><span /></div>
              <div className="coop-door" />
            </div>
            <div className="chicken chicken-one"><Icon name="userCheck" size={61} /></div>
            <div className="chicken chicken-two"><Icon name="leaf" size={43} /></div>
            <div className="art-stamp"><Icon name="leaf" size={20} /><span>{t('artStamp')}</span></div>
            <div className="sun-line sun-line-one" />
            <div className="sun-line sun-line-two" />
          </div>

          <div className="trust-note">
            <span className="trust-icon"><Icon name="shield" size={17} /></span>
            <span><strong>{t('trustTitle')}</strong><br />{t('trustDescription')}</span>
          </div>
        </div>
        <p className="story-vision"><strong>{t('ultimateVisionLabel')}</strong> {t('ultimateVision')}</p>
        <div className="story-footer"><span>{t('footerLine')}</span><span>{t('copyright')}</span></div>
      </section>

      <section className="login-panel bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white" id="home">
        <div className="login-card bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700">
          <div className="login-card-header flex justify-between items-center w-full p-4">
          <a className="login-card-brand" href="#home" aria-label={t('brand')}>
            <BrandMark compact />
            <span>Poultry<span className="brand-accent">Medix</span></span>
          </a>
          <div className="login-card-actions flex items-center gap-3">
            <ThemeToggle />
            <div className="language-dropdown relative" ref={languageMenuRef}>
              <button
                className="language-dropdown-trigger dark:text-gray-100 dark:hover:bg-gray-700 dark:focus:bg-gray-700"
                type="button"
                aria-expanded={languageMenuOpen}
                aria-haspopup="menu"
                aria-label={t('language')}
                onClick={() => setLanguageMenuOpen((current) => !current)}
              >
                <Globe size={18} className="language-dropdown-globe" aria-hidden="true" />
                <span>{language.toUpperCase()}</span>
              </button>
              {languageMenuOpen && (
                <div className="language-dropdown-menu absolute right-0 top-full mt-2 w-40 bg-white shadow-lg rounded-md z-50 dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700" role="menu" aria-label={t('language')}>
                  {languages.map(([code, label, shortCode]) => (
                    <button
                      className={language === code ? 'active' : ''}
                      type="button"
                      role="menuitem"
                      key={code}
                      onClick={() => {
                        setLanguage(code)
                        setLanguageMenuOpen(false)
                      }}
                    >
                      {label} ({shortCode})
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          </div>
          <img src="/images/logo.png" alt="PoultryMedix" className="h-16 w-auto mx-auto mb-6 drop-shadow-md" />
          <div className="card-heading">
            <div className="welcome-kicker">{isSignUp ? t('authSignUpKicker') : t('welcomeKicker')}</div>
            <h2>{isSignUp ? t('authSignUpTitle') : t('welcomeTitle')}</h2>
            <p>{isSignUp ? t('authSignUpDescription') : t('welcomeDescription')}</p>
          </div>

          <form           className="login-form dark:text-gray-100" onSubmit={handleSubmit}>
            {isSignUp && (
              <>
                <div className="pmx-signup-role-block">
                  <div className="pmx-signup-role-head">
                    <span className="field-label" style={{ margin: 0 }}>{t('roleLabel')}</span>
                    <button
                      type="button"
                      className="text-button"
                      style={{ fontSize: '11px' }}
                      onClick={() => setRoleSelectionComplete(false)}
                    >
                      {t('authChangeRoleBtn')}
                    </button>
                  </div>
                  <div className="pmx-signup-role-grid" role="radiogroup" aria-label={t('roleLabel')}>
                    {USER_ROLES.map((rKey) => {
                      const active = selectedRole === rKey
                      return (
                        <button
                          key={rKey}
                          type="button"
                          className={`pmx-signup-role-pill${active ? ' is-selected' : ''}`}
                          aria-pressed={active}
                          onClick={() => setSelectedRole(rKey)}
                        >
                          {t(`roleOptions.${rKey}`)}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <label className="field-label field-label--spaced" htmlFor="signup-fullname">{t('authFullName')}</label>
                <div className="input-wrap">
                  <Icon name="user" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-fullname"
                    type="text"
                    required
                    maxLength={120}
                    placeholder={t('authFullNamePlaceholder')}
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                  />
                </div>

                <label className="field-label field-label--spaced" htmlFor="signup-phone">{t('authOptionalPhone')}</label>
                <div className="input-wrap">
                  <Icon name="phone" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-phone"
                    type="tel"
                    maxLength={30}
                    placeholder={t('phonePlaceholder')}
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                  />
                </div>
              </>
            )}

            <label className="field-label field-label--spaced" htmlFor="identity">{isPhone ? t('phoneNumber') : isSignUp ? t('email') : t('phoneOrEmail')}</label>
            <div className="input-wrap">
              <Icon name={isPhone ? 'phone' : 'mail'} size={19} />
              <input
                className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                id="identity"
                type={isPhone ? 'tel' : isSignUp ? 'email' : 'text'}
                autoComplete={isPhone ? 'tel' : isSignUp ? 'email' : 'username'}
                placeholder={isPhone ? t('phonePlaceholder') : isSignUp ? t('emailPlaceholder') : t('identityPlaceholder')}
                value={identity}
                onChange={(event) => setIdentity(event.target.value)}
                required
              />
            </div>

            {!isPhone && (
              <>
                <label className="field-label field-label--spaced" htmlFor="password">{t('password')}</label>
                <div className="input-wrap">
                  <Icon name="lock" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="password"
                    type="password"
                    autoComplete={isSignUp ? 'new-password' : 'current-password'}
                    minLength={isSignUp ? 8 : undefined}
                    placeholder={isSignUp ? t('passwordMinimumHint') : t('passwordPlaceholder')}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </div>
              </>
            )}

            {isPhone && otpSent && (
              <>
                <label className="field-label field-label--spaced" htmlFor="otp">{t('verificationCode')}</label>
                <div className="input-wrap">
                  <Icon name="lock" size={19} />
                  <input className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400" id="otp" type="text" inputMode="numeric" autoComplete="one-time-code" placeholder={t('codePlaceholder')} value={otp} onChange={(event) => setOtp(event.target.value)} required />
                </div>
              </>
            )}

            {isSignUp && selectedRole === 'FARMER' && (
              <>
                <label className="field-label field-label--spaced" htmlFor="signup-farm-loc">{t('authFarmLocation')}</label>
                <div className="input-wrap">
                  <Icon name="pin" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-farm-loc"
                    type="text"
                    maxLength={160}
                    placeholder={t('authFarmLocationPlaceholder')}
                    value={farmLocation}
                    onChange={(event) => setFarmLocation(event.target.value)}
                  />
                </div>
              </>
            )}

            {isSignUp && (selectedRole === 'VET_STUDENT' || selectedRole === 'INTERN_VET') && (
              <>
                <label className="field-label field-label--spaced" htmlFor="signup-university">{t('authUniversityName')}</label>
                <div className="input-wrap">
                  <Icon name="graduationCap" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-university"
                    type="text"
                    required
                    maxLength={160}
                    placeholder={t('authUniversityPlaceholder')}
                    value={universityName}
                    onChange={(event) => setUniversityName(event.target.value)}
                  />
                </div>
              </>
            )}

            {isSignUp && selectedRole === 'VET_STUDENT' && (
              <>
                <label className="field-label field-label--spaced" htmlFor="signup-student-id">{t('authStudentId')}</label>
                <div className="input-wrap">
                  <Icon name="clipboard" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-student-id"
                    type="text"
                    required
                    maxLength={80}
                    placeholder={t('authStudentIdPlaceholder')}
                    value={studentId}
                    onChange={(event) => setStudentId(event.target.value)}
                  />
                </div>
              </>
            )}

            {isSignUp && selectedRole === 'INTERN_VET' && (
              <>
                <label className="field-label field-label--spaced" htmlFor="signup-intern-id">{t('authInternId')}</label>
                <div className="input-wrap">
                  <Icon name="userCheck" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-intern-id"
                    type="text"
                    required
                    maxLength={80}
                    placeholder={t('authInternIdPlaceholder')}
                    value={internId}
                    onChange={(event) => setInternId(event.target.value)}
                  />
                </div>

                <label className="field-label field-label--spaced" htmlFor="signup-sup-search">{t('authSupervisorSearchLabel')}</label>
                <div className="input-wrap">
                  <Icon name="search" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-sup-search"
                    type="search"
                    maxLength={80}
                    placeholder={t('authSupervisorSearchPlaceholder')}
                    value={supervisorSearch}
                    onChange={(event) => setSupervisorSearch(event.target.value)}
                  />
                </div>

                <label className="field-label field-label--spaced" htmlFor="signup-supervisor-select">{t('authSupervisorSelectLabel')}</label>
                <div className="input-wrap select-wrap">
                  <Icon name="stethoscope" size={19} className="pin-icon" />
                  <select
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600"
                    id="signup-supervisor-select"
                    required
                    value={supervisorId}
                    onChange={(event) => setSupervisorId(event.target.value)}
                  >
                    <option value="">
                      {supervisorsLoading ? t('pleaseWait') : t('authSupervisorSelectPlaceholder')}
                    </option>
                    {supervisorsList.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.full_name} · {sup.bvc_reg_no} ({sup.clinic_details})
                      </option>
                    ))}
                  </select>
                  <span className="select-chevron" />
                </div>
                {!supervisorsLoading && supervisorsList.length === 0 && (
                  <p className="pmx-supervisor-empty-note">{t('authNoSupervisorsFound')}</p>
                )}
              </>
            )}

            {isSignUp && selectedRole === 'REGISTERED_VET' && (
              <>
                <label className="field-label field-label--spaced" htmlFor="signup-bvc-reg">{t('authBvcRegNo')}</label>
                <div className="input-wrap">
                  <Icon name="shield" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-bvc-reg"
                    type="text"
                    required
                    maxLength={60}
                    placeholder={t('authBvcRegPlaceholder')}
                    value={bvcRegNo}
                    onChange={(event) => setBvcRegNo(event.target.value)}
                  />
                </div>

                <label className="field-label field-label--spaced" htmlFor="signup-clinic">{t('authClinicDetails')}</label>
                <div className="input-wrap">
                  <Icon name="stethoscope" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="signup-clinic"
                    type="text"
                    required
                    maxLength={240}
                    placeholder={t('authClinicDetailsPlaceholder')}
                    value={clinicDetails}
                    onChange={(event) => setClinicDetails(event.target.value)}
                  />
                </div>
              </>
            )}

            <label className="field-label field-label--spaced" htmlFor="location">{t('location')}</label>
            <div className="input-wrap select-wrap">
              <Icon name="pin" size={19} className="pin-icon" />
              <select className="dark:bg-gray-900 dark:text-white dark:border-gray-600" id="location" value={location} onChange={(event) => setLocation(event.target.value)} required>
                <option value="" disabled>{t('locationPlaceholder')}</option>
                {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
              </select>
              <span className="select-chevron" />
            </div>

            <div className="form-options">
              <label className="check-row remember-row">
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
                <span className="custom-checkbox"><Icon name="check" size={13} /></span>
                <span>{t('remember')}</span>
              </label>
              <button className="text-button" type="button" onClick={() => setStatus({ type: 'info', key: 'resetInfo' })}>{t('forgotPassword')}</button>
            </div>

            <label className="consent-card">
              <input type="checkbox" checked={shareData} onChange={(event) => setShareData(event.target.checked)} />
              <span className="consent-check custom-checkbox"><Icon name="check" size={13} /></span>
              <span className="consent-shield"><Icon name="shield" size={19} /></span>
              <span className="consent-copy">{t('consent')}</span>
            </label>

            {status.key && <p className={`status-message status-${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{t(status.key)}</p>}

            <button className="primary-button" type="submit" disabled={loading}>
              {loading ? <><span className="auth-spinner" aria-hidden="true" />{t('pleaseWait')}</> : isPhone && otpSent ? t('verifyAndContinue') : isPhone ? t('sendCode') : isSignUp ? t('createAccount') : t('signIn')}
              {!loading && <Icon name="arrow" size={18} />}
            </button>
            {import.meta.env.DEV && !isSignUp && !isPhone && (
              <button className="outline-button guest-button" type="button" onClick={continueAsGuest}>
                {t('continueAsGuest')}
              </button>
            )}
          </form>

          <div className="or-divider"><span /><span>{t('or')}</span><span /></div>

          <button className="outline-button google-auth-button" type="button" onClick={handleGoogleSignIn} disabled={loading}>
            {loading ? <span className="auth-spinner auth-spinner--dark" aria-hidden="true" /> : <Icon name="google" size={19} />}
            {t('continueWithGoogle')}
          </button>
          {!isSignUp && <button className="outline-button" type="button" onClick={() => switchMode(isPhone ? 'password' : 'phone')} disabled={loading}>
            <Icon name={isPhone ? 'mail' : 'phone'} size={18} />
            {isPhone ? t('loginWithEmail') : t('loginWithPhone')}
          </button>}
          <button className="outline-button create-button" type="button" onClick={() => {
            setIsSignUp((current) => !current)
            setAuthMode('password')
            setOtpSent(false)
            setStatus({ type: '', key: '' })
          }} disabled={loading}>
            {isSignUp ? t('alreadyHaveAccount') : t('createAccount')} <Icon name="arrow" size={17} />
          </button>

          <p className="legal-note">{t('legalPrefix')} <a href="#terms">{t('terms')}</a> {t('and')} <a href="#privacy">{t('privacy')}</a>.</p>
        </div>
        <div className="mobile-footer">{t('mobileFooter')}</div>
      </section>
    </main>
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
