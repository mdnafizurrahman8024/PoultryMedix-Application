import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Minus, Plus } from 'lucide-react'
import { MAX_ZOOM, clampView, cropToFile, drawCrop, fitView, zoomView } from '../lib/avatarCrop.js'
import './AvatarCropper.css'

const BOX = 264
const STEP = 12

/** Move and zoom a photo in a circle before it becomes the profile photo. */
export default function AvatarCropper({ file, t, onCancel, onDone }) {
  const [image, setImage] = useState(null)
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef(null)
  const pointers = useRef(new Map())

  useEffect(() => {
    const url = URL.createObjectURL(file)
    const next = new Image()
    let active = true
    next.onload = () => {
      if (!active) return
      setView(fitView(next.naturalWidth, next.naturalHeight, BOX))
      setImage(next)
    }
    next.onerror = () => { if (active) setFailed(true) }
    next.src = url
    return () => { active = false; URL.revokeObjectURL(url) }
  }, [file])

  useEffect(() => {
    if (image && canvasRef.current) drawCrop(canvasRef.current, image, view, BOX)
  }, [image, view])

  const size = image ? [image.naturalWidth, image.naturalHeight, BOX] : null
  const move = (dx, dy) => size && setView((v) => clampView({ ...v, x: v.x + dx, y: v.y + dy }, ...size))
  const zoomTo = (next) => size && setView((v) => zoomView(v, typeof next === 'function' ? next(v.zoom) : next, ...size))

  function onPointerDown(event) {
    event.currentTarget.setPointerCapture(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
  }

  function onPointerMove(event) {
    const all = pointers.current
    const last = all.get(event.pointerId)
    if (!last) return
    const now = { x: event.clientX, y: event.clientY }
    const other = [...all].find(([id]) => id !== event.pointerId)?.[1]
    all.set(event.pointerId, now)
    const share = other ? 2 : 1 // two fingers: each one moves half
    move((now.x - last.x) / share, (now.y - last.y) / share)
    if (other) {
      const before = Math.hypot(last.x - other.x, last.y - other.y)
      const after = Math.hypot(now.x - other.x, now.y - other.y)
      if (before > 0) zoomTo((zoom) => zoom * (after / before))
    }
  }

  const onPointerEnd = (event) => pointers.current.delete(event.pointerId)

  function onKeyDown(event) {
    const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key]
    if (!by) return
    event.preventDefault()
    move(...by)
  }

  async function finish() {
    setBusy(true)
    try {
      await onDone(await cropToFile(image, view, BOX))
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return createPortal(
    <div className="avatar-crop-backdrop" role="presentation" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel() } }}>
      <div className="avatar-crop" role="dialog" aria-modal="true" aria-labelledby="avatar-crop-title">
        <h2 id="avatar-crop-title">{t('avCropTitle')}</h2>
        {failed ? <p role="alert">{t('avUnreadable')}</p> : <>
          <p>{t('avCropHelp')}</p>
          <div
            className="avatar-crop-stage"
            tabIndex={0}
            role="group"
            aria-label={t('avCropHelp')}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onKeyDown={onKeyDown}
            onWheel={(event) => zoomTo((zoom) => zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08))}
          >
            <canvas ref={canvasRef} width={BOX * 2} height={BOX * 2} />
          </div>
          <label className="avatar-crop-zoom">
            <Minus size={18} aria-hidden="true" />
            <input type="range" min="1" max={MAX_ZOOM} step="0.01" value={view.zoom} disabled={!image} aria-label={t('avZoom')} onChange={(event) => zoomTo(Number(event.target.value))} />
            <Plus size={18} aria-hidden="true" />
          </label>
        </>}
        <div className="avatar-crop-actions">
          <button type="button" className="guest-signin-secondary" onClick={onCancel} disabled={busy}>{t('cancel')}</button>
          {!failed && <button type="button" className="guest-signin-primary" data-avatar="use" onClick={finish} disabled={!image || busy} autoFocus>{busy ? t('pleaseWait') : t('avUse')}</button>}
        </div>
      </div>
    </div>,
    document.getElementById('root') || document.body,
  )
}
