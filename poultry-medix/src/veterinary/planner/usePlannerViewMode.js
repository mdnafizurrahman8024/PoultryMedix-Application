import { useState } from 'react'

const storageKey = (scope) => `pmx.farmPlanner.view.${scope}`

/** Graphical / Text choice for one planner section, remembered on this device. */
export function readPlannerViewMode(scope) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'graphical'
    return window.localStorage.getItem(storageKey(scope)) === 'text' ? 'text' : 'graphical'
  } catch {
    return 'graphical'
  }
}

export function usePlannerViewMode(scope) {
  const [mode, setMode] = useState(() => readPlannerViewMode(scope))
  function update(next) {
    const value = next === 'text' ? 'text' : 'graphical'
    setMode(value)
    try {
      window.localStorage?.setItem(storageKey(scope), value)
    } catch {
      // Private browsing / storage full: the choice simply is not remembered.
    }
  }
  return [mode, update]
}
