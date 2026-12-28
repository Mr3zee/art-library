import { say, t } from '../../../../texts/texts.ts'
import type { FriendsState } from '../../../friends/FriendsState.ts'

/** The server didn't take a change of what friends see. The paper in the hand of the reader says so. The page announces it already. */
export function SharingNote({ sharing, sharingModel }: Pick<FriendsState, 'sharing' | 'sharingModel'>) {
  if (!sharing.problem) return null
  return (
    <p className="friend-note sharing-note" data-problem>
      {say(sharing.problem.message)}{' '}
      {sharing.canTryAgain && <><button type="button" className="paper-word" onClick={() => { sharingModel.tryAgain() }}>{t('friends.clasp.again')}</button>{' '}</>}
      <button type="button" className="paper-word" data-quiet onClick={() => { sharingModel.dismissProblem() }}>{t('friends.note.leave')}</button>
    </p>
  )
}
