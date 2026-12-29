import type { BookView } from 'art-library-client'
import type { Area, Ground, Place } from './Actor.ts'
import { belowOf, positionOf } from './positions.ts'
import type { Ledge } from '../objects/wheelPlan.ts'
import { ShelfRack, type BoardList, type Rack } from './racks.ts'
import type { Sides } from './rowSpace.ts'
import { FRONT_MM } from './shuffle.ts'

export const AREAS = ['bookcase', 'cart'] as const
const NO_OPENING = { top: 0, bottom: 0 }

/** Each text needs a little more space than its book. For thin books, this is this part of a full board. */
const WITH_GAPS = 1.12

/** An item in the hand leans while it stops beside a counter, so it stops this much before it. */
const BESIDE_MM = 12

/** A low piece of furniture in front of the base. Only a thing that is lower than its top must stay in front of it. */
export interface Counter {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly front: number
}

/**
 * The places of all books, and the boards near the view. A scroll moves the boards and no book. Everything here is
 * numbers: it has no motion and no graphics.
 */
export class Boards implements Ground {
  private readonly printOf: (item: BookView) => number
  private boards: Record<Area, Place[][]> = { bookcase: [], cart: [] }
  private places = new Map<string, Place>()
  /** How the boards of each piece of furniture stand and move. */
  racks: Record<Area, Rack>
  private readonly scrolls: Record<Area, number> = { bookcase: 0, cart: 0 }
  /** The scrolls before the last one. */
  private readonly before: Record<Area, number> = { bookcase: 0, cart: 0 }
  private readonly near: Record<Area, BoardList> = { bookcase: [], cart: [] }
  /** The first board at the end of the travel, or `null` while it isn't known. */
  private readonly stops: Record<Area, number | null> = { bookcase: 0, cart: 0 }

  /** The boards in the view while a finger holds the shelves, also between two stops, or `null`. */
  private readonly held: Record<Area, BoardList | null> = { bookcase: null, cart: null }

  /** The sides of the boards. A bookcase has more than one part. */
  readonly sides: Record<Area, readonly Sides[]>
  /** The low counter in front of the furniture, or `null`. */
  counter: Counter | null = null
  /** The porter's trolley with its way to the left, or `null` while it is out of the room. */
  trolley: Counter | null = null

  /**
   * @param row the height of a board with its items
   * @param printOf the width of the text of an item in its texture
   */
  constructor(row: number, sides: Record<Area, readonly Sides[]>, printOf: (item: BookView) => number) {
    this.printOf = printOf
    this.sides = sides
    this.racks = { bookcase: new ShelfRack(row, NO_OPENING), cart: new ShelfRack(row, NO_OPENING) }
  }

  /** The number of the visible boards. */
  rowsOf(area: Area): number {
    return this.racks[area].rows
  }

  get size(): number {
    return this.places.size
  }

  /** Returns the places before the change. */
  set(boards: Record<Area, Place[][]>, racks: Record<Area, Rack>): Map<string, Place> {
    const before = this.places
    this.boards = boards
    this.racks = racks
    this.places = new Map()
    for (const area of AREAS) for (const places of boards[area]) for (const place of places) this.places.set(place.book.itemId, place)
    for (const area of AREAS) this.near[area] = this.racks[area].nearAt(this.scrolls[area])
    return before
  }

  /**
   * Returns what changed. A finger can bring other boards into the view without a new stop, and `hasNewStop` is `true` for them too.
   *
   * @param isHeld a finger holds the shelves
   */
  scroll(area: Area, position: number, stop: number | null, isHeld = false): { hasMoved: boolean; hasNewRange: boolean; hasNewStop: boolean } {
    this.before[area] = this.scrolls[area]
    const hasMoved = this.scrolls[area] !== position
    this.scrolls[area] = position
    const near = this.racks[area].nearAt(position)
    const before = this.held[area]
    const held: BoardList | null = isHeld && stop !== null ? this.viewOf(area) : null
    const hasNewStop = this.stops[area] !== stop || (held !== null && !isSameList(before, held))
    this.stops[area] = stop
    this.held[area] = held
    const hasNewRange = !isSameList(this.near[area], near)
    this.near[area] = near
    return { hasMoved, hasNewRange, hasNewStop }
  }

  get all(): Place[] {
    return [...this.places.values()]
  }

  of(itemId: string): Place | undefined {
    return this.places.get(itemId)
  }

  on(area: Area, first: number, last: number): Place[] {
    return this.boards[area].slice(first, last + 1).flat()
  }

  nearView(): Map<string, Place> {
    const near = new Map<string, Place>()
    for (const area of AREAS) for (const board of this.near[area]) for (const place of this.boards[area][board] ?? []) near.set(place.book.itemId, place)
    return near
  }

  /** The books near the end of the travel: the ones that are visible there, and the ones on the next boards. */
  nearStop(): { visible: BookView[]; hidden: BookView[] } {
    const visible: BookView[] = []
    const hidden: BookView[] = []
    for (const area of AREAS) {
      const stop = this.stops[area]
      if (stop === null) continue
      const held = this.held[area]
      const inFront = held ?? Array.from({ length: this.rowsOf(area) }, (_, index) => stop + index)
      const others = held ? this.near[area].filter((board) => !held.includes(board)) : this.racks[area].nextTo(stop)
      for (const board of inFront) for (const { book } of this.boards[area][board] ?? []) visible.push(book)
      for (const board of others) for (const { book } of this.boards[area][board] ?? []) hidden.push(book)
    }
    return { visible, hidden }
  }

  /** The books on the boards around the view, the nearest ones first. */
  around(count: number): BookView[] {
    const books: BookView[] = []
    for (let step = 1; step <= count; step++) {
      for (const area of AREAS) {
        const [first = 0, last = 0] = [this.near[area][0], this.near[area].at(-1)]
        for (const board of [last + step, first - step]) for (const { book } of this.boards[area][board] ?? []) books.push(book)
      }
    }
    return books
  }

  isNearView({ area, board }: Pick<Place, 'area' | 'board'>): boolean {
    return this.near[area].includes(board)
  }

  /** A part of the board is visible. The boards near the view aren't. */
  isInView({ area, board }: Pick<Place, 'area' | 'board'>): boolean {
    return this.viewOf(area).includes(board)
  }

  /** The boards with a visible part. */
  private viewOf(area: Area): BoardList {
    return this.racks[area].viewAt(this.scrolls[area])
  }

  /** The way of the boards now, see `Rack`. */
  positionOf(area: Area): number {
    return this.scrolls[area]
  }

  /** The place of the board under a book. */
  ledgeOf({ area, board }: Pick<Place, 'area' | 'board'>): Ledge {
    return this.racks[area].ledgeAt(board, this.scrolls[area])
  }

  /** How far the last scroll moved a board. */
  shiftOf({ area, board }: Pick<Place, 'area' | 'board'>): Ledge {
    const [from, to] = [this.racks[area].ledgeAt(board, this.before[area]), this.ledgeOf({ area, board })]
    return { y: to.y - from.y, z: to.z - from.z }
  }

  /** The number of the board at a place in the room. */
  boardAt(area: Area, place: Ledge): number {
    return this.racks[area].boardAt(place, this.scrolls[area])
  }

  private get low(): Counter[] {
    return [this.counter, this.trolley].filter((each) => each !== null)
  }

  clearAt(left: number, right: number, bottom = Infinity): number {
    const before = this.low.filter((counter) => bottom < counter.top && left - BESIDE_MM < counter.right && counter.left < right + BESIDE_MM).map(({ front }) => front)
    const fronts = AREAS.map((area) => this.racks[area].reach).filter((reach) => reach.left < right && left < reach.right).map(({ front }) => front)
    return Math.max(...before, FRONT_MM + Math.max(0, ...fronts))
  }

  besideAt(left: number, right: number, depth: number, bottom = Infinity): number {
    const deeper: Sides[] = AREAS.map((area) => this.racks[area].reach).filter(({ front }) => FRONT_MM + front > depth)
    for (const counter of this.low) if (bottom < counter.top && counter.front > depth) deeper.push({ left: counter.left - BESIDE_MM, right: counter.right + BESIDE_MM })
    return Math.max(0, ...deeper.map((reach) => Math.min(right - reach.left, reach.right - left)))
  }

  /** The item some steps beside this one. An upright of the bookcase is a wall: an item behind it is no neighbor. */
  neighborOf({ area, board, book }: Place, step: number): Place | undefined {
    const places = this.boards[area][board] ?? []
    const at = places.findIndex((each) => each.book.itemId === book.itemId)
    const [own, other] = [places[at], places[at + step]]
    return own && other && this.partOf(own) === this.partOf(other) ? other : undefined
  }

  /** The part of the furniture between two uprights in which an item is. */
  private partOf({ area, x }: Place): number {
    return this.sides[area].findIndex(({ left, right }) => x >= left - 1 && x < right)
  }

  /** The boards that `fullest` counts: the visible ones, and the ones that a travel brings next. */
  private countNear(area: Area): number {
    return this.rowsOf(area) + 3
  }

  /** The most that `fullest` can be with this furniture, for a library that isn't complete yet. */
  get capacity(): number {
    return AREAS.reduce((sum, area) => sum + this.countNear(area) * this.sides[area].reduce((width, { left, right }) => width + right - left, 0) * WITH_GAPS, 0)
  }

  /** The width of the texts in the fullest part of the library, in millimeters. */
  get fullest(): number {
    let sum = 0
    for (const area of AREAS) {
      const sums = this.boards[area].map((places) => places.reduce((total, { book }) => total + this.printOf(book) + 3, 0))
      const count = this.countNear(area)
      let largest = 0
      for (let first = 0; first < Math.max(1, sums.length); first++) {
        largest = Math.max(largest, sums.slice(first, first + count).reduce((total, each) => total + each, 0))
      }
      sum += largest
    }
    return sum
  }
}

const isSameList = (one: BoardList | null | undefined, other: BoardList) => one?.length === other.length && one.every((board, index) => board === other[index])

export function isSamePlace(first: Place, second: Place): boolean {
  return first.row === second.row && first.board === second.board && Math.abs(first.x - second.x) < 0.5 && positionOf(first) === positionOf(second) && belowOf(first) === belowOf(second)
}
