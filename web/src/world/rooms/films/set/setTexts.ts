import type { InviteLinkView } from 'art-library-client'
import { t, type MessageName } from '../../../../texts/texts.ts'
import { dayOf } from '../../../friends/friendTexts.ts'

/** A cartridge has film, and a card has paper, so some words differ. */
export const CARTRIDGE_WORDS = {
  'friends.card.spoken': 'friends.set.card.spoken',
  'friends.card.tear': 'friends.set.pull',
  'friends.state.not-available.text': 'friends.set.not-available',
  'friends.sharing.review': 'friends.set.leaflet.review',
  'friends.sharing.loading': 'friends.set.leaflet.loading',
  'friends.new.hint': 'friends.set.new.hint',
  'friends.new.hint.alone': 'friends.set.new.hint.alone',
  'friends.new.turn': 'friends.set.new.turn',
  'friends.new.origin': 'friends.set.new.origin',
  'friends.new.send': 'friends.set.new.send',
  'friends.calling.title': 'friends.set.invite.title',
  'friends.calling.blank': 'friends.set.invite.blank',
  'friends.calling.blank.alone': 'friends.set.invite.blank.alone',
  'friends.calling.once': 'friends.set.invite.once',
  'friends.calling.used': 'friends.set.invite.used',
  'friends.calling.tear-up': 'friends.set.invite.end',
  'friends.calling.tear': 'friends.set.pull',
  'friends.letter.tear': 'friends.set.pull',
  'friends.letter.sharing': 'friends.set.letter.sharing',
  'friends.letter.used.text': 'friends.set.letter.used.text',
  'friends.letter.exist.text': 'friends.set.letter.exist.text',
  'client.friends.friend-limit': 'friends.set.limit',
  'client.friends.invite-limit': 'friends.set.new.full',
  'client.friends.unconfirmed': 'friends.set.unconfirmed',
} as const satisfies Partial<Record<MessageName, MessageName>>

/** An open invite for a screen reader. The room and the near view use it. */
export const speakInvite = ({ hint, isUsed, expiresAtMillis }: InviteLinkView): string =>
  isUsed ? t('friends.set.invite.used.spoken', { end: hint ?? '' }) : t('friends.set.invite.spoken', { end: hint ?? '', day: dayOf(expiresAtMillis) })
