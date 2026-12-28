import { BOOK_ROOM } from './list/bookRoom.ts'
import { FILM_ROOM } from './list/filmRoom.ts'
import { GAME_ROOM } from './list/gameRoom.ts'
import { FIRST } from './list/first.ts'
import { FRIENDS } from './list/friends.ts'
import { FRIENDS_SET } from './list/friendsSet.ts'
import { KEEPER } from './list/keeper.ts'
import { PAPERS } from './list/papers.ts'
import { ROOM_FIGURES } from './list/rooms.ts'
import type { WorldElement } from './types.ts'

/** All elements of the world. The catalog, its page, and `docs/visual-audit.md` have the same IDs. A test finds a part of the world without an entry. */
export const ELEMENTS: readonly WorldElement[] = [...BOOK_ROOM, ...FILM_ROOM, ...GAME_ROOM, ...PAPERS, ...KEEPER, ...ROOM_FIGURES, ...FRIENDS, ...FRIENDS_SET, ...FIRST]
