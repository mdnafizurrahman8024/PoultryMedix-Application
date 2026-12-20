import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Eye, Home, Pause, Play, RotateCcw, ScanLine } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import {
  SHED_PALETTE,
  VIEW_PRESETS,
  autoRotateCamera,
  buildRenderList,
  buildShedScene,
  compassNorthAngle,
  formatFeet,
  orbitCamera,
  panCamera,
  resolveLabelOverlaps,
  shadeColor,
  zoomCamera,
} from '../../lib/shed3dScene.js'
import './planner.css'

function isDarkTheme() {
  return typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'dark'
}

const LABEL_FONT = '700 11px system-ui, -apple-system, "Segoe UI", sans-serif'
const LABEL_H = 18

function drawLabel(ctx, text, x, y, pal) {
  ctx.font = LABEL_FONT
  const w = ctx.measureText(text).width + 10
  const h = LABEL_H
  ctx.fillStyle = shadeColor(pal.labelBg, 1, 0.88)
  ctx.strokeStyle = shadeColor(pal.dim, 1, 0.55)
  ctx.lineWidth = 1
  ctx.beginPath()
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, 6)
  else ctx.rect(x - w / 2, y - h / 2, w, h)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = pal.label
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y + 0.5)
}

function drawCompass(ctx, view, pal, north, width) {
  const cx = width - 30
  const cy = 30
  const a = compassNorthAngle(view)
  ctx.save()
  ctx.fillStyle = shadeColor(pal.labelBg, 1, 0.9)
  ctx.strokeStyle = shadeColor(pal.compass, 1, 0.7)
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.arc(cx, cy, 19, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.translate(cx, cy)
  ctx.rotate(a + Math.PI / 2)
  ctx.fillStyle = pal.compassN
  ctx.beginPath()
  ctx.moveTo(0, -14)
  ctx.lineTo(5, 0)
  ctx.lineTo(-5, 0)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = shadeColor(pal.compass, 1, 0.55)
  ctx.beginPath()
  ctx.moveTo(0, 14)
  ctx.lineTo(5, 0)
  ctx.lineTo(-5, 0)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  const lx = cx + Math.cos(a) * 26
  const ly = cy + Math.sin(a) * 26
  ctx.font = '800 10px system-ui, -apple-system, "Segoe UI", sans-serif'
  ctx.fillStyle = pal.compassN
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(north, Math.min(width - 6, Math.max(6, lx)), Math.max(6, ly))
}

function drawArrow(ctx, it, pal) {
  const dx = it.b.x - it.a.x
  const dy = it.b.y - it.a.y
  const len = Math.hypot(dx, dy)
  ctx.strokeStyle = shadeColor(pal[it.color], 1, it.alpha)
  ctx.lineWidth = it.width
  ctx.beginPath()
  ctx.moveTo(it.a.x, it.a.y)
  ctx.lineTo(it.b.x, it.b.y)
  ctx.stroke()
  if (len < 3) return
  const ux = dx / len
  const uy = dy / len
  const size = Math.min(7, 3 + len * 0.25)
  ctx.fillStyle = shadeColor(pal[it.color], 1, it.alpha)
  ctx.beginPath()
  ctx.moveTo(it.b.x + ux * 2, it.b.y + uy * 2)
  ctx.lineTo(it.b.x - ux * size - uy * size * 0.55, it.b.y - uy * size + ux * size * 0.55)
  ctx.lineTo(it.b.x - ux * size + uy * size * 0.55, it.b.y - uy * size - ux * size * 0.55)
  ctx.closePath()
  ctx.fill()
}

/** Low-poly bird: body + head (+ comb when large enough); a dot when far away. */
function drawBird(ctx, it, pal) {
  const r = it.r
  ctx.fillStyle = pal.bird
  ctx.strokeStyle = shadeColor(pal.birdEdge, 1, 0.85)
  ctx.lineWidth = 0.7
  if (r < 1.4) {
    ctx.beginPath()
    ctx.arc(it.x, it.y, r, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  ctx.beginPath()
  if (ctx.ellipse) ctx.ellipse(it.x, it.y, r * 1.25, r * 0.85, 0, 0, Math.PI * 2)
  else ctx.arc(it.x, it.y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  const hx = it.x + it.facing * r * 1.05
  const hy = it.y - r * 0.6
  ctx.beginPath()
  ctx.arc(hx, hy, r * 0.55, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  if (r > 2.2) {
    ctx.fillStyle = pal.comb
    ctx.beginPath()
    ctx.arc(hx, hy - r * 0.5, r * 0.22, 0, Math.PI * 2)
    ctx.fill()
  }
}

function paintScene(ctx, scene, cam, w, h, dark, labels, phase) {
  const pal = SHED_PALETTE[dark ? 'dark' : 'light']
  ctx.fillStyle = pal.bg
  ctx.fillRect(0, 0, w, h)
  const { list, view } = buildRenderList(scene, cam, w, h, phase)
  const pending = []
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const it of list) {
    if (it.type === 'poly') {
      ctx.beginPath()
      ctx.moveTo(it.pts[0].x, it.pts[0].y)
      for (let i = 1; i < it.pts.length; i += 1) ctx.lineTo(it.pts[i].x, it.pts[i].y)
      ctx.closePath()
      ctx.fillStyle = shadeColor(pal[it.fill], it.shade, it.alpha)
      ctx.fill()
      if (it.stroke) {
        ctx.strokeStyle = shadeColor(pal[it.stroke], 1, Math.min(1, it.alpha + 0.3))
        ctx.lineWidth = it.lineWidth
        ctx.stroke()
      }
    } else if (it.type === 'line') {
      ctx.strokeStyle = shadeColor(pal[it.color], 1, it.alpha)
      ctx.lineWidth = it.width
      ctx.setLineDash(it.dash ? [5, 4] : [])
      ctx.beginPath()
      ctx.moveTo(it.a.x, it.a.y)
      ctx.lineTo(it.b.x, it.b.y)
      ctx.stroke()
      ctx.setLineDash([])
    } else if (it.type === 'disc') {
      ctx.beginPath()
      ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2)
      ctx.fillStyle = shadeColor(pal[it.fill], 1, it.alpha)
      ctx.fill()
      if (it.stroke && it.r > 1.6) {
        ctx.strokeStyle = shadeColor(pal[it.stroke], 1, 0.8)
        ctx.lineWidth = 0.8
        ctx.stroke()
      }
    } else if (it.type === 'arrow') {
      drawArrow(ctx, it, pal)
    } else if (it.type === 'bird') {
      drawBird(ctx, it, pal)
    } else if (it.type === 'label') {
      pending.push(it)
    }
  }
  // Labels last, nudged apart so "Wall 9 ft" never sits on "Width 25 ft" (or the compass).
  ctx.font = LABEL_FONT
  const texts = pending.map((it) => labels.format(it.key, it.value))
  const boxes = pending.map((it, i) => ({ x: it.x, y: it.y, w: ctx.measureText(texts[i]).width + 10, h: LABEL_H }))
  const placed = resolveLabelOverlaps(boxes, w, h, [{ x: w - 30, y: 30, w: 46, h: 46 }])
  placed.forEach((p, i) => drawLabel(ctx, texts[i], p.x, p.y, pal))
  drawCompass(ctx, view, pal, labels.north, w)
}

/**
 * True 360° shed view on a <canvas>: drag = rotate, wheel / pinch = zoom, Shift-drag / right-drag /
 * two fingers = pan. Page scroll is blocked only while the wheel is over the canvas.
 */
export default function Shed3DView({ design, feeders, drinkers, drinkerType = 'bell', ventMode }) {
  const { t } = useLanguage()
  const canvasRef = useRef(null)
  const camRef = useRef({ ...VIEW_PRESETS.reset })
  const stateRef = useRef({ scene: null, labels: null, w: 0, h: 0, dpr: 1, dark: false, auto: false, visible: true, reduced: false })
  const requestRef = useRef(() => {})
  const loopRef = useRef(() => {})
  const [autoRotate, setAutoRotate] = useState(false)
  const [showRoof, setShowRoof] = useState(true)

  const isEc = design.activeType === 'ec'
  const fans = isEc ? design.exhaustFansCount : design.roofFansCount
  const feederCount = Number.isFinite(feeders) ? feeders : design.feedersCount
  const drinkerCount = Number.isFinite(drinkers) ? drinkers : design.drinkersCount
  const scene = useMemo(
    () => buildShedScene({
      lengthFt: design.lengthFt,
      widthFt: design.widthFt,
      wallHeightFt: design.wallHeightFt,
      ridgeHeightFt: design.ridgeHeightFt,
      overhangFt: design.overhangFt,
      flockSize: design.flockSize,
      feeders: feederCount,
      drinkers: drinkerCount,
      brooders: design.brooderGuardsCount,
      fans,
      type: design.activeType,
      drinkerType,
      ventMode,
      showRoof,
    }),
    [design.lengthFt, design.widthFt, design.wallHeightFt, design.ridgeHeightFt, design.overhangFt, design.flockSize, design.brooderGuardsCount, design.activeType, feederCount, drinkerCount, fans, drinkerType, ventMode, showRoof],
  )

  const labels = useMemo(() => {
    const names = { length: t('fpDimLength'), width: t('fpDimWidth'), wall: t('fpDimWall'), ridge: t('fpDimRidge') }
    return {
      north: t('fpCompassN'),
      format: (key, value) => (key === 'footbath' ? t('fpFootbath') : `${names[key] || key} ${formatFeet(value)} ft`),
    }
  }, [t])

  // One-time wiring: sizing, pointer / wheel / key input, theme changes. Everything is removed on unmount.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const st = stateRef.current
    let frame = 0
    let last = 0
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    st.reduced = Boolean(media?.matches)

    // Fans and airflow move while the canvas is on screen (not with reduced motion); auto-rotate
    // turns the camera. Nothing runs while the canvas is scrolled away or the tab is hidden.
    const animating = () => st.visible && !document.hidden && (st.auto || !st.reduced)
    function paint(now) {
      frame = 0
      const ctx = canvas.getContext('2d')
      if (!ctx || !st.scene || !st.labels || !(st.w > 0) || !(st.h > 0)) return
      const time = Number.isFinite(now) ? now : performance.now()
      if (st.auto && last) camRef.current = autoRotateCamera(camRef.current, (time - last) / 1000)
      last = time
      ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0)
      const phase = st.reduced ? 0 : (time / 2000) % 1
      paintScene(ctx, st.scene, camRef.current, st.w, st.h, st.dark, st.labels, phase)
      if (animating()) frame = window.requestAnimationFrame(paint)
      else last = 0
    }
    function request() {
      if (!frame) frame = window.requestAnimationFrame(paint)
    }
    requestRef.current = request
    loopRef.current = request
    const io = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
        st.visible = entries.some((e) => e.isIntersecting)
        if (st.visible) request()
      })
      : null
    io?.observe(canvas)
    function onVisibility() {
      if (!document.hidden) request()
    }
    document.addEventListener('visibilitychange', onVisibility)
    // Any touch / drag / wheel / key on the canvas pauses auto-rotate.
    function stopAuto() {
      if (st.auto) {
        st.auto = false
        setAutoRotate(false)
      }
    }

    function resize() {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      const dpr = Math.min(3, window.devicePixelRatio || 1)
      if (!(w > 0) || !(h > 0)) return
      st.w = w
      st.h = h
      st.dpr = dpr
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      request()
    }
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
    ro?.observe(canvas)
    resize()

    st.dark = isDarkTheme()
    const mo = typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
        st.dark = isDarkTheme()
        request()
      })
      : null
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    const pointers = new Map()
    let pinch = null
    const minDim = () => Math.min(st.w, st.h) || 1

    function onPointerDown(e) {
      stopAuto()
      canvas.setPointerCapture?.(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 1 || e.button === 2 })
      pinch = null
    }
    function onPointerMove(e) {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      e.preventDefault()
      const cur = { ...prev, x: e.clientX, y: e.clientY }
      pointers.set(e.pointerId, cur)
      if (pointers.size === 1) {
        const dx = cur.x - prev.x
        const dy = cur.y - prev.y
        camRef.current = prev.pan || e.shiftKey
          ? panCamera(camRef.current, dx, dy, minDim())
          : orbitCamera(camRef.current, dx, dy)
      } else {
        const [a, b] = [...pointers.values()]
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        const dist = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch && pinch.dist > 0 && dist > 0) {
          camRef.current = zoomCamera(camRef.current, dist / pinch.dist)
          camRef.current = panCamera(camRef.current, mid.x - pinch.mid.x, mid.y - pinch.mid.y, minDim())
        }
        pinch = { mid, dist }
      }
      request()
    }
    function onPointerUp(e) {
      pointers.delete(e.pointerId)
      pinch = null
      canvas.releasePointerCapture?.(e.pointerId)
    }
    function onWheel(e) {
      e.preventDefault()
      stopAuto()
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      camRef.current = zoomCamera(camRef.current, Math.exp(-e.deltaY * lines * 0.0015))
      request()
    }
    function onContextMenu(e) {
      e.preventDefault()
    }
    function onKeyDown(e) {
      const keys = {
        ArrowLeft: () => orbitCamera(camRef.current, -24, 0),
        ArrowRight: () => orbitCamera(camRef.current, 24, 0),
        ArrowUp: () => orbitCamera(camRef.current, 0, -24),
        ArrowDown: () => orbitCamera(camRef.current, 0, 24),
        '+': () => zoomCamera(camRef.current, 1.15),
        '=': () => zoomCamera(camRef.current, 1.15),
        '-': () => zoomCamera(camRef.current, 1 / 1.15),
      }
      const fn = keys[e.key]
      if (!fn) return
      e.preventDefault()
      stopAuto()
      camRef.current = fn()
      request()
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('contextmenu', onContextMenu)
    canvas.addEventListener('keydown', onKeyDown)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      frame = 0
      requestRef.current = () => {}
      loopRef.current = () => {}
      st.auto = false
      io?.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      ro?.disconnect()
      mo?.disconnect()
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('contextmenu', onContextMenu)
      canvas.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  // New flock / shed numbers or language: repaint with the same camera.
  useEffect(() => {
    stateRef.current.scene = scene
    stateRef.current.labels = labels
    requestRef.current()
  }, [scene, labels])

  // Auto-rotate (Play / Pause) runs inside the canvas loop.
  useEffect(() => {
    stateRef.current.auto = autoRotate
    if (autoRotate) loopRef.current()
  }, [autoRotate])

  function applyPreset(name) {
    camRef.current = { ...VIEW_PRESETS[name] }
    requestRef.current()
  }

  const presets = [
    ['reset', t('fpViewReset'), RotateCcw],
    ['top', t('fpViewTop'), ScanLine],
    ['front', t('fpViewFront'), Eye],
    ['iso', t('fpViewIso'), Box],
  ]

  return (
    <figure className="blueprint-svg-card fp-3d-card dark:bg-gray-900 dark:border-gray-700">
      <figcaption className="blueprint-svg-caption dark:text-gray-200">
        <span>{t('fpView3dTitle')}</span>
        <strong>
          {design.lengthFt} × {design.widthFt} × {design.wallHeightFt}/{design.ridgeHeightFt} ft
        </strong>
      </figcaption>
      <canvas
        ref={canvasRef}
        className="fp-3d-canvas"
        tabIndex={0}
        role="img"
        aria-label={t('fp3dAria', { length: design.lengthFt, width: design.widthFt, birds: design.flockSize })}
      />
      <div className="fp-3d-toolbar" role="group" aria-label={t('fpViewControls')}>
        <button
          type="button"
          className={`fp-3d-btn${autoRotate ? ' is-active' : ''}`}
          aria-pressed={autoRotate}
          onClick={() => setAutoRotate((on) => !on)}
        >
          {autoRotate ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
          <span>{t('fpAutoRotate')}</span>
        </button>
        {presets.map(([name, label, Icon]) => (
          <button key={name} type="button" className="fp-3d-btn" onClick={() => applyPreset(name)}>
            <Icon size={14} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className={`fp-3d-btn${showRoof ? '' : ' is-active'}`} aria-pressed={!showRoof} onClick={() => setShowRoof((on) => !on)}>
          <Home size={14} aria-hidden="true" />
          <span>{showRoof ? t('fpHideRoof') : t('fpShowRoof')}</span>
        </button>
      </div>
      <p className="fp-3d-hint">{t('fp3dHint')}</p>
    </figure>
  )
}
