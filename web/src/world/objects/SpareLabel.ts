import { Box3, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { behind } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import { at, facing, WALL_Z } from './parts.ts'
import { createPaper } from './paperSheet.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { HOLDER_SIDE, labelPaper, labelSize } from './labelForm.ts'
import { buildThread, PIN_MM, THREAD_MM } from './ringForm.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet } from './TextSheet.ts'
import type { LabelLook } from '../rooms/RoomDescription.ts'

/** The length of the twine between the nail and the holder. */
const TWINE = 17

/** Spare label holders on a nail between the bookcase and the cart. The user takes one for a new shelf. */
export class SpareLabel implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  /** The middle of the front holder. */
  readonly place: Vector3
  private readonly swinging = new Group()
  private readonly swing = new Spring(0, 0.002, tokens['motion.swing'])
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
    const nail = behind(room, room.spare.x, room.spare.y + TWINE, WALL_Z + 6)
    this.group.position.copy(nail)
    const { width, height } = labelSize()
    this.place = nail.clone().add(new Vector3(0, -TWINE, 5))
    const pin = new SolidBuilder()
    pin.add(new CylinderGeometry(PIN_MM, PIN_MM, 8, 24), facing(0, 0, 0))
    pin.add(new SphereGeometry(2.2, 32, 20), at(0, 0, 4.9))
    // One thread goes around the screw at each end of the holder and over the nail.
    const twine = new SolidBuilder()
    const reach = width / 2 - HOLDER_SIDE / 2
    const [over, front] = [PIN_MM + THREAD_MM, 6.4]
    twine.add(buildThread([
      [-reach, -TWINE + 2.6, front], [-reach * 0.9, -TWINE * 0.86, front - 0.2], [-reach * 0.4, -TWINE * 0.36, 4], [-over * 1.6, -over * 0.5, 2.4], [-over * 0.75, over * 0.72, 2.2],
      [0, over, 2.2], [over * 0.75, over * 0.72, 2.2], [over * 1.6, -over * 0.5, 2.4], [reach * 0.4, -TWINE * 0.36, 4], [reach * 0.9, -TWINE * 0.86, front - 0.2], [reach, -TWINE + 2.6, front],
    ]), at(0, 0, 0))
    for (const side of [-1, 1]) twine.add(new TorusGeometry(2.5, THREAD_MM, 10, 36), at(side * reach, -TWINE, front))
    // One more holder behind the first one, so a spare one is always there.
    const second = new Mesh(holder(), materials.holder)
    second.position.set(1.6, -TWINE - 1.8, 1.4)
    second.rotation.z = -0.045
    const first = new Mesh(holder(), materials.holder)
    first.position.set(0, -TWINE, 4.4)
    this.swinging.add(second, first, new Mesh(twine.build(), materials.twine))
    this.group.add(new Mesh(pin.build(), materials.brass), this.swinging)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    this.hotspot = {
      order: 1,
      box: new Box3(nail.clone().add(new Vector3(-width / 2 - 3, -TWINE - height / 2 - 5, -4)), nail.clone().add(new Vector3(width / 2 + 3, 6, 10))),
      onHover: (isHovered) => {
        if (isHovered) this.touch(0.5)
      },
    }
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.density = density
    this.sheet?.texture.dispose()
    if (this.paper) {
      this.swinging.remove(this.paper)
      this.paper.geometry.dispose()
    }
    const size = labelPaper()
    this.sheet = new TextSheet(['New shelf', ...this.names].map((text, index) => ({ ...size, text, size: this.letters, font: 'font.label', tape: (index === 0 ? this.spareTape : null) ?? this.tape, lines: 1 })), density)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    this.paper = new Mesh(createPaper(size.width, size.height, this.sheet.rectOf(0), { corner: 0.4 }).translate(0, size.height / 2, 0), this.material)
    this.paper.position.set(0, -TWINE, 5.2)
    this.paper.receiveShadow = true
    this.swinging.add(this.paper)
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

  touch(strength = 1) {
    this.swing.push(strength * 1.2)
    this.motor.start(this.step, true)
  }

  private readonly step = (seconds: number): boolean => {
    const isMoving = this.swing.step(seconds)
    this.swinging.rotation.z = this.swing.value * 0.4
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
