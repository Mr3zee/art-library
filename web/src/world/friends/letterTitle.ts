import type { LetterView } from 'art-library-client'
import { t } from '../../texts/texts.ts'
import { nameIn } from './friendTexts.ts'

/** The first line of a letter. */
export function titleOf(letter: LetterView): string {
  const name = nameIn(letter)
  switch (letter.kind) {
    case 'REQUEST': return t('friends.letter.request.title', { name })
    case 'INVITE_USED': return t('friends.letter.used.title', { name })
    case 'NEW_LOCK': return t('friends.letter.lock.title')
    case 'INVITE_NOT_VALID': return t('friends.letter.invalid.title')
    case 'FRIENDS_EXIST': return t('friends.letter.exist.title')
    case 'PASSWORD_LINK_USED': return t('friends.letter.password.title')
    case 'INSTANCE_KEY': return t('friends.letter.key.title')
    default: return t('friends.letter.other.title')
  }
}
