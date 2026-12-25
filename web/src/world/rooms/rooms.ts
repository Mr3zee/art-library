import type { RoomDescription, Wing } from './RoomDescription.ts'

interface RoomEntry {
  /** The same one as in the description. The page knows the room by it before the script of the room is there, see `first/looks.ts`. */
  id: string
  wing: Wing
  /** The reader can go there. A closed room is only for the tests and for the demo with `?room=<id>`. */
  isOpen: boolean
  /** The script of the room. The page names the one of the first room, so the browser loads it at the same time as the engine. */
  load: () => Promise<{ room: RoomDescription }>
}

/** The rooms of the reader from the left to the right. The first one is the room behind the shutter. */
export const ROOMS: readonly [RoomEntry, ...RoomEntry[]] = [
  { id: 'books', wing: 'BOOKS', isOpen: true, load: () => import('./books/bookRoom.ts') },
  { id: 'films', wing: 'VIDEO', isOpen: false, load: () => import('./films/filmRoom.ts') },
]
