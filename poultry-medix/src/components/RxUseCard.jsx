import { useState } from 'react'
import { CheckCircle2, Circle } from 'lucide-react'
import { saveMedicineUse } from '../lib/ai.js'
import { parseRxUse, RX_USE_STATUSES } from '../lib/rxUse.js'
import './RxContextSheet.css'

/**
 * After a check made to treat birds: was the medicine given, for how many days, to how many birds.
 * A scan alone does not show use, so research counts only what is answered here. Same card as Android
 * RxUseCard (lib/features/rxscan/rx_use.dart). onAnswer also gets answers the database did not take,
 * for the history kept on this device.
 */
export default function RxUseCard({ medicines, recordId, t, onAnswer }) {
  const [status, setStatus] = useState('')
  const [picked, setPicked] = useState(() => new Set(medicines.length === 1 ? [0] : []))
  const [days, setDays] = useState({})
  const [birds, setBirds] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [done, setDone] = useState(false)

  async function send(nextStatus) {
    const use = parseRxUse({ status: nextStatus, birds, medicines: [...picked].sort((a, b) => a - b).map((index) => ({ index, days: days[index] })) })
    if (!use) {
      setMessage(t('rxUseInvalid'))
      return
    }
    setBusy(true)
    setMessage('')
    const reply = recordId ? await saveMedicineUse({ recordId, ...use }).catch(() => null) : null
    const saved = Boolean(reply?.saved)
    onAnswer?.(use)
    setBusy(false)
    setDone(saved)
    setMessage(t(saved ? 'rxUseSaved' : 'rxUseNotSaved'))
  }

  function choose(next) {
    setStatus(next)
    setMessage('')
    setDone(false)
    if (next !== 'given') send(next)
  }

  const toggle = (index) => {
    setDone(false)
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  return (
    <section className="rx-use" aria-labelledby="rx-use-title">
      <h5 id="rx-use-title">{t('rxUseTitle')}</h5>
      <p className="rx-use-hint">{t('rxUseHint')}</p>
      <div className="rx-use-choices" role="radiogroup" aria-labelledby="rx-use-title">
        {RX_USE_STATUSES.map((value) => {
          const selected = status === value
          return (
            <button key={value} type="button" role="radio" aria-checked={selected} disabled={busy} className={`rx-sheet-choice${selected ? ' is-selected' : ''}`} onClick={() => choose(value)}>
              {selected ? <CheckCircle2 size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}
              <span>{t(`rxUse_${value}`)}</span>
            </button>
          )
        })}
      </div>
      {status === 'given' && (
        <form onSubmit={(event) => { event.preventDefault(); send('given') }} noValidate>
          <span className="rx-sheet-label">{t('rxUseWhich')}</span>
          <ul className="rx-use-list">
            {medicines.slice(0, 12).map((drug, index) => {
              const name = drug.inputName || drug.tradeName || `${index + 1}`
              return (
                <li key={`${name}-${index}`}>
                  <label className="rx-sheet-check">
                    <input type="checkbox" checked={picked.has(index)} onChange={() => toggle(index)} />
                    <span>{drug.nameBn || name}</span>
                  </label>
                  {picked.has(index) && (
                    <label className="rx-use-number">
                      <input type="text" inputMode="numeric" maxLength={2} value={days[index] || ''} aria-label={`${name}: ${t('rxUseDays')}`} onChange={(event) => { setDone(false); setDays((prev) => ({ ...prev, [index]: event.target.value })) }} />
                      <span>{t('rxUseDays')}</span>
                    </label>
                  )}
                </li>
              )
            })}
          </ul>
          <label className="rx-use-number rx-use-birds">
            <span className="rx-sheet-label">{t('rxUseBirds')}</span>
            <input type="text" inputMode="numeric" maxLength={11} value={birds} onChange={(event) => { setDone(false); setBirds(event.target.value) }} />
          </label>
          {!done && <button type="submit" className="diagnosis-submit" disabled={busy}>{t('rxUseSave')}</button>}
        </form>
      )}
      {message && <p className={`rx-use-message${done ? ' is-done' : ''}`} role="status">{message}</p>}
    </section>
  )
}
