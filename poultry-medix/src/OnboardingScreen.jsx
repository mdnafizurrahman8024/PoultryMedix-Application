import Icon from './components/Icon.jsx'
import ThemeToggle from './components/ThemeToggle.jsx'
import { PraniLinks, PraniMark } from './components/PraniMedixBrand.jsx'
import { USER_ROLES, useUser } from './context/user-context.js'
import { useLanguage } from './context/useLanguage.js'
import { savePendingOAuthRole } from './lib/roleAccessControl.js'
import { isLocalDevGuestAllowed } from './lib/devAccess.js'
import './OnboardingScreen.css'

const WELCOME_ROLES = [
  ['FARMER', 'bird'],
  ['VET_STUDENT', 'graduationCap'],
  ['INTERN_VET', 'userCheck'],
  ['REGISTERED_VET', 'stethoscope'],
]

/**
 * First page: PoultryMedix under its parent brand PraniMedix, and the four roles to start with.
 * Student, intern and registered vet accounts are checked afterwards (same page on the phone).
 */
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
          <PraniMark size={34} />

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
          <img className="onboarding-logo" src="/images/logo.png" alt="" width="104" height="104" />
          <h1 className="onboarding-wordmark">Poultry<span>Medix</span></h1>
          <p>{t('pmFamilyLine')}</p>
        </div>

        <h2 className="onboarding-who" id="onboarding-title">{t('pmWho')}</h2>
        <div className="onboarding-role-grid">
          {WELCOME_ROLES.map(([role, icon]) => (
            <button className="onboarding-role-card" type="button" key={role} data-role={role} onClick={() => chooseRole(role)}>
              <span className="onboarding-role-icon"><Icon name={icon} size={22} /></span>
              <span className="onboarding-role-copy">
                <strong>{t(`pmRole_${role}`)}</strong>
                <span>{t(`pmRoleSub_${role}`)}</span>
              </span>
              {role !== 'FARMER' && <span className="onboarding-role-badge">{t('pmNeedsCheck')}</span>}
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
              {t('pmHaveAccount')}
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

        <PraniLinks />
      </section>
    </main>
  )
}
