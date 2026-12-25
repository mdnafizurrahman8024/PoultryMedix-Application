/**
 * Paints one frame of the 3D shed on a <canvas>. All geometry comes from lib/shed3dScene.js; this
 * file only strokes and fills. Flutter's ShedScenePainter does the same with the same list.
 */
import {
  SHED_PALETTE,
  buildRenderList,
  compassNorthAngle,
  mixColor,
  pickNames,
  placeCallouts,
  resolveLabelOverlaps,
  shadeColor,
} from '../../lib/shed3dScene.js'

const FONT = '"Noto Sans Bengali", system-ui, -apple-system, "Segoe UI", sans-serif'
const DIM_FONT = `600 12px ${FONT}`
const NAME_FONT = `600 12px ${FONT}`
const LABEL_H = 20

const cache = new Map()
/** shadeColor with a small cache: a frame asks for the same few hundred colours again and again. */
function tint(hex, shade = 1, alpha = 1) {
  const s = Math.round(shade * 50)
  const a = Math.round(alpha * 50)
  const key = `${hex}|${s}|${a}`
  let v = cache.get(key)
  if (v === undefined) {
    if (cache.size > 4000) cache.clear()
    v = shadeColor(hex, s / 50, a / 50)
    cache.set(key, v)
  }
  return v
}

function drawCylinder(ctx, it, pal, amb) {
  const left = Math.min(it.x0 - it.rx0, it.x1 - it.rx1)
  const right = Math.max(it.x0 + it.rx0, it.x1 + it.rx1)
  const hex = pal[it.fill]
  if (right - left > 3) {
    const g = ctx.createLinearGradient(left, 0, right, 0)
    g.addColorStop(0, tint(hex, 0.92 * amb, it.alpha))
    g.addColorStop(0.32, tint(hex, 1.12 * amb, it.alpha))
    g.addColorStop(1, tint(hex, 0.64 * amb, it.alpha))
    ctx.fillStyle = g
  } else ctx.fillStyle = tint(hex, 0.92 * amb, it.alpha)
  ctx.beginPath()
  ctx.moveTo(it.x0 - it.rx0, it.y0)
  ctx.lineTo(it.x1 - it.rx1, it.y1)
  ctx.ellipse(it.x1, it.y1, it.rx1, it.ry1, 0, Math.PI, Math.PI * 2)
  ctx.lineTo(it.x0 + it.rx0, it.y0)
  ctx.ellipse(it.x0, it.y0, it.rx0, it.ry0, 0, 0, Math.PI)
  ctx.closePath()
  ctx.fill()
  const [x, y, rx, ry] = it.above ? [it.x1, it.y1, it.rx1, it.ry1] : [it.x0, it.y0, it.rx0, it.ry0]
  ctx.fillStyle = tint(pal[it.top], (it.above ? it.topShade : 0.6) * amb, it.alpha)
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fill()
}

function drawGlow(ctx, it, pal, night) {
  const alpha = it.night && !night ? it.alpha * it.day : it.alpha
  if (!(alpha > 0.01) || !(it.rx > 0.5) || !(it.ry > 0.2)) return
  ctx.save()
  ctx.translate(it.x, it.y)
  ctx.scale(1, it.ry / it.rx)
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, it.rx)
  g.addColorStop(0, tint(pal[it.color], 1, alpha))
  g.addColorStop(0.35, tint(pal[it.color], 1, alpha * 0.55))
  g.addColorStop(1, tint(pal[it.color], 1, 0))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, it.rx, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawStreak(ctx, it, pal) {
  const color = mixColor(pal.airCool, pal.airWarm, it.heat)
  const n = it.pts.length
  for (let i = 1; i < n; i += 1) {
    ctx.strokeStyle = tint(color, 1, (it.alpha * i) / (n - 1))
    ctx.lineWidth = it.width * (0.45 + (0.55 * i) / (n - 1))
    ctx.beginPath()
    ctx.moveTo(it.pts[i - 1].x, it.pts[i - 1].y)
    ctx.lineTo(it.pts[i].x, it.pts[i].y)
    ctx.stroke()
  }
  const b = it.pts[n - 1]
  const a = it.pts[n - 2]
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  if (len < 1.5) return
  const ux = (b.x - a.x) / len
  const uy = (b.y - a.y) / len
  const s = Math.min(9, 2.5 + it.width * 1.9)
  ctx.fillStyle = tint(color, 1, it.alpha)
  ctx.beginPath()
  ctx.moveTo(b.x + ux * s * 0.9, b.y + uy * s * 0.9)
  ctx.lineTo(b.x - ux * s * 0.5 - uy * s * 0.6, b.y - uy * s * 0.5 + ux * s * 0.6)
  ctx.lineTo(b.x - ux * s * 0.5 + uy * s * 0.6, b.y - uy * s * 0.5 - ux * s * 0.6)
  ctx.closePath()
  ctx.fill()
}

const PAGE = 1024
const MAX_PAGES = 6

/**
 * Bird pictures: a flock has thousands of birds but only a few hundred looks, so each look is painted
 * once into a page and stamped from there. All new looks of a frame are painted before the first
 * stamp, because a browser copies a page again whenever it changes between two stamps.
 */
class BirdSheet {
  constructor() {
    this.pages = []
    this.cells = new Map()
  }

  /** Paint the looks this frame needs (a limited number per frame, the rest is drawn directly). */
  prepare(flock, list, amb, dpr) {
    if (this.owner !== flock || this.amb !== amb || this.dpr !== dpr) {
      this.owner = flock
      this.amb = amb
      this.dpr = dpr
      this.reset()
    }
    let budget = 300
    for (const it of list) {
      if (it.type !== 'bird' || it.px > 44 || this.cells.has(it.key)) continue
      if (!this.add(it)) {
        this.reset()
        break
      }
      budget -= 1
      if (budget <= 0) break
    }
  }

  reset() {
    this.cells.clear()
    this.page = 0
    this.x = 0
    this.y = 0
    this.row = 0
    for (const p of this.pages) {
      p.ctx.setTransform(1, 0, 0, 1, 0, 0)
      p.ctx.clearRect(0, 0, PAGE, PAGE)
    }
  }

  add(it) {
    // Feet at (half, up): room for a stretched neck above and the breast below when seen from the top.
    const half = Math.ceil(it.px * 1.02 * this.dpr) + 1
    const up = Math.ceil(it.px * 2 * this.dpr) + 1
    const w = half * 2
    const h = up + Math.ceil(it.px * 0.66 * this.dpr) + 1
    if (this.x + w > PAGE) {
      this.x = 0
      this.y += this.row
      this.row = 0
    }
    if (this.y + h > PAGE) {
      this.page += 1
      this.x = 0
      this.y = 0
      this.row = 0
    }
    if (this.page >= MAX_PAGES) return false
    if (!this.pages[this.page]) {
      const canvas = document.createElement('canvas')
      canvas.width = PAGE
      canvas.height = PAGE
      const ctx = canvas.getContext('2d')
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      this.pages[this.page] = { canvas, ctx }
    }
    const { canvas, ctx } = this.pages[this.page]
    const c = { canvas, x: this.x, y: this.y, w, h, half, up, px: it.px }
    this.x += w
    this.row = Math.max(this.row, h)
    ctx.setTransform(this.dpr, 0, 0, this.dpr, c.x + half - it.x * this.dpr, c.y + up - it.y * this.dpr)
    drawBird(ctx, it, this.amb)
    this.cells.set(it.key, c)
    return true
  }

  stamp(ctx, it) {
    const c = it.px > 44 ? null : this.cells.get(it.key)
    if (!c) return false
    const k = it.px / c.px / this.dpr
    ctx.drawImage(c.canvas, c.x, c.y, c.w, c.h, it.x - c.half * k, it.y - c.up * k, c.w * k, c.h * k)
    return true
  }
}

const sheet = typeof document === 'undefined' ? null : new BirdSheet()

function drawBird(ctx, it, amb) {
  if (it.legs) {
    for (const l of it.legs) {
      ctx.strokeStyle = tint(l.color, 0.88 * amb)
      ctx.lineWidth = l.w
      ctx.beginPath()
      ctx.moveTo(l.a.x, l.a.y)
      ctx.lineTo(l.b.x, l.b.y)
      ctx.lineTo(l.c.x, l.c.y)
      ctx.stroke()
    }
  }
  const soft = it.px > 9
  for (const p of it.parts) {
    if (p.rx < 0.25) continue
    const ry = Math.max(0.2, p.ry)
    // A darker rim and a lighter upper side give the plumage its volume.
    ctx.fillStyle = tint(p.color, (soft ? 0.76 : 0.97) * p.tone * amb)
    ctx.beginPath()
    ctx.ellipse(p.x, p.y, p.rx, ry, p.rot, 0, Math.PI * 2)
    ctx.fill()
    if (soft && p.rx > 1.6) {
      const off = Math.min(p.rx, ry) * 0.16
      ctx.fillStyle = tint(p.color, 1.02 * p.tone * amb)
      ctx.beginPath()
      ctx.ellipse(p.x - off * 0.5, p.y - off, p.rx * 0.86, ry * 0.82, p.rot, 0, Math.PI * 2)
      ctx.fill()
      if (it.px > 26 && p.rx > 5) {
        ctx.fillStyle = tint(p.color, 1.16 * p.tone * amb, 0.7)
        ctx.beginPath()
        ctx.ellipse(p.x - off * 1.1, p.y - off * 2, p.rx * 0.58, ry * 0.44, p.rot, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
}

function pill(ctx, x, y, w, h, pal, edge) {
  ctx.fillStyle = tint(pal.labelBg, 1, 0.94)
  ctx.strokeStyle = tint(edge, 1, 0.5)
  ctx.lineWidth = 1
  ctx.beginPath()
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, 6)
  else ctx.rect(x - w / 2, y - h / 2, w, h)
  ctx.fill()
  ctx.stroke()
}

function drawCompass(ctx, view, pal, north, width) {
  const cx = width - 38
  const cy = 38
  const a = compassNorthAngle(view)
  ctx.save()
  ctx.fillStyle = tint(pal.labelBg, 1, 0.9)
  ctx.strokeStyle = tint(pal.compass, 1, 0.5)
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(cx, cy, 18, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.translate(cx, cy)
  ctx.rotate(a + Math.PI / 2)
  for (const [tip, color, alpha] of [[-13, pal.compassN, 1], [13, pal.compass, 0.45]]) {
    ctx.fillStyle = tint(color, 1, alpha)
    ctx.beginPath()
    ctx.moveTo(0, tip)
    ctx.lineTo(4.5, 0)
    ctx.lineTo(-4.5, 0)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  ctx.font = `700 11px ${FONT}`
  ctx.fillStyle = pal.compassN
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(north, cx + Math.cos(a) * 26, cy + Math.sin(a) * 26)
}

/**
 * opts: { night, time (s), names, dims, format(key, value) → text, north, taken: boxes covered by buttons }. Returns the number of
 * birds painted, which the tests and the debug tools read.
 */
export function paintShed(ctx, scene, cam, w, h, opts) {
  const night = Boolean(opts.night)
  const pal = SHED_PALETTE[night ? 'night' : 'day']
  const amb = pal.ambient
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, pal.skyTop)
  sky.addColorStop(1, pal.skyBottom)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  const { list, view } = buildRenderList(scene, cam, w, h, opts.time)
  const labels = []
  let birds = 0
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  sheet?.prepare(scene.flock, list, amb, opts.dpr || 2)
  let shadows = false
  for (const it of list) {
    if (shadows && it.fill !== 'shadow') {
      ctx.fill()
      shadows = false
    }
    switch (it.type) {
      case 'poly':
        if (it.day && night) break
        ctx.beginPath()
        ctx.moveTo(it.pts[0].x, it.pts[0].y)
        for (let i = 1; i < it.pts.length; i += 1) ctx.lineTo(it.pts[i].x, it.pts[i].y)
        ctx.closePath()
        ctx.fillStyle = tint(pal[it.fill], it.shade, it.alpha)
        ctx.fill()
        if (it.stroke) {
          ctx.strokeStyle = tint(pal[it.stroke], 1, Math.min(0.55, it.alpha * 0.5 + 0.1))
          ctx.lineWidth = it.lineWidth
          ctx.stroke()
        }
        break
      case 'segs':
        if (it.dims && !opts.dims) break
        ctx.strokeStyle = tint(pal[it.color], 1, it.alpha)
        ctx.lineWidth = it.width
        ctx.beginPath()
        for (let i = 0; i < it.xy.length; i += 4) {
          ctx.moveTo(it.xy[i], it.xy[i + 1])
          ctx.lineTo(it.xy[i + 2], it.xy[i + 3])
        }
        ctx.stroke()
        break
      case 'cyl':
        drawCylinder(ctx, it, pal, amb)
        break
      case 'ell':
        if (it.rx < 0.3) break
        if (it.fill === 'shadow') {
          // All bird shadows in one fill, so they never darken each other.
          if (!shadows) {
            shadows = true
            ctx.fillStyle = tint(pal.shadow, 1, it.alpha)
            ctx.beginPath()
          }
          ctx.moveTo(it.x + Math.cos(it.rot) * it.rx, it.y + Math.sin(it.rot) * it.rx)
          ctx.ellipse(it.x, it.y, it.rx, Math.max(0.2, it.ry), it.rot, 0, Math.PI * 2)
          break
        }
        ctx.fillStyle = tint(pal[it.fill], it.shade * (it.fill === 'bulb' ? 1 : amb), it.alpha)
        ctx.beginPath()
        ctx.ellipse(it.x, it.y, it.rx, Math.max(0.2, it.ry), it.rot, 0, Math.PI * 2)
        ctx.fill()
        break
      case 'glow':
        drawGlow(ctx, it, pal, night)
        break
      case 'streak':
        drawStreak(ctx, it, pal)
        break
      case 'bird':
        birds += 1
        if (!sheet?.stamp(ctx, it)) drawBird(ctx, it, amb)
        break
      default:
        labels.push(it)
    }
  }

  // Labels last: measurements are nudged apart, names that find no free place are left out.
  const taken = [{ x: w - 38, y: 38, w: 70, h: 70 }, ...(opts.taken || [])]
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const dims = opts.dims ? labels.filter((l) => l.group === 'dims' && l.x > -20 && l.x < w + 20 && l.y > -20 && l.y < h + 20) : []
  ctx.font = DIM_FONT
  const dimTexts = dims.map((l) => opts.format(l.key, l.value))
  const dimBoxes = dims.map((l, i) => ({ x: l.x, y: l.y, w: ctx.measureText(dimTexts[i]).width + 14, h: LABEL_H }))
  const dimAt = resolveLabelOverlaps(dimBoxes, w, h, taken)
  dimAt.forEach((p, i) => taken.push({ x: p.x, y: p.y, w: dimBoxes[i].w, h: LABEL_H }))
  ctx.font = NAME_FONT
  const names = opts.names ? pickNames(labels.filter((l) => l.group === 'names'), w, h, dims.length) : []
  const nameTexts = names.map((l) => opts.format(l.key, l.value))
  const nameBoxes = names.map((l, i) => ({ x: l.x, y: l.y, lift: l.lift, w: ctx.measureText(nameTexts[i]).width + 16, h: LABEL_H }))
  const nameAt = placeCallouts(nameBoxes, w, h, taken)
  // All pointer lines first, so none runs across a text.
  const pointer = (a, p, color) => {
    ctx.strokeStyle = tint(color, 1, 0.65)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(p.x, p.y + (a.y > p.y ? LABEL_H / 2 : -LABEL_H / 2))
    ctx.stroke()
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(a.x, a.y, 2.4, 0, Math.PI * 2)
    ctx.fill()
  }
  dimAt.forEach((p, i) => {
    if (Math.abs(p.y - dims[i].y) > LABEL_H) pointer(dims[i], p, pal.dim)
  })
  nameAt.forEach((p, i) => p && pointer(names[i], p, pal.label))
  const write = (at, boxes, texts, font, edge) => {
    ctx.font = font
    at.forEach((p, i) => {
      if (!p) return
      pill(ctx, p.x, p.y, boxes[i].w, LABEL_H, pal, edge)
      ctx.fillStyle = pal.label
      ctx.fillText(texts[i], p.x, p.y + 1)
    })
  }
  write(dimAt, dimBoxes, dimTexts, DIM_FONT, pal.dim)
  write(nameAt, nameBoxes, nameTexts, NAME_FONT, pal.label)
  drawCompass(ctx, view, pal, opts.north, w)
  return birds
}
