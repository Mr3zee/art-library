import type { AddressCardView, InviteLinkView } from 'art-library-client'
import { sortNameOf } from '../../friends/friendTexts.ts'
import { orderRow } from '../../friends/rackPlan.ts'

/** The colors of the cases. The name and the address say who a friend is, and the color is only a help. */
export const CASES = ['teal', 'amber', 'rust', 'violet', 'moss', 'blue', 'walnut', 'wine'] as const
export type CaseColor = (typeof CASES)[number]

/** What a cartridge of the row shows. */
export interface CartridgeLook {
  id: string
  /** The words on its narrow side. */
  name: string
  case: CaseColor | 'you' | 'new' | 'sent' | 'mailer' | 'letter'
  /** A sent request is in pencil until the friend accepts it. */
  isPencil: boolean
  /** The library of the friend isn't open, so the label is gray. */
  isGray: boolean
  /** Only for a letter. */
  letter?: {
    isRequest: boolean
    /** Nobody opened it, so it stands a little forward. */
    isNew: boolean
  }
}

/** The two cartridges that never move. */
export const [YOU, NEW] = ['you', 'new'] as const

/** The same address always has the same color, on each device. */
export function caseOf(address: string): CaseColor {
  let sum = 0
  for (const letter of address.toLowerCase()) sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 65_521
  return CASES[sum % CASES.length] ?? 'teal'
}

/** A friend without an open library. "New lock" isn't a pause: the reader must do something, so its label stays pale. */
const GRAY = new Set(['WAITING', 'PAUSED', 'NOT_AVAILABLE'])
const KNOWN = new Set([...GRAY, 'OPEN', 'NEW_LOCK', 'SENT'])

function lookOf(card: AddressCardView): CartridgeLook {
  const isPencil = card.condition === 'SENT'
  return {
    id: card.id,
    name: sortNameOf(card),
    case: isPencil ? 'sent' : caseOf(card.address),
    isPencil,
    // A state that this version doesn't know is as a pause.
    isGray: GRAY.has(card.condition) || !KNOWN.has(card.condition),
  }
}

/** The ID of a letter in the row. A request and the friend that it becomes are two cartridges. */
export const rowIdOf = (letterId: string) => `letter ${letterId}`

/** The gray cartridges, in the order of the letters. A request has no word on its band, because its sender selects the name (P-288). */
export const letterLooks = (letters: readonly { id: string; kind: string; isNew: boolean }[], wordOf: (kind: string) => string): CartridgeLook[] => letters.map(({ id, kind, isNew }) => {
  const isRequest = kind === 'REQUEST'
  return { id: rowIdOf(id), name: isRequest ? '' : wordOf(kind), case: 'letter', isPencil: false, isGray: false, letter: { isRequest, isNew } }
})

/**
 * The cartridges between "You" and "+ New", from the left.
 *
 *
 * @param inviteName the words on a mailer, for the end of its link
 */
export function looksOf(cards: readonly AddressCardView[], invites: readonly InviteLinkView[], inviteName: (invite: InviteLinkView) => string, compare: (one: string, other: string) => number): CartridgeLook[] {
  const all = new Map<string, CartridgeLook>([
    ...cards.map((card) => [card.id, lookOf(card)] as const),
    ...invites.map((invite) => [invite.id, { id: invite.id, name: inviteName(invite), case: 'mailer', isPencil: false, isGray: invite.isUsed }] as const),
  ])
  return orderRow(cards.map((card) => ({ id: card.id, sortName: sortNameOf(card) })), invites, compare).flatMap((id) => all.get(id) ?? [])
}
