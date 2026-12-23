import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  LatheGeometry,
  MathUtils,
  Matrix4,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { tokens } from '../../design/design.ts'
import { hash } from '../../design/noise.ts'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { findBook } from '../library.ts'
import type { Materials } from '../materials/materials.ts'
import { behind, type Box } from '../room.ts'
import { CART } from '../sections.ts'
import { Spring, type Motor } from '../springs.ts'
import { at, lying, points, WALL_Z } from './furniture.ts'
import { createPaper } from './PaperSigns.ts'
import { defineObject, type Body, type BodyParts, type GrabPoint, type Hotspot, type RoomState } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet } from './TextSheet.ts'

const SORTS = [
  { sort: 'AUTHOR', label: 'Author' },
  { sort: 'TITLE', label: 'Title' },
  { sort: 'DATE', label: 'Date read' },
  { sort: 'RATING', label: 'Rating' },
  { sort: 'COLOR', label: 'Color' },
] as const

const TAG = { width: 62, height: 30, gap: 8, string: 26 }
const HAND_Z = 84
/** Over a shelf, the duster is behind its tags. */
const LAY_Z = 40
const TAGS_Z = 96
const DEGREES = Math.PI / 180
/** In front of this depth, the handle passes the furniture and the books. */
const CLEAR_Z = 20
const NEAR_HOOK_MM = 6
/** The part of the time that the duster needs to go to the left end of the shelf. */
const THERE = 0.4
/** A book comes out when the duster is this far away. */
const BEHIND_MM = 110
/** The hand holds the duster firmly while it sweeps. */
const SWEEP = { ...tokens['motion.follow'], bounce: 0 }

type State = 'hook' | 'hand' | 'shelf' | 'sweep'

/**
 * The feather duster. It hangs on its hook, follows the hand, and lies over a shelf with five paper tags for the sort
 * orders. Then it sweeps over the books.
 */
export class DusterObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  readonly tagHotspots: Hotspot[] = []
  private readonly body = new Group()
  private readonly feathers: Mesh
  private readonly tags = new Group()
  private readonly motor: Motor
  private readonly materials: Materials
  private readonly hook: Vector3
  private readonly x: Spring
  private readonly y: Spring
  private readonly z: Spring
  private readonly angle = new Spring(0, 0.002, tokens['motion.swing'])
  private readonly trail = new Spring(0, 0.006, tokens['motion.swing'])
  private readonly swings = SORTS.map(() => new Spring(0, 0.004, tokens['motion.swing']))
  private readonly lifts = SORTS.map(() => new Spring(0, 0.02, tokens['motion.settle']))
  private readonly shown = new Spring(0, 0.006, tokens['motion.settle'])
  private sheet: TextSheet | null = null
  private state: State = 'hook'
  /** The ID of the shelf, or `true` for the hand and `false` for the hook. */
  private place: string | boolean = false
  private sweepTime = 0
  private sweepBox: Box | null = null
  onMove: () => void = () => undefined
  /** The depth in front of the books that fly now. */
  frontOf: () => number = () => 0
  /** The depth of the duster in front of a shelf. */
  private depth = LAY_Z

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    this.materials = materials
    this.hook = behind(room, room.duster.x, room.duster.y, WALL_Z + 36)
    this.x = new Spring(this.hook.x, 0.15, tokens['motion.follow'])
    this.y = new Spring(this.hook.y, 0.15, tokens['motion.follow'])
    this.z = new Spring(this.hook.z, 0.2, tokens['motion.settle'])
    const { wood, brass, feathers } = buildDuster()
    this.feathers = new Mesh(feathers, materials.feather)
    this.body.add(new Mesh(wood, materials.wood), new Mesh(brass, materials.brass), this.feathers)
    this.body.position.copy(this.hook)
    const peg = new Mesh(buildHook(), materials.brass)
    peg.position.set(this.hook.x, this.hook.y + 7, this.hook.z)
    this.group.add(this.body, peg, this.tags)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    this.tags.visible = false
    this.hotspot = {
      order: 1,
      box: new Box3(this.hook.clone().add(new Vector3(-36, -tokens['size.duster'] - 6, -24)), this.hook.clone().add(new Vector3(36, 14, 24))),
      onHover: (isHovered) => {
        if (isHovered && this.state === 'hook') this.nudge(4)
      },
    }
  }

  /** Draws the tags. @param density pixels for one millimeter */
  print(density: number) {
    this.sheet?.texture.dispose()
    this.sheet = new TextSheet(
      SORTS.map(({ label }) => ({ text: label, width: TAG.width, height: TAG.height, size: tokens['size.tag-text'], font: 'font.typewriter' as const, lines: 1 })),
      density * 1.2,
    )
    this.materials.tag.map = this.sheet.texture
    this.materials.tag.needsUpdate = true
    this.disposeTags()
    SORTS.forEach((_, index) => {
      const tag = new Group()
      const paper = new Mesh(createPaper(TAG.width, TAG.height, this.sheet?.rectOf(index) ?? [0, 0, 1, 1]).translate(0, -TAG.string, 0), this.materials.tag)
      const string = new Mesh(new CylinderGeometry(0.5, 0.5, TAG.string + 3, 6).translate(0, -TAG.string / 2 - 1.5, 0.5), this.materials.cord)
      const eye = new Mesh(new TorusGeometry(2.1, 0.7, 8, 20).translate(0, -TAG.string - 4, 0.6), this.materials.brassRing)
      paper.castShadow = true
      paper.receiveShadow = true
      tag.add(paper, string, eye)
      this.tags.add(tag)
    })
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
    if (box) this.lay(box)
    else if (isInHand) this.take()
    else this.hang()
  }

  /** The hand takes the duster. It follows the pointer from now on. */
  private take() {
    this.state = 'hand'
    this.depth = Math.max(HAND_Z, this.frontOf())
    this.z.aim(this.depth)
    this.angle.aim(24 * DEGREES)
    this.showTags(false)
    this.motor.start(this.step)
  }

  /** Moves the duster to the pointer. */
  follow(x: number, y: number) {
    if (this.state !== 'hand') return
    this.x.configure(tokens['motion.follow'])
    this.y.configure(tokens['motion.follow'])
    this.x.aim(x - 20)
    this.y.aim(y + tokens['size.duster'] * 0.8)
    this.motor.start(this.step)
  }

  /** Lays the duster over a shelf with its tags. @param box the visible part of the shelf */
  private lay(box: Box) {
    this.state = 'shelf'
    this.travel()
    const width = SORTS.length * (TAG.width + TAG.gap)
    const middle = (box.left + box.right) / 2
    const top = box.top - 34
    this.depth = Math.max(LAY_Z, this.frontOf())
    this.z.aim(this.depth)
    // The handle is at the right, and the tags hang from it.
    this.x.aim(middle + width / 2 + 34)
    this.y.aim(top + 12)
    this.angle.aim(-90 * DEGREES)
    this.tags.position.set(middle - width / 2 + (TAG.width + TAG.gap) / 2, top, Math.max(TAGS_Z, this.depth + TAGS_Z - LAY_Z))
    this.tagHotspots.splice(0)
    this.tags.children.forEach((tag, index) => {
      tag.position.x = index * (TAG.width + TAG.gap)
      const x = this.tags.position.x + tag.position.x
      const y = top - TAG.string
      this.tagHotspots.push({
        order: 5,
        box: new Box3(new Vector3(x - TAG.width / 2, y - TAG.height - 4, TAGS_Z - 8), new Vector3(x + TAG.width / 2, y + 6, TAGS_Z + 8)),
        onHover: (isHovered) => {
          this.touchTag(isHovered ? index : null)
        },
      })
    })
    this.showTags(true)
    this.swings.forEach((swing, index) => {
      swing.push((prefersReducedMotion() ? 0 : tokens['motion.swing-angle'] * DEGREES * 9) * (1 - index * 0.13))
    })
    this.motor.start(this.step)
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
    this.showTags(false)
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
    this.showTags(false)
    if (prefersReducedMotion()) {
      this.goHome()
      return
    }
    this.state = 'sweep'
    this.sweepBox = box
    this.sweepTime = 0
    this.depth = Math.max(LAY_Z, this.frontOf())
    this.z.aim(this.depth)
    this.motor.start(this.step)
  }

  private showTags(isVisible: boolean) {
    if (!isVisible) this.tagHotspots.splice(0)
    this.shown.aim(isVisible ? 1 : 0)
    this.touchTag(null)
  }

  private stepSweep(seconds: number) {
    const box = this.sweepBox
    if (this.state !== 'sweep' || !box) return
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

  /** The time until the duster is past a place on its way back, in seconds. */
  readonly passesAt = (x: number, y: number): number => {
    const box = this.sweepBox
    if (this.state !== 'sweep' || !box || y > box.top || y < box.bottom - 30) return 0
    const share = MathUtils.clamp((x + BEHIND_MM - box.left) / (box.right - box.left), 0, 1)
    return Math.max(0, (THERE + (1 - THERE) * share - this.sweepTime) * (tokens['motion.sweep'] / 1000))
  }

  private readonly step = (seconds: number): boolean => {
    this.stepSweep(seconds)
    let isMoving = this.state === 'sweep'
    // The duster comes straight off its hook, and it goes back only when it is in front of it.
    const isAtHook = Math.hypot(this.x.value - this.hook.x, this.y.value - this.hook.y) < NEAR_HOOK_MM
    if (this.state === 'hook') this.z.aim(isAtHook ? this.hook.z : this.depth)
    const isFree = this.state === 'hook' || this.z.value > CLEAR_Z
    for (const spring of isFree ? [this.x, this.y, this.z, this.angle, this.shown] : [this.z, this.shown]) isMoving = spring.step(seconds) || isMoving
    isMoving ||= !isFree
    // The feathers are soft, so they stay behind the handle and swing after a stop.
    const sway = tokens['motion.sway'] * 1.8 * DEGREES
    const speed = this.x.velocity * 0.0011 * Math.cos(this.angle.value) - this.angle.velocity * 0.05
    this.trail.aim(MathUtils.clamp(-speed, -sway, sway))
    isMoving = this.trail.step(seconds) || isMoving
    this.body.position.set(this.x.value, this.y.value, this.z.value)
    this.body.rotation.z = this.angle.value
    this.feathers.rotation.z = this.trail.value
    this.tags.visible = this.shown.value > 0.01
    this.tags.children.forEach((tag, index) => {
      const swing = this.swings[index]
      const lift = this.lifts[index]
      if (!swing || !lift) return
      isMoving = swing.step(seconds) || isMoving
      isMoving = lift.step(seconds) || isMoving
      tag.rotation.z = swing.value + (((index * 7) % 5) - 2) * 0.012
      tag.position.z = lift.value * 16
      tag.position.y = -lift.value * 3
      tag.scale.setScalar(Math.max(0.001, this.shown.value) * (1 + lift.value * 0.1))
    })
    this.onMove()
    return isMoving
  }

  private disposeTags() {
    for (const tag of [...this.tags.children]) {
      this.tags.remove(tag)
      tag.traverse((object) => {
        if (object instanceof Mesh) (object as Mesh).geometry.dispose()
      })
    }
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** A shorter way from the hook is a click. */
const DRAG_MM = 50

/** Puts the duster from the hand on a shelf, or back on its hook. */
export function putDuster({ engine, model, focusItem }: RoomState, { x, y }: GrabPoint) {
  const hit = engine?.locate(x, y)
  if (hit && hit.rowId !== CART) model.aimDuster(hit.rowId)
  else hangDuster({ model, focusItem })
}

export function hangDuster({ model, focusItem }: Pick<RoomState, 'model' | 'focusItem'>) {
  model.hangDuster()
  focusItem('duster')
}

export const duster = defineObject({
  create: (parts) => new DusterObject(parts),
  update: (body, { engine, view }) => {
    body.setPlace(view.isDusterInHand, view.dustedShelfId ?? null, (shelfId) => engine?.revealShelf(shelfId) ?? null)
  },
  describe: (body, state) => {
    const { engine, view, model, focusItem, lastFocusedId } = state
    const dusted = view.shelves.findIndex((row) => row.id === view.dustedShelfId)
    const shelf = view.shelves[dusted]
    const take = () => {
      model.takeDuster()
    }
    const sort = (order: string) => {
      const box = shelf && engine?.revealShelf(shelf.id)
      if (box) body?.sweep(box)
      model.tidyUp(order)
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
              items: SORTS.map(({ sort: order, label }, index) => ({
                role: 'button' as const,
                name: `tag-${String(index)}`,
                label,
                isForDuster: true,
                hotspot: () => body?.tagHotspots[index] ?? null,
                use: () => {
                  sort(order)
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

function buildHook(): BufferGeometry {
  const hook = new SolidBuilder()
  hook.add(new LatheGeometry(points([[0, 0], [9, 0], [9.4, 1], [8.4, 2.2], [5.4, 2.8], [2.6, 3.4]]), 32), at(0, 2, -34).multiply(new Matrix4().makeRotationX(Math.PI / 2)))
  hook.add(new CylinderGeometry(1.7, 2.4, 32, 14), at(0, 0, -16).multiply(new Matrix4().makeRotationX(Math.PI / 2)))
  hook.add(new SphereGeometry(3.6, 22, 14), at(0, 0.6, 0))
  return hook.build()
}

/** The duster hangs with the handle up. The origin is the ring at the end of the handle. */
function buildDuster() {
  const length = tokens['size.duster']
  const handle = length * 0.42
  const wood = new SolidBuilder()
  // A turned handle: a ball, rings, a long grip, and beads at the lower end.
  const profile = [
    [0, 0], [3.2, -0.6], [4.8, -3], [4.9, -5.4], [3.6, -7.8], [2.6, -8.8], [2.6, -9.6], [4.2, -10.2], [4.4, -11.2], [3.4, -12], [3, -14], [3.6, -19], [4.8, -26], [5.3, -33],
    [5, -40], [4, -47], [3.2, -51], [3.2, -52], [4.8, -52.8], [5, -54.2], [4, -55.2], [4, -56], [5.2, -57], [5.2, -58.6], [3.8, -59.8], [3.4, -64],
  ] as const
  wood.add(new LatheGeometry(points(profile.map(([x, y]) => [x, (y * handle) / 64] as const)).reverse(), 40), new Matrix4())
  const brass = new SolidBuilder()
  brass.add(new TorusGeometry(4.6, 0.9, 10, 32), at(0, 4, 0))
  brass.add(
    new LatheGeometry(points([[6.2, -11], [6.8, -10], [6.4, -8.6], [6.9, -7.6], [6.3, -6.6], [6.6, -4], [5.6, -1.4], [4.6, -0.4], [3.6, 0]]), 36),
    at(0, -handle, 0),
  )
  brass.add(new CylinderGeometry(0.6, 0.6, 4, 8), lying(0, 0.6, 0))
  return { wood: wood.build(), brass: brass.build(), feathers: buildFeathers(length - handle).translate(0, -handle - 6, 0) }
}

/** Single feathers in layers. Each one bends out and down, and has its own color and turn. */
function buildFeathers(length: number): BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const palette = [tokens['color.feather.dark'], tokens['color.feather.base'], tokens['color.feather.light']].map((color) => new Color(color))
  const count = 74
  const steps = 8
  for (let feather = 0; feather < count; feather++) {
    // The first feathers are long and inside, and the last ones are short and outside.
    const layer = feather / count
    const turn = feather * 2.399963 + hash(feather, 9, 3) * 0.5
    const reach = length * (1.02 - 0.42 * layer) * (0.92 + hash(feather, 1, 3) * 0.14)
    const spread = 0.2 + layer * 0.6 + hash(feather, 2, 3) * 0.12
    const width = 11 + hash(feather, 3, 3) * 5
    const color = palette[Math.min(2, Math.floor(hash(feather, 4, 3) * 1.6 + layer * 1.3))] ?? new Color()
    const roll = (hash(feather, 5, 3) - 0.5) * 0.9
    const outX = Math.cos(turn)
    const outZ = Math.sin(turn)
    const sideX = -Math.sin(turn + roll)
    const sideZ = Math.cos(turn + roll)
    const start = positions.length / 3
    for (let step = 0; step <= steps; step++) {
      const along = step / steps
      // The shaft goes out first, and its end hangs down.
      const out = 2.4 + reach * Math.sin(spread) * (along * 1.5 - along * along * 0.62)
      const down = -reach * Math.cos(spread * 0.8) * along
      for (const side of [-1, 0, 1]) {
        const cup = side === 0 ? 0 : -2.4 * Math.sin(along * Math.PI)
        positions.push(outX * (out + cup) + sideX * width * side, down, outZ * (out + cup) + sideZ * width * side)
        const nx = outX * 0.9 + sideX * side * 0.42
        const nz = outZ * 0.9 + sideZ * side * 0.42
        normals.push(nx, 0.3, nz)
        uvs.push((side + 1) / 2, 1 - along)
        const tone = 0.9 + along * 0.6
        colors.push(color.r * tone, color.g * tone, color.b * tone)
      }
      if (step === 0) continue
      const at_ = start + step * 3
      indices.push(at_ - 3, at_, at_ + 1, at_ - 3, at_ + 1, at_ - 2, at_ - 2, at_ + 1, at_ + 2, at_ - 2, at_ + 2, at_ - 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  geometry.setIndex(indices)
  return geometry
}
