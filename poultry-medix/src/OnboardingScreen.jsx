import Icon from './components/Icon.jsx'
import ThemeToggle from './components/ThemeToggle.jsx'
import { USER_ROLES, useUser } from './context/user-context.js'
import { useLanguage } from './context/useLanguage.js'
import { savePendingOAuthRole } from './lib/roleAccessControl.js'
import { isLocalDevGuestAllowed } from './lib/devAccess.js'
import './OnboardingScreen.css'

const WELCOME_ROLE_CARDS = [
  {
    role: 'FARMER',
    icon: 'bird',
    badgeKey: 'authModeFarmerBadge',
    titleKey: 'roleOptions.FARMER',
    summaryKey: 'authModeFarmerSummary',
  },
  {
    role: 'VET_STUDENT',
    icon: 'graduationCap',
    badgeKey: 'authModeStudentBadge',
    titleKey: 'roleOptions.VET_STUDENT',
    summaryKey: 'authModeStudentSummary',
  },
  {
    role: 'INTERN_VET',
    icon: 'userCheck',
    badgeKey: 'authModeInternBadge',
    titleKey: 'roleOptions.INTERN_VET',
    summaryKey: 'authModeInternSummary',
  },
  {
    role: 'REGISTERED_VET',
    icon: 'stethoscope',
    badgeKey: 'authModeVetBadge',
    titleKey: 'roleOptions.REGISTERED_VET',
    summaryKey: 'authModeVetSummary',
  },
]

export default function OnboardingScreen({
  onRoleSelected,
  onSignInRequested,
  onContinueAsGuest,
}) {
  const { setRole, canSwitchDevRole } = useUser()
  const { language, setLanguage, t } = useLanguage()

  function chooseRole(selectedRole) {
    if (!USER_ROLES.includes(selectedRole)) return
    if (canSwitchDevRole) {
      setRole(selectedRole)
    }
    savePendingOAuthRole(selectedRole)
    onRoleSelected?.(selectedRole)
  }

  return (
    <main className="onboarding-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white">
      <section className="onboarding-panel bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" aria-labelledby="onboarding-title">
        <header className="onboarding-header">
          <a className="onboarding-brand" href="#home" aria-label={t('brand')}>
            <img src="/images/logo.png" alt="" />
            <span>Poultry<span>Medix</span></span>
          </a>

          <div className="onboarding-header-actions">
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
        </header>

        <div className="onboarding-intro">
          <span className="onboarding-kicker">
            <Icon name="shield" size={14} />
            {t('antibiotics.onboardingKicker')}
          </span>
          <h1 id="onboarding-title">{t('antibiotics.onboardingTitle')}</h1>
          <p>{t('antibiotics.onboardingDescription')}</p>
        </div>

        <div className="onboarding-role-grid">
          {WELCOME_ROLE_CARDS.map(({ role, icon, badgeKey, titleKey, summaryKey }) => (
            <button
              className="onboarding-role-card dark:text-gray-100 dark:border-gray-600 dark:hover:bg-gray-700 dark:focus:bg-gray-700"
              type="button"
              key={role}
              onClick={() => chooseRole(role)}
            >
              <div className="onboarding-role-top">
                <span className="onboarding-role-icon"><Icon name={icon} size={22} /></span>
                <span className="onboarding-role-badge">{t(badgeKey)}</span>
              </div>
              <div className="onboarding-role-copy">
                <strong>{t(titleKey)}</strong>
                <span>{t(summaryKey)}</span>
              </div>
              <span className="onboarding-role-arrow" aria-hidden="true"><Icon name="arrow" size={16} /></span>
            </button>
          ))}
        </div>

        <div className="onboarding-quick-actions">
          {onSignInRequested && (
            <button
              type="button"
              className="onboarding-action-link"
              onClick={onSignInRequested}
            >
              {t('alreadyHaveAccount')}
              <Icon name="arrow" size={15} />
            </button>
          )}
          {onContinueAsGuest && (
            <button
              type="button"
              className="onboarding-guest-link"
              onClick={onContinueAsGuest}
            >
              {isLocalDevGuestAllowed() ? t('continueAsGuestDev') : t('continueAsGuest')}
            </button>
          )}
        </div>

        <p className="onboarding-vision">
          <strong>{t('ultimateVisionLabel')}</strong> &lsquo;{t('antibiotics.ultimateVisionPlain')}&rsquo;
        </p>
      </section>
    </main>
  )
}
