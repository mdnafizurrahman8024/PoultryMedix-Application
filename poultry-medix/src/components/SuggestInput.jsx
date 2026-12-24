import { useId, useRef, useState } from 'react'
import './SuggestInput.css'

/**
 * A text field that suggests while typing. Anything typed is kept; picking a suggestion is optional.
 * suggest(text) → [{ key, label, sub, ...data }]. Arrow keys, Enter and Escape work.
 */
export default function SuggestInput({ value, onText, onPick, suggest, placeholder, disabled, id, inputProps = {} }) {
  const listId = useId()
  const boxRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const items = open && value ? suggest(value) : []

  function pick(item) {
    onPick(item)
    setOpen(false)
    setActive(-1)
  }

  function handleKey(event) {
    if (!items.length) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      pick(items[Math.max(active, 0)])
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="pm-suggest" ref={boxRef} onBlur={(event) => { if (!boxRef.current?.contains(event.relatedTarget)) setOpen(false) }}>
      <input
        {...inputProps}
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={items.length > 0}
        aria-controls={listId}
        aria-activedescendant={active >= 0 && items[active] ? `${listId}-${active}` : undefined}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => { onText(event.target.value); setOpen(true); setActive(-1) }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKey}
      />
      {items.length > 0 && (
        <ul className="pm-suggest__list" id={listId} role="listbox">
          {items.map((item, index) => (
            <li
              key={item.key}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? 'is-active' : ''}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => { event.preventDefault(); pick(item) }}
            >
              <span>{item.label}</span>
              {item.sub && <small>{item.sub}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
