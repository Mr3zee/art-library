import { STAND } from './ledgerForm.ts'
import { LEDGER, type LedgerPlan } from './ledgerPlan.ts'

/** The camera at the desk. The reader sits there, so it is lower than in front of the bookcase. */
export interface RoomView {
  /** The place of the camera. */
  x: number
  y: number
  /** The part of the wall in the window, in millimeters. */
  height: number
  distance: number
}

/** The place of the closed ledger: the lower end of its fold, at its back. `tilt` is the turn around X: 0 is upright. */
export interface LedgerPose {
  x: number
  y: number
  z: number
  tilt: number
  size: number
}

/** The part of the way in which the hand lifts the ledger straight out of its stand. */
const LIFT = { until: 0.3, by: 42 } as const
/** The back of the ledger in the hand is at least so far in front of the middle of the desk. So the stand and the key board are always behind it. */
export const BEFORE_DESK = 222

const smooth = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return share * share * (3 - 2 * share)
}
const mix = (from: number, to: number, share: number) => from + (to - from) * share

/** The ledger on its stand. @param desk the middle of the desk top in the room */
export const poseOnStand = (desk: { x: number; y: number; z: number }): LedgerPose => ({
  x: desk.x + STAND.x - LEDGER.width / 2,
  y: desk.y + STAND.low,
  z: desk.z + STAND.front - STAND.back,
  tilt: STAND.slope - Math.PI / 2,
  size: 1,
})

/** The plane of the pages of the closed ledger, above its back. */
const CLOSED_PLANE = LEDGER.thickness - LEDGER.board

/**
 * The ledger in the hand. The pages stay at the same distance while it opens, and the fold goes to the middle of the two pages. It comes so near to the eyes that it has the size of the plan, and it doesn't grow. Only in a small window, this place is
 * inside of the desk. Then the ledger stays before the desk and is a little smaller.
 *
 * @param window the size of the window in CSS pixels
 * @param opened from 0 for the closed ledger to 1 for the open one
 * @param plane the plane of the pages above the back of the ledger, in millimeters
 */
export function poseInHand(plan: LedgerPlan, view: RoomView, window: { width: number; height: number }, deskZ: number, opened = 0, plane: number = CLOSED_PLANE): LedgerPose {
  const pixelsAtWall = window.height / view.height
  const front = Math.max(deskZ + BEFORE_DESK + LEDGER.thickness, view.distance * (1 - pixelsAtWall / plan.unit))
  const pixels = (pixelsAtWall * view.distance) / (view.distance - front)
  const size = plan.unit / pixels
  // The closed ledger has its middle where the open one has its fold.
  const left = plan.hasTwoPages ? plan.fold - (LEDGER.width / 2) * plan.unit * (1 - smooth(0, 1, opened)) : plan.fold
  return {
    x: view.x + (left - window.width / 2) / pixels,
    y: view.y - (plan.top + LEDGER.height * plan.unit - window.height / 2) / pixels,
    z: front - plane * size,
    tilt: 0,
    size,
  }
}

/** The ledger on its way. @param share from 0 on the stand to 1 in the hand */
export function poseOnWay(share: number, stand: LedgerPose, hand: LedgerPose): LedgerPose {
  const lifted = LIFT.by * smooth(0, LIFT.until, share)
  const go = smooth(LIFT.until * 0.6, 1, share)
  const [up, out] = [Math.cos(STAND.slope) * lifted, Math.sin(STAND.slope) * lifted]
  return {
    x: mix(stand.x, hand.x, go),
    y: mix(stand.y + up, hand.y, go),
    z: mix(stand.z + out, hand.z, go),
    tilt: mix(stand.tilt, hand.tilt, go),
    size: mix(stand.size, hand.size, go),
  }
}
