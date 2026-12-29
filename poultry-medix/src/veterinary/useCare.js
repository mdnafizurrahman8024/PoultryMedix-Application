import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { ACTIVITY_UPDATED_EVENT, readActivity } from '../lib/activityStore.js'
import {
  CARE_EVENT, careCards, carePromptText, carePrompts, careReminder, createCareApi, fetchVetRatings, followupsOn, readPutAside, sendWaitingAnswers,
} from '../lib/careFollowup.js'
import { createLocalVetSlotsStore } from '../lib/localVetSlots.js'
import { toLocaleDigits } from '../lib/doctorsStore.js'
import { showSystemNotification } from './callRoomHelpers.js'

/** The follow-up functions for this account, or the Dev Guest's own store; null for a visitor. */
export function useCareApi({ userId = '', isDevGuest = false }) {
  return useMemo(() => {
    if (isDevGuest) return createCareApi({ isDevGuest, local: createLocalVetSlotsStore({ seedVetIds: [] }) })
    return userId ? createCareApi({ client: supabase }) : null
  }, [userId, isDevGuest])
}

const CHECK_EVERY_MS = 10 * 60_000

/** The cards of the days of care, the question that is open now (or null) and what to remind of, read again on focus, every ten minutes and after an answer. */
export function useCarePrompt({ api, t, language }) {
  const [state, setState] = useState({ cards: [], prompt: null, notify: null, asking: true, at: 0 })
  useEffect(() => {
    let active = true
    let consults = []
    const show = () => {
      if (!active) return
      const now = Date.now()
      const on = followupsOn()
      const prompt = carePrompts({ consults, activity: readActivity(), put: readPutAside(), on, now })[0] || null
      const notify = careReminder({ consults, on, now }) || prompt
      setState({ cards: careCards(consults, now), prompt, notify, asking: on, at: now })
      if (notify && notify.type !== 'rate' && document.visibilityState === 'hidden') {
        const text = carePromptText(notify, { t, isBn: language === 'bn', digits: (n) => toLocaleDigits(n, language), nowMs: now })
        showSystemNotification(text.title, text.body, { tag: `pmx-care-${notify.key}` })
      }
    }
    const read = async () => {
      if (api) {
        await sendWaitingAnswers(api)
        const res = await api.mine()
        if (res.ok) consults = res.rows
      }
      show()
    }
    const quietly = () => { read().catch(show) }
    quietly()
    const timer = window.setInterval(quietly, CHECK_EVERY_MS)
    window.addEventListener('focus', quietly)
    window.addEventListener(CARE_EVENT, quietly)
    window.addEventListener(ACTIVITY_UPDATED_EVENT, show)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', quietly)
      window.removeEventListener(CARE_EVENT, quietly)
      window.removeEventListener(ACTIVITY_UPDATED_EVENT, show)
    }
  }, [api, t, language])
  return state
}

/** Totals of every vet with a rating, read once per page visit. */
export function useVetRatings({ isDevGuest = false, revision = 0 } = {}) {
  const [ratings, setRatings] = useState({})
  useEffect(() => {
    let active = true
    fetchVetRatings({ client: supabase, isDevGuest, local: isDevGuest ? createLocalVetSlotsStore({ seedVetIds: [] }) : null }).then((r) => { if (active) setRatings(r) })
    return () => { active = false }
  }, [isDevGuest, revision])
  return ratings
}
