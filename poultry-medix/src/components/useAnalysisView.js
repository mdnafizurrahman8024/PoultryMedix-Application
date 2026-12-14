import { useEffect, useState } from 'react'

// List / Chart choice for the Outbreak Map analyses: one choice for every section, kept on this device.
const STORAGE_KEY = 'pm-analysis-view'
const VIEW_EVENT = 'pm-analysis-view-change'

function readView() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'chart' ? 'chart' : 'list'
  } catch {
    return 'list'
  }
}

export function useAnalysisView() {
  const [view, setViewState] = useState(readView)
  useEffect(() => {
    const sync = () => setViewState(readView())
    window.addEventListener(VIEW_EVENT, sync)
    return () => window.removeEventListener(VIEW_EVENT, sync)
  }, [])
  const setView = (next) => {
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // private mode: the choice lasts for this page only
    }
    setViewState(next)
    window.dispatchEvent(new Event(VIEW_EVENT))
  }
  return [view, setView]
}
