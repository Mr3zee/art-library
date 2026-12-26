import { t } from '../../texts/texts.ts'
import type { Wing } from '../rooms/RoomDescription.ts'

const KINDS = { BOOKS: 'other', VIDEO: 'VIDEO', GAMES: 'GAMES' } as const satisfies Record<Wing, string>

/** The things of a room, for a text of the crate that has a word for each kind. */
export const kindIn = (wing: Wing) => ({ wing: KINDS[wing] })

/** The number of the things in the crate with their noun: a room of films has cans, and a room of games has games. */
export function thingsIn(wing: Wing, count: number): string {
  if (wing === 'VIDEO') return t('crate.things.cans', { count })
  return wing === 'GAMES' ? t('crate.things.games', { count }) : t('crate.things.books', { count })
}
