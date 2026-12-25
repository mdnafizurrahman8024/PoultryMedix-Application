import { useEffect, useState } from 'react'

function isDarkTheme() {
  return typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'dark'
}

/** Follows the light / dark switch of the app. */
export function useDarkTheme() {
  const [dark, setDark] = useState(isDarkTheme)
  useEffect(() => {
    if (typeof MutationObserver !== 'function') return undefined
    const mo = new MutationObserver(() => setDark(isDarkTheme()))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
  }, [])
  return dark
}
