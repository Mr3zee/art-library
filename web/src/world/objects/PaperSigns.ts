import { Box3, Group, Mesh, PlaneGeometry, Vector3, type MeshStandardMaterial } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { tokens } from '../../design/design.ts'
import { SoftSpring, Spring, type Motor } from '../springs.ts'
import { behind, PICTURE_RAIL_MM } from '../room.ts'
import { facing, WALL_Z } from './parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type RoomState } from './RoomObject.ts'
import { createPaper, PAPER_MM } from './paperSheet.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { fitPaper, TextSheet } from './TextSheet.ts'
import { say } from '../../texts/texts.ts'
import { turned } from './turned.ts'

/** The pin of the note, from the paper to the front, as points of [radius, height]: a collar that holds the paper, a neck, and a round head. */
const PIN_FORM = [[3, 0.2], [3.1, 0.7], [2.5, 1.1], [1.7, 1.7], [1.7, 2.3], [2.9, 3.1], [4, 4.4], [4.4, 5.9], [4.1, 7.3], [3, 8.5], [1.6, 9.1], [0, 9.3]] as const

/** The largest width of the note, and the size of its words in ink and in pencil. */
const NOTE = { width: 330, ink: 18, pencil: 16.2 }
/** The pin is this far below the upper edge of the note, and the words begin below its head. */
const PIN_MM = 7
const HEAD_MM = 13
/** The pin is in the wall above the picture rail, and the note hangs down in front of the rail. The cornice doesn't cover its lower edge. */
const OFF_WALL_MM = 13
const NOTE_Z = WALL_Z + OFF_WALL_MM
const OVER_RAIL_MM = 40
/** The note starts so far above the upper edge of the room. */
const ABOVE = 60
/** Nobody pins a note exactly level. */
const TILT = 0.016
const FORM = { thickness: PAPER_MM.card, corner: 0.8, curl: 2.2 }
/** The soft shadow on the wall is larger than the note, and lower, because the lamp is above. */
const SHADOW = { out: 9, down: 7, z: -9 }
/** A note that falls, in millimeters and seconds. It goes down between the wall and the furniture. */
const FALL = { gravity: 2400, turn: 0.5, beyond: 60 }
/** The pin is so far out of the wall until the note is at its place. */
const PIN_OUT = 9

/** A message about the whole library: a paper with a pin in the wall. It hangs over the bookcase. A press takes it away. */
export class PinnedNote implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  /** From 1 above the window to 0 at its place. */
  private readonly drop = new SoftSpring(1, 0.0008, { ...tokens['motion.settle'], bounce: 0 }, tokens['motion.take'])
  private readonly swing = new Spring(0, 0.002, tokens['motion.swing'])
  private readonly pinned = new Spring(1, 0.004, { ...tokens['motion.wheel'], bounce: 0 })
  private readonly pin: Mesh
  private readonly shade: Mesh
  private readonly material: MeshStandardMaterial
  private readonly motor: Motor
  private paper: Mesh | null = null
  private sheet: TextSheet | null = null
  private text: string | null = null
  private height = 0
  /** The seconds since the note came off the wall, or `null`. */
  private falling: number | null = null
  /** The next note waits until the old one is gone. */
  private next: (() => void) | null = null
  private words: { message: string; cause: string | null } | null = null
  private density = 0
  private readonly place: Vector3
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.material = materials.note
    this.place = behind(room, room.note.x, 0, NOTE_Z).setY(room.height - PICTURE_RAIL_MM + OVER_RAIL_MM)
    this.group.position.copy(this.place)
    this.group.visible = false
    const pin = new SolidBuilder()
    // The shaft goes through the paper and into the wall.
    pin.add(turned([[0.9, -OFF_WALL_MM - 1], [0.9, 0.2], ...PIN_FORM]), facing(0, 0, 0))
    this.pin = new Mesh(pin.build(), materials.brass)
    this.pin.castShadow = true
    this.shade = new Mesh(new PlaneGeometry(1, 1), materials.shade)
    const pressed = new Mesh(new PlaneGeometry(13, 13).translate(0.4, -1.6, 0.08), materials.footShade)
    this.pin.add(pressed)
    this.group.add(this.shade, this.pin)
    this.hotspot = {
      order: 4,
      box: new Box3(),
    }
    this.fitHotspot({ width: NOTE.width, height: 90 })
  }

  get isVisible(): boolean {
    return this.text !== null
  }

  get texts(): readonly string[] {
    return this.sheet?.texts ?? []
  }

  print(density: number) {
    this.density = density
    if (this.words) this.write(this.words)
  }

  private fitHotspot({ width, height }: { width: number; height: number }) {
    this.hotspot.box.min.set(-width / 2, PIN_MM - height, -4).add(this.place)
    this.hotspot.box.max.set(width / 2, PIN_MM, 8).add(this.place)
  }

  /** @param cause why it happened, as small words in pencil */
  show(message: string | null, cause: string | null = null) {
    const text = message === null ? null : [message, cause].join('\n')
    if (text === this.text || this.density === 0) return
    this.text = text
    this.next = message === null ? null : () => { this.pinUp(message, cause) }
    if (this.group.visible) this.falling ??= 0
    else this.next?.()
    this.motor.start(this.step)
  }

  /** The hand puts a new note on the wall: the paper comes down from above the window, and the pin goes in. */
  private pinUp(message: string, cause: string | null) {
    this.next = null
    this.falling = null
    this.write({ message, cause })
    this.group.visible = true
    this.drop.jump(1)
    this.drop.aim(0)
    this.pinned.jump(1)
    this.swing.jump(0.12)
    this.hang(0)
  }

  private write(shown: { message: string; cause: string | null }) {
    const { message, cause } = this.words = shown
    this.sheet?.texture.dispose()
    const words = { text: message, width: NOTE.width, size: NOTE.ink, font: 'font.handwriting' as const, color: 'color.night-ink.pen' as const, lines: 3, head: HEAD_MM, ...(cause ? { below: { text: cause, size: NOTE.pencil, lines: 2 } } : {}) }
    const size = fitPaper(words)
    this.fitHotspot(size)
    this.height = size.height
    this.sheet = new TextSheet([{ ...words, ...size }], this.density * 1.3)
    this.material.map = this.sheet.texture
    this.material.needsUpdate = true
    if (this.paper) {
      this.group.remove(this.paper)
      this.paper.geometry.dispose()
    }
    this.paper = new Mesh(createPaper(size.width, size.height, this.sheet.rectOf(0), FORM).translate(0, PIN_MM, 0), this.material)
    this.paper.castShadow = true
    this.paper.receiveShadow = true
    this.shade.scale.set(size.width + 2 * SHADOW.out, size.height + 2 * SHADOW.out, 1)
    this.shade.position.set(1.5, PIN_MM - size.height / 2 - SHADOW.down, SHADOW.z)
    this.group.add(this.paper)
  }

  private readonly step = (seconds: number): boolean => {
    const isMoving = this.falling === null ? this.hang(seconds) : this.fall(this.falling + seconds)
    this.onMove()
    return isMoving
  }

  private hang(seconds: number): boolean {
    const isComing = this.drop.step(seconds)
    const { value } = this.drop
    if (value < 0.04) {
      this.pinned.aim(0)
      this.swing.aim(0)
    }
    const isPinning = this.pinned.step(seconds)
    // It swings a little on its pin.
    const isSwinging = this.swing.step(seconds)
    this.pin.position.z = PIN_OUT * this.pinned.value + 0.1
    this.group.position.set(this.place.x, this.place.y + value * (this.height + ABOVE), this.place.z)
    this.group.rotation.z = this.swing.value * 0.5 - TILT
    return isComing || isPinning || isSwinging
  }

  /** The note comes off the wall and falls behind the furniture. */
  private fall(time: number): boolean {
    this.falling = time
    const down = (FALL.gravity * time * time) / 2
    this.group.position.y = this.place.y - down
    this.group.rotation.z = -TILT - Math.min(FALL.turn, time * time * 2.4)
    if (down < this.place.y + this.height + FALL.beyond && !prefersReducedMotion()) return true
    this.falling = null
    this.group.visible = false
    this.next?.()
    return this.group.visible
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

const NOT_OPEN = 'The library didn’t open. Pull the lamp cord to try again.'
const OLD_SHELVES = 'The shelves can be out of date. Pull the lamp cord to look again.'

export const note = defineObject({
  create: (parts) => new PinnedNote(parts),
  update: (body, state) => {
    const { failure, isLoaded } = state.view
    if (failure) body.show(isLoaded ? OLD_SHELVES : NOT_OPEN, say(failure))
    else body.show(newsOf(state)?.text ?? null)
  },
  describe: (body, state) => {
    const news = state.view.failure ? null : newsOf(state)
    if (!news) return []
    return [
      {
        role: 'button',
        name: 'note',
        label: `Take the note away: ${news.text}`,
        hotspot: () => (body?.isVisible ? body.hotspot : null),
        use: news.takeAway,
      },
    ]
  },
})

/** What went wrong with the shelves, or `null`. The sign of the cart says the messages of the cart, and the strip of the crate the ones of the crate. */
function newsOf({ view: { notice }, model }: RoomState): { text: string; takeAway: () => void } | null {
  return notice && !notice.isFromCart ? { text: say(notice.message), takeAway: () => { model.dismissNotice() } } : null
}
