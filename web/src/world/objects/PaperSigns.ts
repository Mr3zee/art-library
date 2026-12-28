import { Box3, Group, Mesh, PlaneGeometry, Vector3, type BufferGeometry, type MeshStandardMaterial } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { tokens } from '../../design/design.ts'
import { SoftSpring, Spring, type Motor } from '../springs.ts'
import { behind, PICTURE_RAIL_MM } from '../room.ts'
import { addFrame, addScrew, at, facing, WALL_Z } from './parts.ts'
import { CART_POST_MM } from './furniture.ts'
import { defineObject, type Body, type BodyParts, type Hotspot, type RoomState } from './RoomObject.ts'
import { createPaper, PAPER_MM } from './paperSheet.ts'
import { slab } from './shapes.ts'
import { GRAIN_TILE, SolidBuilder } from './SolidBuilder.ts'
import { fitPaper, TextSheet, type PaperText } from './TextSheet.ts'
import { say } from '../../texts/texts.ts'
import { createTagCard } from './tagCard.ts'
import { turned } from './turned.ts'
import type { LabelLook } from '../rooms/RoomDescription.ts'

const REFUSAL = 'This book has a line on its card. It stays in the library.'
const SIGN = { width: 136, height: 25 }
/** The thickness of an embossed tape, and the slope of its light at its two long edges. */
const TAPE_MM = 1
const TAPE_BEND = 0.4
/** The length of the pins between the sign and the upper rail of the cart. */
const PIN = 7
/** The form of such a pin, from the rail up, as points of [radius, height]: a collar on the rail, a round neck, and a collar below the wood. */
const FOOT = [[0, 0], [2.7, 0], [2.8, 0.6], [2.2, 1.2], [1.4, 1.9], [1.3, 3.5], [1.4, 5], [2.1, 5.8], [2.6, 6.4], [2.6, PIN], [0, PIN]] as const
/** The sign comes near to the reader when it has something to say. It stays above the books that go to the cart, and behind the ones that come across the room. */
const NEAR = { scale: 1.9, z: 50 }

/** The sign of the cart. Its back says why the cart doesn't take a book. */
export class CartSign implements Body {
  readonly group = new Group()
  private readonly board = new Group()
  private readonly turn = new Spring(0, 0.003, tokens['motion.swing'])
  private readonly near = new Spring(0, 0.01, tokens['motion.settle'])
  private readonly motor: Motor
  private readonly sides: readonly [front: MeshStandardMaterial, back: MeshStandardMaterial]
  private sheet: TextSheet | null = null
  private readonly geometries: BufferGeometry[] = []
  private readonly papers: Mesh[] = []
  private readonly rest: Vector3
  private readonly tape: LabelLook['tape']
  onMove: () => void = () => undefined

  constructor({ materials, room, look, cart, motor }: BodyParts) {
    this.motor = motor
    this.tape = look.label.tape
    this.sides = [materials.sign, materials.refusal]
    this.rest = new Vector3((room.cart.left + room.cart.right) / 2, cart.top + CART_POST_MM - 1 + SIGN.height / 2, -tokens['size.cart-post'] / 2)
    this.group.position.copy(this.rest)
    const wood = new SolidBuilder()
    const brass = new SolidBuilder()
    const pins = new SolidBuilder()
    const { width, height } = SIGN
    const board = slab({ width, height, depth: 4, round: 2.6, bevel: 1.2, steps: 4 })
    // The grain goes along the board, in its real size.
    const grain = board.getAttribute('uv')
    for (let index = 0; index < grain.count; index++) grain.setXY(index, (grain.getX(index) * 10) / GRAIN_TILE.length, (grain.getY(index) * 5) / GRAIN_TILE.width)
    wood.add(board, at(-width / 2, -height / 2, 2), 1, 501)
    for (const z of [2, -3.6]) addFrame(brass, -width / 2 + 2, -height / 2 + 2, z, width - 4, height - 4, 1.4)
    for (const side of [-1, 1]) {
      addScrew(brass, side * (width / 2 - 5.7), 0, 2, 1.6, side)
      // The two pins that hold the sign on the rail. They don't turn with it.
      pins.add(turned(FOOT, 24, 2), at(side * width * 0.36, -height / 2 - PIN, 0))
    }
    // One pore of the open grain is as long as a third of the narrow rail and looks like a scratch there.
    this.board.add(new Mesh(wood.build(), this.tape ? materials.veneer : materials.wood), new Mesh(brass.build(), materials.plainBrass))
    this.group.add(this.board, new Mesh(pins.build(), materials.brass))
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
  }

  /** Draws the two sides. @param density pixels for one millimeter */
  print(density: number) {
    const size = { width: SIGN.width - 16, height: SIGN.height - 6 }
    const texts: PaperText[] = [
      { ...size, text: 'Wishlist', size: tokens['size.sign-text'], font: 'font.label', tape: this.tape, lines: 1 },
      { ...size, text: REFUSAL, size: tokens['size.sign-note'] * 0.72, font: 'font.label', color: 'color.night-ink.print', lines: 2 },
    ]
    this.sheet?.texture.dispose()
    // The back is larger for the reader, so it needs more pixels.
    this.sheet = new TextSheet(texts, density * 1.6)
    for (const side of this.sides) {
      side.map = this.sheet.texture
      side.needsUpdate = true
    }
    for (const paper of this.papers.splice(0)) this.board.remove(paper)
    for (const geometry of this.geometries.splice(0)) geometry.dispose()
    texts.forEach((_, index) => {
      const rect = this.sheet?.rectOf(index) ?? [0, 0, 1, 1]
      const geometry = this.tape && index === 0 ? this.buildTape(size, rect) : createPaper(size.width, size.height, rect).translate(0, size.height / 2, 2.4)
      // The back is upside down, because the sign turns around its long side.
      if (index === 1) geometry.rotateX(Math.PI)
      const paper = new Mesh(geometry, this.sides[index === 0 ? 0 : 1])
      paper.receiveShadow = true
      this.geometries.push(geometry)
      this.papers.push(paper)
      this.board.add(paper)
    })
    this.showBack()
  }

  /** The tape is a thick strip that lies on the wood. It bends a little across its length, so a lamp is a soft line on it. */
  private buildTape({ width, height }: { width: number; height: number }, rect: readonly [number, number, number, number]): BufferGeometry {
    const tape = createTagCard(width, height, rect, null, TAPE_MM).translate(0, height / 2, 2 + TAPE_MM - 0.02)
    const [position, normal] = [tape.getAttribute('position'), tape.getAttribute('normal')]
    for (let index = 0; index < position.count; index++) if (normal.getZ(index) > 0.9) normal.setXYZ(index, normal.getX(index), (position.getY(index) / height) * 2 * TAPE_BEND, 1)
    return tape
  }

  /** The board hides the words on its back until it turns. */
  private showBack() {
    const [, back] = this.papers
    if (back) back.visible = this.board.rotation.x !== 0
  }

  refuse(isRefused: boolean) {
    this.turn.aim(isRefused ? Math.PI : 0)
    this.near.aim(isRefused ? 1 : 0)
    if (!this.turn.isAtRest || !this.near.isAtRest) this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isTurning = this.turn.step(seconds)
    const isComing = this.near.step(seconds)
    this.board.rotation.x = this.turn.value
    this.showBack()
    const larger = (NEAR.scale - 1) * this.near.value
    this.group.scale.setScalar(1 + larger)
    // Its lower end stays above the books.
    this.group.position.set(this.rest.x, this.rest.y + larger * (SIGN.height / 2 + PIN), this.rest.z + NEAR.z * this.near.value)
    this.onMove()
    return isTurning || isComing
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

export const sign = defineObject({
  create: (parts) => new CartSign(parts),
  update: (body, { view }) => {
    body.refuse(view.isRefused || view.notice?.isFromCart === true)
  },
})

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

/** What went wrong with the shelves or the crate, or `null`. The sign of the cart says the messages of the cart. */
function newsOf({ view: { notice }, model, crate }: RoomState): { text: string; takeAway: () => void } | null {
  if (notice && !notice.isFromCart) return { text: say(notice.message), takeAway: () => { model.dismissNotice() } }
  return crate.problem
}
