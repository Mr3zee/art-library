import { smooth } from '../../books/pose.ts'
import { SIDE } from './friendsSetForms.ts'
import { CARTRIDGE, FRONT_Z, LANE_Z, placeX, SLOT, type SetView } from './friendsSetPlan.ts'
import { IN_SLOT_Z, INSIDE_LENGTH, planLetterWay, SLOT_Y, type SlotWay, type WayPoint } from './slotWay.ts'

/** CSS pixels for one millimeter of the broad side in the hand. A narrow window has less. */
const HAND_SCALE = 8.6
/** The turn starts only when the largest radius of the cartridge is in front of the row and of the knob. */
const FREE_Z = FRONT_Z + 12 + Math.hypot(CARTRIDGE.width, CARTRIDGE.depth) / 2
/** The cartridge goes up so far on its way out, over the front edge of the rack. */
const RISE = 12

/** @property turn around the upright axis. At a quarter turn to the left, the broad side looks to the reader */
export interface HandPoint extends WayPoint {
  turn: number
}

/**
 * Where the cartridge stands in front of the reader: its middle is the middle of the window.
 *
 * @param lens half the height of the view at a distance of 1, see `CameraRig`
 */
export function planHand(screen: { width: number; height: number }, { margin, lens }: { margin: number; lens: number }, view: SetView, middle: { x: number; y: number }): { point: HandPoint; scale: number } {
  const scale = Math.min(HAND_SCALE, (screen.width - 2 * margin) / CARTRIDGE.depth, (screen.height - 2 * margin) / CARTRIDGE.height)
  const surface = FRONT_Z + (screen.height / 2 / lens) * (1 / view.scale - 1 / scale)
  return { scale, point: { x: middle.x, y: middle.y - CARTRIDGE.height / 2, z: surface - CARTRIDGE.width / 2, turn: -Math.PI / 2 } }
}

/** A way with its turn. */
export interface TurningWay extends SlotWay {
  at: (along: number) => HandPoint
}

/** Straight out of a narrow place, and then to the reader while it turns. The straight part has its real length, so the catch of the slot can measure it. */
function planWay(from: WayPoint, rise: number, hand: HandPoint): TurningWay {
  const out = FREE_Z - from.z
  const free = { x: from.x, y: from.y + rise, z: FREE_Z }
  const rest = Math.hypot(hand.x - free.x, hand.y - free.y, hand.z - free.z)
  return {
    length: out + rest,
    at: (along) => {
      const [straight, near] = [Math.max(0, Math.min(1, along / out)), smooth(out, out + rest, along)]
      // It leaves its place before it rises.
      const y = from.y + rise * smooth(0.35, 1, straight)
      return { x: free.x + (hand.x - free.x) * near, y: y + (hand.y - free.y) * near, z: from.z + out * straight + (hand.z - free.z) * near, turn: hand.turn * near }
    },
  }
}

/** The way from a place of the row to the hand. */
export const planHandWay = (place: number, hand: HandPoint): TurningWay => planWay({ x: placeX(place), y: CARTRIDGE.above, z: LANE_Z.open }, RISE, hand)

/** The way from the closed half through the first opening, along the first place, and to the hand. A blank goes back on it. */
export function planBlankWay(hand: HandPoint): TurningWay {
  const { length, at } = planHandWay(1, hand)
  const deep = LANE_Z.open - LANE_Z.closed
  return { length: deep + length, at: (along) => (along < deep ? { x: placeX(1), y: CARTRIDGE.above, z: LANE_Z.closed + along, turn: 0 } : at(along - deep)) }
}

/** The way from the hand into the slot. */
export function planPushWay(hand: HandPoint): TurningWay {
  const { length, at } = planWay({ x: SLOT.x, y: SLOT_Y, z: IN_SLOT_Z }, 0, hand)
  return { length, at: (along) => at(length - along) }
}

/** The way of a letter that ended: from the hand into the slot, and on to its hidden place. */
export function planPostWay(hand: HandPoint): TurningWay {
  const [push, inside] = [planPushWay(hand), planLetterWay(0)]
  return { length: push.length + INSIDE_LENGTH, at: (along) => (along <= push.length ? push.at(along) : { ...inside.at(push.length + INSIDE_LENGTH - along), turn: 0 }) }
}

/** The corners of the paper on the broad side, in millimeters of the group, in the order of a `Quad`. */
export function sideCorners({ x, y, z, turn }: HandPoint): { x: number; y: number; z: number }[] {
  const middle = CARTRIDGE.height / 2 - 1
  const out = CARTRIDGE.width / 2 + 0.05
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  // The text begins at the front of the cartridge, which is at the left when the broad side looks to the reader.
  return [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([front = 0, up = 0]) => {
    const along = (front * SIDE.width) / 2
    return { x: x + out * cos + along * sin, y: y + middle + (up * SIDE.height) / 2, z: z - out * sin + along * cos }
  })
}
