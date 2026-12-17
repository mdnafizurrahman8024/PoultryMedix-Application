import { Brain, History, Home, Map, Stethoscope } from 'lucide-react'
import './BottomDock.css'

const DOCK_ICONS = { home: Home, map: Map, history: History, stethoscope: Stethoscope, brain: Brain }

/**
 * Footer: exactly 4 role tabs (lib/homeTools.js FOOTER_TABS) in an animated curved cut-out dock
 * (docs/ROLE_NAVIGATION_SPEC.md "Footer look"). One element — the track — carries the bar surface
 * with its notch and the emerald circle; it slides to the active tab with a CSS transform
 * (~280 ms ease-out, off for prefers-reduced-motion). The active icon rises into the circle.
 * tabs: [{ view, icon, label }]; activeIndex -1 = no tab is active (flat bar, no circle).
 */
export default function BottomDock({ tabs, activeIndex, onSelect, label }) {
  const hasActive = activeIndex >= 0
  return (
    <nav
      className={`pmx-dock${hasActive ? '' : ' is-flat'}`}
      aria-label={label}
      style={{ '--pmx-dock-count': tabs.length, '--pmx-dock-index': hasActive ? activeIndex : 0 }}
    >
      <div className="pmx-dock__inner">
        <div className="pmx-dock__track" aria-hidden="true">
          <span className="pmx-dock__fill pmx-dock__fill--left" />
          <span className="pmx-dock__notch">
            <svg className="pmx-dock__notch-shape" viewBox="0 0 120 40" preserveAspectRatio="none" focusable="false">
              <path className="pmx-dock__notch-curve" d="M0 0H12C26 0 28 6 32 14C38 28 47 38 60 38C73 38 82 28 88 14C92 6 94 0 108 0H120V40H0Z" />
              <path className="pmx-dock__notch-flat" d="M0 0H120V40H0Z" />
            </svg>
            <span className="pmx-dock__notch-base" />
            <span className="pmx-dock__circle" />
          </span>
          <span className="pmx-dock__fill pmx-dock__fill--right" />
        </div>
        {tabs.map(({ view, icon, label: tabLabel }, index) => {
          const TabIcon = DOCK_ICONS[icon] || Home
          const isActive = index === activeIndex
          return (
            <button
              type="button"
              key={view}
              data-view={view}
              className={`pmx-dock__tab${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelect(view)}
            >
              <span className="pmx-dock__icon"><TabIcon size={22} strokeWidth={isActive ? 2.3 : 1.9} aria-hidden="true" /></span>
              <span className="pmx-dock__label">{tabLabel}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
