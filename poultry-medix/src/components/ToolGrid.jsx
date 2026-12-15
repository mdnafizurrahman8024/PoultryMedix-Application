import { ArrowUpRight } from 'lucide-react'
import './ToolGrid.css'

/**
 * Home tool grid: 2 columns on phones, 3 on tablets, 4 on wide desktop.
 * Each tile: { id, Icon, title, subtitle, onClick, accent?, badge?, tone? ('danger' | 'warning') }.
 * accent colours the card (tint, border, icon tile, pill). The Android app has the same grid
 * (lib/widgets/tool_grid.dart) with the same ids, order and accents (lib/homeTools.js).
 */
export default function ToolGrid({ tiles, label }) {
  return (
    <ul className="pm-tool-grid" aria-label={label}>
      {tiles.map(({ id, Icon, title, subtitle, onClick, accent, badge, tone }, index) => (
        <li key={id} style={{ '--pm-tool-i': index }}>
          <button
            type="button"
            className="pm-tool-card"
            data-tool={id}
            style={accent ? { '--pm-tool-accent': accent } : undefined}
            onClick={onClick}
          >
            <span className="pm-tool-card__top">
              <span className="pm-tool-card__icon"><Icon size={22} strokeWidth={2} aria-hidden="true" /></span>
              {badge ? <span className={`pm-tool-card__badge${tone ? ` is-${tone}` : ''}`}>{badge}</span> : null}
            </span>
            <span className="pm-tool-card__title">{title}</span>
            <span className="pm-tool-card__sub">{subtitle}</span>
            <ArrowUpRight className="pm-tool-card__arrow" size={16} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}
