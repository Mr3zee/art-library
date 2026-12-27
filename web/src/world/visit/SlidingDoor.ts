import { Box3, Group, InstancedMesh, Matrix4, Mesh, Vector3, type BufferGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { Engine, RoomExtra } from '../Engine.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import { PatientCompiler } from '../materials/patience.ts'
import { roundedSheet } from '../objects/DeskCards.ts'
import type { Hotspot } from '../objects/RoomObject.ts'
import { Spring } from '../springs.ts'
import { buildDoorCard } from './doorCard.ts'
import { armsOf, BOLT, buildBolt, buildDoorBrass, buildDoorShades, buildDoorWood, buildHolder, buildPin, buildRail, buildWheel, HANDLE, HANGERS, liftRailShade, MOUNT, placeArmShades, RAIL, WHEEL, WHEEL_Y } from './doorParts.ts'
import { CARD, DOOR, NOTE, type DoorPlan } from './doorPlan.ts'
import type { PassageGoal, PassagePlace } from './passage.ts'
import { buildShades } from './softShade.ts'

/** The place of the door on its way: 0 covers the window, 1 leaves only the edge, and 1.1 is out of the window. */
const EDGE = 1
const AWAY = 1.1
const STILL = 0.0004
/** The hand wants to go a little further than the stops at both ends, so the heavy door arrives there with a knock and doesn't creep. */
const OVER = 0.05
/** The card lies in the holder at this depth, in its own millimeters. */
const CARD_Z = 2.3
/** The note comes from the reader to the wood. */
const NOTE_Z = { rest: 1, way: 24 }
/** The rail begins this far beside the shut door. */
const RAIL_AHEAD = 5
const TOUCH_PX = 44
/** The part of the rail over the window. */
const railLengthOf = ({ edge, shut }: DoorPlan) => edge - shut + RAIL_AHEAD - MOUNT.out

export type DoorPaper = 'card' | 'note'

/** Where a paper of the door is on the window: its middle, the CSS pixels for one of its millimeters, and its angle. */
export interface DoorPaperPlace {
  x: number
  y: number
  scale: number
  angle: number
}

/**
 * The door between the own room and the room of a friend. It belongs to the place of the reader, as the front desk does: it is always at
 * the same distance from the camera, and in front of all other things.
 *
 * The door follows a hand that starts softly, so it is heavy. Its rail hangs on arms from the beam above the window, and it has two parts. The
 * mounted part carries the edge of the door that stays in the window during a visit: its end with an arm and the first wheel are in view. It comes
 * down before the door comes, and it goes up after the door is away. The part over the window is there only while the wheels roll on it.
 */
export class SlidingDoor implements RoomExtra {
  readonly group = new Group()
  readonly kind = 'mover'
  private readonly engine: Engine
  private readonly leaf = new Group()
  /** The part over the window, and the part at the edge of the open door. */
  private readonly rail = new Group()
  private readonly mounted = new Group()
  private railMesh: Mesh | null = null
  private readonly bolt = new Group()
  private readonly holder = new Group()
  private readonly card = new Group()
  private readonly note = new Group()
  private readonly wheels: InstancedMesh
  private readonly geometries: BufferGeometry[] = []
  private readonly shades: readonly Mesh[]
  private readonly hand = new Spring(AWAY, STILL, tokens['motion.door'])
  private readonly way = new Spring(AWAY, STILL, tokens['motion.door'])
  private readonly guide = new Spring(1, STILL, tokens['motion.door-fast'])
  private readonly mount = new Spring(1, STILL, tokens['motion.door-fast'])
  private readonly shot = new Spring(0, 0.004, { ...tokens['motion.settle'], bounce: 0 })
  private readonly shake = new Spring(0, 0.004, { ...tokens['motion.swing'], duration: tokens['motion.shake'] / 1000 })
  private readonly pinned = new Spring(0, 0.002, { ...tokens['motion.paper'], bounce: 0 })
  private plan: DoorPlan | null = null
  private goal: PassageGoal = { kind: 'away' }
  private reported: PassagePlace = 'away'
  private wantsBolt = false
  /** The hand of the reader pulls the door by this part of its way. */
  private pulled: number | null = null
  private isReady = false
  private readonly listeners = new Map<DoorPaper, (place: DoorPaperPlace) => void>()
  private readonly matrix = new Matrix4()
  private onPlace: (place: PassagePlace) => void = () => undefined

  constructor(engine: Engine) {
    this.engine = engine
    const { door, shade } = engine.materials
    const mesh = (geometry: BufferGeometry, material: Material, parent: Group) => {
      this.geometries.push(geometry)
      const made = new Mesh(geometry, material)
      made.castShadow = true
      made.renderOrder = DRAW_ORDER.door
      parent.add(made)
      return made
    }
    mesh(buildDoorWood(), door.wood, this.leaf)
    mesh(buildDoorBrass(), door.brass, this.leaf)
    mesh(buildBolt(), door.brass, this.bolt)
    mesh(buildRail(MOUNT.length, null, 'left', MOUNT.arm), door.brass, this.mounted)
    this.shades = [mesh(buildDoorShades(), shade, this.leaf), mesh(cardShade(), shade, this.holder), mesh(noteShade(), shade, this.holder), mesh(pinShade(), shade, this.note)]
    for (const each of this.shades) each.castShadow = false
    mesh(buildHolder(), door.brass, this.holder)
    mesh(buildDoorCard(CARD), door.paper, this.card)
    mesh(roundedSheet(NOTE), door.paper, this.note)
    mesh(buildPin(), door.brass, this.note).position.set(0, PIN_Y, NOTE.thickness / 2)
    const wheel = buildWheel()
    this.geometries.push(wheel)
    this.wheels = new InstancedMesh(wheel, door.brass, HANGERS.length)
    this.wheels.castShadow = true
    this.wheels.frustumCulled = false
    this.wheels.renderOrder = DRAW_ORDER.door
    this.card.position.z = CARD_Z
    this.holder.add(this.card, this.note)
    this.leaf.add(this.wheels, this.bolt, this.holder)
    this.group.add(this.leaf, this.rail, this.mounted)
    this.group.visible = false
    this.note.visible = false
  }

  /** Compiles the shaders of the door while the room is still. A compile during the first motion would stop it. */
  async prepare() {
    const { renderer, rig, stage: scene } = this.engine
    if (!scene) return
    this.group.visible = true
    this.place()
    const compiler = new PatientCompiler(renderer)
    this.group.traverse((object) => {
      if (object instanceof Mesh) compiler.add(object, rig.camera, { scene })
    })
    this.group.visible = this.isInView
    await compiler.finish(() => undefined)
    this.isReady = true
    this.start()
  }

  setPlan(plan: DoorPlan) {
    this.plan = plan
    this.railMesh?.geometry.dispose()
    this.railMesh?.removeFromParent()
    this.railMesh = new Mesh(buildRail(railLengthOf(plan), RAIL_AHEAD + (HANGERS[0] ?? 0), 'right'), this.engine.materials.door.brass)
    this.railMesh.castShadow = true
    this.railMesh.renderOrder = DRAW_ORDER.door
    this.rail.add(this.railMesh)
    this.place()
    this.engine.motor.redraw()
  }

  /** @param isInstant the door is new, and the visit has begun already */
  goTo(goal: PassageGoal, isFast: boolean, isInstant = false) {
    this.goal = goal
    this.pulled = null
    const token = tokens[isFast ? 'motion.door-fast' : 'motion.door']
    this.hand.configure(token)
    this.way.configure(token)
    if (isInstant) {
      for (const each of [this.hand, this.way]) each.jump(this.target)
      this.guide.jump(this.target < EDGE ? 0 : 1)
      this.mount.jump(this.target < AWAY ? 0 : 1)
    }
    this.start()
  }

  private get target(): number {
    const { goal } = this
    if (goal.kind === 'ajar') return goal.share * EDGE
    return { away: AWAY, shut: 0, open: EDGE }[goal.kind]
  }

  /** The bolt goes into the wall while nobody opens. */
  setBolt(isShot: boolean) {
    if (this.wantsBolt === isShot) return
    this.wantsBolt = isShot
    this.start()
  }

  /** Somebody knocks, and the door is still shut. */
  rattle() {
    playSound('refusal')
    this.shake.push(24)
    this.start()
  }

  setNote(isThere: boolean) {
    if (this.pinned.target === Number(isThere)) return
    if (isThere) this.note.visible = true
    playSound('paper')
    this.pinned.aim(Number(isThere))
    this.start()
  }

  /** The hand pulls the edge to the left. @param distance in millimeters of the room, at the front of the bookcase */
  pull(distance: number) {
    const { plan } = this
    if (!plan) return
    const pixels = distance * (window.innerHeight / this.engine.rig.view.height)
    this.pulled = Math.max(0, -pixels / plan.unit / (plan.edge - plan.shut))
    this.start()
  }

  /** The hand lets the edge go. Returns `true` when it pulled far enough. */
  release(): boolean {
    const isFar = (this.pulled ?? 0) > PULLED
    this.pulled = null
    this.start()
    return isFar
  }

  listen(paper: DoorPaper, listener: (place: DoorPaperPlace) => void): () => void {
    this.listeners.set(paper, listener)
    this.place()
    return () => {
      if (this.listeners.get(paper) === listener) this.listeners.delete(paper)
    }
  }

  listenToPlace(onPlace: (place: PassagePlace) => void) {
    this.onPlace = onPlace
  }

  private start() {
    if (this.isReady) this.engine.motor.start(this.step)
  }

  private get isInView(): boolean {
    return this.way.value < AWAY || this.hand.value < AWAY || this.mount.value < 1
  }

  private readonly step = (seconds: number): boolean => {
    const { hand, way, guide, mount, shot, shake, pinned, goal } = this
    const isShut = goal.kind === 'shut'
    // The bolt and the note are away before the door moves.
    const isLocked = !isShut && way.value === 0 && (shot.value > 0 || pinned.value > 0)
    if (!isShut) this.wantsBolt = false
    const before = hand.isAtRest && way.isAtRest
    const wish = Math.max(0, this.target - (this.pulled ?? 0))
    // The door waits outside of the window until its mounted rail is there, and at the edge until the other part is there.
    const target = Math.max(wish, mount.value > 0 ? Math.min(AWAY, way.value) : guide.value > 0 ? EDGE : 0)
    const waits = target > wish
    const stop = this.pulled !== null || way.value === target ? null : target === 0 ? 0 : goal.kind === 'open' ? EDGE : null
    if (!isLocked) hand.aim(stop === null ? target : target + Math.sign(target - way.value) * OVER)
    if (before && hand.value !== hand.target) playSound('door')
    // The rail comes down with weight, so it doesn't slow down before it lands.
    const needsRail = wish < EDGE || way.value < EDGE - STILL
    const needsMount = wish < AWAY || way.value < AWAY - STILL
    for (const [part, isNeeded] of [[guide, needsRail], [mount, needsMount]] as const) part.aim(isNeeded ? (part.value > 0 ? -OVER * 3 : 0) : 1)
    const wasShut = way.isAtRest && way.value === 0
    let isMoving = hand.step(seconds)
    way.aim(hand.value)
    const side = Math.sign(way.value - (stop ?? 0))
    isMoving = way.step(seconds) || isMoving
    // The wheels are at the stop of the rail.
    if (stop !== null && Math.sign(way.value - stop) !== side) for (const each of [hand, way]) each.jump(stop)
    if (!hand.isAtRest) isMoving = true
    const isStill = hand.isAtRest && way.value === hand.value && way.velocity === 0
    if (isStill && way.value === 0 && !wasShut) playSound('thud', { weight: 0.9 })
    const isAtWall = isStill && way.value === 0
    const wasShot = shot.target
    shot.aim(Number(this.wantsBolt && isAtWall))
    if (shot.target !== wasShot) playSound('ratchet')
    for (const each of [guide, mount, shot, shake, pinned]) isMoving = each.step(seconds) || isMoving
    const landed = [guide, mount].filter((part) => part.value <= 0 && part.target < 0)
    for (const part of landed) part.jump(0)
    if (landed.length > 0) playSound('thud', { weight: 0.3 })
    if (pinned.value === 0 && pinned.target === 0) this.note.visible = false
    this.group.visible = this.isInView
    this.place()
    this.report(isStill)
    return isMoving || isLocked || waits
  }

  private report(isStill: boolean) {
    const { kind } = this.goal
    const isLeaving = kind === 'away' && this.mount.value < 1
    const place: PassagePlace = !isStill || isLeaving || this.pulled !== null || this.way.value !== this.target ? 'between' : kind === 'ajar' ? 'open' : kind
    if (place === this.reported) return
    this.reported = place
    this.onPlace(place)
  }

  /** The left edge of the door from the middle of the window, in millimeters. */
  private leftAt({ shut, edge, away }: DoorPlan, way: number): number {
    return way <= EDGE ? shut + (edge - shut) * way : edge + ((away - edge) * (way - EDGE)) / (AWAY - EDGE)
  }

  place() {
    const { plan, group, leaf, rail, mounted, bolt, holder, note, way, guide, mount } = this
    if (!plan) return
    const { x, y, distance } = this.engine.rig.view
    group.position.set(x, y, distance - plan.distance)
    const left = this.leftAt(plan, way.value)
    leaf.position.set(left, 0, 0)
    rail.position.set(plan.shut - RAIL_AHEAD, RAIL.drop * guide.value, 0)
    rail.visible = guide.value < 1
    mounted.position.set(plan.edge - MOUNT.out, RAIL.drop * mount.value, 0)
    mounted.visible = mount.value < 1
    const [brassShade] = this.shades
    if (brassShade) {
      liftRailShade(brassShade.geometry, RAIL.drop * guide.value)
      const long = guide.value < 1 ? armsOf(railLengthOf(plan)).map((arm) => rail.position.x + arm) : []
      const short = mount.value < 1 ? armsOf(MOUNT.length, MOUNT.arm).map((arm) => mounted.position.x + arm) : []
      placeArmShades(brassShade.geometry, [...long, ...short].map((arm) => arm - left))
    }
    bolt.position.set(BOLT.x - BOLT.travel * this.shot.value + this.shake.value, BOLT.y, BOLT.z)
    const size = plan.cardUnit / plan.unit
    holder.position.set(plan.holder.x, plan.holder.y, 0)
    holder.scale.setScalar(size)
    // The note comes from below the window, in front of the card, and the pin holds it.
    const pin = Math.min(1, this.pinned.value)
    const below = -(window.innerHeight / 2 / plan.unit + plan.holder.y) / size - NOTE.height
    note.position.set(plan.note.x, below + (plan.note.y - below) * pin, NOTE_Z.rest + NOTE_Z.way * (1 - pin))
    note.rotation.z = NOTE_TILT + 0.1 * (1 - pin)
    // The farther the note is from the door, the farther is its shadow.
    const shade = this.shades[NOTE_SHADE]
    if (shade) {
      const away = note.position.z - NOTE_Z.rest
      shade.visible = note.visible
      shade.position.set(note.position.x + away * 0.7, note.position.y - away * 0.85, 0.5)
      shade.rotation.z = note.rotation.z
      shade.scale.setScalar(1 + away * 0.004)
    }
    const turn = -left / (WHEEL.radius - WHEEL.groove)
    HANGERS.forEach((hanger, index) => {
      this.wheels.setMatrixAt(index, this.matrix.makeRotationZ(turn).setPosition(hanger, WHEEL_Y, WHEEL.z + WHEEL.depth / 2))
    })
    this.wheels.instanceMatrix.needsUpdate = true
    this.tell('card', this.card.position, 0)
    this.tell('note', note.position, note.rotation.z)
  }

  /** Moves the words of a paper with it. @param place its middle in the holder */
  private tell(paper: DoorPaper, { x, y, z }: Vector3, angle: number) {
    const { plan } = this
    const listener = this.listeners.get(paper)
    if (!plan || !listener) return
    const size = plan.cardUnit / plan.unit
    const near = plan.distance / (plan.distance - z * size)
    const { innerWidth, innerHeight } = window
    listener({
      x: innerWidth / 2 + (this.leaf.position.x + plan.holder.x + x * size) * plan.unit * near,
      y: innerHeight / 2 - (plan.holder.y + y * size) * plan.unit * near,
      scale: plan.cardUnit * near,
      angle: -angle,
    })
  }

  /** The handle at the edge of the door. */
  get handle(): Hotspot | null {
    const { plan, group, leaf } = this
    if (!plan || !group.visible) return null
    const wide = TOUCH_PX / plan.unit
    const left = group.position.x + leaf.position.x
    const bottom = group.position.y + HANDLE.bottom
    return { order: 21, box: new Box3(new Vector3(left - 2, bottom - 6, group.position.z), new Vector3(left + wide, bottom + HANDLE.height + 6, group.position.z + HANDLE.z)) }
  }

  /** The complete visible edge of the door. */
  get edge(): Hotspot | null {
    const { plan, group, leaf } = this
    if (!plan || !group.visible) return null
    const left = group.position.x + leaf.position.x
    const half = DOOR.height / 2
    return { order: 20, box: new Box3(new Vector3(left, group.position.y - half, group.position.z - 1), new Vector3(left + DOOR.widest, group.position.y + half, group.position.z)) }
  }

  /** The gap between the left side of the window and the door. */
  get gap(): Hotspot | null {
    const { plan, group, leaf } = this
    if (!plan || !group.visible) return null
    const { x, y, z } = group.position
    const half = DOOR.height / 2
    const margin = 6
    return { order: 19, box: new Box3(new Vector3(x + plan.shut + margin, y - half + margin, z - 2), new Vector3(Math.max(x + plan.shut + margin, x + leaf.position.x - margin), y + half - margin, z - 1)) }
  }

  /** For the tests: the part of the way, from 0 for a shut door to 1. */
  get progress(): number {
    return this.way.value
  }

  dispose() {
    this.engine.motor.stop(this.step)
    for (const geometry of this.geometries) geometry.dispose()
    this.railMesh?.geometry.dispose()
    this.wheels.dispose()
  }
}

/** The part of its way after which the door goes home. */
const PULLED = 0.08
const NOTE_TILT = 0.012
const NOTE_SHADE = 2
/** The pin goes into the note here, from its middle. */
const PIN_Y = NOTE.height / 2 - 8

/** The light comes from the upper left, so each shadow goes to the lower right: a dark one near the edge, and a wide soft one. */
const cardShade = () => {
  const [x, y] = [-CARD.width / 2, -CARD.height / 2]
  return buildShades([
    { x: x - 3, y: y - 9, z: 0.45, width: CARD.width + 12, height: CARD.height + 8, soft: 7 },
    { x: x - 4, y: y - 15, z: 0.4, width: CARD.width + 20, height: CARD.height + 14, soft: 16 },
  ])
}
const noteShade = () => {
  const [x, y] = [-NOTE.width / 2, -NOTE.height / 2]
  return buildShades([
    { x: x - 1, y: y - 3.5, z: 0.05, width: NOTE.width + 4.5, height: NOTE.height + 3, soft: 3 },
    { x: x - 2, y: y - 8, z: 0, width: NOTE.width + 11, height: NOTE.height + 7, soft: 9 },
  ])
}
/** The shadow of the needle begins where the needle goes in, and it ends at the one of the head. The head is near the paper, so it lies on its shadow. */
const pinShade = () => {
  const z = NOTE.thickness / 2 + 0.06
  const needle = [0, 0.25, 0.5, 0.75].map((share) => ({ x: PIN_SHADE.x * share, y: PIN_Y + PIN_SHADE.y * share, z: z + share * 0.01, radius: 1.1, strength: 0.75 }))
  return buildShades([], [...needle, { x: PIN_SHADE.x, y: PIN_Y + PIN_SHADE.y, z: z + 0.02, radius: 4.8, strength: 1 }])
}
const PIN_SHADE = { x: 1.1, y: -1.7 }
