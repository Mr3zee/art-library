import { Color, ExtrudeGeometry, InstancedMesh, Matrix4, Mesh, Object3D, PlaneGeometry, Shape } from 'three'
import { hash } from '../../design/noise.ts'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import type { Engine } from '../Engine.ts'
import { Spring, type Motor } from '../springs.ts'
import { DEPTH, type CardPlace } from './catalogRect.ts'
import type { PaperParts } from './PaperLayer.tsx'
import type { ScreenPose } from './Papers.ts'
import { CARD_LIMIT, cardsFor } from './pile.ts'
import { standIn } from './standIn.ts'

/** A new card comes from this height over the pile. */
const FALL = 12
const THICKNESS = 0.16
/** The pile lies on the card of the list. */
const PILE_Z = DEPTH.list + 0.6
/** In the drawer, the pile is so far in front of its place on the card, in millimeters. The thread of the card is behind it on the whole way. */
const FORWARD_MM = 12
/** The pile of cards on the list, in CSS pixels from the upper right corner of the card. */
const PILE = { right: 22, top: 46, width: 104, height: 84 }

/** The pile leaves while its card stays. So it goes down into the drawer in front of the card and its thread, and not through them. */
export function placePile(engine: Engine, drawer: number, place: CardPlace) {
  const { rect: card } = place
  const { home, stands } = standIn(engine, drawer, place)
  return {
    rect: { left: card.left + card.width - PILE.width - PILE.right, top: card.top + PILE.top, width: PILE.width, height: PILE.height },
    z: PILE_Z,
    home: (scene: Engine): ScreenPose => ({ ...home(scene), z: PILE_Z + FORWARD_MM - scene.objects.drawers.restOf(drawer) }),
    // The pile goes with its card, so it stands on the same drawer.
    drift: stands.drift,
  }
}

/**
 * A pile of small index cards on the card of a list. The reader looks at it from above: each card lies a little different, so
 * the edges of the lower ones are visible. The unit is the same as of the paper under it.
 */
export class CardPile {
  readonly mesh: InstancedMesh
  readonly parts: PaperParts
  private readonly under: Mesh
  private readonly heights: Spring[] = []
  private readonly motor: Motor
  private readonly onChange: () => void

  constructor(materials: Materials, motor: Motor, width: number, height: number, onChange: () => void) {
    this.motor = motor
    this.onChange = onChange
    const [w, h] = [width * 0.42, height * 0.36]
    const shape = new Shape().moveTo(-w, -h).lineTo(w, -h).lineTo(w, h).lineTo(-w, h).closePath()
    const card = new ExtrudeGeometry(shape, { depth: THICKNESS * 0.7, bevelEnabled: false })
    const solid = new SolidBuilder()
    solid.add(card, new Matrix4(), 0.97, 5)
    card.dispose()
    // A typed line and two written ones, as on a real card.
    for (const [y, wide] of [[0.62, 0.7], [0.2, 0.9], [-0.1, 0.55]] as const) {
      const line = new ExtrudeGeometry(new Shape().moveTo(-w * 0.86, h * y).lineTo(-w * 0.86 + w * 1.7 * wide, h * y).lineTo(-w * 0.86 + w * 1.7 * wide, h * y - 0.5).lineTo(-w * 0.86, h * y - 0.5).closePath(), { depth: 0.01, bevelEnabled: false })
      solid.add(line, new Matrix4().makeTranslation(0, 0, THICKNESS * 0.75), 0.42, 5)
      line.dispose()
    }
    this.mesh = new InstancedMesh(solid.build(), materials.lowCard, CARD_LIMIT)
    // Older cards are a little darker, so each edge of the pile is visible.
    for (let index = 0; index < CARD_LIMIT; index++) this.mesh.setColorAt(index, new Color().setScalar(0.74 + hash(index, 6, 17) * 0.26))
    this.mesh.count = 0
    const under = new Mesh(new PlaneGeometry(w * 2 + 9, h * 2 + 8).translate(0.8, -1.6, -0.05), materials.shade)
    under.visible = false
    this.under = under
    this.mesh.frustumCulled = false
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.parts = {
      parts: [under, this.mesh],
      dispose: () => {
        motor.stop(this.move)
        under.geometry.dispose()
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
      const height = new Spring(isStill ? 0 : FALL, 0.05, { ...tokens['motion.settle'], bounce: 0 })
      height.aim(0)
      this.heights.push(height)
    }
    this.mesh.count = count
    this.under.visible = count > 0
    this.motor.start(this.move)
  }

  private readonly move = (seconds: number): boolean => {
    let isMoving = false
    const place = new Object3D()
    this.heights.forEach((height, index) => {
      isMoving = height.step(seconds) || isMoving
      const [across, up, turn] = [2, 3, 4].map((purpose) => hash(index, purpose, 17) - 0.5) as [number, number, number]
      const above = Math.max(0, height.value)
      place.position.set(across * 8, up * 6 + above * 0.8, index * THICKNESS + above * 0.1)
      place.rotation.z = turn * 0.34
      place.updateMatrix()
      this.mesh.setMatrixAt(index, place.matrix)
    })
    this.mesh.instanceMatrix.needsUpdate = true
    this.onChange()
    return isMoving
  }
}
