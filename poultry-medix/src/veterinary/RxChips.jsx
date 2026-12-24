/** One line of tap-to-choose buttons. items: [{ key, label, selected, title }]. */
export default function RxChips({ label, items, onPick, disabled }) {
  if (!items.length) return null
  return (
    <div className="pmx-regimen-group">
      {label && <span className="pmx-regimen-label">{label}</span>}
      <div className="pmx-chip-strip" role="group" aria-label={label}>
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={disabled}
            aria-pressed={item.selected === undefined ? undefined : Boolean(item.selected)}
            className={`pmx-regimen-chip${item.selected ? ' is-selected' : ''}`}
            onClick={() => onPick(item)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  )
}
