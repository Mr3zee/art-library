import type { AddressCardView, LetterView } from 'art-library-client'
import { t } from '../../texts/texts.ts'
import { inDomain } from './friendDomain.ts'
import { LockWords } from './FriendCard.tsx'
import { dayOf, nameIn, nameOnCard, writtenState } from './friendTexts.ts'
import { seenRooms } from './roomWords.ts'
import { SharingBoxes } from './SharingCard.tsx'
import type { AddressBookState } from './useAddressBook.ts'

/** The first pull asks one of these. The second one is the answer with the same name. */
export type LetterQuestion = 'decline' | 'block' | 'block-domain' | 'remove'
export type LetterAnswer = LetterQuestion | 'accept' | 'confirm' | 'put-away'

export interface LetterWordsProps {
  letter: LetterView
  book: AddressBookState
  question: LetterQuestion | null
  /** The answer that is on its way to the server. */
  answer: LetterAnswer | null
  /** The letter isn't valid any more, and the reader still holds it. */
  isGone: boolean
  problem: string | null
  signature: string
  onAsk: (question: LetterQuestion | null) => void
  onAnswer: (answer: LetterAnswer) => void
  /** The signature or the note of the librarian is complete. */
  onWritten: () => void
  onSharing: () => void
  onPutBack: () => void
  onSink: () => void
  onDismiss: () => void
}

/** The words of a letter. The complete address is always there, because the sender selects the name (T-101). */
export function LetterWords(props: LetterWordsProps) {
  const { letter, question, answer, isGone, problem, signature, onAsk, onAnswer, onWritten, onSink, onPutBack, onDismiss } = props
  const { address, newLock } = letter
  const isSending = !isGone && answer !== null && answer !== 'accept'
  return (
    <>
      <p className="friend-name" dir="auto">{titleOf(letter)}</p>
      {address !== null && <p className="friend-address">{address}</p>}
      {problem !== null && (
        <p className="friend-note" data-problem>
          {problem} <button type="button" className="paper-word" onClick={onDismiss}>{t('friends.note.leave')}</button>
        </p>
      )}
      {isGone ? <p className="friend-says">{t('friends.letter.gone')}</p> : question ? <p className="friend-says" role="alert">{questionText(question, letter)}</p> : <Body {...props} />}
      <div className="friend-ways" inert={isSending}>
        {isGone ? (
          <Word text={t('friends.note.leave')} onUse={onSink} />
        ) : answer === 'accept' ? (
          <p className="letter-sign" onAnimationEnd={onWritten}>{signature}</p>
        ) : question ? (
          <>
            <Word text={t('friends.letter.tear')} onUse={() => { onAnswer(question) }} />
            {question === 'block' && blockableDomain(props) !== null && <Word text={t('friends.letter.block-domain', { domain: inDomain(address) ?? '' })} onUse={() => { onAsk('block-domain') }} />}
            <Word text={t('friends.card.rub.leave')} isQuiet onUse={() => { onAsk(null) }} />
          </>
        ) : (
          <>
            {letter.kind === 'REQUEST' && (
              <>
                <Word text={t('friends.letter.accept')} onUse={() => { onAnswer('accept') }} />
                <Word text={t('friends.letter.decline')} onUse={() => { onAsk('decline') }} />
                <Word text={t('friends.letter.block')} onUse={() => { onAsk('block') }} />
              </>
            )}
            {letter.kind === 'NEW_LOCK' && newLock && <Word text={t('friends.card.lock.confirm')} onUse={() => { onAnswer('confirm') }} />}
            {letter.canPutAway && <Word text={t('friends.note.leave')} onUse={() => { onAnswer('put-away') }} />}
            {(letter.kind === 'NEW_LOCK' || (letter.kind === 'INVITE_USED' && letter.isFriend)) && <Word text={t(letter.isFriend ? 'friends.letter.remove' : 'friends.letter.cancel')} onUse={() => { onAsk('remove') }} />}
            <Word text={t('friends.letter.put-back')} isQuiet onUse={onPutBack} />
          </>
        )}
      </div>
      {/* The printed words stay on the sheet, and the librarian writes a note above them. */}
      {isSending && <p className="friend-pencil letter-sends" onAnimationEnd={onWritten}>{t('friends.letter.sending')}</p>}
    </>
  )
}

/** The second click of a double click isn't a press of its own, because the words change under the pointer. */
function Word({ text, isQuiet, onUse }: { text: string; isQuiet?: boolean; onUse: () => void }) {
  return <button type="button" className="paper-word" data-quiet={isQuiet} onClick={({ detail }) => { if (detail <= 1) onUse() }}>{text}</button>
}

/** A block of the own library would also stop its other readers, so the sheet doesn't offer it. */
function blockableDomain({ letter, book }: LetterWordsProps): string | null {
  const domain = inDomain(letter.address)
  return domain !== null && domain !== inDomain(book.friends.ownAddress) ? domain : null
}

function titleOf(letter: LetterView): string {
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

function questionText(question: LetterQuestion, letter: LetterView): string {
  const name = nameIn(letter)
  switch (question) {
    case 'decline': return t('friends.letter.decline.text', { name })
    case 'block': return t('friends.letter.block.text', { name, address: letter.address ?? '' })
    case 'block-domain': return t('friends.letter.block-domain.text', { domain: inDomain(letter.address) ?? '' })
    case 'remove': return letter.isFriend ? t('friends.card.remove.text', { name }) : t('friends.card.rub.text')
  }
}

function Body({ letter, book, onSharing }: LetterWordsProps) {
  const { sharing, sharingModel } = book
  const name = nameIn(letter)
  const { newLock, receivedAtMillis } = letter
  switch (letter.kind) {
    case 'REQUEST':
      return (
        <div className="friend-says">
          {letter.isFriendAlready && <p className="letter-care">{t('friends.letter.request.again', { name })}</p>}
          {letter.hasUnconfirmedInvite && <p className="letter-care">{t('friends.letter.request.invite')}</p>}
          {newLock && <LockWords name={name} lock={newLock} />}
          <p>{t('friends.letter.request.text', { name, rooms: seenRooms(sharing) })}</p>
          <div className="letter-boxes">
            {sharing.isLoaded && <SharingBoxes sharing={sharing} model={sharingModel} />}
            <p><button type="button" className="paper-word" onClick={onSharing}>{t('friends.letter.sharing')}</button></p>
          </div>
        </div>
      )
    case 'NEW_LOCK': return <div className="friend-says">{newLock && <LockWords name={name} lock={newLock} />}</div>
    case 'INVITE_USED': return <p className="friend-says">{t(letter.isFriend ? 'friends.letter.used.text' : 'friends.letter.used.left')}</p>
    case 'INVITE_NOT_VALID': return <p className="friend-says">{t('friends.letter.invalid.text')}</p>
    case 'FRIENDS_EXIST': return <p className="friend-says">{t('friends.letter.exist.text')}</p>
    case 'PASSWORD_LINK_USED': return <p className="friend-says">{t('friends.letter.password.text', { day: receivedAtMillis == null ? '' : dayOf(receivedAtMillis) })}</p>
    case 'INSTANCE_KEY':
      return (
        <div className="friend-says">
          {letter.isBackupMissing && <p>{t('friends.letter.key.backup')}</p>}
          {letter.isKeyRejected && <p>{t('friends.letter.key.rejected')}</p>}
        </div>
      )
    default: return <p className="friend-says">{t('friends.letter.other.text')}</p>
  }
}

/** The other side of an accepted request: the card for the address book. */
export function FriendSide({ card }: { card: AddressCardView }) {
  return (
    <>
      <p className="friend-name" dir="auto">{nameOnCard(card) ?? card.address}</p>
      <p className="friend-address">{card.address}</p>
      <p className="friend-says">{writtenState(card)}</p>
    </>
  )
}
