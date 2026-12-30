/**
 * Runs the PoultryMedix photo classifier (MobileNetV2, 10 classes, docs/VISION_MODEL.md) in plain JavaScript: the same
 * exported network and weights as the Android app, served from /models/vision, so web and app give the
 * same answer, with no TensorFlow.js, no WebGL and no download from another site.
 * Input: RGB bytes of a 224 × 224 photo, scaled to -1…1. Output: one probability per label.
 */
export function createVisionEngine(spec, weights) {
  const size = 224

  function convolve(op, input) {
    const { h, w, k, s, cin, cout, kernelOff, biasOff, pad } = op
    const out = new Float32Array(h * w * cout)
    const depthwise = op.op === 'dw'
    for (let row = 0; row < h; row += 1) {
      for (let col = 0; col < w; col += 1) {
        const o = (row * w + col) * cout
        for (let c = 0; c < cout; c += 1) out[o + c] = weights[biasOff + c]
        for (let a = 0; a < k; a += 1) {
          const iy = row * s + a - pad[0]
          if (iy < 0 || iy >= input.h) continue
          for (let b = 0; b < k; b += 1) {
            const ix = col * s + b - pad[2]
            if (ix < 0 || ix >= input.w) continue
            const i = (iy * input.w + ix) * input.c
            if (depthwise) {
              const kernel = kernelOff + (a * k + b) * cout
              for (let c = 0; c < cout; c += 1) out[o + c] += input.data[i + c] * weights[kernel + c]
            } else {
              const kernel = kernelOff + (a * k + b) * cin * cout
              for (let n = 0; n < cin; n += 1) {
                const value = input.data[i + n]
                if (value === 0) continue
                const from = kernel + n * cout
                for (let c = 0; c < cout; c += 1) out[o + c] += value * weights[from + c]
              }
            }
          }
        }
        if (op.relu6) for (let c = 0; c < cout; c += 1) out[o + c] = Math.min(6, Math.max(0, out[o + c]))
      }
    }
    return { data: out, h, w, c: cout }
  }

  function dense(op, input) {
    const out = new Float32Array(op.cout)
    for (let c = 0; c < op.cout; c += 1) {
      let sum = op.biasOff >= 0 ? weights[op.biasOff + c] : 0
      for (let n = 0; n < op.cin; n += 1) sum += input.data[n] * weights[op.kernelOff + n * op.cout + c]
      out[c] = op.act === 'relu' ? Math.max(0, sum) : sum
    }
    if (op.act === 'softmax') {
      const max = Math.max(...out)
      let total = 0
      for (let c = 0; c < out.length; c += 1) total += out[c] = Math.exp(out[c] - max)
      for (let c = 0; c < out.length; c += 1) out[c] /= total
    }
    return { data: out, h: 1, w: 1, c: op.cout }
  }

  /** rgba: canvas pixels (alpha ignored). */
  function predict(rgba) {
    const input = new Float32Array(size * size * 3)
    for (let i = 0; i < size * size; i += 1) for (let c = 0; c < 3; c += 1) input[i * 3 + c] = rgba[i * 4 + c] / 127 - 1
    const layers = [{ data: input, h: size, w: size, c: 3 }]
    for (const op of spec.ops) {
      if (op.op === 'conv' || op.op === 'dw') layers.push(convolve(op, layers[op.src]))
      else if (op.op === 'add') {
        const other = layers[op.b].data
        layers.push({ data: layers[op.a].data.map((value, i) => value + other[i]), h: op.h, w: op.w, c: op.cout })
      } else if (op.op === 'gap') {
        const from = layers[op.src]
        const out = new Float32Array(from.c)
        for (let i = 0; i < from.data.length; i += 1) out[i % from.c] += from.data[i] / (from.h * from.w)
        layers.push({ data: out, h: 1, w: 1, c: from.c })
      } else layers.push(dense(op, layers[op.src]))
    }
    return spec.labels.map((label, i) => ({ disease: label.trim(), confidence: layers.at(-1).data[i] }))
  }

  return { predict, labels: spec.labels }
}

let enginePromise = null

export function loadVisionEngine(base = '/models/vision/') {
  enginePromise ||= Promise.all([
    fetch(`${base}ops.json`).then((response) => (response.ok ? response.json() : Promise.reject(new Error(`ops ${response.status}`)))),
    fetch(`${base}ops-weights.bin`).then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`weights ${response.status}`)))),
  ]).then(([spec, buffer]) => createVisionEngine(spec, new Float32Array(buffer))).catch((error) => {
    enginePromise = null
    throw error
  })
  return enginePromise
}
