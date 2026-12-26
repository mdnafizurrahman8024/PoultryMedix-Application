/**
 * Where a photo sits in the square the user crops it with (the circle is drawn inside that square).
 * `view` is { zoom, x, y }: zoom 1 just covers the square, x / y move the photo in screen pixels.
 * The phone app has the same sums in lib/core/avatar_crop.dart.
 */
export const AVATAR_SIZE = 512
export const MAX_ZOOM = 4
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const scaleOf = (view, w, h, box) => (box / Math.min(w, h)) * view.zoom

/** Never lets the photo leave an empty edge in the square. */
export function clampView(view, w, h, box) {
  const zoom = clamp(view.zoom, 1, MAX_ZOOM)
  const scale = scaleOf({ zoom }, w, h, box)
  const roomX = Math.max(0, (w * scale - box) / 2)
  const roomY = Math.max(0, (h * scale - box) / 2)
  return { zoom, x: clamp(view.x, -roomX, roomX), y: clamp(view.y, -roomY, roomY) }
}

/** The first view: the whole short side, and in an upright photo nearer the top, where the face is. */
export function fitView(w, h, box) {
  const roomY = Math.max(0, (h * (box / Math.min(w, h)) - box) / 2)
  return { zoom: 1, x: 0, y: roomY * 0.6 }
}

export function zoomView(view, zoom, w, h, box) {
  const next = clamp(zoom, 1, MAX_ZOOM)
  return clampView({ zoom: next, x: view.x * (next / view.zoom), y: view.y * (next / view.zoom) }, w, h, box)
}

/** The square of the original photo that is seen. */
export function cropRect(view, w, h, box) {
  const scale = scaleOf(view, w, h, box)
  const size = box / scale
  return { x: w / 2 - view.x / scale - size / 2, y: h / 2 - view.y / scale - size / 2, size }
}

/** Preview and result are drawn by the same lines, so what the user sees is what is saved. */
export function drawCrop(canvas, image, view, box) {
  const ctx = canvas.getContext('2d')
  const r = cropRect(view, image.naturalWidth, image.naturalHeight, box)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, r.x, r.y, r.size, r.size, 0, 0, canvas.width, canvas.height)
}

/** { file, dataUrl } of the finished photo, always 512 x 512 JPEG. */
export async function cropToFile(image, view, box) {
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE
  canvas.height = AVATAR_SIZE
  drawCrop(canvas, image, view, box)
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.88) })
  if (!blob) throw new Error('crop failed')
  return { file: new File([blob], 'profile-photo.jpg', { type: 'image/jpeg' }), dataUrl: canvas.toDataURL('image/jpeg', 0.88) }
}
