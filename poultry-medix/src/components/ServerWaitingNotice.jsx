import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import { onServerWaiting } from '../lib/aiServer.js'
import { useLanguage } from '../context/useLanguage.js'

/** Shown over any screen while an AI request waits for the sleeping server to start. */
export default function ServerWaitingNotice() {
  const { t } = useLanguage()
  const [waiting, setWaiting] = useState(false)
  useEffect(() => onServerWaiting(setWaiting), [])
  if (!waiting) return null
  return (
    <p className="pmx-server-waiting" role="status">
      <Clock size={16} aria-hidden="true" /> {t('aiServerWaking')}
    </p>
  )
}
