import { Box3, Group, Mesh, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring, type Motor } from '../springs.ts'
import { joinGeometries } from './joinGeometries.ts'
import { createPaper } from './paperSheet.ts'
import { shareShadow } from './plainShadow.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { labelPaper, labelSize } from './labelForm.ts'
import { buildHanger, STRING_MM, STRING_TOP } from './ringForm.ts'
import { SPARE_DROP_MM, sparePin } from './ringPlace.ts'
import { patchOf, TextSheet, type PaperText } from './TextSheet.ts'
import type { LabelLook } from '../rooms/RoomDescription.ts'

/** The holders one behind the other: their backs, and their strings on the shaft of the nail. Each string ends at the back of its holder. */
const FIRST = { back: 4.4, string: 1.9 }
const SECOND = { back: 0.6, string: 0.4, low: 2.6, turn: -0.045 }
/** The hand lifts the first holder from the wall, in radians, while the pointer is on it. */
const LIFT = 0.42

/** Spare label holders on a nail between the bookcase and the cart. The user takes one for a new shelf. */
export class SpareLabel implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  /** The middle of the front holder. */
  readonly place: Vector3
  private readonly swinging = new Group()
  private readonly swing = new Spring(0, 0.002, tokens['motion.swing'])
  /** The front holder with its paper and its string. */
  private readonly first = new Group()
  /** The two holders and strings, each as a mesh of its own while the hand lifts the first holder, and together in two drawings at rest. */
  private readonly apart: readonly Mesh[]
  private readonly together: readonly Mesh[]
  /** From 0 at the wall to 1 for a holder that the hand lifts. */
  private readonly lift = new Spring(0, 0.004, tokens['motion.settle'])
  private readonly material: MeshStandardMaterial
  private readonly motor: Motor
  private readonly tape: LabelLook['tape']
  private readonly letters: number
  private readonly spareTape: LabelLook['spareTape']
  private sheet: TextSheet | null = null
  private density = 1
  /** The names on the ring of old labels. They are in the same picture, so the ring needs no texture of its own. */
  private names: readonly string[] = []
  /** The picture is a new one. */
  onPrint: () => void = () => undefined
  private paper: Mesh | null = null
  onMove: () => void = () => undefined

  constructor({ materials, room, look, motor }: BodyParts) {
    this.motor = motor
    this.tape = look.label.tape
    this.letters = look.label.letters
    this.spareTape = look.label.spareTape
    const { holder } = look.label
    this.material = materials.spareLabel
    const nail = sparePin(room)
    this.group.position.copy(nail)
    const { width, height } = labelSize()
    this.place = nail.clone().add(new Vector3(0, -SPARE_DROP_MM, 5))
    const reach = width / 2 - 7
    // One more holder behind the first one, so a spare one is always there.
    const second = new Group()
    const secondHolder = new Mesh(holder(), materials.holder)
    secondHolder.position.set(0, -SPARE_DROP_MM - SECOND.low, SECOND.back)
    const secondString = new Mesh(buildHanger(reach, SPARE_DROP_MM + SECOND.low, SECOND.string, SECOND.back - STRING_MM), materials.twine)
    second.add(secondHolder, secondString)
    second.rotation.z = SECOND.turn
    const firstHolder = new Mesh(holder(), materials.holder)
    firstHolder.position.set(0, -SPARE_DROP_MM, FIRST.back)
    const firstString = new Mesh(buildHanger(reach, SPARE_DROP_MM, FIRST.string, FIRST.back - STRING_MM), materials.twine)
    this.first.add(firstHolder, firstString)
    this.swinging.add(second, this.first)
    this.apart = [secondHolder, firstHolder, secondString, firstString]
    this.swinging.updateMatrixWorld(true)
    const join = (one: Mesh, other: Mesh) => {
      const parts = [one, other].map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld))
      const merged = joinGeometries(parts)
      for (const part of parts) part.dispose()
      return merged
    }
    this.together = [new Mesh(join(secondHolder, firstHolder), materials.holder), new Mesh(join(secondString, firstString), materials.twine)]
    this.swinging.add(...this.together)
    for (const string of [secondString, firstString, this.together[1]]) if (string) string.userData[SOLID] = true
    this.showParts()
    // Its nail is a part of the hook below it, see `LabelRing`: both are brass on the same wall, and one drawing is enough.
    this.group.add(this.swinging)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    // The holders are so near to the wall that a coarser form would move their shadow and make it weaker.
    shareShadow(this.together, 0)
    this.hotspot = {
      order: 1,
      box: new Box3(nail.clone().add(new Vector3(-width / 2 - 3, -SPARE_DROP_MM - height / 2 - 5, -4)), nail.clone().add(new Vector3(width / 2 + 3, 6, 10))),
      onHover: (isHovered) => {
        this.lift.aim(isHovered ? 1 : 0)
        if (isHovered) this.touch(0.5)
        else this.motor.start(this.step)
      },
    }
  }

  get texts(): readonly string[] {
    return this.sheet?.texts ?? []
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.density = density
    this.sheet?.texture.dispose()
    if (this.paper) {
      this.first.remove(this.paper)
      this.paper.geometry.dispose()
    }
    const size = labelPaper()
    const words = ['New shelf', ...this.names].map((text, index): PaperText => ({ ...size, text, size: this.letters, font: 'font.label', tape: (index === 0 ? this.spareTape : null) ?? this.tape, lines: 1 }))
    // The ring is one drawing with its cases, so the color of a case, its twine, and the card with the question are parts of this picture. The card is a
    // paper also in a room with tapes. The material of a tape is white, so the picture has the color of the paper there.
    const patches: PaperText = { ...size, text: '', size: this.letters, font: 'font.label', lines: 1, patches: { twine: tokens['color.twine'], paper: tokens[this.tape ? 'color.paper.light' : 'color.leather.light'] } }
    this.sheet = new TextSheet([...words, patches], density)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    this.paper = new Mesh(createPaper(size.width, size.height, this.sheet.rectOf(0), { corner: 0.4 }).translate(0, size.height / 2, 0), this.material)
    this.paper.position.set(0, -SPARE_DROP_MM, 5.2)
    this.paper.receiveShadow = true
    this.first.add(this.paper)
    this.onPrint()
  }

  setNames(names: readonly string[]) {
    if (names.join('\n') === this.names.join('\n')) return
    this.names = names
    if (this.sheet) this.print(this.density)
  }

  /** The part of the picture with a name of `setNames`. */
  rectOf(name: string) {
    return this.sheet?.rectOf(this.names.indexOf(name) + 1) ?? null
  }

  /** A part of the picture without words: the strands of the twine, the color of the cases, or the paper of the card with the question. */
  patch(name: Parameters<typeof patchOf>[1]) {
    return this.sheet ? patchOf(this.sheet.rectOf(this.names.length + 1), name) : null
  }

  private showParts() {
    const isLifted = this.lift.value !== 0
    for (const mesh of this.apart) mesh.visible = isLifted
    for (const mesh of this.together) mesh.visible = !isLifted
  }

  touch(strength = 1) {
    this.swing.push(strength * 1.2)
    this.motor.start(this.step, true)
  }

  private readonly step = (seconds: number): boolean => {
    const isMoving = [this.swing, this.lift].reduce((isMoving, spring) => spring.step(seconds) || isMoving, false)
    this.swinging.rotation.z = this.swing.value * 0.4
    this.showParts()
    // The string rolls on the nail, and its lowest end comes to the reader.
    const angle = -Math.max(0, this.lift.value) * LIFT
    const top = new Vector3(0, STRING_TOP, FIRST.string)
    this.first.rotation.x = angle
    this.first.position.copy(top).sub(top.clone().applyEuler(this.first.rotation))
    this.onMove()
    return isMoving
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const spareLabel = defineObject({
  isMover: true,
  create: (parts) => new SpareLabel(parts),
  describe: (body, { labelActions, isReady }) =>
    isReady
      ? [
          {
            role: 'button',
            name: 'spare',
            label: 'New shelf',
            hotspot: () => body?.hotspot ?? null,
            use: () => {
              playSound('label')
              body?.touch()
              labelActions.add()
            },
          },
        ]
      : [],
})
