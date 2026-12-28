import {
  Box3,
  Color,
  CylinderGeometry,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three'
import { tokens } from '../../design/design.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { findBook } from '../library.ts'
import type { Materials } from '../materials/materials.ts'
import { behind, HAND_Z, type Box, type Room } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import { buildFeatherHead } from './featherHead.ts'
import { at, lying, WALL_Z } from './parts.ts'
import { hangDuster, putDuster } from './dusterActions.ts'
import { farthestOverShelf, farthestWithRail, GROOVES, GROOVES_MIDDLE, halfOfRail, handleLength, lengthOfRail, placeOnRail, RAIL, shareOfRail, TAG, TAGS_OUT } from './dusterRail.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { SOLID } from '../solidMarks.ts'
import { lightPlace } from './LampObject.ts'
import { coarsenShadow, shareShadow } from './plainShadow.ts'
import { tube } from './shapes.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { createTagCard } from './tagCard.ts'
import { TextSheet } from './TextSheet.ts'
import { turned } from './turned.ts'

const SORTS = [
  { sort: 'AUTHOR', label: 'Author' },
  { sort: 'TITLE', label: 'Title' },
  { sort: 'DATE', label: 'Date read' },
  { sort: 'RATING', label: 'Rating' },
  { sort: 'COLOR', label: 'Color' },
] as const
/** One more tag brings back the order that the user made by hand. It hangs there only when there is such an order. */
const MOST_TAGS = SORTS.length + 1

/** The brass eye of a tag: its middle is this far below the upper edge of the card. */
const EYE = { below: 4, radius: 2.1, wire: 0.6 }
/** The tags lie flat behind the handle with short threads until the rail comes out. In these parts of the way, they swing down. */
const FOLDED = { from: 0.34, to: 1, string: 0.16 }
/**
 * The light on the fronts comes from a point in front of the room, see `lampBeam`. A sweep passes near to it, in front of the books that come out.
 * Nearer than this, the duster keeps its tones, because the lamp that the reader sees isn't there.
 */
const TOO_NEAR_MM = 700
/** The ring of the handle rests on the peg at this height, and the hand lifts it over the ball of the peg. */
const PEG = { y: 5.9, radius: 1.8, ball: 2.9, front: 6.4, lift: 2.6 }
const RING = { y: 4, radius: 4.6, wire: 0.9 }
const UP = new Vector3(0, 1, 0)
/** The handle and the collar of the feathers go so far behind the middle of the duster. The feathers bend at the lamp. */
const BEHIND_MIDDLE_MM = 5
const DUSTER_Z = HAND_Z + BEHIND_MIDDLE_MM
const LAY_Z = 40
/** The shadow of the turned handle and of its metal parts leaves out details that are smaller than this. */
const SHADOW_CELL = 2.5
/** Over a shelf, the duster and its tags are in front of the books. */
const TAGS_Z = 96
/** The length of a cord when the rail hangs in front of its shelf. */
const TWIST_MM = RAIL.drop
const DEGREES = Math.PI / 180
/** The duster goes to the side only when it is this near to its depth, in front of the furniture and the books. */
const NEAR_DEPTH_MM = 20
/** Books are right behind it then. */
const NEAR_BOOKS_MM = 2
const NEAR_HOOK_MM = 6
/** The feathers and the handle go this far to each side of the hand. */
const BESIDE_MM = 80
const NEAR_SHELF_MM = 12
/** The tips of the feathers go this far below the size of the duster. */
const UNDER_MM = 6
/** The part of the time that the duster needs to go to the left end of the shelf. */
const THERE = 0.4
/** A book comes out when the duster is this far away. The duster is a little behind its goal. */
const BEHIND_MM = 190
/** The hand holds the duster firmly while it sweeps. */
const SWEEP = { ...tokens['motion.follow'], bounce: 0 }

type State = 'hook' | 'hand' | 'shelf' | 'sweep'

/** The way of the tags as a part of its time. A spring is half of the way after some pictures, so the tags would seem to come from nothing. */
class Stroke {
  value = 0
  target = 0

  aim(target: number) {
    this.target = target
  }

  /** Returns `false` when the value is at rest. */
  step(seconds: number): boolean {
    if (this.value === this.target) return false
    const isOut = this.target > this.value
    const way = prefersReducedMotion() ? 1 : seconds / (isOut ? TAGS_OUT.open : TAGS_OUT.shut)
    this.value = isOut ? Math.min(this.target, this.value + way) : Math.max(this.target, this.value - way)
    return true
  }
}

/**
 * The feather duster. It hangs on its hook, follows the hand, and lies over a shelf with paper tags for the sort
 * orders. Then it sweeps over the books.
 */
export class DusterObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  readonly tagHotspots: Hotspot[] = []
  private readonly body = new Group()
  private readonly feathers: Mesh
  /** The tags on their rail. The origin is the middle of the rail. */
  private readonly tags = new Group()
  private readonly rail: Mesh
  private readonly rails: readonly [short: BufferGeometry, long: BufferGeometry]
  /** The number of the tags on the rail, and the one that the shelf needs. */
  private count: number = SORTS.length
  private wantedCount: number = SORTS.length
  /** The middle of the rail in front of the shelf. */
  private railPlace = { x: 0, y: 0 }
  /** The cords from the handle to the rail. */
  private readonly cords: Mesh[]
  private readonly motor: Motor
  private readonly materials: Materials
  private readonly hook: Vector3
  private readonly x: Spring
  private readonly y: Spring
  private readonly z: Spring
  private readonly angle = new Spring(0, 0.002, tokens['motion.swing'])
  private readonly trail = new Spring(0, 0.006, tokens['motion.swing'])
  private readonly swings = Array.from({ length: MOST_TAGS }, () => new Spring(0, 0.004, tokens['motion.swing']))
  private readonly lifts = Array.from({ length: MOST_TAGS }, () => new Spring(0, 0.02, tokens['motion.settle']))
  private readonly shown = new Stroke()
  /** The tags get their swing when they come down. */
  private hasSwung = true
  private readonly room: Room
  private readonly papers: Group[] = []
  private readonly ends: Mesh[]
  /** The place of the light, and the materials of the duster with their colors in the usual light. */
  private readonly light: Vector3
  private readonly paints: readonly { material: Material & { color: Color }; color: Color }[]
  private sheet: TextSheet | null = null
  private state: State = 'hook'
  /** The ID of the shelf, or `true` for the hand and `false` for the hook. */
  private place: string | boolean = false
  private sweepTime = 0
  private sweepBox: Box | null = null
  onMove: () => void = () => undefined
  /** The rail has other tags, and they have new places. */
  onTags: () => void = () => undefined
  /** The depth in front of the books that fly now. */
  frontOf: () => number = () => 0
  /** The depth in front of the furniture between two places. */
  clearAt: (left: number, right: number, bottom?: number) => number = () => 0
  /** No book is in front of the hook, and none comes there. */
  isHookFree: () => boolean = () => true
  /** Books come out behind the duster and wait until it is home, so the hand can't take it. */
  isBusy: () => boolean = () => false
  /** An index card stands in front of the doors, and the duster would go through it. */
  hasCard: () => boolean = () => false
  private isWaiting = false
  /** The next place of the duster, which waits until it is home. */
  private next: (() => void) | null = null
  /** The depth of the duster in front of a shelf. */
  private depth = LAY_Z

  /** @param colors the materials of the handle and of its metal parts */
  constructor({ materials, room, look, motor }: BodyParts, colors: { handle: Material; metal: Material } = { handle: materials.toolWood, metal: materials.toolBrass }) {
    this.motor = motor
    this.materials = materials
    this.room = room
    this.light = lightPlace(room, look.light)
    this.paints = [materials.feather, materials.toolWood, materials.toolBrass].map((material) => ({ material, color: material.color.clone() }))
    this.hook = behind(room, room.duster.x, room.duster.y, WALL_Z + 36)
    this.x = new Spring(this.hook.x, 0.15, tokens['motion.follow'])
    this.y = new Spring(this.hook.y, 0.15, tokens['motion.follow'])
    this.z = new Spring(this.hook.z, 0.2, { ...tokens['motion.settle'], bounce: 0 })
    const { wood, brass, handle } = buildDuster()
    this.feathers = new Mesh(buildFeathers(materials.isSlow), materials.feather)
    this.feathers.customDepthMaterial = materials.featherShadow
    this.feathers.position.y = -handle
    const [stick, ferrule] = [new Mesh(wood, colors.handle), new Mesh(brass, colors.metal)]
    this.body.add(stick, ferrule, this.feathers)
    this.body.position.copy(this.hook)
    // The peg stays on the wall, so it doesn't get the tones of the duster near the light.
    const peg = new Mesh(buildHook(), colors.metal === materials.toolBrass ? materials.brass : colors.metal)
    peg.position.set(this.hook.x, this.hook.y + PEG.y, this.hook.z)
    coarsenShadow(peg, SHADOW_CELL)
    const { windings, loops } = buildCords(handle)
    this.rails = [buildRail(SORTS.length), buildRail(MOST_TAGS)]
    const cord = new Mesh(windings, materials.cord)
    this.body.add(cord)
    this.rail = new Mesh(this.rails[0], materials.brass)
    const ball = new SphereGeometry(RAIL.radius * 2, 18, 12)
    this.ends = [-1, 1].map(() => new Mesh(ball, materials.brassRing))
    this.tags.add(this.rail, new Mesh(loops, materials.cord), ...this.ends)
    this.cords = GROOVES.map(() => new Mesh(buildTwist(), materials.cord))
    for (const cord of this.cords) cord.userData[SOLID] = true
    this.group.add(this.body, peg, this.tags, ...this.cords)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    shareShadow([stick, ferrule, cord], [SHADOW_CELL, SHADOW_CELL, 0])
    // The plumes are transparent and close together, so a real shadow between them has hard steps. Their colors have it.
    this.feathers.receiveShadow = false
    this.placeRail()
    this.hotspot = {
      order: 1,
      box: new Box3(this.hook.clone().add(new Vector3(-36, -tokens['size.duster'] - UNDER_MM, -24)), this.hook.clone().add(new Vector3(36, 14, 24))),
      onHover: (isHovered) => {
        if (isHovered && this.state === 'hook') this.nudge(4)
      },
    }
  }

  /** Draws the tags. @param density pixels for one millimeter */
  print(density: number) {
    this.sheet?.texture.dispose()
    this.sheet = new TextSheet(
      [...SORTS.map(({ label }) => label), t('duster.as-it-was')].map((text) => ({ text, width: TAG.width, height: TAG.height, size: tokens['size.tag-text'] * 0.92, head: EYE.below + EYE.radius + 3, font: 'font.typewriter' as const, lines: 1 })),
      density * 1.2,
    )
    this.materials.tag.map = this.sheet.texture
    this.materials.tag.needsUpdate = true
    this.disposeTags()
    for (let index = 0; index < MOST_TAGS; index++) {
      const tag = new Group()
      tag.visible = index < this.count
      const card = new Group()
      const paper = new Mesh(createTagCard(TAG.width, TAG.height, this.sheet.rectOf(index), { below: EYE.below, radius: EYE.radius - 0.4 }), this.materials.tag)
      const string = new Mesh(buildThread(), this.materials.twine)
      string.userData[SOLID] = true
      const eye = new Mesh(new TorusGeometry(EYE.radius, EYE.wire, 8, 20).translate(0, -EYE.below, 0), this.materials.brassRing)
      paper.castShadow = true
      paper.receiveShadow = true
      card.add(paper, eye)
      tag.add(string, card)
      this.tags.add(tag)
      this.papers.push(tag)
    }
  }

  private nudge(strength: number) {
    this.angle.push(tokens['motion.sway'] * DEGREES * strength)
    this.motor.start(this.step, true)
  }

  /**
   * Moves the duster to the shelf, into the hand, or to its hook. The same place again changes nothing.
   *
   * @param boxOf returns the visible part of a shelf
   */
  setPlace(isInHand: boolean, shelfId: string | null, boxOf: (shelfId: string) => Box | null) {
    const place = shelfId === null ? isInHand : shelfId
    if (place === this.place) return
    this.place = place
    const box = shelfId === null ? null : boxOf(shelfId)
    const go = () => {
      if (box) this.lay(box)
      else if (isInHand) this.take()
      else this.hang()
    }
    this.next = this.mustStay ? go : null
    if (!this.next) go()
  }

  /** The tag for the order by hand comes and goes with the other ones, so the rail is empty before it gets another length. */
  setTags(hasHandOrder: boolean) {
    const count = hasHandOrder ? MOST_TAGS : SORTS.length
    if (count === this.wantedCount) return
    this.wantedCount = count
    this.tagHotspots.splice(0)
    this.shown.aim(0)
    this.motor.start(this.step)
  }

  private changeTags() {
    if (this.count === this.wantedCount || this.shown.value > 0) return
    this.count = this.wantedCount
    this.rail.geometry = this.rails[this.count === MOST_TAGS ? 1 : 0]
    this.papers.forEach((tag, index) => {
      tag.visible = index < this.count
    })
    if (this.state !== 'shelf') return
    this.placeTagHotspots()
    this.onTags()
  }

  /** Books wait for the way home of the duster, or one of them is in front of it. */
  private get mustStay(): boolean {
    return this.isBusy() || this.hasCard() || (this.isHome && !this.isHookFree())
  }

  /** The duster is on its hook, or it goes straight back to it from the front of the wall. */
  get isHome(): boolean {
    return this.state === 'hook' && this.z.value < 0
  }

  /** The duster hangs on its hook. */
  get isAtHook(): boolean {
    return this.state === 'hook' && this.z.isAtRest && this.z.value === this.hook.z
  }

  /** It isn't in the way of books that go up to this depth, everywhere in front of the shelves. */
  isAway(depth: number): boolean {
    if (this.state === 'hand' || this.state === 'shelf') return this.makeWay(depth, false)
    return this.isHome || (this.state === 'hook' && this.z.value >= depth - 1)
  }

  /** The depth in front of all books, and never nearer to the shelves than before on the same way. At the wall, a new way starts. */
  private stayInFront(least: number) {
    this.depth = Math.max(least, this.frontOf(), this.z.value < 0 ? 0 : this.depth)
    this.z.aim(this.depth)
  }

  /** The hand takes the duster. It follows the pointer from now on. */
  private take() {
    this.state = 'hand'
    this.stayInFront(DUSTER_Z)
    this.angle.aim(24 * DEGREES)
    this.hideTags()
    this.motor.start(this.step)
  }

  /** Moves the duster to the pointer. It hangs down from the hand, so its tip stays over the floor. */
  follow(x: number, y: number) {
    if (this.state !== 'hand') return
    this.x.configure(tokens['motion.follow'])
    this.y.configure(tokens['motion.follow'])
    this.x.aim(x - 20)
    const length = tokens['size.duster'] + UNDER_MM
    this.y.aim(Math.max(y + tokens['size.duster'] * 0.8, this.room.floor + length))
    // The trays of a wheel and the low counter stand far in front of the shelves, so the duster comes out to the reader before it goes there.
    const [from, to] = [this.x.value, this.x.target]
    this.depth = Math.max(this.depth, this.clearAt(Math.min(from, to) - BESIDE_MM, Math.max(from, to) + BESIDE_MM, Math.min(this.y.value, this.y.target) - length))
    this.motor.start(this.step)
  }

  /** Lays the duster over a shelf with its tags. @param box the visible part of the shelf */
  private lay(box: Box) {
    this.state = 'shelf'
    this.travel()
    const middle = Math.min((box.left + box.right) / 2, farthestOverShelf(this.room, MOST_TAGS))
    const top = box.top - 34
    this.stayInFront(TAGS_Z)
    // The handle is over the middle of the shelf, and the rail with the tags hangs from it.
    this.x.aim(middle + handleLength() * GROOVES_MIDDLE)
    this.y.aim(top + RAIL.drop)
    this.angle.aim(-90 * DEGREES)
    this.railPlace = { x: middle, y: top }
    this.placeTagHotspots()
    this.touchTag(null)
  }

  private placeTagHotspots() {
    this.tagHotspots.splice(0)
    if (this.count !== this.wantedCount) return
    for (let index = 0; index < this.count; index++) {
      const x = this.railPlace.x + placeOnRail(index, this.count)
      const y = this.railPlace.y - TAG.string
      this.tagHotspots.push({
        order: 5,
        box: new Box3(new Vector3(x - TAG.width / 2, y - TAG.height - 4, TAGS_Z - 8), new Vector3(x + TAG.width / 2, y + 6, TAGS_Z + 8)),
        onHover: (isHovered) => {
          this.touchTag(isHovered ? index : null)
        },
      })
    }
  }

  private touchTag(index: number | null) {
    this.lifts.forEach((lift, each) => {
      lift.aim(each === index ? 1 : 0)
    })
    this.motor.start(this.step)
  }

  private hang() {
    if (this.state === 'sweep') return
    this.goHome()
  }

  private goHome() {
    this.state = 'hook'
    this.travel()
    this.x.aim(this.hook.x)
    this.y.aim(this.hook.y)
    this.angle.aim(0)
    this.hideTags()
    this.motor.start(this.step)
  }

  private travel() {
    this.x.configure(tokens['motion.travel'])
    this.y.configure(tokens['motion.travel'])
  }

  /**
   * The feathers go over the books of a board to the left and back to the right, and then the duster goes home. The sorted
   * books come out behind it.
   */
  sweep(box: Box) {
    playSound('duster')
    this.hideTags()
    if (prefersReducedMotion()) {
      this.goHome()
      return
    }
    this.state = 'sweep'
    this.sweepBox = box
    this.sweepTime = 0
    this.stayInFront(LAY_Z)
    this.motor.start(this.step)
  }

  private hideTags() {
    this.tagHotspots.splice(0)
    this.shown.aim(0)
    this.touchTag(null)
  }

  /** The rail is long, so it comes out only when the duster is in front of its shelf. Before, it would go through the bookcase and the cart. */
  private showTagsAtShelf() {
    if (this.state !== 'shelf' || this.shown.target === 1 || this.count !== this.wantedCount) return
    const isThere = Math.hypot(this.x.value - this.x.target, this.y.value - this.y.target) < NEAR_SHELF_MM && this.isInFront
    if (!isThere) return
    this.shown.aim(1)
    this.hasSwung = false
  }

  /** The duster is at its depth, or almost, so it can go to the side. */
  private get isInFront(): boolean {
    return this.z.value > this.depth - (this.depth > DUSTER_Z ? NEAR_BOOKS_MM : NEAR_DEPTH_MM)
  }

  private stepSweep(seconds: number) {
    const box = this.sweepBox
    if (this.state !== 'sweep' || !box) return
    // It comes in front of the books that are on their way first.
    if (this.sweepTime === 0 && !this.isInFront) return
    this.sweepTime += seconds / (tokens['motion.sweep'] / 1000)
    if (this.sweepTime >= 1) {
      this.goHome()
      return
    }
    this.x.configure(SWEEP)
    this.y.configure(SWEEP)
    const share = this.sweepTime
    const width = box.right - box.left
    const isBack = share > THERE
    const along = isBack ? 1 - (share - THERE) / (1 - THERE) : share / THERE
    this.x.aim(box.right - width * along * 0.94)
    this.y.aim(box.top - 40 + Math.sin(share * Math.PI * 5) * 26)
    // The feathers go first in both directions.
    this.angle.aim(((isBack ? 30 : -24) + Math.sin(share * Math.PI * 5) * 24) * DEGREES)
  }

  /** The time until the duster is past a place on its way back, in seconds, or `null` when it doesn't go there. */
  readonly passesAt = (x: number, y: number): number | null => {
    const box = this.sweepBox
    if (this.state !== 'sweep' || !box) return 0
    if (y > box.top || y < box.bottom - 30 || x < box.left || x > box.right) return null
    const share = MathUtils.clamp((x + BEHIND_MM - box.left) / (box.right - box.left), 0, 1)
    return Math.max(0, (THERE + (1 - THERE) * share - this.sweepTime) * (tokens['motion.sweep'] / 1000))
  }

  /**
   * The duster goes in front of books that come out up to this depth.
   *
   * @param isDusted the books come out behind the feathers of a sweep, see `passesAt`
   * @returns `true` when it isn't in their way
   */
  makeWay(depth: number, isDusted: boolean): boolean {
    if (this.state === 'sweep') return isDusted && this.sweepTime > 0
    if (this.state === 'hook' && this.z.value - this.hook.z < 0.5 && !this.isWaiting) return true
    if (this.depth < depth) this.depth = depth
    this.motor.start(this.step)
    return this.z.value >= depth - 1
  }

  /** The duster waits in front of its hook until the books are past it. */
  check() {
    if (this.next && !this.mustStay) {
      this.next()
      this.next = null
    }
    if (this.isWaiting && this.isHookFree()) this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    this.stepSweep(seconds)
    let isMoving = this.state === 'sweep'
    // The duster comes straight off its hook, and it goes back only when it is in front of it.
    const isAtHook = Math.hypot(this.x.value - this.hook.x, this.y.value - this.hook.y) < NEAR_HOOK_MM
    // It goes on behind the front only when nothing passes there, and it doesn't stop on the way.
    const isGoingBack = this.state === 'hook' && isAtHook && (this.z.target === this.hook.z || this.isHookFree())
    this.isWaiting = this.state === 'hook' && isAtHook && !isGoingBack
    if (this.state === 'hook') this.z.aim(isGoingBack ? this.hook.z : this.depth)
    else {
      // A book can start its way after the duster has its depth.
      this.depth = Math.max(this.depth, this.frontOf())
      this.z.aim(this.depth)
    }
    this.changeTags()
    this.showTagsAtShelf()
    // Its hook is near the wheel. The rail is still out when the duster starts its way there, so the duster waits until the rail is short enough.
    if (this.state === 'hook') this.x.aim(this.shown.value > 0 ? Math.min(this.hook.x, farthestWithRail(this.room, this.count, this.shown.value, this.angle.value)) : this.hook.x)
    const isFree = (this.state === 'sweep' && this.sweepTime > 0) || (this.state === 'hook' && isAtHook) || this.isInFront
    for (const spring of isFree ? [this.x, this.y, this.z, this.angle, this.shown] : [this.z, this.shown]) isMoving = spring.step(seconds) || isMoving
    // The hook stops the handle, so it can't swing into the wall.
    if (this.z.value < this.hook.z) this.z.hold(this.hook.z, 0)
    isMoving ||= !isFree
    // The feathers are soft, so they stay behind the handle and swing after a stop.
    const sway = tokens['motion.sway'] * 1.8 * DEGREES
    const speed = this.x.velocity * 0.0011 * Math.cos(this.angle.value) - this.angle.velocity * 0.05
    this.trail.aim(MathUtils.clamp(-speed, -sway, sway))
    isMoving = this.trail.step(seconds) || isMoving
    this.body.position.set(this.x.value, this.y.value, this.z.value)
    this.body.rotation.z = this.angle.value
    this.hangOnPeg()
    this.dimNearLight()
    // The head turns a little around the ferrule, and the tips stay farther behind.
    this.feathers.rotation.z = this.trail.value * 0.35
    this.materials.featherBend.value = this.trail.value * 1.2
    this.placeRail()
    if (!this.hasSwung && this.shown.value > (FOLDED.from + FOLDED.to) / 2) {
      this.hasSwung = true
      this.swings.forEach((swing, index) => { swing.push(tokens['motion.swing-angle'] * DEGREES * 4 * (1 - index * 0.13)) })
    }
    const railShare = shareOfRail(this.shown.value)
    this.papers.forEach((tag, index) => {
      const swing = this.swings[index]
      const lift = this.lifts[index]
      if (!swing || !lift) return
      isMoving = swing.step(seconds) || isMoving
      isMoving = lift.step(seconds) || isMoving
      tag.rotation.z = swing.value + (((index * 7) % 5) - 2) * 0.012
      // The loop stays on the rail, and the paper comes to the reader.
      const down = MathUtils.smootherstep(this.shown.value, FOLDED.from, FOLDED.to)
      tag.rotation.x = -lift.value * 0.4 + (1 - down) * (Math.PI / 2)
      tag.position.x = placeOnRail(index, this.count) * railShare
      const [string, card] = tag.children
      const length = MathUtils.lerp(FOLDED.string, 1, down)
      string?.scale.setY(length)
      // The cards are one on the other at first, each one with its own height.
      card?.position.set(0, -TAG.string * length + EYE.below * (1 - length), (1 - down) * (index - this.count / 2) * 0.8)
    })
    this.onMove()
    return isMoving
  }

  /** On the peg, the ring turns around the place where it rests. On the way off, it goes over the ball at the end of the peg. */
  private hangOnPeg() {
    const { body, hook } = this
    const away = body.position.z - hook.z
    const share = 1 - MathUtils.smoothstep(away, 0, PEG.front + PEG.ball)
    const rest = PEG.y + PEG.radius
    body.position.x += Math.sin(body.rotation.z) * rest * share
    body.position.y += rest * (1 - Math.cos(body.rotation.z)) * share + PEG.lift * Math.sin(MathUtils.clamp(away / (2 * (PEG.front + PEG.ball)), 0, 1) * Math.PI)
  }

  /** See `TOO_NEAR_MM`. */
  private dimNearLight() {
    const { position, rotation } = this.body
    // The feathers hang far below the ring, and their front half is the part that the reader sees.
    const middle = (handleLength() + tokens['size.duster']) / 2
    const head = new Vector3(Math.sin(rotation.z), -Math.cos(rotation.z), 0).multiplyScalar(middle).add(position)
    const near = Math.max(0, head.distanceTo(this.light) - (tokens['size.duster'] - handleLength()) / 2)
    const share = Math.min(1, (near / TOO_NEAR_MM) ** 2)
    for (const { material, color } of this.paints) material.color.copy(color).multiplyScalar(share)
  }

  /** The rail hangs below the handle wherever the duster goes. It comes out of the handle, and it gets longer like a telescope. */
  private placeRail() {
    const { body, tags, cords, rail } = this
    const share = Math.max(0.001, shareOfRail(this.shown.value))
    const isVisible = this.shown.value > 0
    tags.visible = isVisible
    const handle = handleLength()
    const [sin, cos] = [Math.sin(body.rotation.z), Math.cos(body.rotation.z)]
    const onHandle = (at: number) => new Vector3(sin * handle * at, -cos * handle * at, 0).add(body.position)
    tags.position.copy(onHandle(GROOVES_MIDDLE))
    tags.position.y -= RAIL.drop * share
    const long = lengthOfRail(this.shown.value)
    rail.scale.set(long, 1, 1)
    this.ends.forEach((end, index) => {
      end.position.x = (index === 0 ? -1 : 1) * halfOfRail(this.count) * long
    })
    cords.forEach((cord, index) => {
      cord.visible = isVisible
      const groove = GROOVES[index]
      if (!groove) return
      const from = onHandle(groove.at)
      const to = new Vector3((GROOVES_MIDDLE - groove.at) * handle, 0, 0).add(tags.position)
      const way = from.clone().sub(to)
      const length = Math.max(0.001, way.length())
      cord.position.copy(from).add(to).multiplyScalar(0.5)
      cord.quaternion.copy(new Quaternion().setFromUnitVectors(UP, way.divideScalar(length)))
      cord.scale.y = length
    })
  }

  private disposeTags() {
    for (const tag of this.papers.splice(0)) {
      this.tags.remove(tag)
      tag.traverse((object) => {
        if (object instanceof Mesh) (object as Mesh).geometry.dispose()
      })
    }
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    for (const rail of this.rails) rail.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** A shorter way from the hook is a click. */
const DRAG_MM = 50

export const duster = defineObject({
  isMover: true,
  create: (parts) => new DusterObject(parts),
  update: (body, { engine, view }) => {
    const dusted = view.shelves.find((row) => row.id === view.dustedShelfId)
    if (dusted) body.setTags(dusted.hasHandOrder)
    body.setPlace(view.isDusterInHand, view.dustedShelfId ?? null, (shelfId) => engine?.revealShelf(shelfId) ?? null)
  },
  describe: (body, state) => {
    const { engine, view, model, focusItem, lastFocusedId } = state
    const dusted = view.shelves.findIndex((row) => row.id === view.dustedShelfId)
    const shelf = view.shelves[dusted]
    const take = () => {
      model.takeDuster()
    }
    const sweep = (sort: () => void) => {
      const box = shelf && engine?.revealShelf(shelf.id)
      if (box) body?.sweep(box)
      sort()
      focusItem('duster')
    }
    return [
      {
        role: 'button',
        name: 'duster',
        label: 'Feather duster: tidy up a shelf',
        hotspot: () => body?.hotspot ?? null,
        use: take,
        // Without a pointer, the duster goes to a shelf at once: the one with the last focus.
        useWithKeys: () => {
          take()
          const id = lastFocusedId()
          const recent = id === null ? undefined : findBook(view, id)?.row.id
          const first = view.shelves.find((row) => row.id === recent) ?? view.shelves[0]
          if (first) model.aimDuster(first.id)
        },
        grab: (start) => {
          take()
          return {
            end: (point) => {
              if (Math.hypot(point.x - start.x, point.y - start.y) > DRAG_MM) putDuster(state, point)
            },
          }
        },
      },
      ...(shelf
        ? [
            {
              role: 'menu' as const,
              name: shelf.id,
              label: `Sort the shelf ${shelf.name}`,
              items: [
                ...SORTS.map(({ sort, label }) => ({ label, sort: () => { model.tidyUp(sort) } })),
                ...(shelf.hasHandOrder ? [{ label: t('duster.as-it-was.spoken'), sort: () => { model.restoreOrder() } }] : []),
              ].map(({ label, sort }, index) => ({
                role: 'button' as const,
                name: `tag-${String(index)}`,
                label,
                isForDuster: true,
                hotspot: () => body?.tagHotspots[index] ?? null,
                use: () => {
                  sweep(sort)
                },
              })),
              onStep: (step: 1 | -1) => {
                const next = view.shelves[dusted + step]
                if (next) model.aimDuster(next.id)
              },
              onLeave: () => {
                hangDuster(state)
              },
            },
          ]
        : []),
    ]
  },
})

/** The thread of a tag: one loop of twine that goes over the rail and through the eye of the card, with a knot above the card. */
function buildThread(): BufferGeometry {
  const over = RAIL.radius + 0.5
  const eye = -TAG.string - EYE.below + EYE.radius - 0.3
  const knot = eye + 5
  const thread = new SolidBuilder()
  const side = (z: number) => [[0.2 * Math.sign(z), knot, z * 0.1], [0.5 * Math.sign(z), knot * 0.62, z * 0.62], [0.3 * Math.sign(z), knot * 0.3, z * 0.95], [0, 0, z]] as const
  thread.add(tube([...side(over), [0, over * 0.72, over * 0.72], [0, over, 0], [0, over * 0.72, -over * 0.72], ...side(-over).toReversed()], 0.45, 3, 6), new Matrix4())
  thread.add(tube([[0, knot, 0.2], [0.7, knot - 2.4, 0.9], [0.4, eye, 0.9], [0, eye - 0.7, -0.3], [-0.5, eye, -1.3], [-0.7, knot - 2.4, -0.8], [0, knot, -0.2]], 0.45, 3, 6), new Matrix4())
  thread.add(new SphereGeometry(1, 10, 8), at(0, knot, 0))
  return thread.build()
}

/** Two strands around each other, from -0.5 to 0.5. `placeRail` gives the cord its length, so the strands are round at the length `TWIST_MM`. */
function buildTwist(): BufferGeometry {
  const twist = new SolidBuilder()
  const [turns, parts] = [11, 88]
  for (const start of [0, Math.PI]) {
    const path = Array.from({ length: parts + 1 }, (_, index) => {
      const share = index / parts
      const angle = start + share * turns * Math.PI * 2
      return [Math.cos(angle) * 0.34, (share - 0.5) * TWIST_MM, Math.sin(angle) * 0.34] as const
    })
    twist.add(tube(path, 0.4, 1, 5), new Matrix4())
  }
  return twist.build().scale(1, 1 / TWIST_MM, 1)
}

/** The rail for the tags. The balls at its ends are own things, because the rail gets longer. */
function buildRail(tags: number): BufferGeometry {
  const rail = new SolidBuilder()
  rail.add(new CylinderGeometry(RAIL.radius, RAIL.radius, 2 * halfOfRail(tags), 24), new Matrix4().makeRotationZ(Math.PI / 2))
  return rail.build()
}

/** The loops of the two cords around the rail, and the cords around the handle. */
function buildCords(handle: number) {
  const loops = new SolidBuilder()
  const windings = new SolidBuilder()
  for (const groove of GROOVES) {
    const x = (GROOVES_MIDDLE - groove.at) * handle
    loops.add(new TorusGeometry(RAIL.radius + 0.5, 0.6, 8, 20), at(x, 0, 0).multiply(new Matrix4().makeRotationY(Math.PI / 2)))
    loops.add(new SphereGeometry(1.3, 10, 8), at(x, RAIL.radius + 0.8, -0.8))
    for (const turn of [-0.6, 0.6]) windings.add(new TorusGeometry(groove.radius + 0.4, 0.65, 8, 24), at(0, turn - groove.at * handle, 0).multiply(new Matrix4().makeRotationX(Math.PI / 2)))
  }
  return { windings: windings.build(), loops: loops.build() }
}

function buildHook(): BufferGeometry {
  const hook = new SolidBuilder()
  hook.add(turned([[0, 0], [9, 0], [9.5, 0.9], [8.6, 2], [7.4, 2.2], [6.8, 3], [4.6, 3.6], [2.6, 5.4]]), at(0, 0, -34).multiply(new Matrix4().makeRotationX(Math.PI / 2)))
  hook.add(turned([[2.6, 0], [PEG.radius, 4], [PEG.radius, 34 + PEG.front - 3], [PEG.ball * 0.8, 34 + PEG.front - 1.8], [PEG.ball, 34 + PEG.front], [PEG.ball * 0.7, 34 + PEG.front + 2], [0, 34 + PEG.front + 2.8]]), at(0, 0, -34).multiply(new Matrix4().makeRotationX(Math.PI / 2)))
  return hook.build()
}

/** The duster hangs with the handle up. The origin is the ring at the end of the handle. */
function buildDuster() {
  const handle = handleLength()
  const wood = new SolidBuilder()
  // A turned handle: a ball, rings, a long grip, and beads at the lower end.
  const profile = [
    [0, 0], [3.2, -0.6], [4.8, -3], [4.9, -5.4], [3.6, -7.8], [2.6, -8.8], [2.6, -9.6], [4.2, -10.2], [4.4, -11.2], [3.4, -12], [3, -14], [3.6, -19], [4.8, -26], [5.3, -33],
    [5, -40], [4, -47], [3.2, -51], [3.2, -52], [4.8, -52.8], [5, -54.2], [4, -55.2], [4, -56], [5.2, -57], [5.2, -58.6], [3.8, -59.8], [3.4, -64],
  ] as const
  wood.addTurned(turned(profile.map(([x, y]) => [x, (y * handle) / 64] as const).reverse()), new Matrix4(), 23)
  const brass = new SolidBuilder()
  brass.add(new TorusGeometry(RING.radius, RING.wire, 10, 44), at(0, RING.y, 0))
  // The ferrule: a rolled rim that holds the feathers, two pressed rings, and a neck around the wood.
  brass.add(
    turned([[5.2, -11.6], [6.5, -12], [7.3, -11.2], [7.2, -10.2], [6.5, -9.7], [6.4, -8.6], [6.9, -8], [6.8, -7.2], [6.2, -6.8], [6.1, -5.8], [6.5, -5.2], [6.3, -4.4], [5.8, -3.8], [5, -1.6], [4.9, -0.6], [4.4, 0], [3.5, 0.2]]),
    at(0, -handle, 0),
  )
  brass.add(new CylinderGeometry(0.6, 0.6, 4, 8), lying(0, 0.6, 0))
  return { wood: wood.build(), brass: brass.build(), handle }
}

/** @param isLight a head with fewer and wider plumes, for a slow graphics card */
const buildFeathers = (isLight: boolean) => buildFeatherHead(tokens['size.duster'] - handleLength() - FERRULE, isLight).translate(0, -FERRULE, 0)

/** The feathers begin in the ferrule. */
const FERRULE = 8
