import { endSession, failNextEntry } from 'art-library-client'
import { Box3, Vector3, type Object3D } from 'three'
import { gateway } from '../gateway.ts'
import type { Engine } from './Engine.ts'
import { DESK } from './deskPlan.ts'
import { CARD } from './objects/DeskCards.ts'

export type DeskProbe = ReturnType<typeof createDeskProbe>

/** The measured values of the front desk, for the tests with demo data. It never has a text of the card. */
export function createDeskProbe(engine: Engine) {
  const { desk } = engine.objects
  const point = new Vector3()
  return {
    /** The next sign-in or registration fails. @param status `null` is a server that doesn't answer */
    failNextEntry(status: number | null, code: string | null) {
      failNextEntry(gateway, status, code)
    },
    endSession() {
      endSession(gateway)
    },
    get isMoving() {
      return desk.isMoving
    },
    /** The place of the board in the middle of the view: 0 at the card, and less at the keeper's side. */
    get walk() {
      return desk.walk.x
    },
    /** The measured values of the keeper's side, or `null` when nothing of it is in the room. */
    get keeper() {
      return engine.extras.get('keeper')?.probe?.() ?? null
    },
    /** The shelves are out of the case, or on their way. */
    get isAway() {
      return engine.isAway
    },
    /**
     * The boxes of the moving parts in millimeters. The desk top is at Y = 0, and the slot is at Z = 0. A card has its
     * lower edge along its own plane, its height, its thickness, and the place where its plane crosses the desk top.
     */
    get parts() {
      const { drawer, cap, reader, new: blank } = desk.parts
      const boxOf = (part: Object3D) => {
        const box = new Box3().setFromObject(part).translate(desk.group.position.clone().negate())
        return { min: box.min.toArray(), max: box.max.toArray() }
      }
      const cardOf = (part: Object3D) => {
        const { y, z } = part.position
        const bottom = y / Math.cos(DESK.lean)
        return { isThere: part.visible, bottom, top: bottom + CARD.height, z: z + bottom * Math.sin(DESK.lean), thickness: CARD.thickness }
      }
      return { drawer: boxOf(drawer), cap: boxOf(cap), cards: { reader: cardOf(reader), new: cardOf(blank) }, order: desk.cards.turn }
    },
    /** The part of the window that the front card takes, with its hidden lower end, in CSS pixels. */
    get cardOnWindow() {
      const part = desk.parts[desk.cards.front]
      const corners = [[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([x = 0, y = 0]) => {
        point.set((x * DESK.card.width) / 2, y * DESK.card.height, CARD.thickness / 2).applyMatrix4(part.matrixWorld).project(engine.rig.camera)
        return { x: ((point.x + 1) / 2) * window.innerWidth, y: ((1 - point.y) / 2) * window.innerHeight }
      })
      const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)]
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
    },
    /** The place of the desk top on the window at the slot, or `null` while the desk is below the window. */
    get slotLine() {
      if (desk.edge === null) return null
      const { x, y, z } = desk.group.position
      return desk.project(x, y, z).y
    },
    /** The upper edge of the desk on the window, or `null`. */
    get edgeLine() {
      return desk.edge
    },
    /** The places where the camera stops in this window. */
    get stops() {
      return engine.rig.stops.length
    },
    goTo(stop: number) {
      engine.rig.panBy((engine.rig.stops[stop] ?? 0) - engine.rig.targetX)
    },
    /** The engraved words with their ends on the plate, in millimeters. */
    get engraved() {
      return desk.plate?.words ?? []
    },
    /** The size of the words that are engraved or printed on the objects, in CSS pixels. */
    get printSizes() {
      const { x, y, z } = desk.group.position
      const drawer = desk.parts.drawer.position.z
      return {
        slide: desk.project(x, y, z + drawer + DESK.slide.front).scale * (desk.plate?.size ?? DESK.slide.text),
        label: desk.project(x, y, z + drawer + DESK.front).scale * DESK.label.text,
      }
    },
  }
}
