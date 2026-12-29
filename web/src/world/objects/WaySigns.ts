import { Box3, CylinderGeometry, ExtrudeGeometry, Group, MathUtils, Mesh, PlaneGeometry, Shape, TorusGeometry, Vector2, Vector3, type BufferGeometry, type Material, type MeshStandardMaterial, type ShaderMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import colors from '../../design/ways.colors.json' with { type: 'json' }
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Materials } from '../materials/materials.ts'
import { behind, type Room } from '../room.ts'
import { SOLID } from '../solidMarks.ts'
import { SoftSpring, Spring, type Motor } from '../springs.ts'
import { SIDES, type Side, type Ways } from '../ways.ts'
import { COLUMN_DEPTH } from './column.ts'
import { createPaper } from './paperSheet.ts'
import { addScrew, at, WALL_Z } from './parts.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { crownNormal, SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, type PaperText } from './TextSheet.ts'
import { turnedPlace, type Eye } from './turnedPlace.ts'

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
 * The sign comes off the wall before it turns, so it doesn't turn through the wall. Then the reader can read its back, see `turnedPlace`. A larger sign
 * has no space between the phone of the film room and the edge of a narrow window.
 */
const NEAR = { scale: 0.64, z: 66, down: 12, turnFrom: 0.3 }
/**
 * The soft dark patch on the wall is the shadow of the sign beside it. It gets wider by this part, and paler, while the sign leaves the wall. In front of
 * the reader, the sign is too far away for it.
 */
const SHADE_GROWS = 0.6
/** The least space above the picture rail. */
const ABOVE_RAIL_MM = 21
/** The sign and its wires hang in front of the picture rail, which is 11 mm deep. */
const OFF_WALL_MM = 12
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
/** The space around the soft patch of the shadow, the width of its soft edge, and its way down, because the light comes from above. */
const SHADE = { around: 9, soft: 16, down: 6 }
/** The part of the patch that `createShadeMaterial` makes soft at each edge, on X and Y. */
const SOFT_SHARE = [0.09, 0.07] as const
/**
 * The sign on the wall hangs on two brass wires, which go up out of the view. So it comes down on them and goes up on them. `over` is the space above the
 * edge of the view. Each wire ends in a ring around a pin at the end of the sign, in the middle of its height. The sign turns on the two pins, so it
 * never leaves its wires.
 */
const WIRE = { radius: 0.8, length: 1620, eye: 1.9, over: 14, takeMs: 180 }
/** `ring` is the place of the ring from the end of the sign, and `z` is the one of the axis from the back of the sign. */
export const PIN = { radius: 1.1, ring: 2, length: 4.4, z: 2.5 }
const HALF_MM = WALL_SIGN.width / 2 + RIM
/** The middles of the two rings, from the middle of the sign. */
export const RINGS = [-HALF_MM - PIN.ring, HALF_MM + PIN.ring] as const
/** The sign swings a little when it stops: the speed of the push in radians in a second, and the height of the fixed end of the wires above it. */
const SWAY = { push: 0.09, above: 600 }

function addWires(brass: SolidBuilder) {
  const thin = WIRE.radius * 0.75
  // The sign hangs in the ring, so the ring touches the pin from below.
  const middle = WIRE.eye - thin - PIN.radius
  const top = middle + WIRE.eye
  for (const x of RINGS) {
    brass.add(new TorusGeometry(WIRE.eye, thin, 8, 24).rotateY(Math.PI / 2), at(x, middle, PIN.z))
    // The end of the wire is wound around itself above the ring.
    for (let turn = 0; turn < 4; turn++) brass.add(new TorusGeometry(WIRE.radius, WIRE.radius * 0.6, 8, 16).rotateX(Math.PI / 2), at(x, top + 0.9 + turn, PIN.z))
    brass.add(new CylinderGeometry(WIRE.radius, WIRE.radius, WIRE.length, 10), at(x, top + WIRE.length / 2, PIN.z))
  }
}

/** The pins at the two ends of the sign. A head at the end of each one keeps the ring on it. */
function addPins(brass: SolidBuilder) {
  for (const end of [-1, 1]) {
    // It begins in the plate.
    brass.add(new CylinderGeometry(PIN.radius, PIN.radius, PIN.length + 2, 12).rotateZ(Math.PI / 2), at(end * (HALF_MM + PIN.length / 2 - 1), 0, PIN.z))
    brass.add(new CylinderGeometry(1.8, 1.8, 1, 16).rotateZ(Math.PI / 2), at(end * (HALF_MM + PIN.length), 0, PIN.z))
  }
}

/** The dark place on the wall behind the sign. All edges are soft over the same width: a plane of one piece gets a hard edge above and below, because the sign is wide and low. */
export function buildSignShade(): PlaneGeometry {
  const [width, height] = [WALL_SIGN.width, WALL_SIGN.height].map((size) => size + 2 * (RIM + SHADE.around)) as [number, number]
  const plane = new PlaneGeometry(width, height, 3, 3)
  const [place, uv] = [plane.getAttribute('position'), plane.getAttribute('uv')]
  const edge = (step: number, size: number, soft: number) => ([[-size / 2, 0], [SHADE.soft - size / 2, soft], [size / 2 - SHADE.soft, 1 - soft], [size / 2, 1]] as const)[step] ?? [0, 0]
  for (let index = 0; index < place.count; index++) {
    const [x, u] = edge(index % 4, width, SOFT_SHARE[0])
    const [y, v] = edge(3 - Math.floor(index / 4), height, SOFT_SHARE[1])
    place.setXYZ(index, x, y - SHADE.down, 0.5)
    uv.setXY(index, u, v)
  }
  return plane
}

const strengthOf = (material: ShaderMaterial): { value: number } => material.uniforms['uStrength'] as { value: number }

/** @param share the part of the full strength */
function setStrength(own: ShaderMaterial, full: ShaderMaterial, share: number) {
  strengthOf(own).value = strengthOf(full).value * share
}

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
  /** The ID of the room that the sign names. */
  to: string
  /** The sign with its shade. It goes up and down. */
  carrier: Group
  /** 0: the sign is at its place on the wall. 1: it is above the view. */
  lift: SoftSpring
  /** The angle of the wires. */
  sway: Spring
  /** The enamel. */
  face: Mesh
  /** The brass with the wires in one mesh, so a sign at rest needs no draw call for its wires. */
  hung: Mesh
  /** The brass and the wires alone, for a sign that turns on its pins between the wires. */
  plate: Mesh
  wires: Mesh
  reason: StayReason | null
  /** Its shadow on the wall, with a material of its own, because each sign has another distance from the wall. */
  shade: Mesh<PlaneGeometry, ShaderMaterial>
  /** The place on X where the reader reads its back. `null`: the sign is at the wall, and gets the place when it leaves the wall. */
  turnedX: number | null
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
  /** The signs on their wires. Without a sign, it isn't in the room. */
  private readonly hangers = new Group()
  /** The hand or the focus is on a sign, so the reader can go soon. */
  onWanted: (side: Side) => void = () => undefined
  onMove: () => void = () => undefined
  /** The place of the reader's eye, from the engine. The turned sign is free of the things of the room from there. */
  eye!: () => Eye
  private readonly materials: Materials
  private readonly motor: Motor
  private signs: Sign[] = []
  private columnSigns: Group[] = []
  private viewTop: () => number = () => 0
  /** The shutter hides the wall, so a new sign waits above the view until the reader sees the wall again. */
  private isWaiting = false
  private room: Room
  private sheet: TextSheet | null = null
  private readonly papers = new Group()
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.materials = materials
    this.motor = motor
    this.room = room
  }

  /**
   * Hangs the signs of the ways up, and takes the other ones away. A sign to the same room stays as it is. The shutter hides the wall during the change.
   *
   * @param viewTop the height of the upper edge of the view at the wall. `null`: nobody sees the room, so the signs are at their places at once.
   */
  setWays(room: Room, ways: Ways, viewTop: (() => number) | null) {
    if (viewTop) this.viewTop = viewTop
    this.room = room
    this.takePapersOff()
    const before = [...this.signs]
    this.signs = SIDES.flatMap((side) => {
      const to = ways[side]
      return to === null ? [] : [before.find((sign) => sign.side === side && sign.to === to) ?? this.hang(side, to, viewTop !== null)]
    })
    for (const sign of before) if (!this.signs.includes(sign)) this.takeAway(sign)
    for (const sign of this.columnSigns.splice(0)) this.remove(sign)
    this.columnSigns = this.signs.map(({ side }) => this.buildColumnSign(side))
    if (this.columnSigns.length > 0) this.group.add(...this.columnSigns)
    for (const { side, light } of this.signs) this.materials.wayLamp[side].emissiveIntensity = MathUtils.lerp(LOW, LIT, light)
    if (viewTop) this.motor.start(this.step)
    this.onMove()
  }

  /** @param isWaiting the shutter comes down in front of the wall. `false`: it is up again, and the new signs come down. */
  setWaiting(isWaiting: boolean) {
    this.isWaiting = isWaiting
    if (!isWaiting && this.signs.length > 0) this.motor.start(this.step)
  }

  private remove(part: Group | Mesh) {
    part.removeFromParent()
    part.traverse((object) => { if (object instanceof Mesh) (object as Mesh).geometry.dispose() })
    if (this.hangers.children.length === 0) this.hangers.removeFromParent()
  }

  private takeAway({ carrier, shade }: Sign) {
    this.remove(carrier)
    shade.material.dispose()
  }

  private hang(side: Side, to: string, comesDown: boolean): Sign {
    const { room } = this
    const { width, height } = WALL_SIGN
    const x = side === 'left' ? room.bookcase.left + FROM_LEFT_MM + width / 2 : room.width - FROM_RIGHT_MM - width / 2
    const rest = behind(room, x, (room.bookcase.top + room.height) / 2 + ABOVE_RAIL_MM, WALL_Z + OFF_WALL_MM)
    const carrier = new Group()
    const { board, face, plate } = this.build(side, WALL_SIGN)
    board.position.copy(rest)
    const part = (add: (brass: SolidBuilder) => void) => {
      const brass = new SolidBuilder()
      add(brass)
      const mesh = new Mesh(brass.build(), this.materials.plainBrass)
      mesh.receiveShadow = true
      mesh.userData[SOLID] = true
      return mesh
    }
    const hung = part((brass) => {
      this.addPlate(brass, WALL_SIGN)
      addPins(brass)
      addWires(brass)
    })
    board.add(hung)
    const wires = part(addWires)
    wires.position.copy(rest)
    plate.visible = wires.visible = false
    const shade = new Mesh(buildSignShade(), this.materials.shade.clone())
    shade.position.set(rest.x, rest.y, WALL_Z)
    carrier.add(board, shade, wires)
    // The first step of the motion knows the edge of the view, and then the sign is above it.
    carrier.visible = !comesDown
    this.hangers.add(carrier)
    if (this.hangers.parent === null) this.group.add(this.hangers)
    const box = new Box3(new Vector3(-width / 2 - 6, -height / 2 - 8, 0), new Vector3(width / 2 + 6, height / 2 + 8, 8)).translate(rest)
    const onHover = (isHovered: boolean) => { if (isHovered) this.onWanted(side) }
    return {
      side, to, carrier, board, face, hung, plate, wires, shade, rest, turnedX: null, near: new Spring(0, 0.004, tokens['motion.settle']), back: null, reason: null, light: 0, isOpen: false, hotspot: { order: 3, box, onHover },
      lift: new SoftSpring(comesDown ? 1 : 0, 0.0005, tokens['motion.note'], WIRE.takeMs), sway: new Spring(0, 0.0002, tokens['motion.swing']),
    }
  }

  /** Lets a sign come down on its wires. Returns `false` when it is at its place, or waits. */
  private carry(sign: Sign, seconds: number): boolean {
    const { side, carrier, lift, sway, rest } = sign
    if (lift.value === 1 && this.isWaiting) return false
    lift.aim(0)
    const wasMoving = lift.step(seconds)
    if (wasMoving && lift.isAtRest && lift.value === 0) sway.push(side === 'left' ? SWAY.push : -SWAY.push)
    const isSwaying = sway.step(seconds)
    const up = lift.value * Math.max(0, this.viewTop() + WIRE.over - (rest.y - WALL_SIGN.height / 2 - RIM))
    // The carrier turns around the fixed end of the wires.
    const [sin, cos] = [Math.sin(sway.value), Math.cos(sway.value)]
    const top = rest.y + SWAY.above
    carrier.rotation.z = sway.value
    carrier.position.set(rest.x - rest.x * cos + top * sin, up + top - rest.x * sin - top * cos, 0)
    carrier.visible = true
    return wasMoving || isSwaying || !sway.isAtRest
  }

  private buildColumnSign(side: Side): Group {
    const { board: sign } = this.build(side, COLUMN_SIGN)
    sign.position.set(this.room.ends[side], ON_COLUMN[side], WALL_Z + COLUMN_DEPTH + 5)
    return sign
  }

  /** One cast plate behind the enamel. Its wide round edge is the frame, and it catches the light on each side in another way. */
  private addPlate(brass: SolidBuilder, { width, height }: { width: number; height: number }) {
    brass.plate({ x: -width / 2 - RIM, y: -height / 2 - RIM, z: 0, width: width + 2 * RIM, height: height + 2 * RIM, depth: 3.6, bevel: 2.2, round: 3 + RIM, corners: 12 })
    for (const end of [-1, 1]) addScrew(brass, end * (width / 2 - 6), 0, 1 + DEPTH, 2, end)
  }

  /** The middle of the sign is the origin, and its back lies on z = 0. */
  private build(side: Side, size: { width: number; height: number }): { board: Group; face: Mesh; plate: Mesh } {
    const { width, height } = size
    const { wayEnamel, wayLamp, plainBrass: metal } = this.materials
    const sign = new Group()
    const enamel = new SolidBuilder()
    enamel.plate({ x: -width / 2, y: -height / 2, z: 1, width, height, depth: DEPTH, bevel: 1.2, round: 3, corners: 4 })
    const brass = new SolidBuilder()
    this.addPlate(brass, size)
    if (size === WALL_SIGN) addPins(brass)
    const arrow = new SolidBuilder()
    const out = side === 'left' ? -1 : 1
    arrow.add(buildArrow(), at(out * (width / 2 - ARROW_MM), 0, 0.6 + DEPTH).multiply(at(0, 0, 0).makeRotationZ((-out * Math.PI) / 2)))
    const face = new Mesh(enamel.build(), wayEnamel)
    const plate = new Mesh(brass.build(), metal)
    sign.add(face, plate, new Mesh(arrow.build(), wayLamp[side]))
    sign.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    // The small parts lie on this one, so nobody sees their shadows.
    face.castShadow = true
    return { board: sign, face, plate }
  }

  print(density: number) {
    this.takePapersOff()
    const { signs } = this
    if (signs.length === 0) return
    // The paper of the words ends before the foot of the arrow. Else it hides the cut face there.
    const front = { width: 56, height: 22 }
    const back = { width: WALL_SIGN.width - 8, height: WALL_SIGN.height - 6 }
    const texts: PaperText[] = [
      ...signs.map(({ to }) => ({ ...front, text: roomName(to), size: 17, font: 'font.label', tape: TAPE, lines: 1 }) as const),
      ...REASONS.map((reason) => ({ ...back, text: stayText(reason), size: 9.6, font: 'font.label', tape: TAPE, lines: 2 }) as const),
    ]
    // The back comes near, so it needs more pixels.
    this.sheet = new TextSheet(texts, density * 1.5)
    const { waySign } = this.materials
    waySign.map = this.sheet.texture
    waySign.needsUpdate = true
    this.materials.keepItemsApart(this.sheet.texture)
    signs.forEach((sign, index) => {
      if (sign.reason) this.writeBack(sign, sign.reason)
      const x = sign.side === 'left' ? WORD_MM : -WORD_MM
      const paper = this.paper(front, index, waySign)
      matchLight(paper.geometry, x, WALL_SIGN)
      paper.position.set(x, 0, 1 + WORDS_MM + DEPTH)
      sign.board.add(paper)
      if (index >= this.signs.length) return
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

  /** `null` when no way leads to this side, and while its sign is on the way down: a press works only where the reader sees the sign. */
  hotspotOf(side: Side): Hotspot | null {
    return this.signs.find((sign) => sign.side === side && sign.lift.isAtRest && sign.lift.value === 0)?.hotspot ?? null
  }

  /** For the tests: how far the sign is above its place, from 0 at the place to 1 above the view. `null` without a sign. */
  liftOf(side: Side): number | null {
    return this.signs.find((sign) => sign.side === side)?.lift.value ?? null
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

  /** The reader reads the back of a sign. */
  get isTurned(): boolean {
    return this.signs.some(({ near }) => near.value !== 0 || near.target !== 0)
  }

  /** The sign turns, and its back has the reason. After a time, it goes back to the wall. */
  refuse(side: Side, reason: StayReason) {
    const sign = this.signs.find((each) => each.side === side)
    // A sign that comes down can't turn.
    if (!sign || !this.sheet || !sign.lift.isAtRest) return
    this.writeBack(sign, reason)
    if (sign.near.target === 0) playSound('paper')
    sign.near.aim(1)
    this.motor.start(this.step)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      for (const each of this.signs) each.near.aim(0)
      this.motor.start(this.step)
    }, tokens['motion.sign'])
  }

  private writeBack(sign: Sign, reason: StayReason) {
    sign.reason = reason
    if (sign.back) this.remove(sign.back)
    sign.back = this.paper({ width: WALL_SIGN.width - 8, height: WALL_SIGN.height - 6 }, this.signs.length + REASONS.indexOf(reason), this.materials.waySign)
    // The board turns around its long side, so its back is upside down.
    sign.back.rotation.x = Math.PI
    sign.back.position.z = -0.1
    sign.board.add(sign.back)
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    for (const sign of this.signs) {
      const { near, board, rest, side, shade } = sign
      isMoving = near.step(seconds) || isMoving
      if (near.isAtRest && near.value === 0) sign.reason = null
      isMoving = this.carry(sign, seconds) || isMoving
      const { value } = near
      const isNear = value !== 0
      // It keeps its place until it is back, also when the reader goes on.
      if (!isNear) sign.turnedX = null
      else sign.turnedX ??= turnedPlace(this.room, side, rest.x, (WALL_SIGN.width / 2 + RIM) * (1 + NEAR.scale), rest.z + NEAR.z, this.eye())
      sign.hung.visible = !isNear
      sign.plate.visible = sign.wires.visible = isNear
      const scale = 1 + NEAR.scale * value
      const turn = Math.PI * MathUtils.smoothstep(value, NEAR.turnFrom, 1)
      // The wires go with the sign, and the sign turns around the pins in their rings.
      sign.wires.position.set(rest.x + ((sign.turnedX ?? rest.x) - rest.x) * value, rest.y - NEAR.down * value, rest.z + NEAR.z * value)
      sign.wires.scale.setScalar(scale)
      board.position.copy(sign.wires.position)
      board.position.y += PIN.z * scale * Math.sin(turn)
      board.position.z += PIN.z * scale * (1 - Math.cos(turn))
      board.rotation.x = turn
      board.scale.setScalar(scale)
      const away = MathUtils.clamp(value, 0, 1)
      shade.position.set(board.position.x, sign.wires.position.y, WALL_Z)
      shade.scale.set(1 + SHADE_GROWS * away, 1 + SHADE_GROWS * away, 1)
      setStrength(shade.material, this.materials.shade, (1 - away) ** 2)
      shade.visible = away < 1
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
    for (const { shade } of this.signs) shade.material.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
    this.hangers.clear()
    this.group.clear()
    this.papers.clear()
    this.signs = []
    this.columnSigns = []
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
