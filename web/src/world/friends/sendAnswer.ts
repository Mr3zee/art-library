import type { LetterView } from 'art-library-client'
import type { FriendsState } from './FriendsState.ts'
import type { LetterAnswer } from './LetterWords.tsx'
import type { LettersState } from './useLetters.ts'

/** Tells the server what the reader answered. */
export function sendAnswer(answer: LetterAnswer, letter: LetterView, model: LettersState['model'], { sharing, sharingModel }: FriendsState) {
  const { id, newLock } = letter
  switch (answer) {
    case 'accept':
      // The boxes are on the sheet, so the reader saw them.
      if (sharing.mustReview) sharingModel.confirm()
      model.accept(id, newLock?.offeredKeyId)
      break
    case 'decline':
      model.decline(id)
      break
    case 'block':
    case 'block-domain':
      model.blockSender(id, answer === 'block-domain')
      break
    case 'remove':
      model.endContact(id)
      break
    case 'confirm':
      if (newLock) model.confirmLock(id, newLock.offeredKeyId)
      break
    case 'put-away':
      model.putAway(id)
  }
}
