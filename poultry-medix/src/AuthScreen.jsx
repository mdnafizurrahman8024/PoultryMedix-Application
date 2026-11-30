import { useState } from 'react'
import { ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, MailCheck } from 'lucide-react'
import Icon from './components/Icon.jsx'
import ThemeToggle from './components/ThemeToggle.jsx'
import AuthRoleFields from './components/AuthRoleFields.jsx'
import {
  parsePhoneOrEmailIdentity,
  sanitizeSixDigitOtp,
  validatePasswordStrengthAndMatch,
} from './lib/roleAccessControl.js'

function BrandMark({ compact = false }) {
  return (
    <img className={`brand-mark${compact ? ' brand-mark--compact' : ''}`} src="/images/logo.png" alt="" />
  )
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  minLength,
  required = true,
  t,
}) {
  const [visible, setVisible] = useState(false)

  return (
    <>
      <label className="field-label field-label--spaced" htmlFor={id}>{label}</label>
      <div className="input-wrap pmx-password-wrap">
        <Icon name="lock" size={19} />
        <input
          className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={minLength}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required={required}
        />
        <button
          type="button"
          className="pmx-password-eye-btn"
          aria-label={visible ? t('authHidePassword') : t('authShowPassword')}
          aria-pressed={visible}
          onClick={() => setVisible((prev) => !prev)}
        >
          {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
    </>
  )
}

export default function AuthScreen({
  language,
  setLanguage,
  selectedRole,
  onBackToWelcomeGate,
  authFlowView = 'credentials',
  onSetAuthFlowView,
  isSignUp,
  onToggleSignUp,
  identity,
  onIdentityChange,
  password,
  onPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  otpEmail,
  onOtpEmailChange,
  otpCode,
  onOtpCodeChange,
  emailOtpSent,
  recoveryEmail,
  onRecoveryEmailChange,
  newPassword,
  onNewPasswordChange,
  confirmNewPassword,
  onConfirmNewPasswordChange,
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
  loading,
  isDevMode,
  postLoginOnboarding = false,
  onSubmit,
  onSendEmailOtp,
  onVerifyEmailOtp,
  onResendSignupOtp,
  onRequestPasswordReset,
  onVerifyRecoveryOtp,
  onUpdateRecoveryPassword,
  onCompleteOnboarding,
  onGoogleSignIn,
  onContinueAsGuest,
  onSignOutOnboarding,
  t,
}) {
  const parsedSignupIdentity = isSignUp ? parsePhoneOrEmailIdentity(identity) : { mode: 'invalid' }
  const showBackupPhone = postLoginOnboarding || parsedSignupIdentity.mode !== 'phone'

  const signupPwdStatus = isSignUp && (password || confirmPassword)
    ? validatePasswordStrengthAndMatch({ password, confirmPassword, minLength: 6, requireConfirm: true })
    : null
  const resetPwdStatus = authFlowView === 'recovery_set_password' && (newPassword || confirmNewPassword)
    ? validatePasswordStrengthAndMatch({ password: newPassword, confirmPassword: confirmNewPassword, minLength: 6, requireConfirm: true })
    : null

  function renderHeadingCopy() {
    if (postLoginOnboarding) {
      return {
        kicker: t('authOnboardingKicker'),
        title: t('authOnboardingTitle'),
        desc: t('authOnboardingDescription'),
      }
    }
    if (authFlowView === 'email_otp') {
      return {
        kicker: t('authEmailOtpKicker'),
        title: t('authEmailOtpTitle'),
        desc: t('authEmailOtpDescription'),
      }
    }
    if (authFlowView === 'verify_signup_otp') {
      return {
        kicker: t('authEmailVerifyKicker'),
        title: t('authEmailVerifyTitle'),
        desc: t('authEmailVerifyDescription'),
      }
    }
    if (authFlowView === 'forgot_request' || authFlowView === 'forgot_verify_otp') {
      return {
        kicker: t('authForgotKicker'),
        title: t('authForgotTitle'),
        desc: authFlowView === 'forgot_verify_otp' ? t('authForgotVerifyDesc') : t('authForgotDesc'),
      }
    }
    if (authFlowView === 'recovery_set_password') {
      return {
        kicker: t('authResetKicker'),
        title: t('authResetTitle'),
        desc: t('authResetDesc'),
      }
    }
    if (isSignUp) {
      return {
        kicker: t('authSignUpKicker'),
        title: t('authSignUpTitle'),
        desc: t('authSignUpDescription'),
      }
    }
    return {
      kicker: t('welcomeKicker'),
      title: t('welcomeTitle'),
      desc: t('welcomeDescription'),
    }
  }

  const heading = renderHeadingCopy()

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
        <div className="pmx-auth-stack pmx-auth-stack--focused">
          <div className="login-card bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700">
            <div className="login-card-header flex justify-between items-center w-full p-4">
              <a className="login-card-brand" href="#home" aria-label={t('brand')}>
                <BrandMark compact />
                <span>Poultry<span className="brand-accent">Medix</span></span>
              </a>
              <div className="login-card-actions flex items-center gap-3">
                <ThemeToggle />
                <div className="pmx-bilingual-switch" role="group" aria-label={t('language')}>
                  <button
                    type="button"
                    className={`pmx-lang-btn${language === 'en' ? ' is-active' : ''}`}
                    aria-pressed={language === 'en'}
                    onClick={() => setLanguage('en')}
                  >
                    EN
                  </button>
                  <span className="pmx-lang-sep" aria-hidden="true">|</span>
                  <button
                    type="button"
                    className={`pmx-lang-btn${language === 'bn' ? ' is-active' : ''}`}
                    aria-pressed={language === 'bn'}
                    onClick={() => setLanguage('bn')}
                  >
                    বাংলা
                  </button>
                </div>
              </div>
            </div>

            <img src="/images/logo.png" alt="PoultryMedix" className="h-14 w-auto mx-auto mb-4 drop-shadow-md" />

            <div className="card-heading">
              <div className="welcome-kicker">{heading.kicker}</div>
              <h2>{heading.title}</h2>
              <p>{heading.desc}</p>
            </div>

            {authFlowView === 'credentials' && (
              <div className="pmx-selected-role-pill">
                <div className="pmx-selected-role-pill-meta">
                  <span className="pmx-selected-role-pill-label">{t('authSelectedModePrefix')}:</span>
                  <strong>{t(`roleOptions.${selectedRole}`)}</strong>
                </div>
                <button
                  type="button"
                  className="pmx-change-role-link"
                  onClick={onBackToWelcomeGate}
                >
                  {t('authChangeRoleBtn')}
                </button>
              </div>
            )}

            {postLoginOnboarding ? (
              <form className="login-form dark:text-gray-100" onSubmit={onCompleteOnboarding}>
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
                  onPreferredLanguageChange={setLanguage}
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
            ) : authFlowView === 'recovery_set_password' ? (
              <form className="login-form dark:text-gray-100" onSubmit={onUpdateRecoveryPassword}>
                <PasswordField
                  id="recovery-new-password"
                  label={t('authNewPasswordLabel')}
                  value={newPassword}
                  onChange={onNewPasswordChange}
                  placeholder={t('passwordMinimumHint')}
                  autoComplete="new-password"
                  minLength={6}
                  t={t}
                />
                <PasswordField
                  id="recovery-confirm-password"
                  label={t('authConfirmNewPasswordLabel')}
                  value={confirmNewPassword}
                  onChange={onConfirmNewPasswordChange}
                  placeholder={t('authConfirmPasswordPlaceholder')}
                  autoComplete="new-password"
                  minLength={6}
                  t={t}
                />

                {resetPwdStatus && (
                  <p
                    className={`pmx-pwd-match-note ${resetPwdStatus.ok ? 'is-match' : 'is-mismatch'}`}
                    role={resetPwdStatus.ok ? 'status' : 'alert'}
                  >
                    {resetPwdStatus.ok ? <CheckCircle2 size={14} aria-hidden="true" /> : null}
                    {resetPwdStatus.ok ? t('authPasswordsMatchBadge') : t(resetPwdStatus.errorKey)}
                  </p>
                )}

                {status.key && (
                  <p className={`status-message status-${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>
                    {t(status.key)}
                  </p>
                )}

                <button className="primary-button" type="submit" disabled={loading || !resetPwdStatus?.ok}>
                  {loading ? <><span className="auth-spinner" aria-hidden="true" />{t('pleaseWait')}</> : t('authSetNewPasswordBtn')}
                  {!loading && <Icon name="arrow" size={18} />}
                </button>

                <button className="outline-button" type="button" onClick={() => onSetAuthFlowView('credentials')} disabled={loading}>
                  <ArrowLeft size={16} aria-hidden="true" />
                  {t('authBackToSignInBtn')}
                </button>
              </form>
            ) : authFlowView === 'forgot_request' || authFlowView === 'forgot_verify_otp' ? (
              <form
                className="login-form dark:text-gray-100"
                onSubmit={authFlowView === 'forgot_verify_otp' ? onVerifyRecoveryOtp : onRequestPasswordReset}
              >
                <label className="field-label field-label--spaced" htmlFor="recovery-email">{t('email')}</label>
                <div className="input-wrap">
                  <Icon name="mail" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="recovery-email"
                    type="email"
                    autoComplete="email"
                    placeholder={t('emailPlaceholder')}
                    value={recoveryEmail}
                    onChange={(event) => onRecoveryEmailChange(event.target.value)}
                    required
                  />
                </div>

                {authFlowView === 'forgot_verify_otp' && (
                  <>
                    <label className="field-label field-label--spaced" htmlFor="recovery-otp">{t('authSixDigitCodeLabel')}</label>
                    <div className="input-wrap">
                      <KeyRound size={18} />
                      <input
                        className="pmx-otp-code-input dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                        id="recovery-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        pattern="\d{6}"
                        placeholder={t('authSixDigitCodePlaceholder')}
                        value={otpCode}
                        onChange={(event) => onOtpCodeChange(sanitizeSixDigitOtp(event.target.value))}
                        required
                      />
                    </div>
                  </>
                )}

                {status.key && (
                  <p className={`status-message status-${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>
                    {t(status.key)}
                  </p>
                )}

                <button className="primary-button" type="submit" disabled={loading}>
                  {loading
                    ? <><span className="auth-spinner" aria-hidden="true" />{t('pleaseWait')}</>
                    : authFlowView === 'forgot_verify_otp'
                      ? t('authVerifyRecoveryCodeBtn')
                      : t('authSendRecoveryCodeBtn')}
                  {!loading && <Icon name="arrow" size={18} />}
                </button>

                {authFlowView === 'forgot_verify_otp' && (
                  <button className="outline-button" type="button" onClick={onRequestPasswordReset} disabled={loading}>
                    {t('authResendSixDigitBtn')}
                  </button>
                )}

                <button className="outline-button" type="button" onClick={() => onSetAuthFlowView('credentials')} disabled={loading}>
                  <ArrowLeft size={16} aria-hidden="true" />
                  {t('authBackToSignInBtn')}
                </button>
              </form>
            ) : authFlowView === 'email_otp' || authFlowView === 'verify_signup_otp' ? (
              <form
                className="login-form dark:text-gray-100"
                onSubmit={authFlowView === 'verify_signup_otp' || emailOtpSent ? onVerifyEmailOtp : onSendEmailOtp}
              >
                <label className="field-label field-label--spaced" htmlFor="otp-email">{t('email')}</label>
                <div className="input-wrap">
                  <Icon name="mail" size={19} />
                  <input
                    className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                    id="otp-email"
                    type="email"
                    autoComplete="email"
                    disabled={authFlowView === 'verify_signup_otp'}
                    placeholder={t('emailPlaceholder')}
                    value={otpEmail}
                    onChange={(event) => onOtpEmailChange(event.target.value)}
                    required
                  />
                </div>

                {(authFlowView === 'verify_signup_otp' || emailOtpSent) && (
                  <>
                    <label className="field-label field-label--spaced" htmlFor="email-otp-code">{t('authSixDigitCodeLabel')}</label>
                    <div className="input-wrap">
                      <MailCheck size={18} />
                      <input
                        className="pmx-otp-code-input dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                        id="email-otp-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        pattern="\d{6}"
                        placeholder={t('authSixDigitCodePlaceholder')}
                        value={otpCode}
                        onChange={(event) => onOtpCodeChange(sanitizeSixDigitOtp(event.target.value))}
                        required
                      />
                    </div>
                  </>
                )}

                {status.key && (
                  <p className={`status-message status-${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>
                    {t(status.key)}
                  </p>
                )}

                <button className="primary-button" type="submit" disabled={loading}>
                  {loading
                    ? <><span className="auth-spinner" aria-hidden="true" />{t('pleaseWait')}</>
                    : authFlowView === 'verify_signup_otp' || emailOtpSent
                      ? t('authVerifySixDigitCodeBtn')
                      : t('authSendSixDigitCodeBtn')}
                  {!loading && <Icon name="arrow" size={18} />}
                </button>

                {(authFlowView === 'verify_signup_otp' || emailOtpSent) && (
                  <button
                    className="outline-button"
                    type="button"
                    onClick={authFlowView === 'verify_signup_otp' ? onResendSignupOtp : onSendEmailOtp}
                    disabled={loading}
                  >
                    {t('authResendSixDigitBtn')}
                  </button>
                )}

                <button className="outline-button" type="button" onClick={() => onSetAuthFlowView('credentials')} disabled={loading}>
                  <ArrowLeft size={16} aria-hidden="true" />
                  {t('authBackToSignInBtn')}
                </button>
              </form>
            ) : (
              <>
                <form className="login-form dark:text-gray-100" onSubmit={onSubmit}>
                  <label className="field-label field-label--spaced" htmlFor="identity">
                    {t('phoneOrEmail')}
                  </label>
                  <div className="input-wrap">
                    <Icon name="user" size={19} />
                    <input
                      className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
                      id="identity"
                      type="text"
                      autoComplete="username"
                      placeholder={t('identityPlaceholder')}
                      value={identity}
                      onChange={(event) => onIdentityChange(event.target.value)}
                      required
                    />
                  </div>
                  <p className="pmx-field-hint">{t('authPhoneInstantLoginHint')}</p>

                  <PasswordField
                    id="password"
                    label={t('password')}
                    value={password}
                    onChange={onPasswordChange}
                    placeholder={isSignUp ? t('passwordMinimumHint') : t('passwordPlaceholder')}
                    autoComplete={isSignUp ? 'new-password' : 'current-password'}
                    minLength={isSignUp ? 6 : undefined}
                    t={t}
                  />

                  {isSignUp && (
                    <>
                      <PasswordField
                        id="confirm-password"
                        label={t('authConfirmPasswordLabel')}
                        value={confirmPassword}
                        onChange={onConfirmPasswordChange}
                        placeholder={t('authConfirmPasswordPlaceholder')}
                        autoComplete="new-password"
                        minLength={6}
                        t={t}
                      />

                      {signupPwdStatus && (
                        <p
                          className={`pmx-pwd-match-note ${signupPwdStatus.ok ? 'is-match' : 'is-mismatch'}`}
                          role={signupPwdStatus.ok ? 'status' : 'alert'}
                        >
                          {signupPwdStatus.ok ? <CheckCircle2 size={14} aria-hidden="true" /> : null}
                          {signupPwdStatus.ok ? t('authPasswordsMatchBadge') : t(signupPwdStatus.errorKey)}
                        </p>
                      )}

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
                        onPreferredLanguageChange={setLanguage}
                        t={t}
                      />
                    </>
                  )}

                  {!isSignUp && (
                    <div className="form-options">
                      <label className="check-row remember-row">
                        <input type="checkbox" checked={remember} onChange={(event) => onRememberChange(event.target.checked)} />
                        <span className="custom-checkbox"><Icon name="check" size={13} /></span>
                        <span>{t('remember')}</span>
                      </label>
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => {
                          if (identity.includes('@')) onRecoveryEmailChange(identity.trim())
                          onOtpCodeChange('')
                          onSetAuthFlowView('forgot_request')
                        }}
                      >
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

                  <button
                    className="primary-button"
                    type="submit"
                    disabled={loading || Boolean(isSignUp && signupPwdStatus && !signupPwdStatus.ok)}
                  >
                    {loading
                      ? <><span className="auth-spinner" aria-hidden="true" />{t('pleaseWait')}</>
                      : isSignUp
                        ? t('createAccount')
                        : t('signIn')}
                    {!loading && <Icon name="arrow" size={18} />}
                  </button>

                  {isDevMode && !isSignUp && (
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
                  <button
                    className="outline-button"
                    type="button"
                    onClick={() => {
                      if (identity.includes('@')) onOtpEmailChange(identity.trim())
                      onOtpCodeChange('')
                      onSetAuthFlowView('email_otp')
                    }}
                    disabled={loading}
                  >
                    <MailCheck size={17} aria-hidden="true" />
                    {t('authSignInWithEmailOtpBtn')}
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
