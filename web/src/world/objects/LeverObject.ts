import {
  Box3,
  BufferAttribute,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Mesh,
  PlaneGeometry,
  Path,
  Shape,
  TorusGeometry,
  Vector2,
  Vector3,
  type Object3D,
  type BufferGeometry,
} from 'three'
import { lettersSoFar, tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring, type Motor } from '../springs.ts'
import { planShelving } from '../sections.ts'
import type { Travel } from '../Travel.ts'
import { buildLink, countLinks, layLinks } from './chainLoop.ts'
import { joinGeometries } from './joinGeometries.ts'
import { NumberDrum, type DrumForm } from './numberDrum.ts'
import { addFrame, addScrew, at, facing } from './parts.ts'
import { createPaper } from './paperSheet.ts'
import { shareShadow } from './plainShadow.ts'
import { defineObject, type Body, type BodyParts, type Hotspot } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, type PaperText } from './TextSheet.ts'
import { turned } from './turned.ts'

interface LeverPlace {
  /** The axis of the lever. */
  x: number
  y: number
  z: number
  /** The upper end of the chain and of the scale. */
  top: number
}

/** The look of a lever and the motions of its parts. The unit is a millimeter of the lever, and the origin is its axis. */
export interface LeverModel {
  parts: Object3D[]
  /** The parts that lie on other parts, so nobody sees their shadows, and the ones whose shadow another part throws. They cost no drawing in a shadow. */
  flat?: Object3D[]
  /**
   * The number of the shelf is on this paper. With `ends`, the geometry also has a paper for the first number and one for the last. With `drum`, the
   * numbers turn on a drum with the shelves, without the number of all shelves, and `size` is the size of the digits.
   */
  counter: { width: number; height: number; geometry: BufferGeometry; tape?: PaperText['tape']; ends?: { width: number; height: number }; size?: number; drum?: DrumForm }
  /** Where the hand finds the lever. */
  box: Box3
  /** @param state `tilt`: from -1 for down to 1 for up. `position`: how far the boards are up, in millimeters. `share`: the place in the library, from 0 to 1 */
  move: (state: { tilt: number; position: number; share: number }) => void
}

/** @param way from the axis to the upper end */
export type LeverBuilder = (materials: Materials, way: number) => LeverModel

const ARM_MM = 52
/** The shadow of the plates and the wheels leaves out details that are smaller than this. */
const SHADOW_CELL = 2
/** The middle of the gear and of the two wheels of the chain, and the way of the chain around them. */
const AXLE_X = 8
const CHAIN = { radius: 6.9, z: 3.6 }
const wheelsHigh = (way: number) => way - 8
/** The lower end of the scale, and the left edge of its bar. The numbers of the first and the last shelf are at its two ends. */
const SCALE = { from: 62, x: 18.4, below: 18 }
const END_TAG = { width: 9, height: 7 }
const COUNTER = { width: 40, height: 13 }
/** The way of the hand for the full pull, in millimeters. */
const PULL_MM = 44
/** The hand of the reader lies on the grip and lifts it a little, in parts of the full way. */
const TOUCHED = 0.16
export const MAX_ANGLE = 40 * (Math.PI / 180)

/** The brass lever: a chain goes from its gear up the side of the case, and a pointer shows the place on a scale. */
const buildBrassLever: LeverBuilder = (materials, way) => {
  const plate = new SolidBuilder()
  plate.plate({ x: -4, y: -46, z: -4, width: 27, height: 92, depth: 3.4, bevel: 1.4, round: 5.5 })
  plate.plate({ x: -1.4, y: -43.2, z: -2, width: 21.8, height: 86.4, depth: 2.2, bevel: 1, round: 3.6, crown: 0.24 })
  for (const [x, y] of [[9.5, 39], [9.5, -39]] as const) addScrew(plate, x, y, 0.4, 2, y)
  // The slot for the arm has a rounded frame with marks for the speed.
  for (const mark of [-2, -1, 0, 1, 2]) {
    const angle = (mark / 2) * MAX_ANGLE
    plate.block({ x: Math.cos(angle) * 25 + 8 - 2, y: Math.sin(angle) * 25 - 0.5, z: -0.4, width: mark === 0 ? 5 : 3, height: 1, depth: 1.4, bevel: 0.3, grain: 'x', seed: 3 })
  }
  plate.add(new TorusGeometry(25, 1.1, 8, 40, 2 * MAX_ANGLE + 0.3), at(8, 0, 0.4).multiply(at(0, 0, 0).makeRotationZ(-MAX_ANGLE - 0.15)))
  // The scale: a flat bar with marks beside the chain.
  const long = way - SCALE.below - SCALE.from
  plate.block({ x: SCALE.x, y: SCALE.from - 3, z: -3, width: 4.4, height: long + 6, depth: 2, bevel: 0.8, grain: 'y', seed: 4 })
  for (let mark = 0; mark <= 20; mark++) {
    const wide = mark % 5 === 0 ? 4.4 : 2.4
    // A mark is a cut in the front of the bar.
    plate.add(new PlaneGeometry(wide, 0.7), at(SCALE.x + wide / 2, SCALE.from + (mark * long) / 20, -0.96), 0.3)
  }
  // The bar and its numbers lie on two brackets, behind the chain.
  const tags = [way - SCALE.below + 4.5, SCALE.from - 4.5 - END_TAG.height].map((y) => {
    const x = SCALE.x + 0.4
    plate.plate({ x: x - 1.2, y: y - 1.2, z: -4, width: END_TAG.width + 2.4, height: END_TAG.height + 2.4, depth: 2.4, bevel: 0.6, round: 1.6, corners: 8 })
    return createPaper(END_TAG.width, END_TAG.height, [0, 0, 0, 0]).translate(x + END_TAG.width / 2, y + END_TAG.height, -1.45)
  })
  for (const y of [SCALE.from + 1, way - SCALE.below - 5]) plate.block({ x: 1, y, z: -6, width: SCALE.x + 2, height: 4, depth: 3.6, bevel: 1.3, grain: 'x', seed: 6, crown: 0.24 })
  // The upper wheel turns on an axle in a plate on the wood, and the lower one on the axle of the gear.
  const high = wheelsHigh(way)
  plate.plate({ x: AXLE_X - 6, y: way - 24, z: -5.4, width: 12, height: 24, depth: 3, bevel: 0.8, round: 5.4, corners: 12 })
  for (const [y, front] of [[high, 8.4], [0, 9.4]] as const) plate.add(new CylinderGeometry(1.7, 1.7, front + 4, 24), facing(AXLE_X, y, (front - 4) / 2))
  plate.add(turned([[0, 0], [2.7, 0], [2.7, 0.9], [2.1, 1.7], [0, 2]]), facing(AXLE_X, high, 7.7))
  const wheel = new SolidBuilder()
  wheel.add(turned([[0, -3.7], [6.1, -3.7], [6.4, -3.4], [6.3, -3], [4.5, -2.7], [4.2, -1.4], [4.2, 1.4], [4.5, 2.7], [6.3, 3], [6.4, 3.4], [6.1, 3.7], [0, 3.7]]), facing(0, 0, 0))
  for (let spoke = 0; spoke < 5; spoke++) wheel.add(new CylinderGeometry(0.95, 0.95, 0.1, 12), facing(Math.cos(spoke * 1.2566) * 4.2, Math.sin(spoke * 1.2566) * 4.2, 3.72), 0.2)
  const pulley = new Mesh(wheel.build(), materials.brass)
  pulley.position.set(AXLE_X, high, CHAIN.z)

  const gear = new SolidBuilder()
  gear.add(cutGear(), at(0, 0, 6.6))
  gear.add(turned([[0, -3.1], [6.2, -3.1], [6.2, -2.7], [4.4, -2.5], [4.2, -1.4], [4.2, 1.4], [4.4, 2.5], [6.2, 2.7], [6.2, 2.9], [0, 2.9]]), facing(0, 0, CHAIN.z))
  const gearWheel = new Mesh(gear.build(), materials.darkBrass)
  gearWheel.position.set(AXLE_X, 0, 0)

  const arm = new SolidBuilder()
  arm.add(turned([[5.9, -2.5], [5.8, -0.6], [5, 0.4], [4.9, 1.8], [4.3, 2.5], [0, 2.7]]), facing(0, 0, 0))
  addScrew(arm, 0, 0, 2.6, 2.6, 0.5)
  // A turned rod with a dark wooden grip.
  const rod = turned([[0, 0], [2.6, 0], [2.6, 5], [1.9, 7], [1.7, 25.6], [2.7, 26.8], [2.2, 28], [2.9, 29.2], [2.7, 30.4], [1.8, 31]])
  arm.add(rod, at(0, 0, 0).makeRotationZ(-Math.PI / 2))
  const grip = new SolidBuilder()
  grip.addTurned(
    turned([[0, 30], [2.6, 30.4], [3.6, 32], [3.2, 34.6], [3.9, 38], [4.7, 43], [4.6, 47], [3.4, 50.6], [1.6, 52], [0, 52.3]]),
    at(0, 0, 0).makeRotationZ(-Math.PI / 2),
    17,
    0.42,
  )
  const turning = new Group()
  turning.position.set(AXLE_X, 0, 11.9)
  const [rodWithScrew, handle] = [new Mesh(arm.build(), materials.brass), new Mesh(grip.build(), materials.wood)]
  // Both are thin, so the shadow has their own forms.
  shareShadow([rodWithScrew, handle], 0)
  turning.add(rodWithScrew, handle)

  const loop = { radius: CHAIN.radius, high }
  // The links of the small lever are only a few pixels large.
  const chain = new InstancedMesh(buildLink(), materials.brass, countLinks(loop))
  chain.position.set(AXLE_X, 0, CHAIN.z)
  chain.frustumCulled = false
  const pointer = new SolidBuilder()
  pointer.block({ x: SCALE.x - 0.6, y: -2.6, z: -2.4, width: 6.8, height: 5.2, depth: 4, bevel: 1.4, grain: 'x', seed: 8, crown: 0.24 })
  pointer.add(turned([[0, 0], [2.2, 0], [1.9, 1], [0.9, 3.4], [0, 5.4]]), at(SCALE.x + 6, 0, 0).multiply(at(0, 0, 0).makeRotationZ(-Math.PI / 2)))
  const arrow = new Mesh(pointer.build(), materials.brass)

  // The counter below the lever.
  plate.plate({ x: -4, y: -64, z: -4, width: COUNTER.width + 6, height: COUNTER.height + 5, depth: 4.4, bevel: 1.4, round: 3 })
  addFrame(plate, -2.2, -62.4, 0.2, COUNTER.width + 2.4, COUNTER.height + 1.8, 1.4)
  const number = createPaper(COUNTER.width, COUNTER.height, [0, 0, 0, 0]).translate(COUNTER.width / 2 - 1, -61.6 + COUNTER.height, 0.9)
  const back = new Mesh(plate.build(), materials.brass)
  // The two wheels are round and only turn around their own axes, so their shadow stays the same.
  shareShadow([back, pulley, gearWheel], SHADOW_CELL)
  return {
    parts: [back, pulley, gearWheel, turning, chain, arrow],
    flat: [handle, pulley, gearWheel, arrow],
    counter: { ...COUNTER, geometry: joinGeometries([number, ...tags]), ends: END_TAG },
    box: new Box3(new Vector3(-6, -66, -6), new Vector3(ARM_MM + 14, 48, 18)),
    move: ({ tilt, position, share }) => {
      turning.rotation.z = tilt * MAX_ANGLE
      // The gear pulls the chain, and the chain turns the wheel above.
      const turn = position / 30
      gearWheel.rotation.z = pulley.rotation.z = -turn
      layLinks(chain, loop, turn * CHAIN.radius)
      arrow.position.y = SCALE.from + long * (1 - share)
    },
  }
}

/**
 * The lever that moves the shelves. It shows the place in the library, and a counter shows the number of the shelf. All
 * inputs move the shelves, so the lever also tilts when the wheel does the work.
 */
export class LeverObject implements Body {
  readonly group = new Group()
  readonly hotspot: Hotspot
  readonly axisY: number
  private readonly model: LeverModel
  private readonly tilt = new Spring(0, 0.012, tokens['motion.settle'])
  private readonly travel: Travel
  private readonly motor: Motor
  /** The furniture that the lever moves. */
  private readonly materials: Materials
  private readonly number: Mesh
  private readonly drum: NumberDrum | null
  /** The height of one shelf. */
  private readonly row: number
  private sheet: TextSheet | null = null
  private count = 0
  private density = 0
  private letters = 0
  private shown = -1
  private pull = 0
  private isTouched = false
  onMove: () => void = () => undefined

  constructor({ materials, room, travels, motor }: BodyParts, build: LeverBuilder) {
    const place: LeverPlace = room.lever
    this.materials = materials
    this.travel = travels.bookcase
    this.motor = motor
    this.axisY = place.y
    this.group.position.set(place.x, place.y, place.z)
    this.model = build(materials, place.top - place.y)
    const { parts, counter, box } = this.model
    const flat = new Set(this.model.flat)
    this.row = room.row
    this.drum = counter.drum ? new NumberDrum(counter.drum, counter.width) : null
    this.number = new Mesh(this.drum?.geometry ?? counter.geometry, materials.counter)
    this.number.receiveShadow = true
    this.group.add(...parts, this.number)
    this.group.traverse((object) => {
      object.castShadow = object !== this.number && !flat.has(object)
      if (flat.has(object)) object.userData[SOLID] = true
      object.receiveShadow = true
    })
    this.hotspot = {
      order: 3,
      box: new Box3(box.min.clone().add(this.group.position), box.max.clone().add(this.group.position)),
      onHover: (isHovered) => {
        this.isTouched = isHovered
        this.motor.start(this.step)
      },
    }
    this.update()
  }

  /** Draws the numbers. @param density pixels for one millimeter */
  print(density: number) {
    const count = this.travel.lastShelf + 1
    if (density === this.density && count === this.count && this.letters === lettersSoFar()) return
    this.letters = lettersSoFar()
    this.density = density
    this.count = count
    this.shown = -1
    const { width, height, tape, ends, size: own } = this.model.counter
    const print = (text: string, size: number, paper: { width: number; height: number }): PaperText => ({ ...paper, ...(tape ? { tape } : {}), text, size, font: 'font.typewriter', lines: 1 })
    const size = tokens['size.label-text'] * 0.86
    // A drum has an empty paper after the last number, because the shelves go a little over their end.
    const texts = this.drum
      ? Array.from({ length: count + 1 }, (_, index) => print(index < count ? String(index + 1) : '', own ?? size, { width, height }))
      : Array.from({ length: count }, (_, index) => print(`${String(index + 1)} / ${String(count)}`, size, { width, height }))
    if (ends) texts.push(...[1, count].map((end) => print(String(end), size * 0.62, { width: ends.width, height: ends.height })))
    const old = this.sheet
    this.sheet = new TextSheet(texts, density)
    this.number.material = this.materials.counterOf('bookcase', this.sheet.texture)
    old?.texture.dispose()
    this.update()
  }

  /** The hand holds the lever, from -1 for up to 1 for down. */
  hold(pull: number) {
    this.pull = Math.max(-1, Math.min(1, pull))
    this.tilt.jump(-this.pull)
    this.travel.drive(Math.abs(this.pull) < 0.08 ? 0 : this.pull)
    this.motor.start(this.step)
  }

  /** The lever springs back to its middle. */
  release() {
    this.pull = 0
    this.travel.drive(0)
    this.motor.start(this.step)
  }

  /** The shelves moved. */
  readonly follow = () => {
    this.motor.start(this.step, true)
  }

  private readonly step = (seconds: number): boolean => {
    if (this.pull === 0) this.tilt.aim(this.travel.speed === 0 && this.isTouched ? TOUCHED : -this.travel.speed)
    const isMoving = this.tilt.step(seconds)
    this.update()
    this.onMove()
    return isMoving
  }

  private update() {
    const { position, limit, shelf } = this.travel
    this.model.move({ tilt: this.tilt.value, position, share: limit > 0 ? Math.min(1, Math.max(0, position / limit)) : 0 })
    const { drum, sheet, count } = this
    if (drum && sheet) drum.turn(position / this.row, (number) => sheet.rectOf(number >= 0 && number < count ? number : count))
    if (drum || shelf === this.shown || !this.sheet) return
    this.shown = shelf
    const rects = this.number.geometry.getAttribute('pictureRect') as BufferAttribute
    const places = this.model.counter.ends ? [shelf, this.count, this.count + 1] : [shelf]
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
      if (object instanceof InstancedMesh) object.dispose()
    })
  }
}

/** A gear with cut teeth, five openings between its spokes, and a small bevel at all edges. */
function cutGear() {
  const teeth = 18
  const outline = Array.from({ length: teeth }, (_, tooth) =>
    [[-0.36, 8.6], [-0.2, 10.6], [0.2, 10.6], [0.36, 8.6]].map(([share = 0, radius = 0]) => {
      const angle = ((tooth + share) / teeth) * Math.PI * 2
      return new Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius)
    }),
  ).flat()
  const shape = new Shape(outline)
  for (let opening = 0; opening < 5; opening++) {
    const middle = (opening / 5) * Math.PI * 2
    const hole = new Path()
    hole.absarc(0, 0, 7, middle - 0.42, middle + 0.42, false)
    hole.absarc(0, 0, 4.6, middle + 0.3, middle - 0.3, true)
    hole.closePath()
    shape.holes.push(hole)
  }
  return new ExtrudeGeometry(shape, { depth: 2, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, bevelSegments: 1, curveSegments: 8 })
}

/** @param build the look of the lever */
export const leverOf = (build: LeverBuilder = buildBrassLever) =>
  defineObject({
    create: (parts) => new LeverObject(parts, build),
    describe: (body, { engine, view }) => {
      if (!body || !engine) return []
      const { room } = engine
      const travel = engine.travels.bookcase
      const plan = planShelving(view, room)
      const rows = room.visibleRows
      const value = travel.shelf
      const last = Math.max(0, plan.rows - rows)
      const names = plan.sections.filter(({ row, start }) => start < value + rows && start + row.boards > value).map(({ row }) => row.name)
      return [
        {
          role: 'slider',
          name: 'lever',
          label: 'Lever of the bookcase',
          hotspot: () => body.hotspot,
          value,
          last,
          valueText: `${String(value + 1)} of ${String(last + 1)}${names.length > 0 ? `: ${names.join(', ')}` : ''}`,
          set: (next) => {
            travel.goTo(next)
          },
          grab: (start) => ({
            move: (point) => {
              body.hold((start.y - point.y) / PULL_MM)
            },
            end: (point, isClick) => {
              body.release()
              // The upper half of the lever is the way up.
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

export const lever = leverOf()
