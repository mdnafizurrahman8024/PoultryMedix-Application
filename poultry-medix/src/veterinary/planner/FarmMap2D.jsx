import { useEffect, useMemo, useRef, useState } from 'react'
import { DoorOpen, Droplet, Egg, Home, Package, Recycle, Shirt, Skull } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import { houseRect, measure, placeTags, pondDecimalOf, rectOf, shedSizes } from '../../lib/farmMap.js'
import { SHED_PALETTE } from '../../lib/shed3dScene.js'

const MARK = 30 // px, small things are drawn as a round mark of this size
const TAP_PX = 6
const ICONS = { store: Package, change: Shirt, gate: DoorOpen, well: Droplet, pit: Skull, litter: Recycle, home: Home, chick: Egg }
const pal = SHED_PALETTE.day

/**
 * The farm from above, true to scale and north up. A thing is dragged with one finger or the mouse, or
 * moved with the arrow keys; the page still scrolls from the empty land.
 */
export default function FarmMap2D({ map, sizes, issues, selected, wind, nameOf, onSelect, onMove, onDrop }) {
  const { t, language } = useLanguage()
  const boxRef = useRef(null)
  const svgRef = useRef(null)
  const drag = useRef(null)
  const [width, setWidth] = useState(0)
  const { land, items } = map
  const sheds = items.filter((it) => it.type === 'shed').length
  const num = (v) => localDigits(typeof v === 'number' ? v.toLocaleString('en-US') : v, language)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return undefined
    const read = () => setWidth(Math.round(el.clientWidth))
    read()
    if (typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const W = Math.max(240, width || 340)
  const pad = 26
  const k = Math.min((W - 2 * pad) / land.l, (W < 560 ? 430 : 520) / land.w)
  const H = Math.round(land.w * k + 2 * pad)
  const ox = (W - land.l * k) / 2
  const oy = pad
  const px = (r) => ({ x: ox + r.x * k, y: oy + r.y * k, w: r.w * k, h: r.h * k })
  const boxes = items.map((it) => px(rectOf(it, sizes, sheds)))
  const badFix = new Set(issues.filter((i) => i.level === 'fix').flatMap((i) => [i.a, i.b]))
  const badLook = new Set(issues.filter((i) => i.level === 'look').flatMap((i) => [i.a]))
  const isMark = (it, b) => !['shed', 'pond'].includes(it.type) && (b.w < MARK || b.h < MARK)

  // Sheds and the chosen thing get their name first.
  const tags = useMemo(() => {
    const order = items.map((_, i) => i).sort((a, b) => {
      const rank = (i) => (items[i].id === selected ? 0 : items[i].type === 'shed' ? 1 : items[i].type === 'pond' ? 2 : 3)
      return rank(a) - rank(b) || a - b
    })
    const spots = placeTags(order.map((i) => {
      const b = boxes[i]
      const mark = isMark(items[i], b)
      return { x: b.x + b.w / 2, y: b.y + b.h / 2, w: mark ? MARK : b.w, h: mark ? MARK : b.h, tw: nameOf(items[i].id).length * 6.3 + 6, th: 15, mark }
    }), W, H)
    return order.map((i, n) => ({ id: items[i].id, at: spots[n] })).filter((p) => p.at)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, sizes, selected, W, H, language])

  const chosen = items.find((it) => it.id === selected)
  // Lines: every distance of the chosen thing, else only the ones that are too short.
  const lines = []
  for (const it of chosen ? items.filter((q) => q !== chosen) : []) {
    const m = measure(chosen, it, sizes, sheds)
    if (m && (!m.ok || m.gap.ft < m.need * 1.6)) lines.push(m)
  }
  if (!chosen) {
    for (const i of issues) {
      if (i.kind !== 'gap') continue
      const m = measure(items.find((p) => p.id === i.a), items.find((p) => p.id === i.b), sizes, sheds)
      if (m) lines.push(m)
    }
  }

  // Distance texts sit on their line, further along it when the middle is taken.
  const texts = []
  for (const m of chosen ? lines : []) {
    const text = `${num(m.ok ? Math.max(m.need, Math.floor(m.gap.ft)) : Math.floor(m.gap.ft))} / ${num(m.need)} ${t('fpFt')}`
    const w = text.length * 6 + 10
    const at = (u) => ({ x: Math.min(W - w / 2 - 2, Math.max(w / 2 + 2, ox + (m.gap.ax + (m.gap.bx - m.gap.ax) * u) * k)), y: oy + (m.gap.ay + (m.gap.by - m.gap.ay) * u) * k, w, text, ok: m.ok })
    const free = [0.5, 0.3, 0.7, 0.15, 0.85].map(at).find((c) => !texts.some((p) => Math.abs(p.x - c.x) * 2 < p.w + c.w && Math.abs(p.y - c.y) < 20))
    texts.push(free ?? at(0.5))
  }

  function point(e) {
    const box = svgRef.current.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  function down(e, it) {
    if (e.button > 0 || drag.current) return
    e.preventDefault()
    e.stopPropagation()
    const p = point(e)
    drag.current = { id: it.id, pointer: e.pointerId, from: p, x: it.x, y: it.y, moved: false }
    svgRef.current.setPointerCapture?.(e.pointerId)
  }
  function move(e) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const p = point(e)
    if (!d.moved && Math.hypot(p.x - d.from.x, p.y - d.from.y) < TAP_PX) return
    if (!d.moved) onSelect(d.id)
    d.moved = true
    onMove(d.id, d.x + (p.x - d.from.x) / k, d.y + (p.y - d.from.y) / k)
  }
  function up(e) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    drag.current = null
    if (d.moved) onDrop(e.type === 'pointercancel')
    else if (e.type === 'pointerup') onSelect(d.id === selected ? null : d.id)
  }
  function key(e, it) {
    const step = e.shiftKey ? 10 : 2
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (by) {
      e.preventDefault()
      onSelect(it.id)
      onMove(it.id, it.x + by[0], it.y + by[1])
      onDrop(false)
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(it.id === selected ? null : it.id)
    } else if (e.key === 'Escape') onSelect(null)
  }

  const tone = (it) => (badFix.has(it.id) ? '#b91c1c' : badLook.has(it.id) ? '#b45309' : '#14532d')
  const lineEnd = wind === 'winter' ? 1 : -1
  return (
    <div ref={boxRef} className="fp-farm-map">
      <svg
        ref={svgRef}
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="group"
        aria-label={t('fpFarmAria', { n: num(items.length), l: num(land.l), w: num(land.w) })}
        onPointerDown={() => onSelect(null)}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <rect width={W} height={H} rx="12" fill="#c9d9ae" />
        <rect x={ox} y={oy} width={land.l * k} height={land.w * k} fill="#dfeacb" stroke="#6f5a3e" strokeWidth="2" strokeDasharray="7 3" />
        <g aria-hidden="true" fill="none" stroke={wind === 'winter' ? '#2f7fb0' : '#d9772b'} strokeWidth="2.5" strokeLinecap="round" opacity="0.55">
          {[0.2, 0.5, 0.8].map((u) => {
            const x = ox + land.l * k * u
            const y = wind === 'winter' ? 5 : H - 5
            return <path key={u} d={`M${x} ${y} v${lineEnd * 15} m-5 ${-lineEnd * 6} l5 ${lineEnd * 6} l5 ${-lineEnd * 6}`} />
          })}
        </g>
        {/* Sheds and ponds first, the small round marks on top of them. */}
        {items.map((it, i) => [it, i]).sort((p, q) => isMark(p[0], boxes[p[1]]) - isMark(q[0], boxes[q[1]])).map(([it, i]) => {
          const b = boxes[i]
          const mark = isMark(it, b)
          const cx = b.x + b.w / 2
          const cy = b.y + b.h / 2
          const hitW = Math.max(44, b.w)
          const hitH = Math.max(44, b.h)
          const house = it.type === 'shed' ? px(houseRect(it, sizes)) : null
          const own = shedSizes(it, sizes)
          const Icon = ICONS[it.type]
          const on = it.id === selected
          const edge = on ? '#1d4ed8' : badFix.has(it.id) ? '#b91c1c' : badLook.has(it.id) ? '#b45309' : null
          return (
            <g key={it.id} className="fp-farm-item" role="button" tabIndex={0} aria-pressed={on} aria-label={nameOf(it.id)} onPointerDown={(e) => down(e, it)} onKeyDown={(e) => key(e, it)}>
              <rect x={cx - hitW / 2} y={cy - hitH / 2} width={hitW} height={hitH} fill="transparent" />
              {it.type === 'shed' && (
                <>
                  {own.yardFt > 0 && <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={own.pondDecimal > 0 ? pal.yardEarth : pal.yardStraw} stroke={pal.fencePost} strokeDasharray="5 2" />}
                  <rect x={house.x} y={house.y} width={house.w} height={house.h} fill={pal.tin} stroke={pal.edge} strokeWidth="1.5" />
                  {it.rot
                    ? <line x1={house.x + house.w / 2} x2={house.x + house.w / 2} y1={house.y} y2={house.y + house.h} stroke={pal.ridgeCap} strokeWidth="1.5" />
                    : <line x1={house.x} x2={house.x + house.w} y1={house.y + house.h / 2} y2={house.y + house.h / 2} stroke={pal.ridgeCap} strokeWidth="1.5" />}
                </>
              )}
              {it.type === 'pond' && <rect x={b.x + 1.5} y={b.y + 1.5} width={Math.max(4, b.w - 3)} height={Math.max(4, b.h - 3)} rx={Math.min(b.w, b.h) * 0.26} fill={pal.pond} stroke={pal.bank} strokeWidth="3" />}
              {Icon && !mark && <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="2" fill={it.type === 'home' ? pal.brick : it.type === 'chick' ? pal.panelRoofAlt : pal.cap} stroke={pal.edge} strokeWidth="1.2" />}
              {Icon && mark && <circle cx={cx} cy={cy} r={MARK / 2} fill="#ffffff" stroke={edge ?? '#1e7e53'} strokeWidth={edge ? 2.5 : 1.5} />}
              {Icon && mark && <Icon x={cx - 8} y={cy - 8} size={16} strokeWidth={1.75} color={tone(it)} aria-hidden="true" />}
              {edge && !mark && <rect x={b.x - 2} y={b.y - 2} width={b.w + 4} height={b.h + 4} rx="4" fill="none" stroke={edge} strokeWidth="2.5" />}
              {on && mark && <circle cx={cx} cy={cy} r={MARK / 2 + 4} fill="none" stroke="#1d4ed8" strokeWidth="2.5" />}
            </g>
          )
        })}
        <g pointerEvents="none">
          {lines.map((m) => (
            <line key={`${m.rule}-${m.a}-${m.b}`} x1={ox + m.gap.ax * k} y1={oy + m.gap.ay * k} x2={ox + m.gap.bx * k} y2={oy + m.gap.by * k} stroke={m.ok ? '#15803d' : '#b91c1c'} strokeWidth="2" strokeDasharray={m.ok ? undefined : '5 3'} />
          ))}
          {tags.map(({ id, at }) => {
            const it = items.find((p) => p.id === id)
            return <text key={id} x={at.x} y={at.y + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill={it ? tone(it) : '#14532d'} stroke="#ffffff" strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">{nameOf(id)}</text>
          })}
          {texts.map((c, i) => (
            <g key={i} transform={`translate(${c.x}, ${c.y})`}>
              <rect x={-c.w / 2} y="-9" width={c.w} height="18" rx="6" fill="#ffffff" stroke={c.ok ? '#15803d' : '#b91c1c'} />
              <text textAnchor="middle" y="4" fontSize="11" fontWeight="700" fill={c.ok ? '#15803d' : '#b91c1c'}>{c.text}</text>
            </g>
          ))}
          {items.filter((it) => it.type === 'pond').map((it) => {
            const b = px(rectOf(it, sizes, sheds))
            if (b.h < 60 || b.w < 80) return null
            return <text key={it.id} x={b.x + b.w / 2} y={b.y + b.h / 2 + 20} textAnchor="middle" fontSize="11" fill="#0c4a5a">{t('fpOutDecimal', { n: num(pondDecimalOf(it, sizes, sheds)) })}</text>
          })}
          <g transform={`translate(${W - 20}, 20)`}>
            <circle r="15" fill="#ffffff" stroke="#1e7e53" strokeOpacity="0.5" />
            <path d="M0 -11 L4 1 L-4 1 Z" fill="#c2410c" />
            <text y="11" textAnchor="middle" fontSize="10" fontWeight="700" fill="#c2410c">{t('fpCompassN')}</text>
          </g>
        </g>
      </svg>
    </div>
  )
}
