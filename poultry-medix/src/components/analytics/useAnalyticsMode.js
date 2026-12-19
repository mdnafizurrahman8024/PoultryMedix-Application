import { useEffect, useState } from 'react'

// Table / Plain vs Graphical analysis choice for AnalyticsView.jsx, kept on this device per screen id.
const MODE_PREFIX = 'pm-analytics-view:'
const MODE_EVENT = 'pm-analytics-view-change'

function readMode(id, fallback) {
  try {
    const saved = localStorage.getItem(MODE_PREFIX + id)
    return saved === 'graph' || saved === 'table' ? saved : fallback
  } catch {
    return fallback
  }
}

/** [mode, setMode] for one screen, kept on this device ('table' | 'graph'). */
export function useAnalyticsMode(id, fallback = 'table') {
  const [mode, setModeState] = useState(() => readMode(id, fallback))
  useEffect(() => {
    const sync = (event) => { if (!event?.detail || event.detail === id) setModeState(readMode(id, fallback)) }
    window.addEventListener(MODE_EVENT, sync)
    return () => window.removeEventListener(MODE_EVENT, sync)
  }, [id, fallback])
  const setMode = (next) => {
    try {
      localStorage.setItem(MODE_PREFIX + id, next)
    } catch {
      // private mode: the choice lasts for this page only
    }
    setModeState(next)
    window.dispatchEvent(new CustomEvent(MODE_EVENT, { detail: id }))
  }
  return [mode, setMode]
}
