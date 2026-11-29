import Icon from './components/Icon.jsx'
import { USER_ROLES, useUser } from './context/user-context.js'
import { useLanguage } from './context/useLanguage.js'
import './OnboardingScreen.css'

const roleOptions = [
  {
    role: 'FARMER',
    icon: 'bird',
    titleKey: 'onboardingFarmerTitle',
    descriptionKey: 'onboardingFarmerDescription',
  },
  {
    role: 'VET_STUDENT',
    icon: 'graduationCap',
    titleKey: 'onboardingStudentTitle',
    descriptionKey: 'onboardingStudentDescription',
  },
  {
    role: 'INTERN_VET',
    icon: 'userCheck',
    titleKey: 'onboardingInternTitle',
    descriptionKey: 'onboardingInternDescription',
  },
  {
    role: 'REGISTERED_VET',
    icon: 'stethoscope',
    titleKey: 'onboardingVetTitle',
    descriptionKey: 'onboardingVetDescription',
  },
]

export default function OnboardingScreen({ onRoleSelected }) {
  const { setRole, isDevMode } = useUser()
  const { t } = useLanguage()

  function chooseRole(selectedRole) {
    if (!USER_ROLES.includes(selectedRole)) return
    if (isDevMode) {
      setRole(selectedRole)
    }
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
          <span className="onboarding-step">{t('antibiotics.onboardingStep')}</span>
        </header>

        <div className="onboarding-intro">
          <span className="onboarding-kicker"><Icon name="spark" size={14} /> {t('antibiotics.onboardingKicker')}</span>
          <h1 id="onboarding-title">{t('antibiotics.onboardingTitle')}</h1>
          <p>{t('antibiotics.onboardingDescription')}</p>
        </div>

        <div className="onboarding-role-grid">
          {roleOptions.map(({ role, icon, titleKey, descriptionKey }) => (
            <button
              className="onboarding-role-card dark:text-gray-100 dark:border-gray-600 dark:hover:bg-gray-700 dark:focus:bg-gray-700"
              type="button"
              key={role}
              onClick={() => chooseRole(role)}
            >
              <span className="onboarding-role-icon"><Icon name={icon} size={24} /></span>
              <span className="onboarding-role-copy">
                <strong>{t(`antibiotics.${titleKey}`)}</strong>
                <span>{t(`antibiotics.${descriptionKey}`)}</span>
              </span>
              <span className="onboarding-role-arrow" aria-hidden="true"><Icon name="arrow" size={17} /></span>
            </button>
          ))}
        </div>

        <p className="onboarding-footer"><Icon name="shield" size={15} /> {t('antibiotics.onboardingFooter')}</p>
        <p className="onboarding-vision"><strong>{t('ultimateVisionLabel')}</strong> &lsquo;{t('antibiotics.ultimateVisionPlain')}&rsquo;</p>
      </section>
    </main>
  )
}
