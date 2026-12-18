import { useEffect, useRef } from 'react'
import { SLOT_REFRESH_MS } from '../lib/consultBooking.js'

/**
 * Keeps slot screens live: refresh on open, on every vet_slot_activity realtime event (or the Dev
 * Guest's local change event), on window focus / tab return and every 60 s while visible. Polling
 * keeps working when realtime is not available. Unsubscribes on leave.
 */
export function useSlotActivityRefresh(api, refresh, { enabled = true, key = '' } = {}) {
  const refreshRef = useRef(refresh)
  useEffect(() => {
    refreshRef.current = refresh
  })

  useEffect(() => {
    if (!enabled || !api) return undefined
    const run = () => {
      Promise.resolve()
        .then(() => refreshRef.current?.())
        .catch(() => {})
    }
    run()
    const unsubscribe = api.subscribe(run)
    const onVisible = () => {
      if (document.visibilityState === 'visible') run()
    }
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') run()
    }, SLOT_REFRESH_MS)
    return () => {
      unsubscribe()
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [api, enabled, key])
}
