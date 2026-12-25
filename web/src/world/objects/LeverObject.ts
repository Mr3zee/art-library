import {
  Box3,
  BufferAttribute,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  Path,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type Object3D,
  type PlaneGeometry,
} from 'three'
import { tokens } from '../../design/design.ts'
import type { Area } from '../books/Actor.ts'
import type { Materials } from '../materials/materials.ts'
import { SOLID } from '../solids.ts'
import { Spring, type Motor } from '../springs.ts'
import { planShelving } from '../sections.ts'
import type { Travel } from '../Travel.ts'
import { addFrame, addScrew, at, facing } from './parts.ts'
import { createPaper } from './paperSheet.ts'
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
  /** The size of the lever. The one of the cart is smaller. */
  size: number
}

/** The look of a lever and the motions of its parts. The unit is a millimeter of the lever, and the origin is its axis. */
export interface LeverModel {
  parts: Object3D[]
  /** The parts that lie on other parts. Nobody sees their shadows, so they cost no drawing. */
  flat?: Object3D[]
  /** The number of the shelf is on this paper. */
  counter: { width: number; height: number; geometry: PlaneGeometry; tape?: PaperText['tape'] }
  /** Where the hand finds the lever. */
  box: Box3
  /** @param state `tilt`: from -1 for down to 1 for up. `position`: how far the boards are up, in millimeters. `share`: the place in the library, from 0 to 1 */
  move: (state: { tilt: number; position: number; share: number }) => void
}

/** @param way from the axis to the upper end, in millimeters of the lever. @param size the size of the lever. The one of the cart is smaller */
export type LeverBuilder = (materials: Materials, way: number, size: number, area: Area) => LeverModel

const ARM_MM = 52
const LINK_MM = 5.4
const COUNTER = { width: 40, height: 13 }
/** The way of the hand for the full pull, in millimeters. */
const PULL_MM = 44
export const MAX_ANGLE = 40 * (Math.PI / 180)

/** The brass lever: a chain goes from its gear up the side of the case, and a pointer shows the place on a scale. */
const buildBrassLever: LeverBuilder = (materials, way, size) => {
  const plate = new SolidBuilder()
  plate.plate({ x: -4, y: -46, z: -4, width: 27, height: 92, depth: 3.4, bevel: 1.4, round: 5.5 })
  plate.plate({ x: -1.4, y: -43.2, z: -2, width: 21.8, height: 86.4, depth: 2.2, bevel: 1, round: 3.6, crown: 0.24 })
  for (const [x, y] of [[9.5, 39], [9.5, -39]] as const) addScrew(plate, x, y, 0.4, 2, y)
  // The slot for the arm has a rounded frame with marks for the speed.
  for (const mark of [-2, -1, 0, 1, 2]) {
    const angle = (mark / 2) * MAX_ANGLE
    plate.block({ x: Math.cos(angle) * 25 + 8 - 2, y: Math.sin(angle) * 25 - 0.5, z: -0.4, width: mark === 0 ? 5 : 3, height: 1, depth: 1.4, bevel: 0.3, grain: 'x', seed: 3 })
  }
  plate.add(new TorusGeometry(25, 1.1, 10, 56, 2 * MAX_ANGLE + 0.3), at(8, 0, 0.4).multiply(at(0, 0, 0).makeRotationZ(-MAX_ANGLE - 0.15)))
  // The scale: a flat bar with marks beside the chain, and a wheel at its end.
  plate.block({ x: 10.4, y: 52, z: -3, width: 4.4, height: way - 66, depth: 2, bevel: 0.8, grain: 'y', seed: 4 })
  for (let mark = 0; mark <= 20; mark++) {
    plate.block({ x: 10.4, y: 56 + (mark * (way - 74)) / 20, z: -1.4, width: mark % 5 === 0 ? 4.4 : 2.4, height: 0.7, depth: 0.8, bevel: 0.1, grain: 'x', seed: 5, tint: 0.3 })
  }
  for (const y of [54, way - 17]) plate.block({ x: -3, y, z: -6, width: 18, height: 4, depth: 5, bevel: 1.3, grain: 'x', seed: 6, crown: 0.24 })
  const wheel = new SolidBuilder()
  wheel.add(new TorusGeometry(6, 1.7, 12, 44), at(0, 0, 0))
  wheel.add(new CylinderGeometry(5.4, 5.4, 1.6, 28), facing(0, 0, 0))
  wheel.add(new CylinderGeometry(1.8, 1.8, 6, 16), facing(0, 0, 0))
  for (let spoke = 0; spoke < 5; spoke++) wheel.add(new SphereGeometry(1, 8, 6), at(Math.cos(spoke * 1.2566) * 3.6, Math.sin(spoke * 1.2566) * 3.6, 1), 0.3)
  const pulley = new Mesh(wheel.build(), materials.brass)
  pulley.position.set(2.4, way - 8, 0)

  const gear = new SolidBuilder()
  gear.add(cutGear(), at(0, 0, -1.3))
  const gearWheel = new Mesh(gear.build(), materials.darkBrass)
  gearWheel.position.set(8, 0, 2.4)

  const arm = new SolidBuilder()
  arm.add(turned([[5.9, -2.5], [5.8, -0.6], [5, 0.4], [4.9, 1.8], [4.3, 2.5], [0, 2.7]], 36), facing(0, 0, 0))
  addScrew(arm, 0, 0, 2.6, 2.6, 0.5)
  // A turned rod with a dark wooden grip.
  const rod = turned([[0, 0], [2.6, 0], [2.6, 5], [1.9, 7], [1.7, 25.6], [2.7, 26.8], [2.2, 28], [2.9, 29.2], [2.7, 30.4], [1.8, 31]], 24)
  arm.add(rod, at(0, 0, 0).makeRotationZ(-Math.PI / 2))
  const grip = new SolidBuilder()
  grip.addTurned(
    turned([[0, 30], [2.6, 30.4], [3.6, 32], [3.2, 34.6], [3.9, 38], [4.7, 43], [4.6, 47], [3.4, 50.6], [1.6, 52], [0, 52.3]], 32),
    at(0, 0, 0).makeRotationZ(-Math.PI / 2),
    17,
    0.42,
  )
  const turning = new Group()
  turning.position.set(8, 0, 6)
  turning.add(new Mesh(arm.build(), materials.brass), new Mesh(grip.build(), materials.wood))

  const links = new SolidBuilder()
  const count = Math.ceil((way - 20) / LINK_MM)
  for (let link = 0; link < count; link++) {
    const turned = link % 2 === 0
    // The links of the small lever are only a few pixels large.
    const ring = size < 1 ? new TorusGeometry(1.9, 0.6, 5, 12) : new TorusGeometry(1.9, 0.6, 6, 18)
    links.add(ring, at(2.4 - 6 + 3.6, 12 + link * LINK_MM, 0).multiply(at(0, 0, 0).makeRotationY(turned ? 0 : Math.PI / 2)).multiply(at(0, 0, 0).makeScale(1, 1.75, 1)))
  }
  const chain = new Mesh(links.build(), materials.brass)
  const pointer = new SolidBuilder()
  pointer.block({ x: 8.4, y: -2.6, z: -2.4, width: 8.4, height: 5.2, depth: 4, bevel: 1.4, grain: 'x', seed: 8, crown: 0.24 })
  pointer.add(turned([[0, 0], [2.2, 0], [1.9, 1], [0.9, 3.4], [0, 5.4]], 20, 2), at(17, 0, 0).multiply(at(0, 0, 0).makeRotationZ(-Math.PI / 2)))
  const arrow = new Mesh(pointer.build(), materials.brass)

  // The counter below the lever.
  plate.plate({ x: -4, y: -64, z: -4, width: COUNTER.width + 6, height: COUNTER.height + 5, depth: 4.4, bevel: 1.4, round: 3 })
  addFrame(plate, -2.2, -62.4, 0.2, COUNTER.width + 2.4, COUNTER.height + 1.8, 1.4)
  const number = createPaper(COUNTER.width, COUNTER.height, [0, 0, 0, 0]).translate(COUNTER.width / 2 - 1, -61.6 + COUNTER.height, 0.9)
  return {
    parts: [new Mesh(plate.build(), materials.brass), pulley, gearWheel, turning, chain, arrow],
    counter: { ...COUNTER, geometry: number },
    box: new Box3(new Vector3(-6, -66, -6 / size), new Vector3(ARM_MM + 14, 48, 12 / size)),
    move: ({ tilt, position, share }) => {
      turning.rotation.z = tilt * MAX_ANGLE
      gearWheel.rotation.z = -position / (30 * size)
      chain.position.y = MathUtils.euclideanModulo(position * 0.35, LINK_MM * 2) - LINK_MM
      arrow.position.y = 56 + (way - 74) * (1 - share)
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
  private readonly place: LeverPlace
  /** The furniture that the lever moves. */
  private readonly furniture: Area
  private readonly materials: Materials
  private readonly number: Mesh<PlaneGeometry>
  private sheet: TextSheet | null = null
  private count = 0
  private density = 0
  private shown = -1
  private pull = 0
  onMove: () => void = () => undefined

  constructor({ materials, room, travels, motor }: BodyParts, area: Area, build: LeverBuilder) {
    const place: LeverPlace = area === 'cart' ? room.cartLever : room.lever
    this.furniture = area
    this.materials = materials
    this.place = place
    this.travel = travels[area]
    this.motor = motor
    this.axisY = place.y
    const { size } = place
    this.group.position.set(place.x, place.y, place.z)
    this.group.scale.setScalar(size)
    this.model = build(materials, (place.top - place.y) / size, size, area)
    const { parts, counter, box } = this.model
    const flat = new Set(this.model.flat)
    this.number = new Mesh(counter.geometry, area === 'cart' ? materials.cartCounter : materials.counter)
    this.number.receiveShadow = true
    this.group.add(...parts, this.number)
    this.group.traverse((object) => {
      object.castShadow = object !== this.number && !flat.has(object)
      if (flat.has(object)) object.userData[SOLID] = true
      object.receiveShadow = true
    })
    this.hotspot = {
      order: 3,
      box: new Box3(box.min.clone().multiplyScalar(size).add(this.group.position), box.max.clone().multiplyScalar(size).add(this.group.position)),
      onHover: (isHovered) => {
        if (isHovered && this.pull === 0) this.tilt.push(1.1)
        this.motor.start(this.step, true)
      },
    }
    this.update()
  }

  /** Draws the numbers. @param density pixels for one millimeter */
  print(density: number) {
    const count = this.travel.lastShelf + 1
    if (density === this.density && count === this.count) return
    this.density = density
    this.count = count
    this.shown = -1
    const { width, height, tape } = this.model.counter
    const texts = Array.from({ length: count }, (_, index): PaperText => ({
      width,
      height,
      ...(tape ? { tape } : {}),
      text: `${String(index + 1)} / ${String(count)}`,
      size: tokens['size.label-text'] * 0.86,
      font: 'font.typewriter',
      lines: 1,
    }))
    const old = this.sheet
    this.sheet = new TextSheet(texts, density * this.place.size)
    // Each lever has its own numbers.
    this.number.material = this.materials.counterOf(this.furniture, this.sheet.texture)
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
    if (this.pull === 0) this.tilt.aim(-this.travel.speed)
    const isMoving = this.tilt.step(seconds)
    this.update()
    this.onMove()
    return isMoving
  }

  private update() {
    const { position, limit, shelf } = this.travel
    this.model.move({ tilt: this.tilt.value, position, share: limit > 0 ? Math.min(1, Math.max(0, position / limit)) : 0 })
    if (shelf === this.shown || !this.sheet) return
    this.shown = shelf
    const rects = this.number.geometry.getAttribute('pictureRect') as BufferAttribute
    const rect = this.sheet.rectOf(shelf)
    for (let index = 0; index < rects.count; index++) rects.setXYZW(index, ...rect)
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
export const leverOf = (area: Area, build: LeverBuilder = buildBrassLever) =>
  defineObject({
    create: (parts) => new LeverObject(parts, area, build),
    describe: (body, { engine, view }) => {
      if (!body || !engine) return []
      const { room } = engine
      const travel = engine.travels[area]
      const isCart = area === 'cart'
      const plan = planShelving(view, room)
      const rows = isCart ? room.cart.rows : room.visibleRows
      const value = travel.shelf
      const last = Math.max(0, (isCart ? view.cart.boards : plan.rows) - rows)
      const names = isCart ? [] : plan.sections.filter(({ row, start }) => start < value + rows && start + row.boards > value).map(({ row }) => row.name)
      return [
        {
          role: 'slider',
          name: isCart ? 'cart-lever' : 'lever',
          label: isCart ? 'Lever of the cart' : 'Lever of the bookcase',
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

export const lever = leverOf('bookcase')
export const cartLever = leverOf('cart')
