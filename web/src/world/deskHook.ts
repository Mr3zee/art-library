import { endSession, failNextEntry } from 'art-library-client'
import { Box3, Vector3 } from 'three'
import { gateway } from '../gateway.ts'
import type { Engine } from './Engine.ts'
import { DESK } from './deskPlan.ts'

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
    /** The shelves are out of the case, or on their way. */
    get isAway() {
      return engine.isAway
    },
    /** The boxes of the moving parts in millimeters. The desk top is at Y = 0, and the slot is at Z = 0. */
    get parts() {
      const { card, drawer, cap } = desk.parts
      const boxes = Object.fromEntries(
        Object.entries({ card, drawer, cap }).map(([name, part]) => {
          const box = new Box3().setFromObject(part).translate(desk.group.position.clone().negate())
          return [name, { min: box.min.toArray(), max: box.max.toArray() }]
        }),
      )
      return { ...boxes, turn: card.rotation.y } as Record<'card' | 'drawer' | 'cap', { min: number[]; max: number[] }> & { turn: number }
    },
    /** The rectangle of the 3D card on the window, in CSS pixels. */
    get cardOnWindow() {
      const { x, y, z } = desk.group.position
      const bottom = y + desk.parts.card.position.y
      const at = (px: number, py: number) => {
        point.set(px, py, z + 0.5).project(engine.rig.camera)
        return { x: ((point.x + 1) / 2) * window.innerWidth, y: ((1 - point.y) / 2) * window.innerHeight }
      }
      const low = at(x - DESK.card.width / 2, bottom)
      const high = at(x + DESK.card.width / 2, bottom + DESK.card.height)
      return { left: low.x, right: high.x, top: high.y, bottom: low.y }
    },
  }
}
