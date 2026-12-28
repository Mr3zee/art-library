import type { Point } from '../papers/cutOut.ts'
import type { AddressBook } from './AddressBook.ts'
import type { DeskBell } from './DeskBell.ts'

/** What the engine gives to the object for friends. */
export interface FriendsLinks {
  /** The part of the room in front of the camera. */
  view: AddressBook['view']
  project: (x: number, y: number, z: number) => Point
  /** Nothing is in the way of a thing that comes to the reader. */
  canLeave: () => boolean
  /** Nothing moves, and nobody looks at the friends. New letters can come. */
  isCalm: () => boolean
  /** How near the camera is to the object, from 0 to 1. */
  nearShare: () => number
}

/** What the engine knows about the object for friends of a room, whatever it looks like: an address book, or a television set. */
export interface FriendsForm {
  /** How near its things are to the reader, from 0 to 1. The room behind them gets darker. */
  readonly nearness: number
  /** Nothing of it is in front of the room. */
  readonly isHome: boolean
  /** Its small text is in the picture of the bell's card, so the room needs no picture more. */
  readonly neighbor: DeskBell['neighbor']
  /** Its picture has space for the words of the bell. */
  readonly host: DeskBell['host']
  connect: (links: FriendsLinks) => void
  /** The camera moved. */
  place: () => void
  /** The slip about a problem covers a part of the window. */
  setSlip: (outlines: readonly (readonly Point[])[]) => void
  /** The thing in the hand of the reader is in front of a part of its words. */
  cover: (outlines: readonly (readonly Point[])[]) => void
  /** The rubber is in front of a part of its words, or away with `null`. The reader still reaches the things below it. */
  coverWithRubber: (outline: readonly Point[] | null) => void
  /** The room is at rest. */
  settle: () => void
}
