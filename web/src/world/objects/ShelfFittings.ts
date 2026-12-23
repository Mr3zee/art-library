import type { RowView } from 'art-library-client'
import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, type BufferGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import type { Materials } from '../materials/materials.ts'
import type { Room } from '../room.ts'
import type { Section } from '../sections.ts'
import { Spring, type Motor } from '../springs.ts'
import { addFrame, addKnob, addScrew } from './furniture.ts'
import { defineObject, type Body, type BodyParts } from './RoomObject.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, type PaperText } from './TextSheet.ts'

const MAX_LABELS = 512
const MAX_DOORS = 256

function instances(geometry: BufferGeometry, material: Material, count: number, shadow: Material | null) {
  const mesh = new InstancedMesh(geometry, material, count)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  if (shadow) {
    mesh.castShadow = true
    mesh.customDepthMaterial = shadow
  }
  return mesh
}

interface Label {
  picture: number
  x: number
  y: Spring
}

/**
 * The brass holders with the names of the shelves. When a shelf gets one more board, the labels below it move down with
 * their boards.
 */
export class ShelfLabels implements Body {
  readonly group = new Group()
  readonly area = 'bookcase'
  private readonly brass: InstancedMesh
  private readonly paper: InstancedMesh
  private readonly rects = new InstancedBufferAttribute(new Float32Array(MAX_LABELS * 4), 4)
  private labels = new Map<string, Label>()
  private sheet: TextSheet | null = null
  private names = ''
  private readonly materials: Materials
  private readonly room: Room
  private readonly motor: Motor
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.materials = materials
    this.room = room
    this.motor = motor
    const { width, height } = labelSize()
    this.brass = instances(buildHolder(), materials.shelfBrass, MAX_LABELS, materials.shelfShadow.bookcase)
    const paper = new PlaneGeometry(width - HOLDER_SIDE * 2 + 1, height - 2).translate(0, 0, 0.8)
    paper.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(MAX_LABELS).fill(1), 1))
    paper.setAttribute('pictureRect', this.rects)
    this.paper = instances(paper, materials.label, MAX_LABELS, null)
    this.group.add(this.brass, this.paper)
  }

  /** @param density pixels for one millimeter */
  arrange(sections: readonly Section[], rows: readonly RowView[], density: number) {
    const names = JSON.stringify([density, rows.map((row) => row.name)])
    if (names !== this.names) {
      this.names = names
      this.sheet?.texture.dispose()
      const { width, height } = labelSize()
      this.sheet = new TextSheet(
        rows.map((row): PaperText => ({ text: row.name, width: width - HOLDER_SIDE * 2 + 1, height: height - 2, size: tokens['size.label-text'] * 1.12, font: 'font.label', lines: 1 })),
        density,
      )
      this.materials.label.map = this.sheet.texture
      this.materials.label.needsUpdate = true
    }
    const before = this.labels
    this.labels = new Map()
    const { bays, row: height, plank, visibleRows } = this.room
    for (const { row, bay, start } of sections) {
      const place = bays[bay]
      if (!place) continue
      // A long shelf has more than one label, so one of them is always visible.
      for (let board = 0; board < row.boards; board += visibleRows) {
        const key = `${row.id} ${String(board)}`
        const y = -(start + board + 1) * height + plank * 0.45
        const label = before.get(key) ?? { picture: 0, x: 0, y: new Spring(y, 0.1, tokens['motion.settle']) }
        label.picture = rows.indexOf(row)
        label.x = (place.left + place.right) / 2
        label.y.aim(y)
        this.labels.set(key, label)
      }
    }
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    let index = 0
    const matrix = new Matrix4()
    for (const label of this.labels.values()) {
      if (index === MAX_LABELS) break
      isMoving = label.y.step(seconds) || isMoving
      matrix.makeTranslation(label.x, label.y.value, 0.2)
      this.brass.setMatrixAt(index, matrix)
      this.paper.setMatrixAt(index, matrix)
      this.rects.setXYZW(index, ...(this.sheet?.rectOf(label.picture) ?? [0, 0, 0, 0]))
      index++
    }
    for (const mesh of [this.brass, this.paper]) {
      mesh.count = index
      mesh.instanceMatrix.needsUpdate = true
    }
    this.rects.needsUpdate = true
    this.onMove()
    return isMoving
  }

  /** The places of the labels in the scrolled boards, for the tests. */
  get visible() {
    return [...this.labels.entries()].map(([key, { x, y }]) => ({ key, x, y: y.value, ...labelSize() }))
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    for (const mesh of [this.brass, this.paper]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

const HOLDER_SIDE = 9

function labelSize() {
  return { width: tokens['size.label-width'] + 18, height: Math.min(tokens['size.plank'] * 0.78, 17) }
}

/** The holder with the middle of its back at the origin. */
function buildHolder(): BufferGeometry {
  const brass = new SolidBuilder()
  const { width, height } = labelSize()
  addFrame(brass, -width / 2 + HOLDER_SIDE - 1, -height / 2, 0, width - 2 * HOLDER_SIDE + 2, height, 1.6)
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - HOLDER_SIDE / 2)
    brass.block({ x: x - HOLDER_SIDE / 2, y: -height / 2 + 1.4, z: 0, width: HOLDER_SIDE, height: height - 2.8, depth: 1.5, bevel: 0.6, grain: 'x', seed: 3 })
    addScrew(brass, x, 0, 1.4, 2, side * 0.6)
  }
  return brass.build()
}

interface Cabinet {
  bay: number
  board: number
  rows: number
  /** From 0 for closed doors to 1 for open ones. */
  open: Spring
  isLeaving: boolean
}

/** Pairs of doors close the free space below the last shelf of a bay. They open when a shelf needs the space. */
export class CabinetDoors implements Body {
  readonly group = new Group()
  readonly area = 'bookcase'
  private readonly wood: readonly [InstancedMesh, InstancedMesh]
  private readonly brass: readonly [InstancedMesh, InstancedMesh]
  private cabinets = new Map<string, Cabinet>()
  private readonly room: Room
  private readonly motor: Motor
  private hasPlan = false
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.room = room
    this.motor = motor
    const shadow = materials.shelfShadow.bookcase
    const leaves = [buildLeaf(room, 1), buildLeaf(room, 2)] as const
    const mesh = (geometry: BufferGeometry, material: Material) => instances(geometry, material, MAX_DOORS, shadow)
    this.wood = [mesh(leaves[0].wood, materials.shelfWood.bookcase), mesh(leaves[1].wood, materials.shelfWood.bookcase)]
    this.brass = [mesh(leaves[0].brass, materials.shelfBrass), mesh(leaves[1].brass, materials.shelfBrass)]
    this.group.add(...this.wood, ...this.brass)
  }

  /** @param ends the first free board of each bay @param rows the number of the boards of the highest bay */
  arrange(ends: readonly number[], rows: number) {
    const wanted = new Map<string, Omit<Cabinet, 'open' | 'isLeaving'>>()
    for (const [bay, end] of ends.entries()) {
      for (let board = rows; board > end; board -= 2) {
        // From the bottom, so doors that stay don't change.
        const height = Math.min(2, board - end)
        wanted.set([bay, rows - board, height].join(), { bay, board: board - height, rows: height })
      }
    }
    for (const [key, cabinet] of this.cabinets) {
      const next = wanted.get(key)
      if (next) Object.assign(cabinet, next)
      else {
        cabinet.isLeaving = true
        cabinet.open.aim(1)
      }
      if (next) wanted.delete(key)
    }
    for (const [key, cabinet] of wanted) {
      const open = new Spring(this.hasPlan ? 1 : 0, 0.002, { duration: tokens['motion.turn'] / 1000, bounce: 0 })
      open.aim(0)
      this.cabinets.set(key, { ...cabinet, open, isLeaving: false })
    }
    this.hasPlan = true
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    const counts = [0, 0]
    const matrix = new Matrix4()
    const turn = new Matrix4()
    for (const [key, cabinet] of this.cabinets) {
      isMoving = cabinet.open.step(seconds) || isMoving
      if (cabinet.isLeaving && cabinet.open.value > 0.99) {
        this.cabinets.delete(key)
        continue
      }
      const bay = this.room.bays[cabinet.bay]
      const kind = cabinet.rows - 1
      if (!bay) continue
      const y = -(cabinet.board + cabinet.rows) * this.room.row + this.room.plank
      // An open door is thin for the reader, and at the end it is gone.
      const angle = cabinet.open.value * 1.62
      const size = 1 - Math.max(0, cabinet.open.value - 0.75) * 4
      for (const side of [0, 1]) {
        matrix.makeTranslation(side === 0 ? bay.left + 0.6 : bay.right - 0.6, y, 0)
        matrix.multiply(turn.makeRotationY(side === 0 ? -angle : angle))
        matrix.multiply(turn.makeScale(1, Math.max(0.0001, size), 1))
        const index = counts[kind] ?? 0
        const leaf = leafSize(this.room, cabinet.rows)
        // The wood of the right leaf has its hinge at the other end. Its brass makes a half turn, so the knob is at the
        // side of the other leaf.
        if (side === 1) matrix.multiply(turn.makeTranslation(-leaf.width, 0, 0))
        this.wood[kind as 0 | 1].setMatrixAt(index, matrix)
        if (side === 1) matrix.multiply(turn.makeRotationZ(Math.PI).setPosition(leaf.width, leaf.height, 0))
        this.brass[kind as 0 | 1].setMatrixAt(index, matrix)
        counts[kind] = index + 1
      }
    }
    for (const kind of [0, 1] as const) {
      for (const mesh of [this.wood[kind], this.brass[kind]]) {
        mesh.count = counts[kind] ?? 0
        mesh.instanceMatrix.needsUpdate = true
      }
    }
    this.onMove()
    return isMoving
  }

  dispose() {
    this.motor.stop(this.step)
    for (const mesh of [...this.wood, ...this.brass]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

const leafSize = (room: Room, rows: number) => ({ width: room.bayWidth / 2 - 1, height: rows * room.row - room.plank - 0.8 })

/** The left door: a frame, a molding around the field, and a raised field. The hinge is at X = 0. */
function buildLeaf(room: Room, rows: number) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const { width, height } = leafSize(room, rows)
  const frame = 30
  const z = -1.6
  const block = (x: number, y: number, w: number, h: number, grain: 'x' | 'y', seed: number) => {
    wood.block({ x, y, z, width: w, height: h, depth: 11, bevel: 1.5, grain, seed: 301 + seed })
  }
  block(0, 0, frame, height, 'y', 1)
  block(width - frame, 0, frame, height, 'y', 2)
  const rails = rows === 2 ? [0, height * 0.42, height - frame] : [0, height - frame]
  for (const [index, y] of rails.entries()) block(frame - 0.4, y, width - 2 * frame + 0.8, frame, 'x', 3 + index)
  for (let index = 0; index + 1 < rails.length; index++) {
    const bottom = (rails[index] ?? 0) + frame
    const top = rails[index + 1] ?? 0
    const [w, h] = [width - 2 * frame, top - bottom]
    // A molding with a mitred look: two steps of rounded bars.
    for (const [inset, bar, depth] of [[0, 5, 7.6], [4.6, 3.4, 5]] as const) {
      const x = frame + inset
      const y = bottom + inset
      wood.block({ x, y, z: z + 0.6, width: w - 2 * inset, height: bar, depth, bevel: 2, grain: 'x', seed: 311, tint: 1.05 })
      wood.block({ x, y: y + h - 2 * inset - bar, z: z + 0.6, width: w - 2 * inset, height: bar, depth, bevel: 2, grain: 'x', seed: 312, tint: 1.05 })
      wood.block({ x, y, z: z + 0.6, width: bar, height: h - 2 * inset, depth, bevel: 2, grain: 'y', seed: 313, tint: 1.05 })
      wood.block({ x: x + w - 2 * inset - bar, y, z: z + 0.6, width: bar, height: h - 2 * inset, depth, bevel: 2, grain: 'y', seed: 314, tint: 1.05 })
    }
    wood.block({ x: frame + 4, y: bottom + 4, z: z - 3, width: w - 8, height: h - 8, depth: 4, bevel: 0.4, grain: 'y', seed: 327 + index, tint: 0.9 })
    wood.block({ x: frame + 17, y: bottom + 17, z: z - 2, width: w - 34, height: h - 34, depth: 8, bevel: 4.6, grain: 'y', seed: 327 + index })
  }
  addKnob(brass, width - frame / 2, height * 0.5, z + 11, 4.8)
  // The hinges.
  for (const share of [0.12, 0.88]) {
    for (const [y, h] of [[-9, 6], [-2.6, 5.2], [3, 6]] as const) {
      brass.block({ x: -1.8, y: height * share + y, z: z + 7, width: 4, height: h, depth: 4.4, bevel: 1.9, grain: 'y', seed: 4 })
    }
  }
  return { wood: wood.build(), brass: brass.build() }
}

export const labels = defineObject({ create: (parts) => new ShelfLabels(parts) })
export const doors = defineObject({ create: (parts) => new CabinetDoors(parts) })
