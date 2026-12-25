import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Home, Maximize2, Minimize2, Minus, Moon, Pause, Play, Plus, RotateCcw, Ruler, Scan, ScanLine, SquareSplitHorizontal, Sun, Tag, Warehouse } from 'lucide-react'
import { useLanguage } from '../../context/useLanguage.js'
import { localDigits } from '../../lib/plural.js'
import {
  VIEW_PRESETS,
  autoRotateCamera,
  buildShedScene,
  fenceCamera,
  fitCamera,
  formatFeet,
  frameCamera,
  glideCamera,
  orbitCamera,
  pivotOf,
  sameCamera,
  turnCamera,
  zoomAt,
} from '../../lib/shed3dScene.js'
import { paintShed } from './shed3dPainter.js'
import './planner.css'

const ZOOM_STEP = 1.6
const ROOF_NEXT = { cut: 'full', full: 'off', off: 'cut' }

/** Place of the zoom buttons on the canvas, kept free of labels. */
const zoomBoxes = (w) => [{ x: w - 38, y: 146, w: 56, h: 140 }]

/** Keep the view after the canvas or the shed changed size. */
function refit(st) {
  if (!st.scene || !(st.w > 0)) return
  if (st.view) st.target = frameCamera(st.scene, st.view, st.w, st.h)
  else st.target = (st.whole ? fitCamera : fenceCamera)(st.scene, st.target, st.w, st.h)
}

function isDarkTheme() {
  return typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'dark'
}

/**
 * 360° shed on a <canvas>: drag = turn round what is in the middle, wheel / pinch / double tap = zoom
 * where the hand is, Shift-drag, right-drag or two fingers = move. The camera glides to where the hand
 * sends it and never loses the shed. Page scroll is blocked only over the canvas.
 * `outdoor` (lib/rearingSystem.js) adds the yard and pond; its birds stay in at night.
 * `climate` = { heat, fansOn, padsOn, curtainPct } drives fans, water, curtain and the birds.
 */
export default function Shed3DView({ design, feeders, drinkers, drinkerType = 'bell', feederType = 'round', ventMode, species, ageDays, layerColor, climate, outdoor, pond }) {
  const { t, language } = useLanguage()
  const figureRef = useRef(null)
  const canvasRef = useRef(null)
  const stateRef = useRef({
    scene: null, opts: null, cur: { ...VIEW_PRESETS.reset }, target: { ...VIEW_PRESETS.reset },
    view: 'reset', // the preset on screen; null once the user moves the camera
    whole: true, // the shed stays fitted while it turns; false once the user zooms or moves it
    pivot: null, // the spot a turn goes round
    w: 0, h: 0, quality: 1, cost: 0, slow: 0, auto: false, visible: true, reduced: false, dragging: false,
  })
  const requestRef = useRef(() => {})
  const [autoRotate, setAutoRotate] = useState(false)
  const [roof, setRoof] = useState('cut')
  const [names, setNames] = useState(true)
  const [dims, setDims] = useState(() => window.innerWidth >= 900) // a phone starts without the sizes
  const [nightChoice, setNightChoice] = useState(null) // null = follow the app theme
  const [dark, setDark] = useState(isDarkTheme)
  const [full, setFull] = useState(false)
  const [idle, setIdle] = useState(false)
  const night = nightChoice ?? dark

  const isEc = design.activeType === 'ec'
  const fans = isEc ? design.exhaustFansCount : design.roofFansCount
  const feederCount = Number.isFinite(feeders) ? feeders : design.feedersCount
  const drinkerCount = Number.isFinite(drinkers) ? drinkers : design.drinkersCount
  const heat = climate?.heat ?? 'ok'
  const fansOn = climate?.fansOn ?? fans
  const padsOn = Boolean(climate?.padsOn)
  const curtainPct = climate?.curtainPct ?? 100
  const scene = useMemo(
    () => buildShedScene({
      lengthFt: design.lengthFt,
      widthFt: design.widthFt,
      wallHeightFt: design.wallHeightFt,
      ridgeHeightFt: design.ridgeHeightFt,
      overhangFt: design.overhangFt,
      flockSize: design.flockSize,
      species,
      ageDays,
      layerColor,
      feeders: feederCount,
      feederType,
      drinkers: drinkerCount,
      drinkerType,
      brooders: design.brooderGuardsCount,
      fans,
      fansOn,
      padSqFt: design.coolingPadSqFt,
      padsOn,
      curtainPct,
      heat,
      type: design.activeType,
      ventMode,
      roof,
      yardDepthFt: outdoor?.yardDepthFt ?? 0,
      yardSqFt: outdoor?.yardSqFt ?? 0,
      pondLengthFt: pond?.lengthFt ?? 0,
      pondDepthFt: pond?.depthFt ?? 0,
      pondDecimal: outdoor?.pondShownDecimal ?? 0,
      channel: (outdoor?.channelFt ?? 0) > 0,
      netTop: Boolean(outdoor?.netTop),
      birdsOut: !night,
    }),
    [design, species, ageDays, layerColor, feederCount, feederType, drinkerCount, drinkerType, fans, fansOn, padsOn, curtainPct, heat, ventMode, roof, outdoor, pond, night],
  )

  const opts = useMemo(() => {
    const dimNames = { length: t('fpDimLength'), width: t('fpDimWidth'), wall: t('fpDimWall'), ridge: t('fpDimRidge'), yardDepth: t('fpDimYardDepth') }
    const num = (v) => localDigits(v, language)
    return {
      night,
      names,
      dims,
      north: t('fpCompassN'),
      format: (key, value) => {
        if (dimNames[key]) return `${dimNames[key]} ${num(formatFeet(value))} ${t('fpFt')}`
        const name = t(`fpEq_${key}`)
        if (key === 'pad' || key === 'yard') return `${name} ${num(value.toLocaleString('en-US'))} ${t('fpSqFt')}`
        if (key === 'pond') return `${name} ${t('fpOutDecimal', { n: num(value) })}`
        return value ? `${name} × ${num(value)}` : name
      },
    }
  }, [t, language, night, names, dims])

  // One-time wiring: sizing, pointer / wheel / key input, theme changes. Everything is removed on unmount.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const st = stateRef.current
    let frame = 0
    let last = 0
    const started = performance.now()
    st.reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)

    const alive = () => st.visible && !document.hidden
    function fit() {
      const dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1) * st.quality)
      const cw = Math.round(st.w * dpr)
      const ch = Math.round(st.h * dpr)
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw
        canvas.height = ch
      }
      return dpr
    }
    function paint(now) {
      frame = 0
      const ctx = canvas.getContext('2d')
      if (!ctx || !st.scene || !st.opts || !(st.w > 0) || !(st.h > 0)) return
      const time = Number.isFinite(now) ? now : performance.now()
      const still = !st.auto && !st.dragging && sameCamera(st.cur, st.target)
      // A resting camera needs only half the frames: easier on the battery, the birds still walk smoothly.
      if (still && st.painted === st.scene && last && time - last < 30) {
        frame = window.requestAnimationFrame(paint)
        return
      }
      st.painted = st.scene
      const dt = last ? (time - last) / 1000 : 0.016
      if (st.auto && last) st.target = turnCamera(st.scene, st.target, autoRotateCamera(st.target, dt), st.pivot, st.whole, st.w, st.h)
      last = time
      st.cur = st.reduced ? st.target : glideCamera(st.scene, st.cur, st.target, dt, st.dragging ? 24 : 8, st.pivot, st.w, st.h)
      const dpr = fit()
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const t0 = performance.now()
      paintShed(ctx, st.scene, st.cur, st.w, st.h, { ...st.opts, taken: zoomBoxes(st.w), dpr, time: st.reduced ? 0 : Math.max(0, time - started) / 1000 })
      // Weak devices: draw fewer pixels rather than fewer frames.
      st.cost = st.cost * 0.9 + (performance.now() - t0) * 0.1
      st.slow = st.cost > 24 ? st.slow + 1 : 0
      if (st.slow > 40 && st.quality > 0.5) {
        st.quality -= 0.2
        st.slow = 0
      }
      if (alive() && (st.auto || !st.reduced || !sameCamera(st.cur, st.target))) frame = window.requestAnimationFrame(paint)
      else last = 0
    }
    function request() {
      if (!frame) frame = window.requestAnimationFrame(paint)
    }
    requestRef.current = request

    const io = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
        st.visible = entries[entries.length - 1].isIntersecting
        if (st.visible) request()
      })
      : null
    io?.observe(canvas)
    const onVisibility = () => {
      if (!document.hidden) request()
    }
    document.addEventListener('visibilitychange', onVisibility)
    // Any touch, drag, wheel or key on the canvas pauses auto-rotate.
    function stopAuto() {
      if (st.auto) {
        st.auto = false
        st.target = { ...st.cur } // stop right where the shed is
        st.view = null
        setAutoRotate(false)
      }
    }

    function resize() {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (!(w > 0) || !(h > 0)) return
      const first = !(st.w > 0)
      if (st.w === w && st.h === h) return
      st.w = w
      st.h = h
      st.pivot = null
      refit(st)
      if (first) st.cur = { ...st.target }
      request()
    }
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
    ro?.observe(canvas)
    resize()

    const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => setDark(isDarkTheme())) : null
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    const pointers = new Map()
    let pinch = null
    let pinchedFrom = 0 // zoom when the second finger came down
    let moved = false // this gesture used two fingers: the last one left moves, it does not turn
    let speed = { x: 0, y: 0, at: 0 }
    let tap = null // where and when the finger went down, for the double tap
    let lastTap = null

    function at(e) {
      const box = canvas.getBoundingClientRect()
      return { x: e.clientX - box.left, y: e.clientY - box.top }
    }
    function turn(dx, dy) {
      if (!st.pivot) st.pivot = pivotOf(st.scene, st.target, st.w, st.h)
      st.view = null
      st.target = turnCamera(st.scene, st.target, orbitCamera(st.target, dx, dy), st.pivot, st.whole, st.w, st.h)
    }
    function zoom(factor, from, to = from) {
      st.pivot = null
      st.view = null
      st.whole = false
      st.target = zoomAt(st.scene, st.target, factor, from, to, st.w, st.h)
    }
    function onPointerDown(e) {
      stopAuto()
      if (e.isPrimary) pointers.clear() // a finger whose end was never told
      canvas.setPointerCapture?.(e.pointerId)
      const p = at(e)
      pointers.set(e.pointerId, { ...p, pan: e.button === 1 || e.button === 2 })
      pinch = null
      if (pointers.size === 1) {
        moved = false
        st.pivot = null
        tap = { ...p, t: performance.now() }
      } else {
        if (!moved) pinchedFrom = st.target.zoom
        moved = true
        tap = null
      }
      st.dragging = true
      speed = { x: 0, y: 0, at: performance.now() }
    }
    function onPointerMove(e) {
      const prev = pointers.get(e.pointerId)
      if (!prev || !st.scene) return
      e.preventDefault()
      const cur = { ...prev, ...at(e) }
      if (cur.x === prev.x && cur.y === prev.y) return
      if (tap && Math.hypot(cur.x - tap.x, cur.y - tap.y) > 8) tap = null
      pointers.set(e.pointerId, cur)
      if (pointers.size === 1) {
        const pan = prev.pan || e.shiftKey || moved
        const dx = cur.x - prev.x
        const dy = cur.y - prev.y
        if (pan) zoom(1, prev, cur)
        else turn(dx, dy)
        const now = performance.now()
        const ms = Math.max(4, now - speed.at)
        speed = pan ? { x: 0, y: 0, at: now } : { x: speed.x * 0.6 + (dx / ms) * 0.4, y: speed.y * 0.6 + (dy / ms) * 0.4, at: now }
      } else {
        const [a, b] = [...pointers.values()]
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        const dist = Math.max(24, Math.hypot(a.x - b.x, a.y - b.y))
        if (pinch) zoom(dist / pinch.dist, pinch.mid, mid)
        pinch = { mid, dist }
      }
      request()
    }
    function onPointerUp(e) {
      if (!pointers.delete(e.pointerId)) return
      pinch = null
      if (canvas.hasPointerCapture?.(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
      if (pointers.size > 0) return
      st.dragging = false
      const now = performance.now()
      if (tap && e.type === 'pointerup' && e.button === 0 && now - tap.t < 300) {
        if (lastTap && now - lastTap.t < 350 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 40) {
          st.doubleTap(tap)
          lastTap = null
        } else lastTap = { ...tap, t: now }
        tap = null
        return
      }
      tap = null
      // Pinched out until the whole shed fits: it settles in the middle, like a photo in a gallery.
      if (moved && st.scene && st.target.dist > 0.5 && st.target.zoom < pinchedFrom * 0.95 && st.target.zoom < fitCamera(st.scene, st.target, st.w, st.h).zoom * 1.05) {
        st.fit()
        return
      }
      // Let a flick run on a little instead of stopping dead.
      if (!st.reduced && !moved && e.type === 'pointerup' && now - speed.at < 60 && st.scene) {
        if (speed.x || speed.y) turn(speed.x * 170, speed.y * 120)
        request()
      }
    }
    // Double tap: closer to that spot; when already close, back to the whole shed.
    st.doubleTap = (p) => {
      if (!st.scene) return
      if (!st.whole && st.target.dist > 0.5 && st.target.zoom > fitCamera(st.scene, st.target, st.w, st.h).zoom * 1.8) st.fit()
      else {
        zoom(2.6, p)
        request()
      }
    }
    st.fit = () => {
      stopAuto()
      st.pivot = null
      st.whole = true
      st.view = st.target.dist < 0.5 ? 'reset' : null
      refit(st)
      request()
    }
    st.step = (factor) => {
      if (!st.scene) return
      stopAuto()
      zoom(factor, { x: st.w / 2, y: st.h / 2 })
      request()
    }
    function onWheel(e) {
      e.preventDefault()
      if (!st.scene) return
      stopAuto()
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      // A pinch on a touchpad arrives as a wheel with Ctrl and small steps.
      zoom(Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.0015)), at(e))
      request()
    }
    const onContextMenu = (e) => e.preventDefault()
    function onKeyDown(e) {
      const keys = {
        ArrowLeft: () => turn(-28, 0),
        ArrowRight: () => turn(28, 0),
        ArrowUp: () => turn(0, -28),
        ArrowDown: () => turn(0, 28),
        '+': () => st.step(1.15),
        '=': () => st.step(1.15),
        '-': () => st.step(1 / 1.15),
        0: () => st.fit(),
      }
      const fn = keys[e.key]
      if (!fn || !st.scene || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      stopAuto()
      if (e.key.startsWith('Arrow')) st.pivot = null
      fn()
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

  // New numbers, weather, language or switches: repaint with the same camera.
  useEffect(() => {
    const st = stateRef.current
    const m = scene.meta
    const size = `${m.lengthFt}|${m.widthFt}|${m.type}|${m.outFt}|${m.outHalfFt}`
    const resized = st.size !== size
    const first = !st.scene
    st.scene = scene
    st.opts = opts
    st.size = size
    // Another shed: an old zoom means nothing for it, so it fills the canvas again.
    if (resized) {
      st.pivot = null
      if (!st.view || !st.whole) st.view = st.target.dist < 0.5 ? 'inside' : st.view
      st.whole = true
      refit(st)
    }
    if (first) st.cur = { ...st.target }
    requestRef.current()
  }, [scene, opts])

  useEffect(() => {
    const st = stateRef.current
    st.auto = autoRotate
    if (!autoRotate) return
    if (st.view === 'inside' || st.target.dist < 0.5) {
      st.whole = true
      st.target = frameCamera(st.scene, 'reset', st.w, st.h)
    }
    st.pivot = pivotOf(st.scene, st.target, st.w, st.h)
    st.view = null
    requestRef.current()
  }, [autoRotate])

  // Full screen: the browser's own when it has one, else the card covers the page. The controls
  // fade while the pointer rests, so a screen recording shows only the shed.
  useEffect(() => {
    if (!full) return undefined
    const el = figureRef.current
    let timer = 0
    const wake = () => {
      setIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setIdle(true), 2600)
    }
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setFull(false)
      else wake()
    }
    wake()
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointermove', wake)
    window.addEventListener('pointerdown', wake)
    return () => {
      window.clearTimeout(timer)
      setIdle(false)
      document.removeEventListener('fullscreenchange', onChange)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('pointerdown', wake)
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
      el?.removeAttribute('popover')
    }
  }, [full])

  function toggleFull() {
    const el = figureRef.current
    if (!full && el) {
      // No full screen of its own (iPhone) or refused: lift the card above the header and the menu bar.
      const cover = () => {
        el.setAttribute('popover', 'manual')
        el.showPopover?.()
      }
      if (el.requestFullscreen) el.requestFullscreen().catch(cover)
      else cover()
    }
    setFull((on) => !on)
  }

  function applyPreset(name) {
    const st = stateRef.current
    st.target = frameCamera(scene, name, st.w, st.h)
    st.view = name
    st.whole = true
    st.pivot = null
    if (st.auto) {
      st.auto = false
      setAutoRotate(false)
    }
    requestRef.current()
  }

  const presets = [
    ['reset', t('fpViewReset'), RotateCcw],
    ['front', t('fpViewFront'), SquareSplitHorizontal],
    ['top', t('fpViewTop'), ScanLine],
    ['iso', t('fpViewIso'), Box],
    ['inside', t('fpViewInside'), Warehouse],
  ]
  const toggles = [
    ['names', t('fpShowNames'), Tag, names, () => setNames((on) => !on)],
    ['dims', t('fpShowDims'), Ruler, dims, () => setDims((on) => !on)],
    ['night', night ? t('fpNight') : t('fpDay'), night ? Moon : Sun, night, () => setNightChoice(!night)],
  ]

  function zoomBy(factor) {
    if (factor) stateRef.current.step?.(factor)
    else stateRef.current.fit?.()
  }
  const zoomButtons = [
    ['fpZoomIn', Plus, ZOOM_STEP],
    ['fpZoomOut', Minus, 1 / ZOOM_STEP],
    ['fpZoomFit', Scan, 0],
  ]

  return (
    <figure ref={figureRef} className={`blueprint-svg-card fp-3d-card dark:bg-gray-900 dark:border-gray-700${full ? ' is-full' : ''}${idle ? ' is-idle' : ''}`}>
      <figcaption className="blueprint-svg-caption dark:text-gray-200">
        <span>{t('fpView3dTitle')}</span>
        <strong>
          {localDigits(`${design.lengthFt} × ${design.widthFt} × ${design.wallHeightFt}/${design.ridgeHeightFt}`, language)} {t('fpFt')}
        </strong>
      </figcaption>
      <div className="fp-3d-stage">
        <canvas
          ref={canvasRef}
          className="fp-3d-canvas"
          tabIndex={0}
          role="img"
          aria-label={t('fp3dAria', { length: localDigits(design.lengthFt, language), width: localDigits(design.widthFt, language), birds: localDigits(design.flockSize, language) })}
        />
        <div className={`fp-3d-zoom${night ? ' is-night' : ''}`} role="group" aria-label={t('fpZoomControls')}>
          {zoomButtons.map(([key, Icon, factor]) => (
            <button key={key} type="button" aria-label={t(key)} title={t(key)} onClick={() => zoomBy(factor)}>
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
      <div className="fp-3d-toolbar" role="group" aria-label={t('fpViewControls')}>
        <button type="button" className={`fp-3d-btn${autoRotate ? ' is-active' : ''}`} aria-pressed={autoRotate} onClick={() => setAutoRotate((on) => !on)}>
          {autoRotate ? <Pause size={16} strokeWidth={1.5} aria-hidden="true" /> : <Play size={16} strokeWidth={1.5} aria-hidden="true" />}
          <span>{t('fpAutoRotate')}</span>
        </button>
        {presets.map(([name, label, Icon]) => (
          <button key={name} type="button" className="fp-3d-btn" onClick={() => applyPreset(name)}>
            <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className={`fp-3d-btn${roof === 'cut' ? '' : ' is-active'}`} onClick={() => setRoof((r) => ROOF_NEXT[r])}>
          <Home size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>{t(`fpRoof_${roof}`)}</span>
        </button>
        {toggles.map(([key, label, Icon, on, toggle]) => (
          <button key={key} type="button" className={`fp-3d-btn${on ? ' is-active' : ''}`} aria-pressed={on} onClick={toggle}>
            <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        <button type="button" className="fp-3d-btn fp-3d-btn--full" onClick={toggleFull}>
          {full ? <Minimize2 size={16} strokeWidth={1.5} aria-hidden="true" /> : <Maximize2 size={16} strokeWidth={1.5} aria-hidden="true" />}
          <span>{full ? t('fpExitFullscreen') : t('fpFullscreen')}</span>
        </button>
      </div>
      <p className="fp-3d-hint">{t('fp3dHint')}</p>
    </figure>
  )
}
