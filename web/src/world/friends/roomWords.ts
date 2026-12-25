import type { SharingView } from 'art-library-client'

/** The names of the server, as in `RoomDescription.ts`. */
type Wing = 'BOOKS' | 'VIDEO' | 'GAMES'
type Room = 'books' | 'films' | 'games'
type Rooms = readonly { wing: string; isShared: boolean }[]

/** What a paper about the friends says of each room, also of a room that has no script yet. */
const WORDS: Record<Wing, { room: Room; progress: 'episodes' | 'hours' | null }> = {
  BOOKS: { room: 'books', progress: null },
  VIDEO: { room: 'films', progress: 'episodes' },
  GAMES: { room: 'games', progress: 'hours' },
}
const wordsOf = (wing: string) => WORDS[wing as Wing]
const has = (rooms: Rooms, room: Room) => rooms.some(({ wing }) => wordsOf(wing).room === room)

export const roomWord = (wing: string): Room => wordsOf(wing).room

/** The rooms that friends see, for a sentence such as "they see your books". */
export function seenRooms({ isLoaded, wings }: Pick<SharingView, 'isLoaded'> & { wings: Rooms }): Room | 'all' | 'some' | 'none' | 'other' {
  if (!isLoaded) return 'other'
  const [first, ...others] = wings.filter(({ isShared }) => isShared)
  if (!first) return 'none'
  if (others.length + 1 < wings.length) return 'some'
  return others.length > 0 ? 'all' : roomWord(first.wing)
}

/** What the box "progress" covers in these rooms. `null`: a book has no progress, so the box would do nothing. */
export function progressOf(rooms: Rooms): 'episodes' | 'hours' | 'other' | null {
  const [first = null, ...others] = new Set(rooms.flatMap(({ wing }) => wordsOf(wing).progress ?? []))
  return others.length > 0 ? 'other' : first
}

/** What the box for the dates covers. */
export const datesOf = (rooms: Rooms): 'books' | 'films' | 'other' => (has(rooms, 'films') ? 'films' : has(rooms, 'games') ? 'other' : 'books')

/** What friends always see. Only a copy of a game has a store. */
export const alwaysSeen = (rooms: Rooms): 'books' | 'stores' | 'other' => (has(rooms, 'games') ? 'stores' : has(rooms, 'films') ? 'other' : 'books')
