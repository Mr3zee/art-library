import { formats, t, type MessageName } from '../../../texts/texts.ts'
import { letterButton } from '../../friends/letterButton.ts'
import { lettersOn } from '../../friends/rackPlan.ts'
import { defineObject, type Public } from '../../objects/RoomObject.ts'
import { FriendsSet } from './FriendsSet.ts'
import { letterLooks, looksOf, NEW, YOU, type CartridgeLook } from './rowLooks.ts'

declare module '../../objects/roles.ts' {
  interface FriendsBodies {
    friendsSet?: Public<FriendsSet>
  }
}

const own = (id: typeof YOU | typeof NEW, name: string): CartridgeLook => ({ id, name, case: id, isPencil: false, isGray: false })

const writeLetters = (names: readonly string[]) => {
  const letters = lettersOn(names)
  if (!letters) return ''
  return letters.first === letters.last ? letters.first : t('friends.set.letters', letters)
}

const WORDS: Partial<Record<string, Extract<MessageName, `friends.set.band.${string}`>>> = {
  NEW_LOCK: 'friends.set.band.lock',
  INVITE_USED: 'friends.set.band.used',
  INVITE_NOT_VALID: 'friends.set.band.invalid',
  FRIENDS_EXIST: 'friends.set.band.exist',
  PASSWORD_LINK_USED: 'friends.set.band.password',
  INSTANCE_KEY: 'friends.set.band.key',
}
/** The word on the band of a letter. */
const wordOf = (kind: string) => t(WORDS[kind] ?? 'friends.set.band.other')

/** The television set for friends. From far, it is one thing: a press brings the reader near to it. */
export const friendsSet = defineObject({
  isMover: true,
  create: (parts) => new FriendsSet(parts),
  update: (body, { letters: { waiting }, friends: { friends, invites, sharing, isThere, visit } }) => {
    const { cards } = friends
    const { links } = invites
    // The lists keep their identity until something changes.
    if (body.source.cards !== cards || body.source.links !== links || body.source.letters !== waiting) {
      body.source = { cards, links, letters: waiting }
      body.setRow(own(YOU, t('friends.set.you')), [...letterLooks(waiting, wordOf), ...looksOf(cards, links, ({ hint }) => t('friends.set.invite', { end: hint ?? '' }), formats().compare)], own(NEW, t('friends.set.new')), body.hasList !== friends.isLoaded)
      body.hasList = friends.isLoaded
    }
    body.askForSharing(sharing.mustReview && cards.length > 0)
    body.setPlates(t('friends.set.plate'), writeLetters)
    if (!visit.isActive && !isThere) body.endVisit()
    // The door hides the reel now, and a reel that turns draws frames.
    if (visit.isInside) body.turnReel(false)
  },
  describe: (body, { friends, letters, hasScene }) => [
    {
      role: 'button',
      name: 'friends',
      label: t(letters.waiting.some(({ isNew }) => isNew) ? 'friends.set.waits.spoken' : 'friends.set.spoken'),
      isExpanded: friends.isOpen,
      hotspot: () => body?.hotspot ?? null,
      use: friends.open,
    },
    // The near view has the letters in its row. The lists have no near view.
    ...(hasScene ? [] : letterButton(letters, () => null)),
  ],
})
