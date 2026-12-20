/**
 * Farm Planner ventilation modes + air space, shared by the 2D plan and the 3D view.
 * Mirrored by Flutter lib/features/farm/planner/shed_ventilation.dart.
 *
 * Mode classification and the air-space range come from the vet lecture notes and stay
 * 'provisional' (see provisionalLectureStandards.js); the arrow paths are a teaching picture of how
 * air moves in each mode, not an engineering airflow model.
 */
import { AIR_SPACE_PER_BIRD_CFT, VENTILATION_MODES } from './provisionalLectureStandards.js'

export { VENTILATION_MODES }

/** Controlled (EC) shed → extraction (exhaust); open-sided → natural. */
export function defaultVentilationMode(type) {
  return type === 'ec' ? 'extraction' : 'natural'
}

/** A known mode, else the default for the shed type. */
export function normalizeVentilationMode(mode, type) {
  return VENTILATION_MODES.includes(mode) ? mode : defaultVentilationMode(type)
}

/** Where the fans sit: exhaust on the east gable, supply (plenum) on the west gable, else stir fans. */
export function fanPlacement(mode) {
  if (mode === 'extraction') return 'east'
  if (mode === 'plenum') return 'west'
  return 'ceiling'
}

function positive(v) {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Gable shed air volume (cu ft): floor × wall height + the roof triangle. 0 for bad input. */
export function shedVolumeCuFt({ lengthFt, widthFt, wallHeightFt, ridgeHeightFt }) {
  const L = positive(lengthFt)
  const W = positive(widthFt)
  const H = positive(wallHeightFt)
  const R = Math.max(H, positive(ridgeHeightFt))
  if (!L || !W || !H) return 0
  return L * W * H + (L * W * (R - H)) / 2
}

/** Cubic feet of air per bird, one decimal; null when there are no birds or no volume. */
export function airSpacePerBird(dims, birds) {
  const volume = shedVolumeCuFt(dims)
  const n = Math.round(positive(birds))
  if (!(volume > 0) || !(n > 0)) return null
  const v = volume / n
  return Number.isFinite(v) ? Math.round(v * 10) / 10 : null
}

/** 'unknown' | 'low' (below the provisional lecture range) | 'ok' | 'high'. */
export function airSpaceStatus(value) {
  if (value == null || !Number.isFinite(value)) return 'unknown'
  const { min, max } = AIR_SPACE_PER_BIRD_CFT.value
  if (value < min) return 'low'
  if (value > max) return 'high'
  return 'ok'
}

/**
 * 2D plan picture for a mode, in plan fractions: u 0 = west … 1 = east, v 0 = north … 1 = south
 * (values outside 0..1 sit just outside the walls). arrows: polylines (flow direction = point order);
 * up: points where air leaves upward through the roof; ducts: King's outlet shafts; fans: side.
 */
export function ventilationPlan(mode) {
  const m = VENTILATION_MODES.includes(mode) ? mode : 'natural'
  const across = (us) => us.map((u) => [[u, -0.14], [u, 1.14]])
  switch (m) {
    case 'horizontal':
      return { arrows: across([0.24, 0.44, 0.64, 0.84]), up: [], ducts: [], fans: 'ceiling' }
    case 'vertical':
      return {
        arrows: [0.3, 0.55, 0.8].flatMap((u) => [[[u, -0.12], [u, 0.4]], [[u, 1.12], [u, 0.6]]]),
        up: [[0.3, 0.5], [0.55, 0.5], [0.8, 0.5]],
        ducts: [],
        fans: 'ceiling',
      }
    case 'kings':
      return {
        arrows: [0.3, 0.7].flatMap((u) => [[[u - 0.05, -0.1], [u - 0.05, 0.3], [u, 0.44]], [[u + 0.05, 1.1], [u + 0.05, 0.7], [u, 0.56]]]),
        up: [[0.3, 0.5], [0.7, 0.5]],
        ducts: [[0.3, 0.5], [0.7, 0.5]],
        fans: 'ceiling',
      }
    case 'plenum':
      return {
        arrows: [
          [[0.08, 0.32], [0.62, 0.24], [0.84, -0.12]],
          [[0.08, 0.5], [1.1, 0.5]],
          [[0.08, 0.68], [0.62, 0.76], [0.84, 1.12]],
        ],
        up: [],
        ducts: [],
        fans: 'west',
      }
    case 'extraction':
      return {
        arrows: [0.24, 0.5, 0.76].map((v) => [[0.06, v], [0.55, 0.5 + (v - 0.5) * 0.75], [0.95, 0.5 + (v - 0.5) * 0.4]]),
        up: [],
        ducts: [],
        fans: 'east',
      }
    default:
      return { arrows: across([0.3, 0.55, 0.8]), up: [[0.42, 0.5], [0.68, 0.5]], ducts: [], fans: 'ceiling' }
  }
}

/**
 * 3D airflow polylines in shed-local feet (x = East along the length, y = North, z = up) for a mode.
 * { paths: [[x, y, z][]], ducts: [[x, y]] }.
 */
export function ventilationFlowPaths(mode, { lengthFt, widthFt, wallHeightFt, ridgeHeightFt, dwarfFt = 2 }) {
  const L = Math.max(1, positive(lengthFt) || 1)
  const W = Math.max(1, positive(widthFt) || 1)
  const H = Math.max(1, positive(wallHeightFt) || 1)
  const R = Math.max(H, positive(ridgeHeightFt) || H)
  const hx = L / 2
  const hy = W / 2
  const dwarf = Math.min(Math.max(0, Number(dwarfFt) || 0), H)
  const mid = dwarf + (H - dwarf) / 2
  const X = (f) => -hx + f * L
  const m = VENTILATION_MODES.includes(mode) ? mode : 'natural'
  const paths = []
  const ducts = []
  switch (m) {
    case 'horizontal':
      for (const f of [0.25, 0.45, 0.65, 0.85]) paths.push([[X(f), hy + 4, mid], [X(f), -hy - 4, mid]])
      break
    case 'vertical':
      for (const f of [0.3, 0.55, 0.8]) {
        for (const s of [1, -1]) {
          paths.push([[X(f), s * (hy + 3), dwarf + 0.6], [X(f), s * (hy - 3), dwarf + 1.2], [X(f), s * 1.2, R - 1.5], [X(f), 0, R + 3]])
        }
      }
      break
    case 'kings':
      for (const f of [0.3, 0.7]) {
        for (const s of [1, -1]) {
          paths.push([[X(f), s * (hy + 2), H - 0.6], [X(f), s * (hy - 3), H - 1.2], [X(f), s * Math.max(1.5, hy - 5), 1.2], [X(f), s * 1.2, 0.9]])
        }
        paths.push([[X(f), 0, 1], [X(f), 0, R + 3]])
        ducts.push([X(f), 0])
      }
      break
    case 'plenum':
      paths.push([[-hx + 0.5, 0, H * 0.6], [hx + 4, 0, H * 0.6]])
      for (const s of [1, -1]) {
        paths.push([[-hx + 0.5, s * hy * 0.5, H * 0.6], [0, s * hy * 0.6, H * 0.6], [hx * 0.6, s * (hy + 3), H * 0.7]])
      }
      break
    case 'extraction':
      for (const y of [-hy * 0.55, 0, hy * 0.55]) paths.push([[-hx - 2, y, H * 0.5], [0, y * 0.8, H * 0.5], [hx + 2, y * 0.35, H * 0.5]])
      break
    default:
      for (const f of [0.3, 0.55, 0.8]) paths.push([[X(f), hy + 4, mid + 0.5], [X(f), 0, mid], [X(f), -hy - 4, mid - 0.5]])
      for (const f of [0.42, 0.68]) paths.push([[X(f), 3, 1.5], [X(f), 1, R - 1.5], [X(f), 0, R + 3]])
  }
  return { paths, ducts }
}
