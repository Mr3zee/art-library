import { Box3, Group, LatheGeometry, Mesh, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { Spring, type Motor } from '../springs.ts'
import { at, points } from './furniture.ts'
import { createPaper } from './PaperSigns.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet } from './TextSheet.ts'
import { turned } from './turned.ts'

/** The bell stands at the front edge of the top of the bookcase. */
const Z = -14
const RADIUS = 21
const SIZE = 1.18
/** A folded card beside the bell. */
const TENT = { width: 84, height: 25, lean: 0.24, gap: 9, thickness: 0.7 }

/** The brass bell of a reception with a small card "Front desk". It calls the front desk with the reader's card. */
export class DeskBell implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  private readonly button = new Group()
  private readonly dome = new Group()
  private readonly press = new Spring(0, 0.01, tokens['motion.follow'])
  private readonly shake = new Spring(0, 0.0004, { ...tokens['motion.swing'], duration: tokens['motion.shake'] / 1000 })
  private readonly motor: Motor
  private readonly material: MeshStandardMaterial
  private readonly tent = new Group()
  private front: Mesh | null = null
  private sheet: TextSheet | null = null
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.material = materials.bellCard
    // An upright between two bays is in the view from each of them. The card is above the first one.
    const bay = room.bays[Math.max(0, Math.ceil(room.bays.length / 2) - 1)]
    const x = (bay?.right ?? 0) + tokens['size.stile'] / 2
    this.group.position.set(x, room.bookcase.top, Z)
    const beside = -RADIUS * SIZE - TENT.gap - TENT.width / 2
    const foot = new SolidBuilder()
    foot.add(turned([[0, 0], [RADIUS + 2.4, 0], [RADIUS + 2.8, 1.2], [RADIUS + 1.6, 3.4], [RADIUS - 2, 4.2], [0, 4.2]], 56), at(0, 0, 0))
    const dome = new SolidBuilder()
    dome.add(turned([[RADIUS, 6], [RADIUS + 0.8, 6.8], [RADIUS - 0.2, 8.8], [RADIUS - 2.2, 14], [RADIUS - 6.4, 19.4], [RADIUS - 13, 23.2], [3.4, 24.4], [0, 24.6]], 64), at(0, 0, 0))
    const pin = new SolidBuilder()
    pin.add(new LatheGeometry(points([[0, 33.4], [3.2, 32.8], [4.4, 31.2], [4, 29.6], [1.8, 28.8], [1.6, 22]]).reverse(), 32), at(0, 0, 0))
    this.dome.add(new Mesh(dome.build(), materials.brass))
    this.button.add(new Mesh(pin.build(), materials.brass))
    const bell = new Group()
    bell.scale.setScalar(SIZE)
    bell.add(new Mesh(foot.build(), materials.rubber), this.dome, this.button)
    // Two halves of a folded card lean on each other.
    const { width, height, thickness, lean } = TENT
    const paper = new SolidBuilder()
    for (const side of [1, -1]) {
      paper.add(sheet(width, height, thickness), at(0, height * Math.cos(lean), 0).multiply(at(0, 0, 0).makeRotationX(-lean * side)).multiply(at(0, 0, side > 0 ? 0 : -thickness)))
    }
    this.tent.position.set(beside, 0.2, 0)
    this.tent.rotation.y = 0.05
    this.tent.add(new Mesh(paper.build(), materials.indexCard))
    this.group.add(bell, this.tent)
    this.group.traverse((object) => {
      object.castShadow = object.receiveShadow = true
    })
    const place = this.group.position
    this.hotspot = {
      order: 1,
      box: new Box3(place.clone().add(new Vector3(beside - width / 2 - 5, -2, -10)), place.clone().add(new Vector3(RADIUS * SIZE + 5, 42, 12))),
    }
  }

  print(density: number) {
    const { width, height, lean } = TENT
    this.sheet?.texture.dispose()
    if (this.front) {
      this.tent.remove(this.front)
      this.front.geometry.dispose()
    }
    this.sheet = new TextSheet([{ width: width - 1, height: height - 1, text: 'Front desk', size: 15, font: 'font.typewriter', lines: 1 }], density)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    this.front = new Mesh(createPaper(width - 1, height - 1, this.sheet.rectOf(0)), this.material)
    this.front.position.set(0, height * Math.cos(lean), TENT.thickness + 0.1)
    this.front.rotation.x = -lean
    this.front.receiveShadow = true
    this.tent.add(this.front)
  }

  ring() {
    this.press.push(-150)
    this.shake.push(0.5)
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isPressed = this.press.step(seconds)
    const isShaking = this.shake.step(seconds)
    // The button stops on the dome.
    this.button.position.y = Math.max(-3.6, Math.min(0, this.press.value))
    this.dome.rotation.z = this.shake.value * 0.3
    this.onMove()
    return isPressed || isShaking
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** A sheet that hangs from its upper edge. */
function sheet(width: number, height: number, thickness: number) {
  const paper = new SolidBuilder()
  paper.block({ x: -width / 2, y: -height, z: 0, width, height, depth: thickness, bevel: 0.15, grain: 'x', seed: 31 })
  return paper.build()
}

export const deskBell = defineObject({
  create: (parts) => new DeskBell(parts),
  describe: (body, { desk }) => [
    {
      role: 'button',
      name: 'desk-call',
      label: 'Bell of the front desk: your card, the sounds, and the motion',
      isExpanded: desk.view !== 'library',
      hotspot: () => body?.hotspot ?? null,
      use: () => {
        body?.ring()
        playSound('bell')
        desk.ring()
      },
    },
  ],
})
