import { useEffect } from 'react'
import { supabase } from '../lib/supabase.js'
import { removeActivity } from '../lib/activityStore.js'
import { removeClinicalLog } from '../lib/clinicalLogsStore.js'
import { HISTORY_UNDO_EVENT, finishRemovals, nextRemovalAt } from '../lib/historyRemoval.js'
import { removeDeviceCopies } from './historyStore.js'

const RETRY_MS = 5 * 60_000

function offThisDevice({ id, kind, at, logId }) {
  const photos = logId ? removeDeviceCopies(logId, { type: kind, at }) : []
  if (logId) removeClinicalLog(logId)
  removeActivity(id)
  return photos
}

/** Mounted with the app: what was deleted from History is really removed when its minute is over. */
export function useFinishRemovals(userId = '') {
  useEffect(() => {
    let timer = 0
    let busy = false
    let active = true
    const plan = (wait) => {
      window.clearTimeout(timer)
      const at = nextRemovalAt({ userId })
      if (active && at !== null) timer = window.setTimeout(run, Math.max(wait, at - Date.now() + 100))
    }
    async function run() {
      if (busy) return
      busy = true
      const left = await finishRemovals({ client: supabase, userId, device: offThisDevice }).catch(() => 1)
      busy = false
      plan(left ? RETRY_MS : 0)
    }
    const onChange = () => { if (!busy) plan(0) }
    run()
    window.addEventListener(HISTORY_UNDO_EVENT, onChange)
    window.addEventListener('online', run)
    return () => {
      active = false
      window.clearTimeout(timer)
      window.removeEventListener(HISTORY_UNDO_EVENT, onChange)
      window.removeEventListener('online', run)
    }
  }, [userId])
}
