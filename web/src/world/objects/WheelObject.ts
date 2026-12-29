import { Box3, Group, Mesh, PlaneGeometry, Vector3, type BufferAttribute, type BufferGeometry, type Object3D } from 'three'
import { lettersSoFar, tokens } from '../../design/design.ts'
import { t } from '../../texts/texts.ts'
import type { Materials } from '../materials/materials.ts'
import { paintNamed } from '../materials/paintNamed.ts'
import type { Room } from '../room.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring, type Motor } from '../springs.ts'
import type { Travel } from '../Travel.ts'
import { joinGeometries } from './joinGeometries.ts'
import { createPaper } from './paperSheet.ts'
import { addFrame, addScrew, at } from './parts.ts'
import { setPlainShadow, shareShadow, withPlainShadow } from './plainShadow.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, type PaperText } from './TextSheet.ts'
import { boxHeights, buildCrank, buildPinion, buildStand, buildTray, buildWheels, CRANK, PINION_TEETH, pinionAt, RIM_TEETH, STAND, type WheelLook } from './wheelForm.ts'
import { trayAt, type WheelSize } from './wheelPlan.ts'

/** The way of the hand for the full speed, in millimeters. */
const PULL_MM = 44
/** The hand of the reader lies on the grip and takes the play out of the gears, in radians. */
const TOUCHED = 0.09
/** A shadow doesn't show details that are smaller than this. */
const SHADOW_CELL = 5
/** The scale on the post: its ends count from the box of the crank and from the upper end of the post. */
const SCALE = { above: 18, below: 16, width: 6.4, marks: 20, wide: 5 }
/** A short post has no space for the tags at the ends. The counter tells the same numbers. */
const SHORT_SCALE = { above: 7, below: 7, width: 6.4, marks: 10, wide: 5 }
const LEAST_WITH_TAGS_MM = 100
const END_TAG = { width: 9, height: 6 }
/** The counter is on the front of the box. */
const COUNTER = { width: 17, height: 8.4 }
/** The words on the post are smaller than the ones on a label. */
const NUMBER_SIZE = 0.52
/** The post is nearer to the reader than the bookcase, so its numbers need more pixels. */
const NEARER = 1.15

/** The scale, its pointer, and the counter. The origin is the middle of the front of the post, at the height 0 of the room. */
function buildScale(size: WheelSize, floor: number) {
  const [, foot] = boxHeights(size, floor)
  const hasTags = size.post - foot >= LEAST_WITH_TAGS_MM
  const { above, below, width, marks, wide: each } = hasTags ? SCALE : SHORT_SCALE
  const [from, to] = [foot + above, size.post - below]
  const brass = new SolidBuilder()
  brass.block({ x: -width / 2, y: from - 3, z: -0.6, width, height: to - from + 6, depth: 1.8, bevel: 0.6, grain: 'y', seed: 4 })
  for (let mark = 0; mark <= marks; mark++) {
    const wide = mark % each === 0 ? 4.4 : 2.4
    brass.add(new PlaneGeometry(wide, 0.7), at(-width / 2 + 0.6 + wide / 2, from + (mark * (to - from)) / marks, 1.24), 0.3)
  }
  const tags = (hasTags ? [to + 5.6, from - 5.6 - END_TAG.height] : []).map((low) => {
    brass.plate({ x: -END_TAG.width / 2 - 1, y: low - 1, z: -0.6, width: END_TAG.width + 2, height: END_TAG.height + 2, depth: 1.8, bevel: 0.5, round: 1.4, corners: 8 })
    return createPaper(END_TAG.width, END_TAG.height, [0, 0, 0, 0]).translate(0, low + END_TAG.height, 1.35)
  })
  const low = CRANK.counterY - COUNTER.height / 2
  const { box, post, postWidth } = CRANK
  const [x, z] = [box.left + box.width / 2 - post - postWidth / 2, box.front - STAND.front]
  brass.plate({ x: x - COUNTER.width / 2 - 2.6, y: low - 2.6, z: z - 0.6, width: COUNTER.width + 5.2, height: COUNTER.height + 5.2, depth: 2.6, bevel: 0.9, round: 2.4 })
  addFrame(brass, x - COUNTER.width / 2 - 1, low - 1, z + 1.9, COUNTER.width + 2, COUNTER.height + 2, 1.2)
  const number = createPaper(COUNTER.width, COUNTER.height, [0, 0, 0, 0]).translate(x, low + COUNTER.height, z + 2.5)
  const pointer = new SolidBuilder()
  pointer.block({ x: -width / 2 - 1.6, y: -2.2, z: 0.2, width: width + 3.2, height: 4.4, depth: 3.4, bevel: 1.1, grain: 'x', seed: 8, crown: 0.24 })
  addScrew(pointer, 0, 0, 3.4, 1.3, 0.4)
  return { from, to, brass: brass.build(), pointer: pointer.build(), papers: joinGeometries([number, ...tags]), hasTags }
}

/** The part of the room beside the bookcase where a wheel stands. */
type Place = Pick<Room, 'floor' | 'cart'>

/**
 * A reading wheel: level trays hang between two large wheels on a still axle. The crank turns them through a small gear. All inputs turn the
 * wheels, so the crank also turns when the mouse wheel or a finger does the work.
 */
export class WheelObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  readonly axisY: number
  /** What the hand and the eye use: the crank, the scale with its pointer, and the counter. */
  readonly driving = new Group()
  private readonly size: WheelSize
  private readonly travel: Travel
  private readonly motor: Motor
  private readonly materials: Materials
  private readonly wheels = new Group()
  private readonly trays: Group[]
  private readonly pinion: Mesh
  private readonly crank = new Group()
  private readonly pointer: Mesh
  private readonly number: Mesh
  /** The numbers at the ends of the scale. */
  private readonly hasTags: boolean
  /** The lower and the upper end of the way of the pointer. */
  private readonly way: readonly [low: number, high: number]
  /** The play between the gears when the hand comes to the grip. */
  private readonly play = new Spring(0, 0.004, tokens['motion.settle'])
  private turn = 0
  private sheet: TextSheet | null = null
  private count = 0
  private density = 0
  private letters = 0
  private shown = -1
  private pull = 0
  private isTouched = false
  onMove: () => void = () => undefined

  constructor({ materials, room, motor, travels }: Pick<BodyParts, 'materials' | 'room' | 'motor' | 'travels'>, size: WheelSize, look: WheelLook = {}) {
    this.size = size
    this.motor = motor
    this.materials = materials
    this.travel = travels.cart
    const { left } = room.cart
    const { wood, brass, rubber, tires } = buildStand(size, left, room.floor)
    const stand = [new Mesh(wood, materials.wood), new Mesh(brass, materials.brass), new Mesh(rubber, materials.rubber)]
    const wheels = buildWheels(size, look)
    this.wheels.position.set(left, size.axle.y, size.axle.z)
    const rims = new Mesh(wheels.brass, materials.brass)
    // The collision check still finds it. The plain forms of the wood throw its shadow.
    rims.userData[SOLID] = true
    this.wheels.add(withPlainShadow(wheels.wood, wheels.shadows, materials.wood), rims)
    this.trays = this.hangTrays(room, size, look)
    const { y, z } = pinionAt(size)
    this.axisY = CRANK.y
    this.pinion = new Mesh(buildPinion(size), materials.darkBrass)
    this.pinion.position.set(left, y, z)
    const crank = buildCrank()
    this.crank.position.set(left + CRANK.x, CRANK.y, CRANK.box.front)
    this.add(this.crank, [[crank.brass, materials.brass], [crank.wood, look.grip === undefined ? materials.wood : paintNamed(materials, look.grip)]])
    const scale = buildScale(size, room.floor)
    this.way = [scale.from, scale.to]
    this.hasTags = scale.hasTags
    const post = new Group()
    post.position.set(left + CRANK.post + CRANK.postWidth / 2, 0, STAND.front)
    const bar = new Mesh(scale.brass, materials.brass)
    post.add(bar)
    this.pointer = new Mesh(scale.pointer, materials.brass)
    this.number = new Mesh(scale.papers, materials.cartCounter)
    post.add(this.pointer, this.number)
    this.driving.add(this.crank, post)
    this.group.add(...stand, this.wheels, ...this.trays, this.pinion, this.driving)
    // The tires stand on the floor, so a coarse form would move their shadow. They have a plain one of the same size.
    shareShadow([...stand.slice(0, 2), this.pinion, bar, new Mesh(tires)], [SHADOW_CELL, SHADOW_CELL, SHADOW_CELL, SHADOW_CELL, 0])
    for (const mesh of stand) mesh.userData[SOLID] = true
    this.group.traverse((object) => { object.receiveShadow = true })
    // The pointer lies on the scale, so nobody sees its shadow.
    this.pointer.userData[SOLID] = true
    const { x, arm, box, out, grip, gripRadius } = CRANK
    // The way of the grip with 2 mm around it. More of it would leave the room at its right edge.
    const reach = arm + gripRadius + 2
    this.hotspot = {
      order: 3,
      box: new Box3(new Vector3(left + x - reach, CRANK.y - reach, box.front), new Vector3(left + x + reach, CRANK.y + reach, box.front + out + grip + 4)),
      onHover: (isHovered) => {
        this.isTouched = isHovered
        this.motor.start(this.step)
      },
    }
    this.show(0)
    this.update()
  }

  /** The parts of one thing throw one shadow. */
  private add(parent: Object3D, parts: readonly (readonly [BufferGeometry, Mesh['material']])[]) {
    const meshes = parts.map(([geometry, material]) => new Mesh(geometry, material))
    shareShadow(meshes, SHADOW_CELL)
    parent.add(...meshes)
  }

  /** All trays have the same geometries. The shadow of a tray comes from its plain boards, so a load behind it never changes its shadow. */
  private hangTrays({ cart }: Place, size: WheelSize, look: WheelLook): Group[] {
    const { wood, brass, shadows } = buildTray(size, look)
    const boards = new Mesh(wood, this.materials.wood)
    setPlainShadow(boards, shadows)
    return Array.from({ length: size.trays }, () => {
      const tray = new Group()
      const own = new Mesh(boards.geometry, this.materials.wood)
      own.castShadow = true
      own.onBeforeShadow = (...call) => { boards.onBeforeShadow(...call) }
      own.onAfterShadow = (...call) => { boards.onAfterShadow(...call) }
      tray.add(own, new Mesh(brass, this.materials.brass))
      tray.position.x = cart.boardLeft
      return tray
    })
  }

  /** Puts all parts to their places for a turn of the wheel, in trays. */
  show(turn: number) {
    this.turn = turn
    const angle = (turn * 2 * Math.PI) / this.size.trays
    this.wheels.rotation.x = -angle
    this.pinion.rotation.x = (angle * RIM_TEETH) / PINION_TEETH
    this.trays.forEach((tray, index) => {
      const { y, z } = trayAt(this.size, index, turn)
      tray.position.y = y
      tray.position.z = z
    })
    this.placeCrank()
  }

  /** One turn of the crank is one tray, and it goes clockwise while the reader goes on in the pile. */
  private placeCrank() {
    this.crank.rotation.z = REST - this.turn * 2 * Math.PI - this.play.value
  }

  /** Draws the numbers. @param density pixels for one millimeter */
  print(density: number) {
    const count = this.travel.lastShelf + 1
    if (density === this.density && count === this.count && this.letters === lettersSoFar()) return
    this.letters = lettersSoFar()
    this.density = density
    this.count = count
    this.shown = -1
    const size = tokens['size.label-text'] * NUMBER_SIZE
    const print = (text: string, paper: { width: number; height: number }, own = size): PaperText => ({ width: paper.width, height: paper.height, text, size: own, font: 'font.typewriter', lines: 1 })
    const old = this.sheet
    this.sheet = new TextSheet([...Array.from({ length: count }, (_, index) => print(`${String(index + 1)} / ${String(count)}`, COUNTER)), ...[1, count].map((end) => print(String(end), END_TAG, size * 0.72))], density * NEARER)
    this.number.material = this.materials.counterOf('cart', this.sheet.texture)
    old?.texture.dispose()
    this.update()
  }

  /** The hand holds the crank, from -1 for back to 1 for further. */
  hold(pull: number) {
    this.pull = Math.max(-1, Math.min(1, pull))
    this.travel.drive(Math.abs(this.pull) < 0.08 ? 0 : this.pull)
  }

  /** The wheels go on to the next whole tray. */
  release() {
    this.pull = 0
    this.travel.drive(0)
  }

  /** The wheels turned, or they got another goal. */
  readonly follow = () => {
    this.update()
    this.onMove()
  }

  private readonly step = (seconds: number): boolean => {
    this.play.aim(this.isTouched ? TOUCHED : 0)
    const isMoving = this.play.step(seconds)
    this.placeCrank()
    this.onMove()
    return isMoving
  }

  /** The pointer goes down while the reader goes on in the pile. */
  private update() {
    const { progress, lastShelf, shelf } = this.travel
    const [low, high] = this.way
    this.pointer.position.y = high - (high - low) * (lastShelf > 0 ? Math.min(1, Math.max(0, progress / lastShelf)) : 0)
    if (shelf === this.shown || !this.sheet) return
    this.shown = shelf
    const rects = this.number.geometry.getAttribute('pictureRect') as BufferAttribute
    const places = this.hasTags ? [shelf, this.count, this.count + 1] : [shelf]
    const points = rects.count / places.length
    for (const [part, place] of places.entries()) {
      const rect = this.sheet.rectOf(place)
      for (let index = 0; index < points; index++) rects.setXYZW(part * points + index, ...rect)
    }
    rects.needsUpdate = true
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** The arm of the crank leans to the left at rest. */
const REST = 0.5

export const wheelOf = (size: WheelSize, look?: WheelLook) =>
  defineObject({
    create: (parts) => new WheelObject(parts, size, look),
    describe: (body, { engine, view }) => {
      if (!body || !engine) return []
      const travel = engine.travels.cart
      const value = travel.shelf
      const last = Math.max(0, view.cart.boards - engine.room.cart.rows)
      return [
        {
          role: 'slider',
          name: 'crank',
          label: t('wheel.crank.spoken'),
          hotspot: () => body.hotspot,
          value,
          last,
          valueText: t('wheel.place.spoken', { place: value + 1, count: last + 1 }),
          set: (next) => {
            travel.goTo(next)
          },
          depth: CRANK.box.front + CRANK.out,
          grab: (start) => ({
            move: (point) => {
              body.hold((start.y - point.y) / PULL_MM)
            },
            end: (point, isClick) => {
              body.release()
              // The upper half of the crank is the way back.
              if (isClick) travel.stepBy(point.y > body.axisY ? -1 : 1)
            },
            cancel: () => {
              body.release()
            },
          }),
        },
      ]
    },
  })
