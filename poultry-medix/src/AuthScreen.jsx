import { Globe, CheckCircle2 } from 'lucide-react'
import Icon from './components/Icon.jsx'
import ThemeToggle from './components/ThemeToggle.jsx'
import AuthRoleFields from './components/AuthRoleFields.jsx'
import { AUTH_MODE_CARDS, parsePhoneOrEmailIdentity } from './lib/roleAccessControl.js'

function BrandMark({ compact = false }) {
  return (
    <img className={`brand-mark${compact ? ' brand-mark--compact' : ''}`} src="/images/logo.png" alt="" />
  )
}

export default function AuthScreen({
  language,
  languages,
  setLanguage,
  languageMenuOpen,
  setLanguageMenuOpen,
  languageMenuRef,
  selectedRole,
  onSelectRole,
  isSignUp,
  onToggleSignUp,
  authMode,
  onSwitchMode,
  identity,
  onIdentityChange,
  password,
  onPasswordChange,
  otp,
  onOtpChange,
  otpSent,
  remember,
  onRememberChange,
  shareData,
  onShareDataChange,
  formValues,
  onFieldChange,
  onFileChange,
  supervisorsList,
  supervisorsLoading,
  supervisorSearch,
  onSupervisorSearchChange,
  status,
  onSetStatus,
  loading,
  isDevMode,
  postLoginOnboarding = false,
  onSubmit,
  onCompleteOnboarding,
  onGoogleSignIn,
  onContinueAsGuest,
  onSignOutOnboarding,
  t,
}) {
  const isPhone = authMode === 'phone'
  const parsedSignupIdentity = isSignUp ? parsePhoneOrEmailIdentity(identity) : { mode: 'invalid' }
  const showBackupPhone = postLoginOnboarding || parsedSignupIdentity.mode !== 'phone'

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
        <div className="pmx-auth-stack">
          <div className="pmx-mode-showcase" aria-label={t('authModeGridTitle')}>
            <div className="pmx-mode-showcase-head">
              <div>
                <span className="pmx-mode-kicker">{t('authModeGridKicker')}</span>
                <h2 className="pmx-mode-heading">{t('authModeGridTitle')}</h2>
              </div>
              {!postLoginOnboarding && !isSignUp && (
                <button
                  type="button"
                  className="pmx-mode-quick-cta"
                  onClick={() => onToggleSignUp(true)}
                >
                  {t('authCreateSelectedAccountBtn')}
                  <Icon name="arrow" size={14} />
                </button>
              )}
            </div>

            <div className="pmx-mode-grid" role="radiogroup" aria-label={t('roleLabel')}>
              {AUTH_MODE_CARDS.map((card) => {
                const isSelected = selectedRole === card.appRole
                return (
                  <button
                    key={card.appRole}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`pmx-mode-card${isSelected ? ' is-selected' : ''}`}
                    onClick={() => onSelectRole(card.appRole)}
                  >
                    <div className="pmx-mode-card-top">
                      <span className="pmx-mode-card-icon">
                        <Icon name={card.icon} size={18} />
                      </span>
                      <span className="pmx-mode-card-badge">{t(card.badgeKey)}</span>
                      {isSelected && <CheckCircle2 size={16} className="pmx-mode-card-check" aria-hidden="true" />}
                    </div>
                    <strong className="pmx-mode-card-title">{t(card.titleKey)}</strong>
                    <span className="pmx-mode-card-summary">{t(card.summaryKey)}</span>
                  </button>
                )
              })}
            </div>
          </div>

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

            <img src="/images/logo.png" alt="PoultryMedix" className="h-14 w-auto mx-auto mb-4 drop-shadow-md" />

            <div className="card-heading">
              <div className="welcome-kicker">
                {postLoginOnboarding
                  ? t('authOnboardingKicker')
                  : isSignUp
                    ? t('authSignUpKicker')
                    : t('welcomeKicker')}
              </div>
              <h2>
                {postLoginOnboarding
                  ? t('authOnboardingTitle')
                  : isSignUp
                    ? t('authSignUpTitle')
                    : t('welcomeTitle')}
              </h2>
              <p>
                {postLoginOnboarding
                  ? t('authOnboardingDescription')
                  : isSignUp
                    ? t('authSignUpDescription')
                    : t('welcomeDescription')}
              </p>
            </div>

            {postLoginOnboarding ? (
              <form className="login-form dark:text-gray-100" onSubmit={onCompleteOnboarding}>
                <div className="pmx-selected-role-banner">
                  <span>{t('roleLabel')}:</span>
                  <strong>{t(`roleOptions.${selectedRole}`)}</strong>
                </div>

                <AuthRoleFields
                  selectedRole={selectedRole}
                  values={formValues}
                  onFieldChange={onFieldChange}
                  onFileChange={onFileChange}
                  supervisorsList={supervisorsList}
                  supervisorsLoading={supervisorsLoading}
                  supervisorSearch={supervisorSearch}
                  onSupervisorSearchChange={onSupervisorSearchChange}
                  showBackupPhone={true}
                  t={t}
                />

                <label className="consent-card">
                  <input type="checkbox" checked={shareData} onChange={(event) => onShareDataChange(event.target.checked)} />
                  <span className="consent-check custom-checkbox"><Icon name="check" size={13} /></span>
                  <span className="consent-shield"><Icon name="shield" size={19} /></span>
                  <span className="consent-copy">{t('consent')}</span>
                </label>

                {status.key && (
                  <p className={`status-message status-${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>
                    {t(status.key)}
                  </p>
                )}

                <button className="primary-button" type="submit" disabled={loading}>
                  {loading ? <><span className="auth-spinner" aria-hidden="true" />{t('pleaseWait')}</> : t('authCompleteProfileBtn')}
                  {!loading && <Icon name="arrow" size={18} />}
                </button>

                <button className="outline-button" type="button" onClick={onSignOutOnboarding} disabled={loading}>
                  <Icon name="logout" size={17} />
                  {t('signOut')}
                </button>
              </form>
            ) : (
              <>
                <form className="login-form dark:text-gray-100" onSubmit={onSubmit}>
                  {isSignUp && (
                    <div className="pmx-selected-role-banner">
                      <span>{t('roleLabel')}:</span>
                      <strong>{t(`roleOptions.${selectedRole}`)}</strong>
                    </div>
                  )}

                  <label className="field-label field-label--spaced" htmlFor="identity">
                    {isPhone ? t('phoneNumber') : t('phoneOrEmail')}
                  </label>
                  <div className="input-wrap">
                    <Icon name={isPhone ? 'phone' : 'mail'} size={19} />
                    <input
                      className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                      id="identity"
                      type={isPhone ? 'tel' : 'text'}
                      autoComplete={isPhone ? 'tel' : 'username'}
                      placeholder={isPhone ? t('phonePlaceholder') : t('identityPlaceholder')}
                      value={identity}
                      onChange={(event) => onIdentityChange(event.target.value)}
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
                          onChange={(event) => onPasswordChange(event.target.value)}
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
                        <input
                          className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                          id="otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          placeholder={t('codePlaceholder')}
                          value={otp}
                          onChange={(event) => onOtpChange(event.target.value)}
                          required
                        />
                      </div>
                    </>
                  )}

                  {isSignUp && (
                    <AuthRoleFields
                      selectedRole={selectedRole}
                      values={formValues}
                      onFieldChange={onFieldChange}
                      onFileChange={onFileChange}
                      supervisorsList={supervisorsList}
                      supervisorsLoading={supervisorsLoading}
                      supervisorSearch={supervisorSearch}
                      onSupervisorSearchChange={onSupervisorSearchChange}
                      showBackupPhone={showBackupPhone}
                      t={t}
                    />
                  )}

                  {!isSignUp && (
                    <div className="form-options">
                      <label className="check-row remember-row">
                        <input type="checkbox" checked={remember} onChange={(event) => onRememberChange(event.target.checked)} />
                        <span className="custom-checkbox"><Icon name="check" size={13} /></span>
                        <span>{t('remember')}</span>
                      </label>
                      <button className="text-button" type="button" onClick={() => onSetStatus({ type: 'info', key: 'resetInfo' })}>
                        {t('forgotPassword')}
                      </button>
                    </div>
                  )}

                  <label className="consent-card">
                    <input type="checkbox" checked={shareData} onChange={(event) => onShareDataChange(event.target.checked)} />
                    <span className="consent-check custom-checkbox"><Icon name="check" size={13} /></span>
                    <span className="consent-shield"><Icon name="shield" size={19} /></span>
                    <span className="consent-copy">{t('consent')}</span>
                  </label>

                  {status.key && (
                    <p className={`status-message status-${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>
                      {t(status.key)}
                    </p>
                  )}

                  <button className="primary-button" type="submit" disabled={loading}>
                    {loading
                      ? <><span className="auth-spinner" aria-hidden="true" />{t('pleaseWait')}</>
                      : isPhone && otpSent
                        ? t('verifyAndContinue')
                        : isPhone
                          ? t('sendCode')
                          : isSignUp
                            ? t('createAccount')
                            : t('signIn')}
                    {!loading && <Icon name="arrow" size={18} />}
                  </button>

                  {isDevMode && !isSignUp && !isPhone && (
                    <button className="outline-button guest-button" type="button" onClick={onContinueAsGuest}>
                      {t('continueAsGuest')}
                    </button>
                  )}
                </form>

                <div className="or-divider"><span /><span>{t('or')}</span><span /></div>

                <button className="outline-button google-auth-button" type="button" onClick={onGoogleSignIn} disabled={loading}>
                  {loading ? <span className="auth-spinner auth-spinner--dark" aria-hidden="true" /> : <Icon name="google" size={19} />}
                  {t('continueWithGoogle')}
                </button>
                {!isSignUp && (
                  <button className="outline-button" type="button" onClick={() => onSwitchMode(isPhone ? 'password' : 'phone')} disabled={loading}>
                    <Icon name={isPhone ? 'mail' : 'phone'} size={18} />
                    {isPhone ? t('loginWithEmail') : t('loginWithPhone')}
                  </button>
                )}
                <button className="outline-button create-button" type="button" onClick={() => onToggleSignUp(!isSignUp)} disabled={loading}>
                  {isSignUp ? t('alreadyHaveAccount') : t('createAccount')} <Icon name="arrow" size={17} />
                </button>
              </>
            )}

            <p className="legal-note">{t('legalPrefix')} <a href="#terms">{t('terms')}</a> {t('and')} <a href="#privacy">{t('privacy')}</a>.</p>
          </div>
          <div className="mobile-footer">{t('mobileFooter')}</div>
        </div>
      </section>
    </main>
  )
}
