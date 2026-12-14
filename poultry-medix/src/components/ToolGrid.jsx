import './ToolGrid.css'

/**
 * Home tool grid (UI/UX audit §4): square-ish cards, 2 columns on phones, 3 on tablets, 4 on desktop.
 * Each tile: { id, Icon, title, subtitle, onClick, badge?, tone? ('danger' | 'warning') }.
 * The Android app has the same grid (lib/widgets/tool_grid.dart) with the same tiles and order.
 */
export default function ToolGrid({ tiles, label }) {
  return (
    <ul className="pm-tool-grid" aria-label={label}>
      {tiles.map(({ id, Icon, title, subtitle, onClick, badge, tone }) => (
        <li key={id}>
          <button type="button" className="pm-tool-card" data-tool={id} onClick={onClick}>
            <span className="pm-tool-card__top">
              <span className="pm-tool-card__icon"><Icon size={22} aria-hidden="true" /></span>
              {badge ? <span className={`pm-tool-card__badge${tone ? ` is-${tone}` : ''}`}>{badge}</span> : null}
            </span>
            <span className="pm-tool-card__title">{title}</span>
            <span className="pm-tool-card__sub">{subtitle}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
