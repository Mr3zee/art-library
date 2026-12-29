import { LENS } from '../../CameraRig.ts'
import { unitOfPlace } from '../nearPlace.ts'
import { CABINET, DOOR, HOOKS, INSIDE, LABEL, NEAR_CABINET, SHEET } from './cabinetPlan.ts'

/** What the reader presses, from the left lower corner to the right upper one. `z` is its depth. */
export interface CabinetArea { left: number; right: number; low: number; high: number; z: number }
const ofHook = (x: number): CabinetArea => ({ left: x - 17, right: x + 17, low: INSIDE.sill + 3, high: LABEL.y + LABEL.height, z: INSIDE.back })
export const AREAS = {
  IN_USE: ofHook(HOOKS.IN_USE), COPY: ofHook(HOOKS.COPY), NEXT: ofHook(HOOKS.NEXT),
  /** The sheet on the open door. */
  DOCUMENT: areaOnDoor(CABINET.width / 2 + SHEET.width / 2, CABINET.width / 2 - SHEET.width / 2, DOOR.low + SHEET.low, SHEET.height),
} as const

/** A part of the open door. @param from the way from the hinges to its outer edge, and `to` to its inner one */
function areaOnDoor(from: number, to: number, low: number, height: number): CabinetArea {
  const [far, near] = [from, to].map((way) => DOOR.hinge - way * Math.cos(DOOR.open)) as [number, number]
  return { left: near, right: far, low, high: low + height, z: ((from + to) / 2) * Math.sin(DOOR.open) }
}

/** A rectangle of the cabinet on the window, in CSS pixels, when the reader is near. A thing behind the front looks smaller. */
export function onCabinet({ left, right, low, high, z }: CabinetArea, screen: { width: number; height: number }) {
  const unit = unitOfPlace(NEAR_CABINET, screen)
  // From the camera to the front of the cabinet, in millimeters.
  const distance = screen.height / 2 / LENS / unit
  const scale = (unit * distance) / (distance - z)
  const { lookAt } = NEAR_CABINET
  return { left: screen.width / 2 + (left + CABINET.x - lookAt.x) * scale, top: screen.height / 2 - (high - lookAt.y) * scale, width: (right - left) * scale, height: (high - low) * scale }
}
