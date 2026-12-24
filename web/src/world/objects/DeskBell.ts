import { Box3, Group, LatheGeometry, Mesh, Vector3, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { SOLID } from '../solids.ts'
import { Spring, type Motor } from '../springs.ts'
import { at, points } from './parts.ts'
import { createPaper } from './paperSheet.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type Public } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, widthFor, type PaperText } from './TextSheet.ts'
import { turned } from './turned.ts'

/** The bell stands at the front edge of the top of the bookcase. */
const Z = -14
const RADIUS = 21
const SIZE = 1.18
/** A folded card beside the bell. A long text gets a wider card, but the note on the cornice keeps its place. */
const TENT = { width: 84, widest: 150, height: 25, lean: 0.24, gap: 9, thickness: 0.7 }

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
  private readonly paper: Mesh
  private front: Mesh | null = null
  private sheet: TextSheet | null = null
  /** Another small text on the top of the bookcase is in the same picture, so the room needs no picture more. */
  neighbor: { text: () => PaperText; onPrint: (rect: readonly [number, number, number, number]) => void } | null = null
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.material = materials.bellCard
    this.group.position.set(room.deskBell.x, room.bookcase.top, Z)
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
    const base = new Mesh(foot.build(), materials.rubber)
    bell.add(base, this.dome, this.button)
    this.paper = new Mesh(foldedCard(TENT.width), materials.bellPaper)
    this.tent.rotation.y = 0.05
    this.tent.add(this.paper)
    this.group.add(bell, this.tent)
    this.group.traverse((object) => {
      object.castShadow = object.receiveShadow = true
    })
    // The shadow of the dome covers the ones of the foot and of the button.
    for (const part of [base, ...this.button.children]) {
      part.castShadow = false
      part.userData[SOLID] = true
    }
    this.hotspot = { order: 1, box: new Box3() }
    this.place(TENT.width)
  }

  /** The right end of the card stays beside the bell. */
  private place(width: number) {
    const right = -RADIUS * SIZE - TENT.gap
    this.tent.position.set(right - width / 2, 0.2, 0)
    const { position } = this.group
    this.hotspot.box.set(position.clone().add(new Vector3(right - width - 5, -2, -10)), position.clone().add(new Vector3(RADIUS * SIZE + 5, 42, 12)))
  }

  print(density: number) {
    const { height, lean } = TENT
    const words = { text: t('desk.bell.tent'), size: 15, font: 'font.typewriter' } as const
    const width = 1 + widthFor(words, TENT.width - 1, TENT.widest - 1)
    this.paper.geometry.dispose()
    this.paper.geometry = foldedCard(width)
    this.place(width)
    this.sheet?.texture.dispose()
    if (this.front) {
      this.tent.remove(this.front)
      this.front.geometry.dispose()
    }
    this.sheet = new TextSheet([{ width: width - 1, height: height - 1, ...words, lines: 1 }, ...(this.neighbor ? [this.neighbor.text()] : [])], density)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    this.front = new Mesh(createPaper(width - 1, height - 1, this.sheet.rectOf(0)), this.material)
    this.front.position.set(0, height * Math.cos(lean), TENT.thickness + 0.1)
    this.front.rotation.x = -lean
    this.front.receiveShadow = true
    this.tent.add(this.front)
    this.neighbor?.onPrint(this.sheet.rectOf(1))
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

/** Two halves of a folded card lean on each other. */
function foldedCard(width: number) {
  const { height, thickness, lean } = TENT
  const paper = new SolidBuilder()
  for (const side of [1, -1]) {
    paper.add(sheet(width, height, thickness), at(0, height * Math.cos(lean), 0).multiply(at(0, 0, 0).makeRotationX(-lean * side)).multiply(at(0, 0, side > 0 ? 0 : -thickness)))
  }
  return paper.build()
}

/** A sheet that hangs from its upper edge. */
function sheet(width: number, height: number, thickness: number) {
  const paper = new SolidBuilder()
  paper.block({ x: -width / 2, y: -height, z: 0, width, height, depth: thickness, bevel: 0.15, grain: 'x', seed: 31 })
  return paper.build()
}

export const deskBell = defineObject<Public<DeskBell>>({
  create: (parts) => new DeskBell(parts),
  describe: (body, { desk }) => [
    {
      role: 'button',
      name: 'desk-call',
      label: t('desk.bell.spoken'),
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
