import Icon from './Icon.jsx'
import { useLanguage } from '../context/useLanguage.js'
import { PRANI_EMAIL, PRANI_SITE, praniMail, praniPage, verifyStateOf } from '../lib/praniMedix.js'
import './PraniMedixBrand.css'

/** PraniMedix emblem + wordmark (the parent brand of PoultryMedix). */
export function PraniMark({ size = 30 }) {
  return (
    <span className="prani-mark">
      <img src="/images/pranimedix.png" alt="" width={size} height={size} />
      <span className="prani-word">Prani<span>Medix</span></span>
    </span>
  )
}

function Out({ href, className, children }) {
  const mail = href.startsWith('mailto:')
  return <a className={className} href={href} {...(mail ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>{children}</a>
}

/** "Terms · Privacy · pranimedix.app (· e-mail)" line for the first page and the footer. */
export function PraniLinks({ withEmail = false }) {
  const { t, language } = useLanguage()
  return (
    <nav className="prani-links" aria-label="PraniMedix">
      <Out href={praniPage('/terms/', language)}>{t('pmTermsShort')}</Out>
      <Out href={praniPage('/privacy/', language)}>{t('pmPrivacyShort')}</Out>
      <Out href={praniPage('/', language)}>{PRANI_SITE}</Out>
      {withEmail && <Out href={praniMail()}>{PRANI_EMAIL}</Out>}
    </nav>
  )
}

/** Footer line: "PoultryMedix · an app by PraniMedix" and the links. */
export function PraniFooter() {
  const { t } = useLanguage()
  return (
    <div className="prani-footer">
      <span className="prani-footer-line"><img src="/images/pranimedix.png" alt="" width="26" height="26" />PoultryMedix · {t('pmOneApp')}</span>
      <PraniLinks withEmail />
    </div>
  )
}

const VERIFY = { verified: ['shield', 'pmVerified'], pending: ['history', 'pmPending'], rejected: ['close', 'pmRejected'] }

/** Verified / waiting / not verified. Nothing for farmers. */
export function VerifyChip({ role, profile }) {
  const { t } = useLanguage()
  const state = verifyStateOf(role, profile)
  if (!VERIFY[state]) return null
  const [icon, key] = VERIFY[state]
  return <span className={`prani-verify is-${state}`}><Icon name={icon} size={14} />{t(key)}</span>
}

/** Settings groups shared by every role: terms, privacy, deletion, and the PraniMedix contact. */
export function PraniSettings({ onPrivacy }) {
  const { t, language } = useLanguage()
  return (
    <>
      <section className="settings-group">
        <h3>{t('pmSecLegal')}</h3>
        <div className="settings-list">
          <Out className="settings-row" href={praniPage('/terms/', language)}><Icon name="file" size={18} /><span>{t('pmTerms')}</span><Icon name="arrow" size={15} /></Out>
          <button className="settings-row" type="button" onClick={onPrivacy}><Icon name="shield" size={18} /><span>{t('pmPrivacy')}</span><Icon name="arrow" size={15} /></button>
          <Out className="settings-row" href={praniPage('/delete-account/', language)}><Icon name="user" size={18} /><span>{t('pmDeleteAccount')}</span><Icon name="arrow" size={15} /></Out>
        </div>
      </section>
      <section className="settings-group">
        <h3>PraniMedix</h3>
        <div className="settings-list">
          <div className="settings-row settings-row--brand">
            <img src="/images/pranimedix.png" alt="" width="48" height="48" />
            <span><span className="prani-word">Prani<span>Medix</span></span><small>{t('pmTagline')}</small></span>
          </div>
          <Out className="settings-row" href={praniPage('/', language)}><Icon name="globe" size={18} /><span>{PRANI_SITE}</span><Icon name="arrow" size={15} /></Out>
          <Out className="settings-row" href={praniMail()}><Icon name="mail" size={18} /><span>{PRANI_EMAIL}</span><Icon name="arrow" size={15} /></Out>
        </div>
      </section>
      <p className="settings-foot">PoultryMedix · {t('pmOneApp')}</p>
    </>
  )
}
