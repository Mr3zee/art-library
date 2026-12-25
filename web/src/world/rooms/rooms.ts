import type { RoomDescription, Wing } from './RoomDescription.ts'

interface RoomEntry {
  /** The same one as in the description. The page knows the room by it before the script of the room is there, see `first/looks.ts`. */
  id: string
  wing: Wing
  /** The script of the room. The page names the one of the first room, so the browser loads it at the same time as the engine. */
  load: () => Promise<{ room: RoomDescription }>
}

/** The rooms that the app has. The account of the reader says which ones there are, and their order. */
export const ROOMS: readonly [RoomEntry, ...RoomEntry[]] = [
  { id: 'books', wing: 'BOOKS', load: () => import('./books/bookRoom.ts') },
  { id: 'films', wing: 'VIDEO', load: () => import('./films/filmRoom.ts') },
]

/** `null` when the app has no room for this wing yet. */
export const idOfWing = (wing: string): string | null => ROOMS.find((room) => room.wing === wing)?.id ?? null
