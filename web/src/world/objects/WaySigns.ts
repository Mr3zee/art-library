import { Box3, ExtrudeGeometry, Group, MathUtils, Mesh, PlaneGeometry, Shape, Vector2, Vector3, type BufferGeometry, type Material, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import colors from '../../design/ways.colors.json' with { type: 'json' }
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Materials } from '../materials/materials.ts'
import { behind, type Room } from '../room.ts'
import { SOLID } from '../solids.ts'
import { Spring, type Motor } from '../springs.ts'
import { NO_WAYS, SIDES, type Side, type Ways } from '../ways.ts'
import { COLUMN_DEPTH } from './column.ts'
import { createPaper } from './paperSheet.ts'
import { addScrew, at, WALL_Z } from './parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { crownNormal, SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, type PaperText } from './TextSheet.ts'

/** The lamp of the book room hangs beside the sign, so it is narrow. */
const WALL_SIGN = { width: 102, height: 32 }
const COLUMN_SIGN = { width: 128, height: 37 }
/** A narrow window sees the wall from the outer bay, so the sign isn't at the edge. */
const FROM_LEFT_MM = 44
/** At the right, the lamp hangs beside the sign. */
const FROM_RIGHT_MM = 14
/** The middles of the two signs on the column. */
const ON_COLUMN: Readonly<Record<Side, number>> = { left: 516, right: 466 }
const TAPE = { ground: colors.enamel, ink: colors.ink }
/**
 * The sign comes off the wall before it turns, so it doesn't turn through the wall. Then the reader can read its back. The right one goes behind the lamp
 * to the free wall beside it.
 */
const NEAR = { scale: 0.75, z: 78, down: 12, inward: { left: 34, right: 232 }, turnFrom: 0.3 }
/** The least space above the picture rail. */
const ABOVE_RAIL_MM = 21
const DEPTH = 3
/** The width of the brass around the enamel. */
const RIM = 2.4
/** The words are a thick layer of enamel. Much nearer to the plate, the two flicker from the side. */
const WORDS_MM = 0.35
/** From the end of a sign to the middle of its arrow, and from the middle of the sign to the one of the word, which is in the middle between the arrow and the other screw. */
const ARROW_MM = 23
const WORD_MM = 9.8
/** The light behind the arrow when the next room is ready. */
const LIT = 1.5
/** Before, the lamp burns low, so the arrow invites the reader also in the dark part of the wall. */
const LOW = 0.1
const LAMP_SECONDS = 0.35

/** Why the reader can't leave the room now. */
export type StayReason = 'paper' | 'hand' | 'desk' | 'guest' | 'crate'

export const stayText = (reason: StayReason): string =>
  ({ paper: () => t('way.stay.paper'), hand: () => t('way.stay.hand'), desk: () => t('way.stay.desk'), guest: () => t('way.stay.guest'), crate: () => t('way.stay.crate') })[reason]()

const REASONS: readonly StayReason[] = ['paper', 'hand', 'desk', 'guest', 'crate']

const NAMES: Readonly<Record<string, () => string>> = { books: () => t('way.sign.books'), films: () => t('way.sign.films') }

/** The name of a room on a sign, and in the texts for a screen reader. */
export const roomName = (id: string): string => NAMES[id]?.() ?? id

/** The arrow is a cast piece of white glass with a shaft. Its edges have a cut face, as a cut stone has, so each side has its own light. It looks up. */
function buildArrow(): BufferGeometry {
  const half = [[0, 8.2], [6.4, 0.6], [2.2, 0.6], [2.2, -7.4]] as const
  const shape = new Shape([...half, ...half.slice(1).map(([x, y]) => [-x, y] as const).toReversed()].map(([x, y]) => new Vector2(x, y)))
  return new ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: true, bevelSize: 0.7, bevelOffset: -0.7, bevelThickness: 1.1, bevelSegments: 1 })
}

/** Gives the words the normals of the plate behind them. With other normals, the ground of the words has another light than the plate, and its edge shows. */
function matchLight(words: BufferGeometry, x: number, { width, height }: { width: number; height: number }) {
  const [place, normal] = [words.getAttribute('position'), words.getAttribute('normal')]
  for (let index = 0; index < place.count; index++) normal.setXYZ(index, ...crownNormal((x + place.getX(index)) / width, place.getY(index) / height).toArray())
}

interface Sign {
  side: Side
  /** The sign on the wall. It turns. */
  board: Group
  rest: Vector3
  hotspot: Hotspot
  near: Spring
  back: Mesh | null
  /** From 0 to 1. */
  light: number
  isOpen: boolean
}

/**
 * The signs of green enamel that show the way to the rooms beside this one: one on the wall of the room, and one on the column. The arrow of a
 * sign has a small lamp. It is on when the next room is ready. When the reader can't go now, the sign comes near, and its back says why.
 */
export class WaySigns implements Body {
  readonly group = new Group()
  /** The hand or the focus is on a sign, so the reader can go soon. */
  onWanted: (side: Side) => void = () => undefined
  onMove: () => void = () => undefined
  private readonly materials: Materials
  private readonly motor: Motor
  private signs: Sign[] = []
  private ways: Ways = NO_WAYS
  private room: Room
  private sheet: TextSheet | null = null
  private density = 0
  private readonly papers = new Group()
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.materials = materials
    this.motor = motor
    this.room = room
  }

  /** Hangs the signs of the ways up, and takes the other ones away. */
  setWays(room: Room, ways: Ways) {
    this.clear()
    this.room = room
    this.ways = ways
    this.signs = SIDES.filter((side) => ways[side] !== null).map((side) => this.hang(side))
    for (const { side } of this.signs) this.group.add(this.buildColumnSign(side))
    for (const { side } of this.signs) this.materials.wayLamp[side].emissiveIntensity = LOW
    if (this.density > 0) this.print(this.density)
    this.onMove()
  }

  private hang(side: Side): Sign {
    const { room } = this
    const { width, height } = WALL_SIGN
    const x = side === 'left' ? room.bookcase.left + FROM_LEFT_MM + width / 2 : room.width - FROM_RIGHT_MM - width / 2
    const rest = behind(room, x, (room.bookcase.top + room.height) / 2 + ABOVE_RAIL_MM, WALL_Z)
    const board = this.build(side, WALL_SIGN)
    board.position.copy(rest)
    this.group.add(board)
    // The dark place on the wall below and beside the sign.
    const shade = new Mesh(new PlaneGeometry(width + 34, height + 30).translate(-2, -4, 0.5), this.materials.shade)
    shade.position.copy(rest)
    this.group.add(shade)
    const box = new Box3(new Vector3(-width / 2 - 6, -height / 2 - 8, 0), new Vector3(width / 2 + 6, height / 2 + 8, 8)).translate(rest)
    const onHover = (isHovered: boolean) => { if (isHovered) this.onWanted(side) }
    return { side, board, rest, near: new Spring(0, 0.004, tokens['motion.settle']), back: null, light: 0, isOpen: false, hotspot: { order: 3, box, onHover } }
  }

  private buildColumnSign(side: Side): Group {
    const sign = this.build(side, COLUMN_SIGN)
    sign.position.set(this.room.ends[side], ON_COLUMN[side], WALL_Z + COLUMN_DEPTH + 5)
    return sign
  }

  /** The middle of the sign is the origin, and its back lies on z = 0. */
  private build(side: Side, { width, height }: { width: number; height: number }): Group {
    const { wayEnamel, wayLamp, plainBrass: metal } = this.materials
    const sign = new Group()
    const enamel = new SolidBuilder()
    enamel.plate({ x: -width / 2, y: -height / 2, z: 1, width, height, depth: DEPTH, bevel: 1.2, round: 3, corners: 4 })
    const brass = new SolidBuilder()
    // One cast plate behind the enamel. Its wide round edge is the frame, and it catches the light on each side in another way.
    brass.plate({ x: -width / 2 - RIM, y: -height / 2 - RIM, z: 0, width: width + 2 * RIM, height: height + 2 * RIM, depth: 3.6, bevel: 2.2, round: 3 + RIM, corners: 12 })
    for (const end of [-1, 1]) addScrew(brass, end * (width / 2 - 6), 0, 1 + DEPTH, 2, end)
    const arrow = new SolidBuilder()
    const out = side === 'left' ? -1 : 1
    arrow.add(buildArrow(), at(out * (width / 2 - ARROW_MM), 0, 0.6 + DEPTH).multiply(at(0, 0, 0).makeRotationZ((-out * Math.PI) / 2)))
    const board = new Mesh(enamel.build(), wayEnamel)
    sign.add(board, new Mesh(brass.build(), metal), new Mesh(arrow.build(), wayLamp[side]))
    sign.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    // The small parts lie on this one, so nobody sees their shadows.
    board.castShadow = true
    return sign
  }

  print(density: number) {
    this.density = density
    this.takePapersOff()
    if (this.signs.length === 0) return
    // The paper of the words ends before the foot of the arrow. Else it hides the cut face there.
    const front = { width: 56, height: 22 }
    const back = { width: WALL_SIGN.width - 8, height: WALL_SIGN.height - 6 }
    const texts: PaperText[] = [
      ...this.signs.map(({ side }) => ({ ...front, text: roomName(this.ways[side] ?? ''), size: 17, font: 'font.label', tape: TAPE, lines: 1 }) as const),
      ...REASONS.map((reason) => ({ ...back, text: stayText(reason), size: 9.6, font: 'font.label', tape: TAPE, lines: 2 }) as const),
    ]
    // The back comes near, so it needs more pixels.
    this.sheet = new TextSheet(texts, density * 1.5)
    const { waySign } = this.materials
    waySign.map = this.sheet.texture
    waySign.needsUpdate = true
    this.materials.keepItemsApart(this.sheet.texture)
    this.signs.forEach((sign, index) => {
      const x = sign.side === 'left' ? WORD_MM : -WORD_MM
      const paper = this.paper(front, index, waySign)
      matchLight(paper.geometry, x, WALL_SIGN)
      paper.position.set(x, 0, 1 + WORDS_MM + DEPTH)
      sign.board.add(paper)
      const twin = this.paper(front, index, waySign)
      matchLight(twin.geometry, x, COLUMN_SIGN)
      twin.position.set(this.room.ends[sign.side] + x, ON_COLUMN[sign.side], WALL_Z + COLUMN_DEPTH + 6 + WORDS_MM + DEPTH)
      this.papers.add(twin)
    })
    this.group.add(this.papers)
  }

  private paper({ width, height }: { width: number; height: number }, index: number, material: MeshStandardMaterial): Mesh {
    const paper = new Mesh<BufferGeometry, Material>(createPaper(width, height, this.sheet?.rectOf(index) ?? [0, 0, 1, 1]).translate(0, height / 2, 0), material)
    paper.receiveShadow = true
    paper.userData['isPaper'] = true
    return paper
  }

  private takePapersOff() {
    const papers: Mesh[] = []
    this.group.traverse((object) => { if (object instanceof Mesh && object.userData['isPaper'] === true) papers.push(object as Mesh) })
    for (const paper of papers) {
      paper.removeFromParent()
      paper.geometry.dispose()
    }
    for (const sign of this.signs) sign.back = null
    this.sheet?.texture.dispose()
    this.sheet = null
  }

  /** `null` when no way leads to this side. */
  hotspotOf(side: Side): Hotspot | null {
    return this.signs.find((sign) => sign.side === side)?.hotspot ?? null
  }

  /** The next room is ready, so the lamp of its sign is on. */
  setOpen(side: Side, isOpen: boolean) {
    const sign = this.signs.find((each) => each.side === side)
    if (!sign || sign.isOpen === isOpen) return
    sign.isOpen = isOpen
    this.motor.start(this.step, true)
  }

  /** A sign hangs at this side, and its lamp isn't on. */
  isClosed(side: Side): boolean {
    return this.signs.some((sign) => sign.side === side && !sign.isOpen)
  }

  /** The sign turns, and its back has the reason. After a time, it goes back to the wall. */
  refuse(side: Side, reason: StayReason) {
    const index = this.signs.findIndex((sign) => sign.side === side)
    const sign = this.signs[index]
    if (!sign || !this.sheet) return
    if (sign.back) {
      sign.back.removeFromParent()
      sign.back.geometry.dispose()
    }
    sign.back = this.paper({ width: WALL_SIGN.width - 8, height: WALL_SIGN.height - 6 }, this.signs.length + REASONS.indexOf(reason), this.materials.waySign)
    // The board turns around its long side, so its back is upside down.
    sign.back.rotation.x = Math.PI
    sign.back.position.z = -0.1
    sign.board.add(sign.back)
    if (sign.near.target === 0) playSound('paper')
    sign.near.aim(1)
    this.motor.start(this.step)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      for (const each of this.signs) each.near.aim(0)
      this.motor.start(this.step)
    }, tokens['motion.sign'])
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    for (const sign of this.signs) {
      const { near, board, rest, side } = sign
      isMoving = near.step(seconds) || isMoving
      const { value } = near
      const inward = side === 'left' ? 1 : -1
      board.position.set(rest.x + inward * NEAR.inward[side] * value, rest.y - NEAR.down * value, rest.z + NEAR.z * value)
      board.scale.setScalar(1 + NEAR.scale * value)
      board.rotation.x = Math.PI * MathUtils.smoothstep(value, NEAR.turnFrom, 1)
      const light = MathUtils.clamp(sign.light + (sign.isOpen ? 1 : -1) * (seconds / LAMP_SECONDS), 0, 1)
      isMoving ||= light !== sign.light
      sign.light = light
      this.materials.wayLamp[side].emissiveIntensity = MathUtils.lerp(LOW, LIT, light)
    }
    this.onMove()
    return isMoving
  }

  private clear() {
    this.takePapersOff()
    clearTimeout(this.timer)
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
    this.group.clear()
    this.papers.clear()
    this.signs = []
  }

  dispose() {
    this.clear()
  }
}

/** The way to the rooms beside this one. In a room without neighbors, nothing of it is there. */
export const waySign = defineObject({
  create: (parts) => new WaySigns(parts),
  isMover: true,
  update: (body, { way }) => {
    body.onWanted = way.prepare
    for (const side of SIDES) body.setOpen(side, way.isReady(side))
  },
  describe: (body, { way }) =>
    SIDES.flatMap((side) => {
      const id = way.ways[side]
      if (id === null) return []
      return [{ role: 'button' as const, isWay: true, name: `way-${side}`, label: t('way.spoken', { room: roomName(id) }), hotspot: () => body?.hotspotOf(side) ?? null, onFocus: () => { way.prepare(side) }, use: () => { way.go(side) } }]
    }),
})
