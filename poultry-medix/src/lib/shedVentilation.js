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

/**
 * Cooling-pad sizing. A 48-inch exhaust fan moves about 20,000 ft³/min (University of Kentucky,
 * Poultry Production Manual ch. 9) and a 6-inch pad is designed for about 350 ft/min of air through
 * it (Mississippi State Extension P3329), so each running fan needs about 57 ft² of pad.
 */
export const FAN_CFM = 20000
export const PAD_FACE_FPM = 350
/** Taller pad sections do not wet evenly (Kentucky ch. 9). */
export const PAD_MAX_HEIGHT_FT = 6

export function coolingPadAreaSqFt(fans) {
  const n = Math.round(positive(fans))
  return n > 0 ? Math.round((n * FAN_CFM) / PAD_FACE_FPM) : 0
}

/**
 * Where the pads go: on the end wall farthest from the exhaust fans (west), both sides of the door;
 * whatever does not fit there is split in two equal halves on the side walls, right across from each
 * other, starting at the same end (Kentucky ch. 9). Feet; every number is safe for bad input.
 */
export function padLayout({ lengthFt, widthFt, wallHeightFt, padSqFt, doorHalfFt = 2 }) {
  const L = positive(lengthFt)
  const W = positive(widthFt)
  const H = positive(wallHeightFt)
  const need = positive(padSqFt)
  const height = Math.max(0, Math.min(PAD_MAX_HEIGHT_FT, H - 1.5))
  const room = Math.max(0, W / 2 - positive(doorHalfFt) - 1)
  if (!(need > 0) || !(height > 0) || !(L > 0)) return { heightFt: 0, z0: 0, endWidthFt: 0, sideLengthFt: 0, areaSqFt: 0 }
  const endWidth = Math.min(room, need / (2 * height))
  const rest = Math.max(0, need - 2 * endWidth * height)
  const sideLength = Math.min(L * 0.35, rest / (2 * height))
  return { heightFt: height, z0: 0.9, endWidthFt: endWidth, sideLengthFt: sideLength, areaSqFt: 2 * height * (endWidth + sideLength) }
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

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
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
  // Summer wind in Bangladesh comes from the south (Banglapedia, Climate): v 1 = south wall.
  const across = (us) => us.map((u) => [[u, 1.14], [u, -0.14]])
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
      // In through the pads (west end wall and the first part of both side walls), out at the east fans.
      return {
        arrows: [
          ...[0.2, 0.8].map((v) => [[-0.17, v], [0.04, v], [0.55, 0.5 + (v - 0.5) * 0.8], [1.06, 0.5 + (v - 0.5) * 0.6]]),
          [[-0.04, -0.16], [-0.04, 0.16], [0.14, 0.42], [0.94, 0.46]],
          [[-0.04, 1.16], [-0.04, 0.84], [0.14, 0.58], [0.94, 0.54]],
        ],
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
 * { paths: [[x, y, z][]], warm: [bool] (warm air on its way out), ducts: [[x, y]], intake: index of
 * the point where the path passes the pads (extraction with pads), else 0 }.
 */
export function ventilationFlowPaths(mode, { lengthFt, widthFt, wallHeightFt, ridgeHeightFt, dwarfFt = 2, padSqFt = 0, doorHalfFt = 2 }) {
  const L = Math.max(1, positive(lengthFt) || 1)
  const W = Math.max(1, positive(widthFt) || 1)
  const H = Math.max(1, positive(wallHeightFt) || 1)
  const R = Math.max(H, positive(ridgeHeightFt) || H)
  const hx = L / 2
  const hy = W / 2
  const dwarf = Math.min(Math.max(0, Number(dwarfFt) || 0), H)
  const X = (f) => -hx + f * L
  const m = VENTILATION_MODES.includes(mode) ? mode : 'natural'
  const paths = []
  const warm = []
  const ducts = []
  let intake = 0
  const add = (pts, isWarm = false) => {
    paths.push(pts)
    warm.push(isWarm)
  }
  // Air enters just above the low wall and passes at bird height; the lee (north) side lets it out.
  const inZ = Math.min(H - 0.5, dwarf + 1.4)
  const lowZ = Math.min(inZ, 1.9)
  const rise = (x, side) => add([[x, side * -2, 1.6], [x, side * -0.6, R - 1.6], [x, side * 0.5, R + 0.1], [x, side * 3.2, R + 0.6], [x, side * 6, R + 1.8]], true)
  switch (m) {
    case 'horizontal':
      for (const f of [0.14, 0.32, 0.5, 0.68, 0.86]) add([[X(f), -hy - 8, inZ + 0.6], [X(f), -hy, inZ], [X(f), 0, lowZ], [X(f), hy, inZ], [X(f), hy + 8, inZ + 0.6]])
      break
    case 'vertical':
      for (const f of [0.22, 0.5, 0.78]) {
        for (const s of [1, -1]) {
          add([[X(f), s * (hy + 7), inZ + 0.4], [X(f), s * hy, inZ], [X(f), s * hy * 0.45, lowZ], [X(f), s * 1.6, R - 2.4], [X(f), s * 0.5, R + 0.1], [X(f), s * 3.2, R + 0.6], [X(f), s * 5.5, R + 1.8]])
        }
      }
      break
    case 'kings':
      for (const f of [0.3, 0.7]) {
        for (const s of [1, -1]) {
          add([[X(f), s * (hy + 5), H - 0.4], [X(f), s * (hy - 3), H - 1.2], [X(f), s * Math.max(1.5, hy - 5), 1.6], [X(f), s * 1.2, 0.9]])
        }
        add([[X(f), 0, 1], [X(f), 0, R + 4]], true)
        ducts.push([X(f), 0])
      }
      break
    case 'plenum':
      for (const s of [1, -1]) {
        const y = s * Math.max(doorHalfFt + 1, hy * 0.55)
        add([[-hx - 6, y, 3.4], [-hx + 0.5, y, 3.2], [0, y * 0.9, lowZ + 0.4], [hx - 3, y * 0.7, lowZ + 0.8], [hx + 5, y * 0.7, 3]])
        add([[-hx + 0.5, y, 3.4], [-hx * 0.4, y, 2.6], [hx * 0.35, s * (hy - 1), 3.4], [hx * 0.55, s * (hy + 6), 4]])
      }
      break
    case 'extraction': {
      const pads = padLayout({ lengthFt: L, widthFt: W, wallHeightFt: H, padSqFt, doorHalfFt })
      const outY = (y) => clamp(y * 0.72, -hy + 2, hy - 2)
      if (pads.areaSqFt > 0) {
        intake = 1
        const pz = pads.z0 + pads.heightFt * 0.5
        for (const s of [1, -1]) {
          for (const f of pads.endWidthFt > 6 ? [0.24, 0.76] : [0.5]) {
            const y = s * (doorHalfFt + 0.5 + pads.endWidthFt * f)
            add([[-hx - 9, y, pz], [-hx - 0.3, y, pz], [-hx + 9, y * 0.96, 2.2], [0, y * 0.85, 1.9], [hx - 6, outY(y), 2.4], [hx + 9, outY(y), 2.8]])
          }
          if (pads.sideLengthFt > 1) {
            const x = -hx + 0.6 + pads.sideLengthFt * 0.5
            add([[x, s * (hy + 8), pz], [x, s * (hy + 0.3), pz], [x + 5, s * (hy - 4), 2.2], [0, s * hy * 0.5, 1.9], [hx - 6, s * hy * 0.3, 2.4], [hx + 9, s * hy * 0.3, 2.8]])
          }
        }
      } else {
        // No pads: fresh air is drawn in through the openings at the west end.
        for (const s of [1, -1]) {
          for (const f of [0.06, 0.2]) {
            add([[X(f), s * (hy + 7), inZ + 0.4], [X(f), s * hy, inZ], [X(f) + 6, s * hy * 0.6, lowZ], [hx - 6, s * hy * (0.2 + f), 2.4], [hx + 8, s * hy * (0.2 + f), 2.8]])
          }
        }
      }
      break
    }
    default:
      for (const f of [0.14, 0.38, 0.62, 0.86]) add([[X(f), -hy - 9, inZ + 0.8], [X(f), -hy, inZ], [X(f), 0, lowZ], [X(f), hy, inZ + 0.2], [X(f), hy + 8, inZ + 1]])
      for (const f of [0.26, 0.74]) rise(X(f), 1)
  }
  return { paths, warm, ducts, intake }
}
