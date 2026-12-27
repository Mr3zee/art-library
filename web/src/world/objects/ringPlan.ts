import { CARD, CASE, CASE_DEPTH, CASE_END } from './caseForm.ts'

/** The ring has a case for each old label that a library can keep. */
export const RING_CASES = 10
/** The cases hang in two fans, one below the other. */
const FAN = 5

/**
 * The hook and the ring in millimeters. The origin is the middle of the wire of the hook, where the ring rests. `out` is the distance to the wall: all cases
 * hang in front of the rail of the wall, which is 17.4 mm deep.
 */
export const RING = { hook: 1.5, radius: 10, wire: 1.1, out: 33 } as const
export const RING_MIDDLE = RING.hook + RING.wire - RING.radius
/** The loops lie on the wire at its lowest place. */
export const RING_LOW = RING_MIDDLE - RING.radius
export const TWINE_MM = 0.5

/** From one case of a fan to the next one. The window of each case is free beside the case in front of it. */
const STEP_MM = 20
/** The longest and the shortest way from the wire to the hole of a middle case. Between them, the twine is as long as the wall above the crate allows. */
const DROP = { most: 57, least: 24 } as const
/** The outer cases of a fan hang higher, by this part of the way to the hole, and they turn more, in degrees. */
const RISE = 0.035
const TURN = 4.5
/** From the holes of the upper fan to the ones of the lower fan. The windows of the lower cases start right below the upper cases. */
const LOWER_MM = 99.5
/** The fans hang near to the wall, so a chosen case with a short twine can come in front of them. */
const Z = { upper: 0, lower: -8 } as const
/** Every second case of a fan is so far behind the other ones. */
const BEHIND_MM = CASE_DEPTH + 1

export interface CasePlace {
  /** The middle of the hole, from the origin of the ring. */
  x: number
  y: number
  /** The front of the case. */
  z: number
  /** Against the clock, in radians. */
  turn: number
  /** The place of its loop on the wire, from the middle. */
  on: number
}

/** Things that a hand hung up are never exactly in one line. In degrees. */
const jitterOf = (index: number) => [0.4, -0.3, 0.2, -0.4, 0.3, -0.2, 0.4, -0.4, 0.3, 0.1][index % RING_CASES] ?? 0

/** The places of the cases. They stay in their order when a new one comes. @param count the cases on the ring @param free how far they can hang down from the hook */
export function planCases(count: number, free: number): { places: CasePlace[]; bottom: number } {
  const fans = count > FAN ? LOWER_MM : 0
  const drop = Math.max(DROP.least, Math.min(DROP.most, free + RING_LOW - fans + CASE_END - CARD.out))
  const places = Array.from({ length: count }, (_, index): CasePlace => {
    const isLower = index >= FAN
    const size = isLower ? count - FAN : Math.min(FAN, count)
    const step = (index % FAN) - (size - 1) / 2
    return {
      x: step * STEP_MM,
      y: RING_LOW - drop - (isLower ? LOWER_MM : 0) + RISE * drop * step ** 2,
      z: (isLower ? Z.lower : Z.upper) - ((index % FAN) % 2) * BEHIND_MM,
      // One case alone turns a little too.
      turn: ((count === 1 ? -2.4 : step * TURN + jitterOf(index)) * Math.PI) / 180,
      on: step * (4 * TWINE_MM + 0.3) + (isLower ? 1 : -1) * (TWINE_MM + 0.07),
    }
  })
  return { places, bottom: RING_LOW - drop - fans + CASE_END - CARD.out }
}

/** The deepest part of the ring with all its cases is so far in front of the wall. */
export const LEAST_AIR_MM = RING.out + Z.lower - BEHIND_MM - CASE_DEPTH - 2 * TWINE_MM

/** The part of the wall that the reader sees near the ring, in millimeters from the origin of the ring. */
export interface NearView {
  /** CSS pixels for one millimeter at the cases. */
  scale: number
  /** The height of the middle of the window, for a look at the lowest case, and at the hook. */
  low: number
  high: number
}

/** The words of the question need this size of the card: they have 11 pixels and more. */
const LEAST_SCALE = 2.65
const MOST_SCALE = 3.4
/** The screw plate of the hook is so far above the ring. */
const ABOVE = 9

/**
 * The view of the ring. It shows everything if the window has the space, and otherwise the camera goes down and up along the cases.
 *
 * @param bottom the lower end of all cases, see `planCases`
 */
export function planNearView(bottom: number, screen: { width: number; height: number }, margin: number): NearView {
  const free = { width: screen.width - 2 * margin, height: screen.height - 2 * margin }
  // The chosen case is level.
  const widest = free.width / (CASE.height + 2)
  const scale = Math.min(MOST_SCALE, widest, Math.max(LEAST_SCALE, free.height / (ABOVE - bottom)))
  const half = free.height / scale / 2
  const [low, high] = [bottom + half, ABOVE - half]
  // With enough space, the ring and its cases are in the middle.
  return low >= high ? { scale, low: (low + high) / 2, high: (low + high) / 2 } : { scale, low, high }
}

/** The tallest book in the crate: its upper edge above the floor, and its place in front of the shelves, see `CrateObject`. */
const CRATED = { top: 271, z: 61 }
/** The camera looks down at most this steep, as into the drawer of the desk. */
const STEEPEST = 0.43

/**
 * How far the camera is above the middle of the view, so a full crate doesn't cover the lowest case.
 *
 * @param distance from the camera to the cases @param z the depth of the cases @param middle the middle of the view @param bottom the lowest place of all cases, both above the floor
 */
export function riseOver(distance: number, z: number, middle: number, bottom: number): number {
  const share = (distance + z - CRATED.z) / distance
  const camera = (CRATED.top - bottom * share) / (1 - share)
  return Math.max(0, Math.min(STEEPEST * distance, camera - middle))
}

/** How far the view goes to the side in a narrow window, so the reader sees a level case from end to end. @param middle the middle of the case @param wide the width of the view */
export function besideHook(middle: number, wide: number): number {
  const most = Math.max(0, wide / 2 - CASE.height / 2 - 1)
  return middle - Math.max(-most, Math.min(most, middle))
}

/** The middle of the view for a case at this height, between the two ends. */
export const viewOn = (view: NearView, y: number) => Math.max(view.low, Math.min(view.high, y))
