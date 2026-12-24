import type { RoomDescription, Wing } from './RoomDescription.ts'

interface RoomEntry {
  wing: Wing
  /** The script of the room. The page names the one of the first room, so the browser loads it at the same time as the engine. */
  load: () => Promise<{ room: RoomDescription }>
}

/** The rooms of the reader from the left to the right. The first one is the room behind the shutter. */
export const ROOMS: readonly [RoomEntry, ...RoomEntry[]] = [{ wing: 'BOOKS', load: () => import('./books/bookRoom.ts') }]

/** The room that the reader sees first. */
export const firstRoom: Promise<RoomDescription> = ROOMS[0].load().then(({ room }) => room)
