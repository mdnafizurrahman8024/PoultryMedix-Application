import { ArrowUpRight } from 'lucide-react'
import { getToolBadgeColor } from '../lib/homeTools.js'
import './ToolGrid.css'

/**
 * Home tool grid: 2 columns on phones (< 600 px), 3 on tablets, 4 on desktop (>= 1024 px).
 * Each tile: { id, Icon, title, subtitle, onClick, badge?, tone? }. Every card uses the one
 * mint-emerald palette (lib/homeTools.js TOOL_PALETTE); only the icon badge takes the tool's muted
 * colour (TOOL_BADGE_COLORS, via --pm-tool-badge); tone 'alert' (or legacy 'danger' / 'warning')
 * turns the pill amber, which is only for alerts. The Android app has the same grid
 * (lib/widgets/tool_grid.dart) with the same ids and order.
 */
export default function ToolGrid({ tiles, label }) {
  return (
    <ul className="pm-tool-grid" aria-label={label}>
      {tiles.map(({ id, Icon, title, subtitle, onClick, badge, tone }, index) => (
        <li key={id} style={{ '--pm-tool-i': index }}>
          <button
            type="button"
            className="pm-tool-card"
            data-tool={id}
            style={{ '--pm-tool-badge': getToolBadgeColor(id) }}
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
