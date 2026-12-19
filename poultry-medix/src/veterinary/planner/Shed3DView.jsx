import { useEffect, useMemo, useRef } from 'react'
import { Box, Eye, RotateCcw, ScanLine } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import {
  SHED_PALETTE,
  VIEW_PRESETS,
  buildRenderList,
  buildShedScene,
  compassNorthAngle,
  formatFeet,
  orbitCamera,
  panCamera,
  shadeColor,
  zoomCamera,
} from '../../lib/shed3dScene.js'
import './planner.css'

function isDarkTheme() {
  return typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'dark'
}

function drawLabel(ctx, text, x, y, pal) {
  ctx.font = '700 11px system-ui, -apple-system, "Segoe UI", sans-serif'
  const w = ctx.measureText(text).width + 10
  const h = 18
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

function paintScene(ctx, scene, cam, w, h, dark, labels) {
  const pal = SHED_PALETTE[dark ? 'dark' : 'light']
  ctx.fillStyle = pal.bg
  ctx.fillRect(0, 0, w, h)
  const { list, view } = buildRenderList(scene, cam, w, h)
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
    } else if (it.type === 'label') {
      drawLabel(ctx, labels.format(it.key, it.value), it.x, it.y, pal)
    }
  }
  drawCompass(ctx, view, pal, labels.north, w)
}

/**
 * True 360° shed view on a <canvas>: drag = rotate, wheel / pinch = zoom, Shift-drag / right-drag /
 * two fingers = pan. Page scroll is blocked only while the wheel is over the canvas.
 */
export default function Shed3DView({ design, feeders, drinkers }) {
  const { t } = useLanguage()
  const canvasRef = useRef(null)
  const camRef = useRef({ ...VIEW_PRESETS.reset })
  const stateRef = useRef({ scene: null, labels: null, w: 0, h: 0, dpr: 1, dark: false })
  const requestRef = useRef(() => {})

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
    }),
    [design.lengthFt, design.widthFt, design.wallHeightFt, design.ridgeHeightFt, design.overhangFt, design.flockSize, design.brooderGuardsCount, design.activeType, feederCount, drinkerCount, fans],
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

    function paint() {
      frame = 0
      const ctx = canvas.getContext('2d')
      if (!ctx || !st.scene || !st.labels || !(st.w > 0) || !(st.h > 0)) return
      ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0)
      paintScene(ctx, st.scene, camRef.current, st.w, st.h, st.dark, st.labels)
    }
    function request() {
      if (!frame) frame = window.requestAnimationFrame(paint)
    }
    requestRef.current = request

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
      requestRef.current = () => {}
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

  function applyPreset(name) {
    camRef.current = { ...VIEW_PRESETS[name] }
    requestRef.current()
  }

  const birdsPerMarker = scene.meta.birdsPerMarker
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
        {presets.map(([name, label, Icon]) => (
          <button key={name} type="button" className="fp-3d-btn" onClick={() => applyPreset(name)}>
            <Icon size={14} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <p className="fp-3d-hint">{t('fp3dHint')}</p>
      <ul className="fp-legend">
        <li><i style={{ background: SHED_PALETTE.light.feeder }} />{t('fpLegendFeeders')}: {feederCount}</li>
        <li><i style={{ background: SHED_PALETTE.light.drinker }} />{t('fpLegendDrinkers')}: {drinkerCount}</li>
        <li><i className="is-ring" style={{ borderColor: SHED_PALETTE.light.brooder }} />{t('fpLegendBrooders')}: {design.brooderGuardsCount}</li>
        <li><i style={{ background: SHED_PALETTE.light.fan }} />{t('fpLegendFans')}: {fans}</li>
        <li><i style={{ background: SHED_PALETTE.light.footbath }} />{t('fpFootbath')}</li>
        {birdsPerMarker > 0 && (
          <li><i className="is-bird" />{t('fpLegendBirds', { n: Math.round(birdsPerMarker * 10) / 10 })}</li>
        )}
      </ul>
    </figure>
  )
}
