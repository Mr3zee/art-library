import { CylinderGeometry, Group, Mesh, type Object3D } from 'three'
import { tokens } from '../../design/design.ts'
import { LENS } from '../CameraRig.ts'
import type { Materials } from '../materials/materials.ts'
import { at } from '../objects/parts.ts'
import { addKnot, buildLoop, hangOf, RING, THREAD_MM, threadAt } from '../objects/ringForm.ts'
import { labelPaper } from '../objects/labelForm.ts'
import { SheetCrop } from '../objects/paperSheet.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { Spring, type Motor } from '../springs.ts'
import { FAN, type FanPlan } from './fan.ts'
import { createPaperSheet } from './Sheet3D.ts'

/**
 * The two halves of a torn label fall, in CSS pixels and seconds. They come nearer to the reader on this part of the way to the eye, so they leave
 * the window in front of the floor.
 */
const FALL = { gravity: 2600, push: 160, turn: 2.6, near: 0.36 }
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
  halves: readonly [Group, Group]
  x: Spring
  y: Spring
  loose: Spring
  near: Spring
  index: number
  /** The time since the tear in seconds, or `null`. */
  torn: number | null
  dispose: () => void
}

/** The distance of a hole from the edge of the tag, in millimeters: outside of the words. */
const HOLE = 3

/** The ring of old labels in front of the reader. The labels slide on two threads, and the text on each one takes the pose of its paper. */
export class LabelFan3D {
  readonly group = new Group()
  private readonly materials: Materials
  private readonly motor: Motor
  private readonly labels = new Map<string, Label>()
  private readonly twine: Mesh
  private readonly brass: Mesh
  private readonly tag = new Group()
  private readonly tagSheet: ReturnType<typeof createPaperSheet>
  private readonly tagCrop: SheetCrop
  private readonly threads: Mesh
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
    const loop = buildLoop(width)
    this.brass = new Mesh(loop.brass, materials.brass)
    this.twine = new Mesh(loop.twine, materials.twine)
    for (const mesh of [this.brass, this.twine]) {
      mesh.position.y = top
      mesh.castShadow = true
    }
    const threads = new SolidBuilder()
    const lefts = [...new Set(plan.cells.map(({ left }) => left))]
    const reach = width / 2 - 5
    for (const left of lefts) {
      for (const x of [left / unit - width / 2 + HOLE, (left + plan.label.width) / unit - width / 2 - HOLE]) {
        const from = threadAt(Math.abs(x) / reach)
        const to = -(plan.tag.top / unit) - 3
        threads.add(new CylinderGeometry(THREAD_MM, THREAD_MM, from - to, 10), at(x, (from + to) / 2, 1.6))
        addKnot(threads, x, to, 0)
      }
    }
    this.threads = new Mesh(threads.build(), materials.twine)
    this.threads.position.y = top
    this.tagSheet = createPaperSheet(materials, plan.tag.width / unit, plan.tag.height / unit)
    this.tag.add(...this.tagSheet.parts)
    this.tagCrop = new SheetCrop(this.tagSheet.sheet.geometry)
    for (const part of this.tagSheet.parts) part.position.y = -plan.tag.height / unit / 2
    this.tag.position.set((plan.tag.left + plan.tag.width / 2) / unit - width / 2, top - plan.tag.top / unit, 0)
    this.group.add(this.brass, this.twine, this.threads, this.tag)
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
    const half = () => {
      const paper = createPaperSheet(this.materials, wide / 2, tall, this.materials.lowCard)
      const group = new Group()
      group.add(...paper.parts)
      group.visible = false
      return { group, dispose: paper.dispose }
    }
    const [left, right] = [half(), half()]
    const group = new Group()
    // The origin is the left end of the label.
    for (const part of sheet.parts) part.position.x = wide / 2
    group.add(...sheet.parts, left.group, right.group)
    this.group.add(group)
    const label: Label = {
      id, group, whole: sheet.parts, halves: [left.group, right.group], index: 0, torn: null,
      x: new Spring(cell.left, 0.1, tokens['motion.settle']), y: new Spring(cell.top, 0.1, tokens['motion.settle']),
      loose: new Spring(0, 0.002, tokens['motion.swing']), near: new Spring(this.isFirst ? 1 : 0, 0.01, tokens['motion.settle']),
      dispose: () => {
        sheet.dispose()
        left.dispose()
        right.dispose()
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

  setWay(way: number) {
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
      if (top + (FALL.gravity * label.torn * label.torn) / 2 < window.innerHeight) continue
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
    this.threads.visible = this.tag.visible = open > 0.01
    this.threads.scale.y = Math.max(0.001, open)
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
      const pose = { id: label.id, open, tall, scale: 1, isFront: label.index === 0 }
      if (label.torn === null) {
        poses.push({ ...pose, half: null, left, top: middle - size.height / 2, angle })
        continue
      }
      const { torn } = label
      const seconds = Math.sqrt((2 * (window.innerHeight - rect.top)) / FALL.gravity)
      const near = Math.min(1, torn / seconds) * FALL.near
      const scale = 1 / (1 - near)
      const depth = (near * window.innerHeight) / 2 / LENS / unit
      /** The place on the window of a point that comes nearer to the eye. */
      const seen = (value: number, start: number, all: number) => all / 2 + (start + value - all / 2) * scale - start
      label.halves.forEach((half, index) => {
        const side = index === 0 ? -1 : 1
        const along = size.width * (index === 0 ? 0.25 : 0.75) + side * FALL.push * torn
        const down = (FALL.gravity * torn * torn) / 2
        const turn = side * FALL.turn * torn
        half.position.set(along / unit, -down / unit, 4 + depth)
        half.rotation.z = -turn
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
        poses.push({
          ...pose,
          half: index === 0 ? 'left' : 'right',
          left: seen(left + along * cos - down * sin, rect.left, window.innerWidth) - size.width * (index === 0 ? 0.25 : 0.75),
          top: seen(middle + along * sin + down * cos, rect.top, window.innerHeight) - size.height / 2,
          angle: angle + turn,
          scale,
        })
      })
    }
    this.onPose(poses)
  }

  dispose() {
    this.motor.stop(this.step)
    for (const label of [...this.labels.values()]) this.remove(label)
    for (const mesh of [this.brass, this.twine, this.threads]) mesh.geometry.dispose()
    this.tagSheet.dispose()
  }
}
