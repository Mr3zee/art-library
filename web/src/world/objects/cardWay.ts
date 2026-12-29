import { CatmullRomCurve3, Matrix4, Vector3 } from 'three'
import { smooth } from '../books/pose.ts'
import { LANES_END_MM } from '../books/shuffle.ts'
import { FOLD, leanOf } from '../visit/tentForm.ts'
import { DELIVERY_CARD } from './deliveryCardPlan.ts'

/** The delivery card on its way. */
export interface CardPose {
  /** The middle of its front foot. */
  foot: Vector3
  /** The turn to the reader, in radians. An open sheet looks to the reader after a quarter turn. */
  tilt: number
  /** The turn in the plane of the window. */
  sway: number
  /** The angle of each half to the vertical, see `foldingTent`. */
  lean: number
  size: number
}

export interface CardWay {
  seconds: number
  /** Everything of the card is behind this depth. */
  front: number
  /** @param share from 0 to 1 */
  at: (share: number) => CardPose
}

const STANDS = leanOf(DELIVERY_CARD.height)
/** From the middle of the standing card to its front foot. */
const FOOT_Z = Math.sin(STANDS) * DELIVERY_CARD.height + FOLD * Math.cos(STANDS)
const QUARTER = Math.PI / 2
/** The card passes the crown of the bookcase with so much air. */
const OVER_MM = 34
/** The front foot of the card goes up at this depth. The half behind it has room to fold there, and the card stays in the window. */
const PASS_Z = 112
/** From the front foot to the front of a card that swings. */
const HALF_MM = 12
/** The card from the reader passes the wheel and the trolley at this depth, and then it goes to the bookcase. */
const BEFORE_Z = 300
/** A card that swings has so much air above the floor. */
const ABOVE_FLOOR_MM = 12
const OUT_SECONDS = 2.1
const FRONT_SECONDS = 1.1
const FALL_SECONDS = 1.15

const footOf = ({ x, y, z }: { x: number; y: number; z: number }) => new Vector3(x, y, z + FOOT_Z)
/** Slow at both ends. */
const eased = (share: number) => smooth(0, 1, share)

/** The standing card at its place. */
export const cardAt = (place: { x: number; y: number; z: number }): CardPose => ({ foot: footOf(place), tilt: 0, sway: 0, lean: STANDS, size: 1 })

/**
 * The index card of the list comes up out of its drawer, folds in front of the bookcase, and goes to its place on top.
 *
 * @param drawer the free space of the open drawer
 */
export function wayFromDrawer(place: { x: number; y: number; z: number }, drawer: { x: number; back: number; width: number; bottom: number; top: number }): CardWay {
  const goal = footOf(place)
  // As each card of the catalog, it fits into the drawer while it stands there.
  const small = Math.min(1, (drawer.width - 3) / DELIVERY_CARD.width, (drawer.top - drawer.bottom - 5) / (2 * DELIVERY_CARD.height))
  const start = new Vector3(drawer.x, drawer.bottom + 1, drawer.back - 5)
  const out = start.clone().setY(drawer.top + 6)
  const way = new CatmullRomCurve3([out, new Vector3(drawer.x, drawer.top + 190, PASS_Z), new Vector3(goal.x, goal.y + OVER_MM, PASS_Z), new Vector3(goal.x, goal.y + OVER_MM, goal.z), goal], false, 'centripetal')
  const RISE = 0.18
  return {
    seconds: OUT_SECONDS,
    front: PASS_Z + HALF_MM,
    at: (share) => {
      const fold = smooth(0.42, 0.72, share)
      const foot = share < RISE ? start.clone().lerp(out, eased(share / RISE)) : way.getPointAt(eased((share - RISE) / (1 - RISE)))
      return { foot, tilt: QUARTER * (1 - fold), sway: 0, lean: QUARTER + (STANDS - QUARTER) * fold, size: small + (1 - small) * smooth(RISE, 0.45, share) }
    },
  }
}

/** The part of the wall in the window, and the distance of the eye from it. */
export interface CardView {
  x: number
  y: number
  height: number
  distance: number
  floor: number
}

/** The card comes from the reader, as each new thing of another device. */
export function wayFromFront(place: { x: number; y: number; z: number }, { x, y, height, distance, floor }: CardView): CardWay {
  const goal = footOf(place)
  // Just below the window. Far behind, the window shows the floor there, so the card starts at the depth where it is above the floor. A slip of paper is in front of it.
  const hidden = 1.3 * DELIVERY_CARD.height
  const front = Math.min(LANES_END_MM - HALF_MM, Math.max(BEFORE_Z, distance * (1 - (y - floor - hidden - ABOVE_FLOOR_MM) / (height / 2))))
  const start = new Vector3(goal.x + (x - goal.x) * 0.3, y - (height / 2) * (1 - front / distance) - hidden, front)
  const way = new CatmullRomCurve3([start, new Vector3(goal.x, goal.y - 60, BEFORE_Z), new Vector3(goal.x, goal.y + OVER_MM, PASS_Z), new Vector3(goal.x, goal.y + OVER_MM * 0.8, goal.z), goal], false, 'centripetal')
  return { seconds: FRONT_SECONDS, front: front + HALF_MM, at: (share) => ({ ...cardAt(place), foot: way.getPointAt(eased(share)) }) }
}

/** The card goes back to the reader. */
export function wayToFront(place: { x: number; y: number; z: number }, view: CardView): CardWay {
  const { seconds, front, at } = wayFromFront(place, view)
  return { seconds, front, at: (share) => at(1 - share) }
}

/** The card slips off the bookcase and falls to the deck on its feet. The air brakes the paper, so it swings a little. @param deck where it stands then */
export function wayToDeck(place: { x: number; y: number; z: number }, deck: { x: number; y: number; z: number }): CardWay {
  const [start, end] = [footOf(place), footOf(deck)]
  const SLIP = 0.28
  const edge = new Vector3(start.x, start.y + 8, end.z)
  return {
    seconds: FALL_SECONDS,
    front: end.z + HALF_MM,
    at: (share) => {
      const off = smooth(0, SLIP, share)
      const fall = Math.max(0, (share - SLIP * 0.8) / (1 - SLIP * 0.8))
      // The speed of a falling sheet of paper stops growing soon.
      const down = Math.min(1, (fall * fall * 1.6) / (0.6 + fall))
      const swing = Math.sin(fall * Math.PI * 3) * (1 - fall) * Math.min(1, fall * 5)
      const foot = start.clone().lerp(edge, off)
      foot.y += Math.sin(off * Math.PI) * 6 + (end.y - edge.y) * down
      foot.x += (end.x - start.x) * down + swing * 16
      return { ...cardAt(place), foot, sway: -swing * 0.22, tilt: Math.sin(fall * Math.PI * 2) * (1 - fall) * 0.12 }
    },
  }
}

const turn = new Matrix4()
const back = new Vector3()

/** The place of the card in the room for this pose. The origin of its form is between the feet. */
export function matrixOf({ foot, tilt, sway, lean, size }: CardPose, matrix: Matrix4): Matrix4 {
  const { height } = DELIVERY_CARD
  // The foot of the front half in the form of the card.
  const y = height * Math.cos(STANDS) - FOLD * Math.sin(STANDS) + FOLD * Math.sin(lean) - height * Math.cos(lean)
  back.set(0, -y, -(FOLD * Math.cos(lean) + height * Math.sin(lean)))
  return matrix.makeTranslation(foot.x, foot.y, foot.z).multiply(turn.makeRotationZ(sway)).multiply(turn.makeRotationX(tilt)).multiply(turn.makeScale(size, size, size)).multiply(turn.makeTranslation(back))
}
