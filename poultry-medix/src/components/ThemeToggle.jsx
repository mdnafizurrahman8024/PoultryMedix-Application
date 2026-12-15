import Icon from './Icon.jsx'
import { useLanguage } from '../context/useLanguage.js'
import { useTheme } from '../context/theme-context.js'

const options = [
  { mode: 'light', icon: 'sun', label: 'themeLight' },
  { mode: 'dark', icon: 'moon', label: 'themeDark' },
  { mode: 'system', icon: 'monitor', label: 'themeSystem' },
]

/**
 * Light / dark / system switch. compact: one header icon that flips between light and dark (the
 * icon shows the theme it switches to); the full three-way switch stays in the menu.
 */
export default function ThemeToggle({ compact = false, className = '' }) {
  const { theme, resolvedTheme, setTheme } = useTheme()
  const { t } = useLanguage()

  if (compact) {
    const next = resolvedTheme === 'dark' ? 'light' : 'dark'
    const label = t(next === 'dark' ? 'themeDark' : 'themeLight')
    return (
      <button
        className={`header-theme-trigger${className ? ` ${className}` : ''}`}
        type="button"
        title={label}
        aria-label={`${t('themePreference')}: ${label}`}
        onClick={() => setTheme(next)}
      >
        <Icon name={next === 'dark' ? 'moon' : 'sun'} size={18} />
      </button>
    )
  }

  return (
    <div className="theme-toggle" role="group" aria-label={t('themePreference')}>
      {options.map(({ mode, icon, label }) => (
        <button
          className="theme-toggle-option"
          type="button"
          key={mode}
          title={t(label)}
          aria-label={t(label)}
          aria-pressed={theme === mode}
          onClick={() => setTheme(mode)}
        >
          <Icon name={icon} size={15} />
        </button>
      ))}
    </div>
  )
}
