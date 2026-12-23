import { InstancedMesh, Matrix4 } from 'three'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { Spring, type Motor } from '../springs.ts'
import type { PaperParts } from './PaperLayer.tsx'
import { CARD_LIMIT, cardsFor } from './pile.ts'

const FALL = 26

/** A pile of index cards that grows with the books of a list. The unit is the same as of the paper under it. */
export class CardPile {
  readonly mesh: InstancedMesh
  readonly parts: PaperParts
  private readonly heights: Spring[] = []
  private readonly motor: Motor
  private readonly onChange: () => void
  private readonly bottom: number
  private readonly step: number

  constructor(materials: Materials, motor: Motor, width: number, height: number, onChange: () => void) {
    this.motor = motor
    this.onChange = onChange
    this.step = height / CARD_LIMIT
    this.bottom = -height / 2
    const card = new SolidBuilder()
    card.block({ x: -width * 0.45, y: 0, z: 0, width: width * 0.9, height: this.step * 0.82, depth: 9, bevel: 0.12, grain: 'x', seed: 5, tint: 0.97 })
    this.mesh = new InstancedMesh(card.build(), materials.indexCard, CARD_LIMIT)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.parts = {
      parts: [this.mesh],
      dispose: () => {
        motor.stop(this.move)
        this.mesh.geometry.dispose()
        this.mesh.dispose()
      },
    }
  }

  /** @param isStill the cards are there already, for example when the drawer opens again */
  fill(books: number, total: number, isStill: boolean) {
    const count = cardsFor(books, total)
    if (count === this.heights.length) return
    this.heights.length = Math.min(count, this.heights.length)
    while (this.heights.length < count) {
      const height = new Spring(isStill ? 0 : FALL, 0.05, tokens['motion.settle'])
      height.aim(0)
      this.heights.push(height)
    }
    this.mesh.count = count
    this.motor.start(this.move)
  }

  private readonly move = (seconds: number): boolean => {
    let isMoving = false
    const matrix = new Matrix4()
    this.heights.forEach((height, index) => {
      isMoving = height.step(seconds) || isMoving
      // The cards of a pile by hand aren't straight.
      const shift = (((index * 37) % 7) - 3) * 0.32
      matrix.makeRotationZ((((index * 53) % 5) - 2) * 0.002).setPosition(shift, this.bottom + index * this.step + Math.max(0, height.value), 0)
      this.mesh.setMatrixAt(index, matrix)
    })
    this.mesh.instanceMatrix.needsUpdate = true
    this.onChange()
    return isMoving
  }
}
