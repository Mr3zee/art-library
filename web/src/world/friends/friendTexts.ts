import type { AddressCardView, LetterView } from 'art-library-client'
import { t, writeDay } from '../../texts/texts.ts'

const STATES = {
  OPEN: 'friends.state.open',
  WAITING: 'friends.state.waiting',
  NEW_LOCK: 'friends.state.new-lock',
  PAUSED: 'friends.state.paused',
  NOT_AVAILABLE: 'friends.state.not-available',
} as const

const isKnown = (condition: string): condition is keyof typeof STATES => condition in STATES

export const dayOf = (millis: number) => {
  const date = new Date(millis)
  return writeDay([date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-'))
}

/** The state of a card in the words of the room. A state that this version doesn't know is as a pause. */
export function stateOf({ condition, sentAtMillis, expiresAtMillis }: AddressCardView): string {
  if (sentAtMillis != null && expiresAtMillis != null) return t('friends.state.sent', { sent: dayOf(sentAtMillis), end: dayOf(expiresAtMillis) })
  return t(isKnown(condition) ? STATES[condition] : 'friends.state.paused')
}

/** An open friend is the usual case, so its card has no line for the state. */
export const writtenState = (card: AddressCardView): string | null => (card.condition === 'OPEN' ? null : stateOf(card))

/** The name on the card, or the first part of the address for a friend without one. A sent request has only its address. */
export const nameOnCard = ({ displayName, address, condition }: AddressCardView): string | null => (condition === 'SENT' ? null : displayName || address.replace(/@.*$/s, ''))

export const sortNameOf = (card: AddressCardView): string => nameOnCard(card) ?? card.address

/** A friend whose lock isn't sure, and one whose library didn't confirm yet, have no door. */
export const canVisit = ({ condition }: AddressCardView): boolean => !['SENT', 'WAITING', 'NEW_LOCK'].includes(condition)

/** A key in groups of four characters, so that two people can compare it by phone. */
export const inGroups = (keyId: string): string => keyId.match(/.{1,4}/g)?.join(' ') ?? keyId

export function speakCard(card: AddressCardView): string {
  const { address } = card
  const name = nameOnCard(card)
  return name === null ? t('friends.card.take-sent.spoken', { address, state: stateOf(card) }) : t('friends.card.take.spoken', { name, address, state: stateOf(card) })
}

/** The focus goes back to the line of a calling card with this name. */
export const focusOfInvite = (id: string): string => `invite-${id}`

/** The name of the other person in a letter. The sender selects it, so the complete address is always beside it. */
export const nameIn = ({ displayName, address }: LetterView): string => displayName || (address ?? '').replace(/@.*$/s, '')
