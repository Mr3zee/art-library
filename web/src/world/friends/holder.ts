import { createContext, useContext, type ComponentType } from 'react'
import { say, t, type ClientMessage, type MessageName } from '../../texts/texts.ts'
import { CardInHand, type CardInHandProps } from './CardInHand.tsx'
import { POCKET_CARD_Z } from '../depths.ts'
import { placeCard } from './cardPlace.ts'
import type { Rect } from '../papers/rect.ts'

/** The thing that has the words of a card while it is in the hand: a sheet of card, or a cartridge. */
export interface Holder {
  readonly Thing: ComponentType<CardInHandProps>
  /** Its place on the window. */
  readonly place: (slot: Rect, least: { width: number; height: number }) => Rect
  /** The depth of its words in the room. The rubber works there. */
  readonly z: number
  /** The words of a card that aren't right for this thing. The other text has the same parameters. */
  readonly words: Partial<Record<MessageName, MessageName>>
}

export const HolderContext = createContext<Holder>({ Thing: CardInHand, place: placeCard, z: POCKET_CARD_Z, words: {} })

/** The text of a message of a view model, in the words of the thing. */
export const sayFor = (words: Holder['words'], message: ClientMessage | null | undefined): string | null =>
  say(message && { id: words[message.id as MessageName] ?? message.id, args: message.args })

/** `sayFor` for the thing in the hand. */
export function useCardMessages(): (message: ClientMessage | null | undefined) => string | null {
  const { words } = useContext(HolderContext)
  return (message) => sayFor(words, message)
}

/** The texts for the thing in the hand. */
export function useCardTexts(): typeof t {
  const { words } = useContext(HolderContext)
  return (name: MessageName, ...values: unknown[]) => (t as (name: MessageName, ...values: unknown[]) => string)(words[name] ?? name, ...values)
}
