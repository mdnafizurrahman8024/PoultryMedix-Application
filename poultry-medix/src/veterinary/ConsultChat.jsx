import { useCallback, useEffect, useRef, useState } from 'react'
import { MessageCircle, Send } from 'lucide-react'
import { CHAT_POLL_MS, MESSAGE_MAX, messageErrorKey } from '../lib/consultMessages.js'
import { messageText, slotLabel } from './callRoomHelpers.js'

/** Messages of one booking. Only the person who booked and the booked vet can open them. */
export default function ConsultChat({ callApi, bookingRef, otherName, t, language, onNews }) {
  const [chat, setChat] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const listRef = useRef(null)
  const newsRef = useRef(onNews)
  const lastId = chat?.messages.at(-1)?.id || 0

  useEffect(() => { newsRef.current = onNews }, [onNews])

  const load = useCallback(async () => {
    const res = await callApi.readMessages(bookingRef)
    if (res.ok) {
      setChat(res)
      setError((e) => (e === 'network' ? '' : e))
    } else setChat((c) => c || { ...res, messages: [] })
  }, [callApi, bookingRef])

  useEffect(() => {
    const run = () => { if (document.visibilityState !== 'hidden') load().catch(() => {}) }
    run()
    const stop = callApi.subscribeMessages((ref) => { if (!ref || ref === bookingRef) run() })
    const timer = window.setInterval(run, CHAT_POLL_MS)
    document.addEventListener('visibilitychange', run)
    return () => {
      stop()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [callApi, bookingRef, load])

  // Newest line in view; a moved or cancelled booking also changes the room around it.
  useEffect(() => {
    if (!lastId) return
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
    newsRef.current?.()
  }, [lastId])

  if (!chat || ['server_not_ready', 'not_found'].includes(chat.code)) return null
  if (!chat.ok) return <p className="pmx-call-note is-error" role="alert">{t(messageErrorKey(chat.code))}</p>

  async function send(event) {
    event.preventDefault()
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    setError('')
    const res = await callApi.sendMessage(bookingRef, body)
    setBusy(false)
    if (!res.ok) {
      setError(res.code)
      return
    }
    setText('')
    load().catch(() => {})
  }

  return (
    <section className="pmx-chat" data-consult-chat={bookingRef} aria-label={t('cmTitle')}>
      <h3><MessageCircle size={16} aria-hidden="true" />{t('cmTitle')}</h3>
      <p className="pmx-call-note">{t(chat.role === 'vet' ? 'cmHintVet' : 'cmHintUser')}</p>
      {chat.messages.length > 0 && (
        <ol ref={listRef} className="pmx-chat-list" aria-live="polite" tabIndex={0} aria-label={t('cmTitle')}>
          {chat.messages.map((m) => {
            const mine = m.fromVet === (chat.role === 'vet')
            return (
              <li key={m.id} className={m.kind !== 'text' ? 'is-event' : mine ? 'is-mine' : ''} data-message={m.kind}>
                <span className="pmx-chat-text">{messageText(m, t, language)}</span>
                <small>
                  {m.kind === 'text' && <>{mine ? t('cmYou') : otherName} · </>}
                  {slotLabel(m.at, language)}
                  {mine && m.kind === 'text' && m.read ? ` · ${t('cmSeen')}` : ''}
                </small>
              </li>
            )
          })}
        </ol>
      )}
      {chat.open ? (
        <form onSubmit={send}>
          <textarea
            value={text}
            rows={2}
            maxLength={MESSAGE_MAX}
            aria-label={t('cmWrite')}
            placeholder={t('cmWrite')}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(e) }}
          />
          <button type="submit" className="pmx-call-btn is-primary" data-action="send-message" disabled={busy || !text.trim()}>
            <Send size={16} aria-hidden="true" />{t('cmSend')}
          </button>
        </form>
      ) : <p className="pmx-call-note">{t('cmClosed')}</p>}
      {error && <p className="pmx-call-note is-error" role="alert">{t(messageErrorKey(error))}</p>}
    </section>
  )
}
