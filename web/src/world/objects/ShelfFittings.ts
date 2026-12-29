import type { RowView } from 'art-library-client'
import { Group, Matrix4, SphereGeometry, Vector3, type BufferGeometry, type Material } from 'three'
import { tokens } from '../../design/design.ts'
import type { Region } from '../books/Actor.ts'
import type { Materials } from '../materials/materials.ts'
import { HAND_Z, type Room } from '../room.ts'
import type { DoorLook, LabelLook } from '../rooms/RoomDescription.ts'
import type { Section } from '../sections.ts'
import { Spring, type Motor } from '../springs.ts'
import { at } from './parts.ts'
import { HOLDER_SIDE, labelSize, paperInFrame } from './labelForm.ts'
import { BESIDE_MM, stopBeside } from './besideWheel.ts'
import { defineObject, type Body, type BodyParts, type ButtonItem } from './RoomObject.ts'
import { ShelfInstances } from './ShelfInstances.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import { TextSheet, type PaperText } from './TextSheet.ts'
import { turned } from './turned.ts'

const MAX_LABELS = 512
const MAX_DOORS = 256

interface Label {
  shelfId: string
  picture: number
  x: Spring
  y: Spring
  /** The distance to the front while the hand moves the label. */
  z: Spring
  /** From 0 for a label that isn't there to 1 for a fixed one. */
  in: Spring
  isLeaving: boolean
  /** The way to the new place isn't free yet. */
  isWaiting: boolean
  /** The label hangs on the ring at this place of the room until the way is free, or it is on its way to the front. */
  origin: Vector3 | null
  /** The hand let the label go in front of the bookcase. It waits there, in front of all doors. */
  isFromHand: boolean
  /** From 0 on the board to 1 for a label under the pointer. */
  loose: Spring
  /** The size of the holder: an old label has only its paper until it is at its board. */
  holder: Spring
}

/** The label is at its board, but it can still be in front of it. */
const isPlaced = ({ x, y }: Label) => x.isAtRest && y.isAtRest

/** The slope of a tape at its long edges. */
const TAPE_BEND = 0.42

/** A new label comes from here. */
const NEW_Z = 60
/** The hand holds a label almost at `HAND_Z` before it goes in front of the crate. */
const CLEAR_MM = 1
/** A label says why an item didn't turn for this time. */
const NOTE_MILLIS = 2600
/** Under the pointer, the upper edge of a label comes off its board this far, in radians. The label turns around its lower edge. */
const LOOSE = 0.3
/** How fast a late label comes to the pointer, for each second. */
const CATCH_UP = 28
/** A label from the ring goes to the side when it is this far in front of the furniture. */
const FROM_RING_Z = 60
/** The space between a label that waits in front of the doors and the edge of a door that turns. */
const DOOR_GAP_MM = 14
/** A label goes to another board in front of the knobs of the doors, and behind the books. One that goes up passes in front of one that goes down. */
const OVER_Z = { down: 20, up: 23.3 }

/**
 * The brass holders with the names of the shelves. When a shelf gets one more board, the labels below it move down with
 * their boards.
 */
export class ShelfLabels implements Body {
  readonly group = new Group()
  readonly isOnBoards = true
  private readonly brass: ShelfInstances
  private readonly paper: ShelfInstances
  private labels = new Map<string, Label>()
  private hidden: readonly string[] = []
  private dragged: string | null = null
  private hovered: string | null = null
  private readonly hand = { x: 0, y: 0 }
  /** The label in the hand waited beside the crate, and it isn't at the pointer yet. */
  private isLate = false
  /** The places on the ring of the labels that come with the next plan. */
  private readonly origins = new Map<string, Vector3>()
  private sheet: TextSheet | null = null
  private names = ''
  private rows: readonly RowView[] = []
  private density = 1
  /** What the labels of a shelf show for a moment in place of its name. */
  private note: { shelfId: string; text: string } | null = null
  private noteTimer: ReturnType<typeof setTimeout> | undefined
  private sections: readonly Section[] = []
  private readonly materials: Materials
  private readonly room: Room
  private readonly look: LabelLook
  private readonly motor: Motor
  onMove: () => void = () => undefined
  /** No door turns, and none is at the new places. */
  canMove: () => boolean = () => true
  /** The trolley isn't in front of this part of the furniture. Otherwise it rolls out. */
  isTrolleyAside: (region: Region) => boolean = () => true
  /** A label comes from the ring, and the ring shows it. The place is `null` when the label shows itself. */
  onLeave: (shelfId: string, place: Vector3 | null) => void = () => undefined
  /** The depth in front of the furniture between two places. The low counter counts only for a thing that is lower than its top. */
  clearAt: (left: number, right: number, bottom?: number) => number = () => 0

  constructor({ materials, room, look, motor }: BodyParts) {
    this.materials = materials
    this.look = look.label
    this.room = room
    this.motor = motor
    const { width, height } = labelSize()
    this.brass = new ShelfInstances(look.label.holder(), materials.shelfHolder, MAX_LABELS, materials.shelves, materials.shelfShadow)
    const paper = paperInFrame(width - HOLDER_SIDE * 2 + 1, height - 2).translate(0, 0, 0.8)
    if (look.label.tape) {
      // A tape bends a little across its length, so its upper and its lower edge have another light than its middle.
      const [position, normal] = [paper.getAttribute('position'), paper.getAttribute('normal')]
      for (let index = 0; index < position.count; index++) normal.setXYZ(index, 0, (position.getY(index) / (height / 2 - 1)) * TAPE_BEND, 1)
    }
    this.paper = new ShelfInstances(paper, materials.label, MAX_LABELS, materials.shelves, null, true)
    this.group.add(this.brass, this.paper)
  }

  /** Another library comes while nobody sees the room. Its labels are at their places from the start. */
  forget() {
    this.labels.clear()
  }

  /** @param density pixels for one millimeter */
  arrange(sections: readonly Section[], rows: readonly RowView[], density: number) {
    this.sections = sections
    this.rows = rows
    this.density = density
    const pictures = this.printTexts()
    const before = this.labels
    const isFirst = before.size === 0
    this.labels = new Map()
    const { bays, row: height, plank, visibleRows } = this.room
    for (const { row, bay, start } of sections) {
      const place = bays[bay]
      if (!place) continue
      // A long shelf has more than one label, so one of them is always visible.
      for (let board = 0; board < row.boards; board += visibleRows) {
        const key = `${row.id} ${String(board)}`
        const y = -(start + board + 1) * height + plank * 0.45
        const x = (place.left + place.right) / 2
        const settle = tokens['motion.settle']
        const old = before.get(key)
        const origin = old || board > 0 ? null : (this.origins.get(row.id) ?? null)
        this.origins.delete(row.id)
        const label = old ?? {
          shelfId: row.id, picture: 0, origin, isLeaving: false, isWaiting: !isFirst, isFromHand: (origin?.z ?? 0) > 0,
          x: new Spring(origin?.x ?? x, 0.1, settle), y: new Spring(origin?.y ?? y, 0.1, settle), z: new Spring(origin?.z ?? 0, 0.1, settle),
          in: new Spring(isFirst || origin ? 1 : 0, 0.002, settle), holder: new Spring(origin ? 0 : 1, 0.002, settle), loose: new Spring(0, 0.004, settle),
        }
        label.picture = pictures.get(this.textOf(row)) ?? -1
        label.in.aim(1)
        label.isLeaving = false
        if (label.x.target !== x || label.y.target !== y) label.isWaiting = true
        label.x.aim(x)
        label.y.aim(y)
        this.labels.set(key, label)
      }
    }
    for (const [key, label] of before) {
      if (this.labels.has(key)) continue
      // The picture has the names of the other shelves only, so the holder goes away without its paper.
      label.isLeaving = true
      label.picture = -1
      label.in.aim(0)
      this.labels.set(key, label)
    }
    this.motor.start(this.step)
  }

  get texts(): readonly string[] {
    return this.sheet?.texts ?? []
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.density = density
    // The same names need another picture: the letters have another font or another size now.
    this.names = ''
    if (this.sheet) this.show(this.note)
  }

  /** Prints the texts of all labels. @returns the picture of each text */
  private printTexts(): ReadonlyMap<string, number> {
    // The picture doesn't depend on the order of the shelves, so a new order prints nothing.
    const names = [...new Set([...this.rows.map((row) => row.name), ...(this.note ? [this.note.text] : [])])].sort()
    const key = JSON.stringify([this.density, names])
    if (key !== this.names) {
      this.names = key
      this.sheet?.texture.dispose()
      const { width, height } = labelSize()
      this.sheet = new TextSheet(
        names.map((text): PaperText => ({ text, width: width - HOLDER_SIDE * 2 + 1, height: height - 2, size: this.look.letters, font: 'font.label', tape: this.look.tape, lines: 1 })),
        // The reader comes near to the small letters of a tape.
        this.look.tape ? this.density * 2 : this.density,
      )
      // Only the first picture changes the program of the material.
      this.materials.label.needsUpdate = !this.materials.label.map
      this.materials.label.map = this.sheet.texture
    }
    return new Map(names.map((name, index) => [name, index]))
  }

  private textOf({ id, name }: RowView): string {
    return this.note?.shelfId === id ? this.note.text : name
  }

  /** The labels of a shelf show another text for a moment, and then the name of the shelf again. */
  say(shelfId: string, text: string) {
    clearTimeout(this.noteTimer)
    this.noteTimer = setTimeout(() => { this.show(null) }, NOTE_MILLIS)
    this.show({ shelfId, text })
  }

  private show(note: { shelfId: string; text: string } | null) {
    this.note = note
    const pictures = this.printTexts()
    const texts = new Map(this.rows.map((row) => [row.id, this.textOf(row)]))
    for (const label of this.labels.values()) if (!label.isLeaving) label.picture = pictures.get(texts.get(label.shelfId) ?? '') ?? -1
    this.motor.start(this.step)
  }

  /** The label of a shelf comes from this place of the room when the shelf is in the next plan. */
  comeFrom(shelfId: string, place: Vector3) {
    this.origins.set(shelfId, place)
  }

  /** The pointer is on the label of this shelf. */
  hover(shelfId: string | null) {
    if (this.hovered === shelfId) return
    this.hovered = shelfId
    this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    let index = 0
    const matrix = new Matrix4()
    for (const [key, label] of this.labels) {
      if (index === MAX_LABELS) break
      // The boards can scroll, and the ring stays.
      if (label.origin) {
        label.y.hold(label.origin.y - (this.group.parent?.position.y ?? 0), 0)
        isMoving = true
      }
      label.loose.aim(label.shelfId === this.hovered && this.dragged === null && !label.isLeaving ? 1 : 0)
      isMoving = label.loose.step(seconds) || isMoving
      label.isWaiting &&= !label.isLeaving && !this.isWayFree(label)
      if (!label.isWaiting) isMoving = this.move(label, seconds) || isMoving
      else if (label.isFromHand) {
        label.z.aim(Math.max(this.beforeDoors + DOOR_GAP_MM, this.handDepth(label, { x: label.x.value, y: label.y.value })))
        isMoving = label.z.step(seconds) || isMoving
      }
      if (label.isLeaving && label.in.isAtRest) {
        this.labels.delete(key)
        continue
      }
      if (label.origin) this.onLeave(label.shelfId, new Vector3(label.x.value, label.origin.y, label.z.value))
      const size = label.origin || this.isHidden(label) ? 0 : Math.max(0, label.in.value)
      matrix.makeScale(size, size, size).setPosition(label.x.value, label.y.value, 0.2 + Math.max(0, label.z.value) + Math.max(0, 1 - label.in.value) * (this.isOutside(label) ? 0 : NEW_Z))
      if (label.loose.value !== 0) {
        const { height } = labelSize()
        matrix.multiply(new Matrix4().makeTranslation(0, -height / 2, 0)).multiply(new Matrix4().makeRotationX(Math.max(0, label.loose.value) * LOOSE)).multiply(new Matrix4().makeTranslation(0, height / 2, 0))
      }
      const holder = Math.max(0, label.holder.value)
      this.brass.setMatrixAt(index, holder === 1 ? matrix : new Matrix4().copy(matrix).scale(new Vector3(holder, holder, holder)))
      if (label.picture < 0) matrix.makeScale(0, 0, 0)
      this.paper.setMatrixAt(index, matrix)
      for (const mesh of [this.brass, this.paper]) mesh.setKeyAt(index, key)
      this.paper.setRectAt(index, this.sheet?.rectOf(label.picture) ?? [0, 0, 0, 0])
      index++
    }
    for (const mesh of [this.brass, this.paper]) mesh.setTotal(index)
    this.onMove()
    return isMoving
  }

  /** The board of the label is behind the cornice or the base. A new label there comes at its board, because in front of the furniture the reader would see it. */
  private isOutside({ y }: Label): boolean {
    const { bottom, top } = this.room.opening
    const half = labelSize().height / 2
    const height = y.value + this.group.matrixWorld.elements[13]
    return height + half < bottom || height - half > top
  }

  /** The part of the furniture between the place of a label and its new place, as far as the reader sees it. */
  private wayOf({ x, y }: Label): Region {
    const { width, height } = labelSize()
    const { opening } = this.room
    const above = this.group.matrixWorld.elements[13]
    const inView = (at: number) => Math.min(opening.top, Math.max(opening.bottom, at))
    const [bottom, top] = [inView(Math.min(y.value, y.target) + above - height / 2), inView(Math.max(y.value, y.target) + above + height / 2)]
    // A label on a hidden board has no way in the view.
    return { left: Math.min(x.value, x.target) - width / 2, right: Math.max(x.value, x.target) + width / 2, bottom: top > bottom ? bottom : Infinity, top }
  }

  /** The labels that go away leave first, then the other ones move, and then the new ones come, also the ones from the ring. */
  private isWayFree(label: Label): boolean {
    const others = [...this.labels.values()].filter((other) => other !== label)
    const isNew = ({ in: size, origin }: Label) => size.value === 0 || origin !== null
    return this.canMove() && this.isTrolleyAside(this.wayOf(label)) && others.every((other) => !other.isLeaving && (!isNew(label) || isNew(other) || (isPlaced(other) && other.z.isAtRest)))
  }

  /** Lifts the label from its board, moves it to the new place, and puts it there. */
  private move(label: Label, seconds: number): boolean {
    const isHeld = label.shelfId === this.dragged
    if (isHeld) {
      this.followHand(label, seconds)
      label.z.aim(this.handDepth(label, this.hand))
    }
    const over = label.y.target > label.y.value ? OVER_Z.up : OVER_Z.down
    if (!isHeld) label.z.aim(isPlaced(label) ? 0 : this.isBesideBays(label) ? this.handDepth(label, { x: label.x.target, y: label.y.target }) : Math.max(over, this.depthOf(label, { x: label.x.target, y: label.y.target })))
    // A label that waited in front of the doors comes to the depth of its way first: the one of the hand, or the one in front of the low counter.
    const isAtDepth = label.z.value > label.z.target - CLEAR_MM && label.z.value < Math.max(HAND_Z, label.z.target) + CLEAR_MM
    if (label.origin && label.z.value > FROM_RING_Z && isAtDepth) {
      label.origin = null
      this.onLeave(label.shelfId, null)
    }
    const isLifted = isHeld || (!label.origin && label.z.value > over - 1)
    if (!label.origin && isPlaced(label)) {
      label.holder.aim(1)
      label.isFromHand = false
    }
    const isMoving = [...(isLifted ? [label.x, label.y] : []), label.z, label.in, label.holder].reduce((isMoving, spring) => spring.step(seconds) || isMoving, isHeld && this.isLate)
    // A label that comes back from the reader stops at its depth. If it swung past it, it would touch the crate.
    if (label.z.target >= HAND_Z && label.z.value < label.z.target && label.z.velocity < 0) label.z.hold(label.z.target, 0)
    // With reduced motion, each spring is at its target at once, and the next one goes in the next frame.
    return isMoving || (!isHeld && (!isPlaced(label) || label.z.value !== 0 || label.holder.value !== 1))
  }

  /** The depth of a label in the hand on its way to a place. The trays of a wheel stand far in front of the shelves, so the label comes out to the reader there. */
  private handDepth(label: Label, to: { x: number; y: number }): number {
    return Math.max(HAND_Z, this.depthOf(label, to))
  }

  /** The depth in front of the furniture on the way of a label to a place, with the low counter. */
  private depthOf({ x, y }: Label, to: { x: number; y: number }): number {
    const { width, height } = labelSize()
    const aside = width / 2 + BESIDE_MM
    return this.clearAt(Math.min(x.value, to.x) - aside, Math.max(x.value, to.x) + aside, Math.min(y.value, to.y) - height / 2)
  }

  /** The label is over or beside the low counter, and it isn't far enough in front of the furniture to go down there. */
  private mustComeOut(label: Label): boolean {
    const aside = labelSize().width / 2 + BESIDE_MM
    const [left, right] = [Math.min(label.x.value, this.hand.x) - aside, Math.max(label.x.value, this.hand.x) + aside]
    const depth = this.handDepth(label, this.hand)
    return depth > Math.max(HAND_Z, this.clearAt(left, right)) && label.z.value <= depth - CLEAR_MM
  }

  /** A label that isn't in front of the crate and its books yet, or of the wheel, waits beside them. Where the low counter is on its way, it waits at its place. */
  private reachOf(label: Label): { x: number; y: number } {
    const { x, y } = this.hand
    if (this.mustComeOut(label)) {
      this.isLate = true
      return { x: label.x.value, y: label.y.value }
    }
    const half = labelSize().width / 2
    const { crate, cart } = this.room
    const beforeCrate = crate.x - tokens['size.crate-width'] / 2 - BESIDE_MM - half
    const isBehind = (depth: number) => label.z.value <= depth - CLEAR_MM
    const mustPassCrate = x > beforeCrate && label.x.value <= beforeCrate && isBehind(HAND_Z)
    const limit = mustPassCrate ? beforeCrate : isBehind(this.handDepth(label, this.hand)) ? stopBeside(cart, half, label.x.value, x) : null
    if (limit === null) return { x, y }
    this.isLate = true
    return { x: limit, y }
  }

  private followHand(label: Label, seconds: number) {
    if (!this.isLate) return
    const goal = this.reachOf(label)
    const left = Math.exp(-seconds * CATCH_UP)
    const x = goal.x + (label.x.value - goal.x) * left
    const y = goal.y + (label.y.value - goal.y) * left
    this.isLate = Math.hypot(this.hand.x - x, this.hand.y - y) > 0.5
    label.x.jump(this.isLate ? x : this.hand.x)
    label.y.jump(this.isLate ? y : this.hand.y)
  }

  /** The hand let the label go beside the shelves, where the crate is. */
  private isBesideBays({ x }: Label): boolean {
    return x.value + labelSize().width / 2 > (this.room.bays.at(-1)?.right ?? 0)
  }

  /** A label is on its way in front of the boards. */
  get isInWay(): boolean {
    return this.dragged !== null || [...this.labels.values()].some(({ x, y, z, in: size, isWaiting }) => !isWaiting && ![x, y, z, size].every(({ isAtRest }) => isAtRest))
  }

  /** A label from the hand waits where the books of a group pass. */
  get isBeforeBooks(): boolean {
    return [...this.labels.values()].some(({ isWaiting, isFromHand }) => isWaiting && isFromHand)
  }

  /** An open door of the widest bay reaches this far. */
  private get beforeDoors(): number {
    return Math.max(...this.room.bays.map(({ left, right }) => (right - left) / 2))
  }

  /** A label is off its board, so no book can go through the front edge of a row. A new label comes straight to its board. */
  get isCrossing(): boolean {
    return this.dragged !== null || [...this.labels.values()].some(({ x, y, z, isWaiting }) => !isWaiting && ![x, y, z].every(({ isAtRest }) => isAtRest))
  }

  /** A label is with the reader, who writes on it, and its place is empty. */
  get isWithReader(): boolean {
    return this.hidden.length > 0
  }

  get isWaiting(): boolean {
    return [...this.labels.values()].some(({ isWaiting }) => isWaiting)
  }

  /** Lets the labels go that wait. */
  check() {
    if (this.isWaiting && this.canMove()) this.motor.start(this.step)
  }

  private isHidden({ shelfId }: Label): boolean {
    return this.hidden.includes(shelfId)
  }

  /** The labels of these shelves are in front of the reader, so their places are empty. */
  hide(shelfIds: readonly string[]) {
    if (this.hidden.join() === shelfIds.join()) return
    this.hidden = shelfIds
    this.motor.start(this.step)
  }

  /** The places of the labels that are at their boards or go there, in the scrolled boards. */
  get places(): { x: number; y: number }[] {
    return [...this.labels.values()].filter((label) => !label.isLeaving && !label.origin && label.shelfId !== this.dragged).map(({ x, y }) => ({ x: x.target, y: y.target }))
  }

  /**
   * The place of the label of a shelf in the scrolled boards.
   *
   * @param from the visible part, from the top. A long shelf has more than one label, and the first visible one counts.
   */
  placeOf(shelfId: string, from: number, to: number): { x: number; y: number } | null {
    let found: { x: number; y: number } | null = null
    for (const label of this.labels.values()) {
      if (label.shelfId !== shelfId || label.isLeaving) continue
      const place = { x: label.x.value, y: label.y.value }
      if (place.y <= from && place.y >= to) return place
      found ??= place
    }
    return found
  }

  /** The hand moves a label. @param x and `y`: a point in the scrolled boards */
  drag(shelfId: string, x: number, y: number) {
    this.dragged = shelfId
    for (const label of this.labels.values()) {
      if (label.shelfId !== shelfId) continue
      Object.assign(this.hand, { x, y })
      if (!this.isLate) {
        const goal = this.reachOf(label)
        label.x.jump(goal.x)
        label.y.jump(goal.y)
      }
      label.z.aim(this.handDepth(label, this.hand))
    }
    this.motor.start(this.step)
  }

  /** The hand lets the label go. It flies to the place that `arrange` gives it. */
  release() {
    const { dragged } = this
    if (dragged === null) return
    this.dragged = null
    this.isLate = false
    const height = this.room.row
    const { bays, plank, visibleRows } = this.room
    for (const { row, bay, start } of this.sections) {
      const place = bays[bay]
      if (!place || row.id !== dragged) continue
      for (let board = 0; board < row.boards; board += visibleRows) {
        const label = this.labels.get(`${row.id} ${String(board)}`)
        label?.x.aim((place.left + place.right) / 2)
        label?.y.aim(-(start + board + 1) * height + plank * 0.45)
      }
    }
    this.motor.start(this.step)
  }

  /** The places of the labels in the scrolled boards, for the tests. */
  get visible() {
    return [...this.labels.entries()].map(([key, { x, y }]) => ({ key, x: x.value, y: y.value, ...labelSize() }))
  }

  dispose() {
    clearTimeout(this.noteTimer)
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    for (const mesh of [this.brass, this.paper]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
}

interface Cabinet {
  bay: number
  board: number
  rows: number
  /** From 0 for closed doors to 1 for open ones. */
  open: Spring
  isLeaving: boolean
  /** The doors stay open until no book is where they turn. */
  isWaiting: boolean
}

/** The doors are gone at this part of their turn. The spring needs long for the rest, and a book for the new shelf comes then. */
const GONE = 0.95

/** Pairs of doors close the free space below the last shelf of a bay. They open when a shelf needs the space. */
export class CabinetDoors implements Body {
  readonly group = new Group()
  readonly isOnBoards = true
  private readonly wood: readonly [ShelfInstances, ShelfInstances]
  private readonly brass: readonly [ShelfInstances, ShelfInstances]
  private cabinets = new Map<string, Cabinet>()
  private readonly room: Room
  private readonly motor: Motor
  private hasPlan = false
  onMove: () => void = () => undefined
  /** No book is where the doors turn. */
  canTurn: (isOpening: boolean) => boolean = () => true

  constructor({ materials, room, motor, look }: BodyParts) {
    this.room = room
    this.motor = motor
    const shadow = materials.shelfShadow
    const leaves = [buildLeaf(room, 1, look.doors), buildLeaf(room, 2, look.doors)] as const
    const mesh = (geometry: BufferGeometry, material: Material) => new ShelfInstances(geometry, material, MAX_DOORS, materials.shelves, shadow)
    this.wood = [mesh(leaves[0].wood, materials.shelfWood), mesh(leaves[1].wood, materials.shelfWood)]
    this.brass = [mesh(leaves[0].brass, materials.shelfBrass), mesh(leaves[1].brass, materials.shelfBrass)]
    this.group.add(...this.wood, ...this.brass)
  }

  /** Another library comes while nobody sees the room. Its doors are closed from the start. */
  forget() {
    this.cabinets.clear()
    this.hasPlan = false
  }

  /** A pair of closed doors is in front of boards that get books now. The parameters are the same as for `arrange`. */
  mustOpen(ends: readonly number[], rows: number): boolean {
    const wanted = this.plan(ends, rows)
    return this.hasPlan && [...this.cabinets].some(([key, { isLeaving }]) => !isLeaving && !wanted.has(key))
  }

  private plan(ends: readonly number[], rows: number) {
    const wanted = new Map<string, Omit<Cabinet, 'open' | 'isLeaving' | 'isWaiting'>>()
    for (const [bay, end] of ends.entries()) {
      for (let board = rows; board > end; board -= 2) {
        // From the bottom, so doors that stay don't change.
        const height = Math.min(2, board - end)
        wanted.set([bay, rows - board, height].join(), { bay, board: board - height, rows: height })
      }
    }
    return wanted
  }

  /** @param ends the first free board of each bay @param rows the number of the boards of the highest bay */
  arrange(ends: readonly number[], rows: number) {
    const wanted = this.plan(ends, rows)
    for (const [key, cabinet] of this.cabinets) {
      const next = wanted.get(key)
      if (next) Object.assign(cabinet, next)
      if (!next !== cabinet.isLeaving) {
        cabinet.isLeaving = !next
        const { open } = cabinet
        const isClosed = open.value === 0
        // Doors that turn already go on until they are open. The next step closes them again when they must stay.
        open.aim(next && isClosed ? 0 : 1)
        // The doors turn where the books go, so they wait until the front is free.
        cabinet.isWaiting = !next && isClosed
      }
      if (next) wanted.delete(key)
    }
    for (const [key, cabinet] of wanted) {
      const open = new Spring(this.hasPlan ? 1 : 0, 0.002, { duration: tokens['motion.turn'] / 1000, bounce: 0 })
      open.aim(0)
      this.cabinets.set(key, { ...cabinet, open, isLeaving: false, isWaiting: this.hasPlan })
    }
    this.hasPlan = true
    this.motor.start(this.step)
  }

  /** The bays whose doors wait until they can turn. */
  get waitingBays(): number[] {
    return [...this.cabinets.values()].flatMap(({ bay, isWaiting }) => (isWaiting ? [bay] : []))
  }

  /** A door turns in front of the shelves, or it must open before a book goes in. */
  get isInWay(): boolean {
    return [...this.cabinets.values()].some(({ open, isLeaving, isWaiting }) => (isLeaving || !isWaiting) && !open.isAtRest)
  }

  /** A door turns now. One that waits for the books doesn't stop a book that doesn't go behind it. */
  get isTurning(): boolean {
    return [...this.cabinets.values()].some(({ open, isWaiting }) => !isWaiting && !open.isAtRest)
  }

  /** Lets the doors turn that wait. */
  check() {
    for (const cabinet of this.cabinets.values()) {
      if (!cabinet.isWaiting || !this.canTurn(cabinet.isLeaving)) continue
      cabinet.isWaiting = false
      this.motor.start(this.step)
    }
  }

  private readonly step = (seconds: number): boolean => {
    let isMoving = false
    const counts = [0, 0]
    const matrix = new Matrix4()
    const turn = new Matrix4()
    for (const [key, cabinet] of this.cabinets) {
      if (!cabinet.isWaiting) isMoving = cabinet.open.step(seconds) || isMoving
      if (!cabinet.isLeaving && cabinet.open.target === 1 && cabinet.open.value > 0.99) {
        cabinet.open.jump(1)
        cabinet.open.aim(0)
        cabinet.isWaiting = true
      }
      if (cabinet.isLeaving && cabinet.open.value > GONE) {
        this.cabinets.delete(key)
        continue
      }
      const bay = this.room.bays[cabinet.bay]
      const kind = cabinet.rows - 1
      if (!bay) continue
      const y = -(cabinet.board + cabinet.rows) * this.room.row + this.room.plank
      // An open door is thin for the reader, and near the end it is gone.
      const angle = cabinet.open.value * 1.62
      const size = 1 - Math.max(0, cabinet.open.value - (GONE - 0.25)) * 4
      for (const side of [0, 1]) {
        matrix.makeTranslation(side === 0 ? bay.left + HINGE_MM : bay.right - HINGE_MM, y, 0)
        matrix.multiply(turn.makeRotationY(side === 0 ? -angle : angle))
        // A flat door still has a shadow, so an open one isn't there at all.
        matrix.multiply(size > 0 ? turn.makeScale(1, size, 1) : turn.makeScale(0, 0, 0))
        const index = counts[kind] ?? 0
        const leaf = leafSize(this.room, cabinet.rows)
        // The wood of the right leaf has its hinge at the other end. Its brass makes a half turn, so the pull is at the
        // side of the other leaf.
        if (side === 1) matrix.multiply(turn.makeTranslation(-leaf.width, 0, 0))
        this.wood[kind as 0 | 1].setMatrixAt(index, matrix)
        if (side === 1) matrix.multiply(turn.makeRotationZ(Math.PI).setPosition(leaf.width, leaf.height, 0))
        this.brass[kind as 0 | 1].setMatrixAt(index, matrix)
        for (const mesh of [this.wood[kind as 0 | 1], this.brass[kind as 0 | 1]]) mesh.setKeyAt(index, `${key} ${String(side)}`)
        counts[kind] = index + 1
      }
    }
    for (const kind of [0, 1] as const) {
      for (const mesh of [this.wood[kind], this.brass[kind]]) mesh.setTotal(counts[kind] ?? 0)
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

/** The space of a hinge beside a door, and the open gap between the two doors of a pair. */
const HINGE_MM = 0.6
const BETWEEN_DOORS_MM = 2

const leafSize = (room: Room, rows: number) => ({ width: (room.bayWidth - BETWEEN_DOORS_MM) / 2 - HINGE_MM, height: rows * room.row - room.plank - 0.8 })

/** The left door: a frame, a molding around the field, and a raised field. The hinge is at X = 0. */
function buildLeaf(room: Room, rows: number, { rail, addPull }: DoorLook) {
  const wood = new SolidBuilder()
  const brass = new SolidBuilder()
  const { width, height } = leafSize(room, rows)
  const frame = 30
  const z = -1.6
  const block = (x: number, y: number, w: number, h: number, grain: 'x' | 'y', seed: number) => {
    wood.block({ x, y, z, width: w, height: h, depth: 11, bevel: 1.9, grain, seed: 301 + seed })
  }
  block(0, 0, frame, height, 'y', 1)
  block(width - frame, 0, frame, height, 'y', 2)
  const rails = rows === 2 ? [0, height * rail, height - frame] : [0, height - frame]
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
    // The field goes behind the frame. Without this, the wall shines through between the round edges at each corner of the frame.
    wood.block({ x: frame - 3, y: bottom - 3, z: z - 3, width: w + 6, height: h + 6, depth: 4, bevel: 0.4, grain: 'y', seed: 327 + index, tint: 0.9 })
    wood.block({ x: frame + 17, y: bottom + 17, z: z - 2, width: w - 34, height: h - 34, depth: 8, bevel: 4.6, grain: 'y', seed: 327 + index })
  }
  addPull(brass, width - frame / 2, height / 2, z + 11)
  // The hinges.
  for (const share of [0.12, 0.88]) {
    // Three knuckles on one pin, with a round head at each end.
    for (const [y, h] of [[-9, 6], [-2.6, 5.2], [3, 6]] as const) {
      brass.add(turned([[1.7, 0], [2.1, 0.5], [2.1, h - 0.5], [1.7, h]]), at(0.2, height * share + y, z + 9.2))
    }
    for (const y of [-10, 9.8]) brass.add(new SphereGeometry(1.5, 10, 5), at(0.2, height * share + y, z + 9.2))
  }
  return { wood: wood.build(), brass: brass.build() }
}

export const labels = defineObject({
  isMover: true,
  create: (parts) => new ShelfLabels(parts),
  describe: (_, { engine, shelves, labelActions, isReady }): ButtonItem[] =>
    isReady
      ? shelves.labels.map(({ shelfId, name }) => ({
          role: 'button',
          name: `label ${shelfId}`,
          label: `Label of the shelf ${name}`,
          hotspot: () => engine?.labelSpot(shelfId) ?? null,
          onFocus: () => {
            engine?.revealShelf(shelfId)
          },
          use: () => {
            labelActions.edit(shelfId)
          },
          needsLongPress: true,
          grab: (start) => {
            let isMoving = false
            return {
              onLift: () => {
                engine?.dragLabel(shelfId, start.x, start.y)
              },
              move: ({ x, y }) => {
                isMoving ||= Math.hypot(x - start.x, y - start.y) > DRAG_MM
                if (!isMoving) return
                engine?.dragLabel(shelfId, x, y)
                engine?.markLanding(engine.shelfIndexAt(x, y))
              },
              end: ({ x, y }) => {
                engine?.markLanding(null)
                if (!isMoving) {
                  engine?.objects.labels.release()
                  labelActions.edit(shelfId)
                } else {
                  const index = engine?.shelfIndexAt(x, y) ?? null
                  if (index !== null) labelActions.move(shelfId, index)
                  engine?.objects.labels.release()
                }
              },
              cancel: () => {
                engine?.markLanding(null)
                engine?.objects.labels.release()
              },
            }
          },
        }))
      : [],
})

/** A shorter way of the hand is a click. */
const DRAG_MM = 9
export const doors = defineObject({ create: (parts) => new CabinetDoors(parts) })
