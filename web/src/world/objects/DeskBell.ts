import { Box3, Group, Mesh, Vector3, type Material, type MeshStandardMaterial, type Texture } from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring, type Motor } from '../springs.ts'
import { buildTent } from '../visit/tentForm.ts'
import { BELL, buildBellFoot, buildButton, buildDome } from './bellForm.ts'
import { createEbonite } from './deskPaints.ts'
import { turnedShadow, withPlainShadow } from './plainShadow.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type Public } from './RoomObject.ts'
import { TextSheet, widthFor, type PaperText } from './TextSheet.ts'

/** The bell stands at the front edge of the top of the bookcase. */
const Z = -14
const SIZE = 1.18
/** The half of the width of the bell in the room. */
const HALF = BELL.foot * SIZE
/** A folded card beside the bell. A long text gets a wider card, but the note on the cornice keeps its place. */
const TENT = { width: 84, widest: 150, height: 25, gap: 7 }
/** The picture has so many pixels for one pixel of the window, so the worn edges of the letters stay sharp near the eye. */
const SHARPNESS = 2
/** A finger on the button, before it presses. */
const TOUCH = 0.9
/** The dome hangs on the nut at its top, so it swings around this height. */
const HANG = BELL.dome.top
/**
 * The striker hits the dome when the button is down. The dome swings so far, in radians, and so many times until it is quiet. Its rim comes near
 * the foot and never touches it.
 */
const HIT = { tilt: 0.09, swings: 6, seconds: (tokens['motion.shake'] / 1000) * 1.4 } as const

/** The finger needs so long to push the button down, in seconds. */
const STROKE = (tokens['motion.shake'] / 1000) * 0.16

/** The tilt of the dome so long after the hit. It is 0 at the start and at the end, and it gets smaller all the time. */
export function tiltAfter(seconds: number): number {
  const way = seconds / HIT.seconds
  return way < 0 || way >= 1 ? 0 : HIT.tilt * (1 - way) ** 2 * Math.sin(way * HIT.swings * Math.PI * 2)
}

export type PictureRect = readonly [left: number, bottom: number, width: number, height: number]

export interface WordHost {
  /** @param onPlace runs each time that the words have another place: at once, or when the host makes its picture */
  hostWords: (sheet: TextSheet, onPlace: (picture: Texture, rects: readonly PictureRect[]) => void) => void
}

/** The brass bell of a reception with a small card "Front desk". It calls the front desk with the reader's card. */
export class DeskBell implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  private readonly button = new Group()
  private readonly dome = new Group()
  private readonly press = new Spring(0, 0.01, tokens['motion.pull'])
  /** The time since the hit, or `null` for a quiet dome. */
  private sinceHit: number | null = null
  /** The button is on its way down after a press, and the hit comes at its end. `null` when nobody presses it. */
  private stroke: { from: number; seconds: number } | null = null
  private readonly ebonite: Material = createEbonite(false)
  private readonly motor: Motor
  private readonly material: MeshStandardMaterial
  private readonly tent = new Group()
  private readonly paper: Mesh
  private sheet: TextSheet | null = null
  /** Another thing whose picture has space for the words of the bell. This bell doesn't need it. */
  host: WordHost | null = null
  /** Another small text on the top of the bookcase is in the same picture, so the room needs no picture more. */
  neighbor: { text: () => PaperText; onPrint: (rect: readonly [number, number, number, number]) => void } | null = null
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.material = materials.bellCard
    this.group.position.set(room.deskBell.x, room.bookcase.top, Z)
    const dome = buildDome().build().translate(0, -HANG, 0)
    const swinging = withPlainShadow(dome, [turnedShadow(dome)], materials.brass)
    this.dome.position.y = HANG
    this.dome.add(swinging)
    this.button.add(new Mesh(buildButton().build(), materials.brass))
    const bell = new Group()
    bell.scale.setScalar(SIZE)
    const base = new Mesh(buildBellFoot().build(), this.ebonite)
    bell.add(base, this.dome, this.button)
    this.paper = new Mesh(buildTent(TENT.width, TENT.height), this.material)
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
    this.hotspot = { order: 1, box: new Box3(), onHover: this.answer }
    this.place(TENT.width)
  }

  /** The right end of the card stays beside the bell. */
  private place(width: number) {
    const right = -HALF - TENT.gap
    this.tent.position.set(right - width / 2, 0.2, 0)
    const { position } = this.group
    this.hotspot.box.set(position.clone().add(new Vector3(right - width - 5, -2, -10)), position.clone().add(new Vector3(HALF + 2, 42, 12)))
  }

  print(density: number) {
    const { height } = TENT
    const words = { text: t('desk.bell.tent'), size: 15, font: 'font.typewriter', weight: 400 } as const
    const width = widthFor(words, TENT.width, TENT.widest)
    this.place(width)
    this.sheet?.texture.dispose()
    this.sheet = new TextSheet([{ width, height, ...words, lines: 1, fibersBelow: 3 }, ...(this.neighbor ? [this.neighbor.text()] : [])], density * SHARPNESS)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    this.paper.geometry.dispose()
    this.paper.geometry = buildTent(width, height, { rect: this.sheet.rectOf(0), length: height })
    this.neighbor?.onPrint(this.sheet.rectOf(1))
  }

  /** The finger lies on the button. */
  private readonly answer = (isHovered: boolean) => {
    this.press.aim(isHovered ? -TOUCH : 0)
    this.motor.start(this.step)
  }

  ring() {
    if (prefersReducedMotion()) return
    this.stroke = { from: Math.min(0, this.press.value), seconds: 0 }
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    if (this.sinceHit !== null) {
      this.sinceHit += seconds
      if (this.sinceHit >= HIT.seconds) this.sinceHit = null
    }
    const { stroke } = this
    if (stroke) {
      stroke.seconds += seconds
      const way = Math.min(1, stroke.seconds / STROKE)
      this.press.hold(stroke.from + (-BELL.travel - stroke.from) * way * way * (3 - 2 * way), 0)
      if (way === 1) {
        this.stroke = null
        this.sinceHit = 0
      }
    }
    const isPressed = stroke !== null || this.press.step(seconds)
    // The button stops on the nut.
    this.button.position.y = Math.max(-BELL.travel, Math.min(0, this.press.value))
    this.dome.rotation.z = this.sinceHit === null ? 0 : tiltAfter(this.sinceHit)
    this.onMove()
    return isPressed || this.sinceHit !== null
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.ebonite.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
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
