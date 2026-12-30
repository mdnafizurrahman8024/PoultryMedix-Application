import { useState } from 'react'
import Icon from './Icon.jsx'

/** Manual sections, in reading order. Text keys: rm_<section>_title and rm_<section>_<role>. */
const SECTIONS = ['intro', 'account', 'rx_scan', 'drug_search', 'withdrawal', 'medlist', 'image_dx', 'audio_dx', 'outbreak', 'telemed', 'vetmap', 'after', 'followup', 'history', 'training', 'cases', 'rx_write', 'planner', 'shed3d', 'farmmap', 'mixed', 'pigeon', 'contribute', 'handbook', 'credit', 'forms', 'privacy']
const ROLES = ['farmer', 'student', 'intern', 'vet']
const APP_ROLE_TO_MANUAL = { FARMER: 'farmer', VET_STUDENT: 'student', INTERN_VET: 'intern', REGISTERED_VET: 'vet' }

/**
 * Built-in user manual, tailored by role (Farmer / Vet student / Intern vet / Registered vet),
 * in the app language. Opens on the signed-in role; any role's guide can be viewed.
 * Keep the same sections and keys in the Flutter app (lib/widgets/app_header.dart).
 */
export default function RoleManual({ t, role }) {
  const [manualRole, setManualRole] = useState(APP_ROLE_TO_MANUAL[role] || 'farmer')
  return (
    <section className="settings-block manual-block">
      <div className="settings-block-heading">
        <span className="settings-icon"><Icon name="book" size={17} /></span>
        <div><h3>{t('rmTitle')}</h3><p>{t('rmUpdated')}</p></div>
      </div>
      <div className="manual-role-picker" role="radiogroup" aria-label={t('rmRoleLabel')}>
        <span>{t('rmRoleLabel')}:</span>
        {ROLES.map((item) => (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={manualRole === item}
            className={`rx-context-chip${manualRole === item ? ' is-selected' : ''}`}
            onClick={() => setManualRole(item)}
          >
            {t(`rmRole_${item}`)}
          </button>
        ))}
      </div>
      {SECTIONS.map((section, index) => (
        <details className={`manual-item${section === 'audio_dx' ? ' is-disabled-feature' : ''}`} key={section} open={index === 0 || undefined}>
          <summary>{t(`rm_${section}_title`)}<Icon name="chevron" size={16} /></summary>
          <p>{t(`rm_${section}_${manualRole}`)}</p>
        </details>
      ))}
    </section>
  )
}
