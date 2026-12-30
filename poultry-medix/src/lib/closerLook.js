/**
 * Fowlpox sits on the head, which is small in a photo of a whole or caged bird, and the photo model was
 * taught mostly with close-ups. When the first look gives fowlpox some room but nothing is certain, the
 * same model also looks at five smaller squares of the photo and the best one from 60% is used: 80% or more
 * is sure, 60 to 79% counts only when the AI check sees a typical sign too (dxPipeline.js). Measured in docs/VISION_MODEL.md. The phone app does the same (lib/ml/triage_service.dart).
 */
const POX = 'Fowlpox'
const FIRST_LOOK_MIN = 0.15
const SURE = 0.8
const LEAN = 0.6
const PART = 0.62

const confidenceOf = (predictions, label) => predictions.find((item) => item.disease === label)?.confidence ?? 0

/** The five squares [x, y, side]: four corners and the middle, each 62% of the photo's short side. */
export function closerSquares(width, height) {
  const side = Math.floor(Math.min(width, height) * PART)
  return [[0, 0], [1, 0], [0.5, 0.5], [0, 1], [1, 1]]
    .map(([u, v]) => [Math.floor(u * (width - side)), Math.floor(v * (height - side)), side])
}

/** `lookAt(square)` returns the model's predictions for one square. Returns the predictions to use. */
export function withCloserLook(first, width, height, lookAt) {
  if (confidenceOf(first, POX) < FIRST_LOOK_MIN || first.some((item) => item.confidence >= SURE)) return first
  let best = first
  for (const square of closerSquares(width, height)) {
    const closer = lookAt(square)
    if (confidenceOf(closer, POX) >= Math.max(LEAN, confidenceOf(best, POX))) best = closer
  }
  return best
}
