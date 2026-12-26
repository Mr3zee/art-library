import { BufferGeometry, CircleGeometry, Group, Mesh, PlaneGeometry, RingGeometry, SphereGeometry, Vector3, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import { LENS } from '../CameraRig.ts'
import type { Materials } from '../materials/materials.ts'
import { at } from '../objects/parts.ts'
import { addKnot, addString, buildLoop, hangOf, KNOT, RING, RING_MIDDLE, STRING_MM } from '../objects/ringForm.ts'
import { labelPaper } from '../objects/labelForm.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { SheetCrop } from '../objects/paperSheet.ts'
import { SOLID } from '../solids.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { Spring, type Motor } from '../springs.ts'
import { FAN, type FanPlan } from './fan.ts'
import { createPaperSheet } from './Sheet3D.ts'
import { seedOf } from './tearLine.ts'
import { buildTornHalf, poseOfHalf } from './tornLabel.ts'

/** The halves of a torn label come nearer to the reader on this part of the way to the eye, so they leave the window in front of the floor. */
const NEAR = 0.36
/** The soft shadow of a half is so much larger than the paper, in millimeters. */
const SOFT = 5
/** The strings let a torn label go in this time, in seconds. */
const LETS_GO = 0.12
const CHOSEN_Z = 3
const LABEL_Z = 3
/** The labels open after this part of the way from the wall, so they don't touch the furniture. */
const OPENS_AT = 0.35

/** What the text of a label does: the same as its paper. All numbers are CSS pixels, from the left upper corner of the fan. */
export interface LabelPose {
  id: string
  half: 'left' | 'right' | null
  left: number
  top: number
  /** The size on the window: a half that falls comes nearer. */
  scale: number
  /** Clockwise, in radians, around the left end of a label or the middle of a half. */
  angle: number
  /** The height on the window of a half that leans, in parts of its height. */
  flat: number
  /** How far the ends of a bent half are below its middle on the window, in CSS pixels before `scale`. */
  curve: number
  /** The height of the label, in parts of its height in the fan. */
  tall: number
  /** From 0 on the wall to 1 in front of the reader. */
  open: number
  isFront: boolean
}

interface Label {
  id: string
  group: Group
  whole: readonly Object3D[]
  halves: readonly [Mesh, Mesh]
  x: Spring
  y: Spring
  loose: Spring
  near: Spring
  index: number
  /** The time since the tear in seconds, or `null`. */
  torn: number | null
  dispose: () => void
}

/** The distance of a hole from the edges of a label and of the tag, in millimeters: outside of the words. */
const HOLE = 3
/** A hole near the upper edge of a label, with a ring of strong paper. */
const EYE = { below: 3, hole: 0.85, ring: 1.75 }

/** The ring of old labels in front of the reader. The strings go through the holes of the labels down to the tag, and the text on each one takes the pose of its paper. */
export class LabelFan3D {
  readonly group = new Group()
  private readonly materials: Materials
  private readonly motor: Motor
  private readonly labels = new Map<string, Label>()
  private readonly twine: Mesh
  private readonly brass: Mesh
  /** The soft shadow of the ring. The ring is far in front of the wall, so a real one would be a second ring beside it. */
  private readonly ringShade: Mesh
  private readonly tag = new Group()
  private readonly tagSheet: ReturnType<typeof createPaperSheet>
  private readonly tagCrop: SheetCrop
  private readonly strings: Mesh
  private strung = ''
  private isEmpty = false
  private plan: FanPlan
  private readonly unit: number
  private way = 0
  private isFirst = true
  /** Moves the texts. */
  onPose: (poses: readonly LabelPose[]) => void = () => undefined
  onTornGone: (id: string) => void = () => undefined
  onChange: () => void = () => undefined

  constructor(materials: Materials, motor: Motor, plan: FanPlan, unit: number) {
    this.materials = materials
    this.motor = motor
    this.plan = plan
    this.unit = unit
    const width = plan.rect.width / unit
    const top = plan.rect.height / unit / 2
    const loop = buildLoop(width, [])
    this.brass = new Mesh(loop.brass, materials.brass)
    this.twine = new Mesh(loop.twine, materials.twine)
    this.ringShade = new Mesh(createRingShade(), materials.shade)
    this.strings = new Mesh(new BufferGeometry(), materials.twine)
    for (const mesh of [this.brass, this.ringShade, this.twine]) mesh.position.y = top
    for (const mesh of [this.brass, this.twine, this.strings]) {
      mesh.receiveShadow = true
      mesh.userData[SOLID] = true
    }
    this.tagSheet = createPaperSheet(materials, plan.tag.width / unit, plan.tag.height / unit)
    this.tag.add(...this.tagSheet.parts)
    this.tagCrop = new SheetCrop(this.tagSheet.sheet.geometry)
    for (const part of this.tagSheet.parts) part.position.y = -plan.tag.height / unit / 2
    this.tag.position.set((plan.tag.left + plan.tag.width / 2) / unit - width / 2, top - plan.tag.top / unit, 0)
    this.group.add(this.ringShade, this.brass, this.twine, this.strings, this.tag)
  }

  /** @param ids the newest label first */
  setLabels(ids: readonly string[], chosenId: string | null, looseId: string | null) {
    for (const [id, label] of this.labels) if (!ids.includes(id) && label.torn === null) this.remove(label)
    const loose = this.plan.cells[looseId === null ? -1 : ids.indexOf(looseId)]
    ids.forEach((id, index) => {
      const place = this.plan.cells[index] ?? { left: 0, top: 0 }
      const isBelow = loose !== undefined && place.left === loose.left && place.top > loose.top
      const cell = { left: place.left, top: place.top + (isBelow ? FAN.sag : 0) }
      const label = this.labels.get(id) ?? this.create(id, cell)
      label.index = index
      label.x.aim(cell.left)
      label.y.aim(cell.top)
      label.loose.aim(id === looseId ? 1 : 0)
      label.near.aim(id === chosenId ? 1 : 0)
    })
    this.isFirst = false
    this.motor.start(this.step)
    this.place()
  }

  private create(id: string, cell: { left: number; top: number }): Label {
    const { width, height } = this.plan.label
    const [wide, tall] = [width / this.unit, height / this.unit]
    const sheet = createPaperSheet(this.materials, wide, tall, this.materials.lowCard)
    const halfShade = new PlaneGeometry(wide / 2 + SOFT, tall + SOFT, 12)
    const shadePoints = halfShade.getAttribute('position')
    // It has the bend of its paper.
    for (let index = 0; index < shadePoints.count; index++) shadePoints.setZ(index, (shadePoints.getX(index) / (wide / 4)) ** 2)
    halfShade.translate(-0.4, -1.4, -0.2)
    const half = (side: 'left' | 'right') => {
      const paper = new Mesh(buildTornHalf(wide, tall, side, seedOf(id)), this.materials.lowCard)
      paper.receiveShadow = true
      paper.userData[SOLID] = true
      paper.visible = false
      // The wall is far behind the ring, so a real shadow would be a strip beside the paper.
      paper.add(new Mesh(halfShade, this.materials.shade))
      return paper
    }
    const [left, right] = [half('left'), half('right')]
    const group = new Group()
    // The origin is the left end of the label.
    for (const part of sheet.parts) part.position.x = wide / 2
    const eyes = new SolidBuilder()
    for (const x of [HOLE, wide - HOLE]) {
      eyes.add(new CircleGeometry(EYE.ring, 28), at(x, tall / 2 - EYE.below, 0.03), 0.88)
      eyes.add(new CircleGeometry(EYE.hole, 24), at(x, tall / 2 - EYE.below, 0.06), 0.3)
    }
    const holes = new Mesh(eyes.build(), this.materials.lowCard)
    group.add(...sheet.parts, holes, left, right)
    this.group.add(group)
    const label: Label = {
      id, group, whole: [...sheet.parts, holes], halves: [left, right], index: 0, torn: null,
      x: new Spring(cell.left, 0.1, tokens['motion.settle']), y: new Spring(cell.top, 0.1, tokens['motion.settle']),
      loose: new Spring(0, 0.002, tokens['motion.swing']), near: new Spring(this.isFirst ? 1 : 0, 0.01, tokens['motion.settle']),
      dispose: () => {
        sheet.dispose()
        for (const { geometry } of [holes, left, right]) geometry.dispose()
        halfShade.dispose()
      },
    }
    this.labels.set(id, label)
    return label
  }

  private remove(label: Label) {
    this.labels.delete(label.id)
    this.group.remove(label.group)
    label.dispose()
  }

  /** The label breaks in the middle, and its halves fall out of the window. */
  tear(id: string) {
    const label = this.labels.get(id)
    if (!label || label.torn !== null) return
    label.torn = 0
    for (const part of label.whole) part.visible = false
    for (const half of label.halves) half.visible = true
    this.motor.start(this.step)
  }

  /** Nothing hangs on the ring anymore, so it leaves with its strings and its tag as it is. */
  setEmpty(isEmpty: boolean) {
    this.isEmpty = isEmpty
  }

  setWay(way: number) {
    if (this.isEmpty) return
    this.way = way
    this.place()
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    // The other labels close the gap after the halves are gone.
    const isTearing = [...this.labels.values()].some(({ torn }) => torn !== null)
    for (const label of [...this.labels.values()]) {
      for (const spring of [...(isTearing ? [] : [label.x, label.y]), label.loose, label.near]) isMoving = spring.step(seconds) || isMoving
      if (label.torn === null) continue
      isMoving = true
      label.torn += seconds
      const { rect, label: size } = this.plan
      // The halves turn, so their corners reach farther than the height of the label.
      const top = rect.top + label.y.value - size.width / 2
      const down = Math.min(poseOfHalf('left', label.torn).y, poseOfHalf('right', label.torn).y)
      if (top + down < window.innerHeight) continue
      this.remove(label)
      this.onTornGone(label.id)
    }
    this.place()
    this.onChange()
    return isMoving
  }

  private place() {
    const { plan, unit } = this
    const open = Math.max(0, Math.min(1, (this.way - OPENS_AT) / (1 - OPENS_AT)))
    const { rect, label: size } = plan
    const paper = labelPaper()
    const own = paper.width * unit
    this.twine.scale.x = own / rect.width + (1 - own / rect.width) * open
    this.tag.visible = open > 0.01
    // The tag slides down from behind the labels, and its words ride on it, see `papers.css`.
    const tall = plan.tag.height / unit
    this.tag.position.y = rect.height / unit / 2 - plan.tag.top / unit + (1 - open) * tall
    this.tagCrop.show(-Infinity, tall / 2 - (1 - open) * tall)
    const { shade } = this.tagSheet
    shade.scale.y = Math.max(0.001, open)
    shade.position.y = -tall + (tall * open) / 2
    const mix = (from: number, to: number) => from + (to - from) * open
    const poses: LabelPose[] = []
    for (const label of this.labels.values()) {
      const { low, deep } = hangOf(label.index)
      const tall = mix((paper.height * unit) / size.height, 1)
      const left = mix((rect.width - size.width) / 2, label.x.value)
      const middle = mix((-RING.label + low) * unit, label.y.value + size.height / 2)
      // A loose label hangs from its left end only.
      const angle = label.loose.value * Math.asin(FAN.sag / size.width)
      label.group.scale.set(1, tall, 1)
      label.group.rotation.z = -angle
      label.group.position.set((left - rect.width / 2) / unit, (rect.height / 2 - middle) / unit, mix(5.2 - deep, LABEL_Z + label.near.value * CHOSEN_Z))
      const pose = { id: label.id, open, tall, scale: 1, flat: 1, curve: 0, isFront: label.index === 0 }
      if (label.torn === null) {
        poses.push({ ...pose, half: null, left, top: middle - size.height / 2, angle })
        continue
      }
      const { torn } = label
      const way = Math.max(1, window.innerHeight - rect.top)
      label.halves.forEach((half, index) => {
        const side = index === 0 ? 'left' : 'right'
        const share = index === 0 ? 0.25 : 0.75
        const { x, y, angle: turn, tilt, bend } = poseOfHalf(side, torn)
        const near = Math.min(1, y / way) * NEAR
        const scale = 1 / (1 - near)
        /** The place on the window of a point that comes nearer to the eye. */
        const seen = (value: number, start: number, all: number) => all / 2 + (start + value - all / 2) * scale - start
        const along = size.width * share + x
        half.position.set(along / unit, -y / unit, 1 + (near * window.innerHeight) / 2 / LENS / unit)
        half.rotation.set(tilt, 0, -turn, 'ZXY')
        half.scale.z = bend
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
        poses.push({
          ...pose,
          half: side,
          left: seen(left + along * cos - y * sin, rect.left, window.innerWidth) - size.width * share,
          top: seen(middle + along * sin + y * cos, rect.top, window.innerHeight) - size.height / 2,
          angle: angle + turn,
          scale,
          flat: Math.cos(tilt),
          curve: bend * unit * Math.sin(tilt),
        })
      })
    }
    this.tie(open)
    this.onPose(poses)
  }

  /**
   * The strings go from the knot below the ring into the holes of the first label. Behind it, they go on to the next label, and at last to the tag. A
   * label that is loose or torn lets them go, and they are straight there.
   */
  private tie(open: number) {
    const { plan, unit } = this
    const all = [...this.labels.values()].sort((one, other) => one.index - other.index)
    const columns = [...new Set(plan.cells.map(({ left }) => left))]
    const knot = new Vector3(0, plan.rect.height / unit / 2 + KNOT, STRING_MM)
    const [tagHalf, tagTop] = [plan.tag.width / unit / 2 - HOLE, this.tag.position.y - HOLE]
    const ways = columns.flatMap((column, number) => ([-1, 1] as const).map((side) => {
      const points: { front: Vector3; back: Vector3; free: number }[] = []
      for (const label of all) {
        if ((plan.cells[label.index]?.left ?? 0) !== column) continue
        const { group: { position, rotation, scale } } = label
        const [x, y] = [side === -1 ? HOLE : plan.label.width / unit - HOLE, (plan.label.height / unit / 2 - EYE.below) * scale.y]
        const [cos, sin] = [Math.cos(rotation.z), Math.sin(rotation.z)]
        const hole = new Vector3(position.x + x * cos - y * sin, position.y + x * sin + y * cos, position.z)
        const torn = label.torn === null ? 0 : Math.min(1, label.torn / LETS_GO)
        points.push({ front: hole.clone().setZ(hole.z + STRING_MM), back: hole.setZ(hole.z - 1.2), free: Math.max(torn, side === 1 ? Math.min(1, label.loose.value * 5) : 0) })
      }
      // Two columns hold the tag with their inner strings.
      const holdsTag = open > 0.01 && (columns.length === 1 || side === (number === 0 ? 1 : -1))
      const end = new Vector3((columns.length === 1 ? side : number === 0 ? -1 : 1) * tagHalf, tagTop, STRING_MM)
      return { points, end: holdsTag ? end : null }
    }))
    const key = JSON.stringify(ways, (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 100) : value))
    if (key === this.strung) return
    this.strung = key
    const twine = new SolidBuilder()
    for (const { points, end } of ways) {
      let from = knot
      points.forEach(({ front, back, free }, index) => {
        const next = points[index + 1]?.front ?? end
        const straight = next ? from.clone().lerp(next, Math.max(0, Math.min(1, (from.y - front.y) / Math.max(0.01, from.y - next.y)))) : null
        // Without a label below it, the end of a loose string stays where the hole was.
        const to = straight ? front.clone().lerp(straight, free) : front
        // The string lies on the front of the label, so it goes over the upper edge.
        const above = Math.min(1, (EYE.below + 0.2) / Math.max(0.01, from.y - to.y))
        const edge = to.clone().lerp(from, above).setZ(to.z)
        const over = edge.clone().lerp(to.clone().lerp(from, above), free)
        addString(twine, from, over)
        twine.add(new SphereGeometry(STRING_MM, 10, 8), at(over.x, over.y, over.z))
        addString(twine, over, to)
        if (free === 0) addKnot(twine, front.x, front.y, front.z - STRING_MM)
        from = back.clone().lerp(to, free)
      })
      if (!end) continue
      addString(twine, from, end)
      addKnot(twine, end.x, end.y, 0)
    }
    this.strings.geometry.dispose()
    this.strings.geometry = twine.build()
  }

  dispose() {
    this.motor.stop(this.step)
    for (const label of [...this.labels.values()]) this.remove(label)
    for (const mesh of [this.brass, this.ringShade, this.twine, this.strings]) mesh.geometry.dispose()
    this.tagSheet.dispose()
  }
}

/** A soft ring behind the brass one, a little lower and to the left, away from the lamp. */
function createRingShade(): BufferGeometry {
  const rings = [-1, 1].map((side) => {
    const [middle, end] = [RING.radius, RING.radius + side * 2.4]
    const ring = new RingGeometry(Math.min(middle, end), Math.max(middle, end), 48, 1)
    const [point, uv] = [ring.getAttribute('position'), ring.getAttribute('uv')]
    // The shade is soft in the outer 7% of its picture, see `createShadeMaterial`.
    for (let index = 0; index < point.count; index++) uv.setXY(index, 0.5, Math.abs(Math.hypot(point.getX(index), point.getY(index)) - middle) < 0.1 ? 0.07 : 0)
    return ring.translate(-0.6, RING_MIDDLE - 1.3, -0.6)
  })
  const geometry = joinGeometries(rings)
  for (const ring of rings) ring.dispose()
  return geometry
}
