import { useEffect, useId, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import type { Engine } from '../Engine.ts'
import type { Rect } from '../papers/rect.ts'
import { CardInHand, type CardHandle } from './CardInHand.tsx'
import { placeCard } from './cardPlace.ts'
import { progressOf, seenRooms } from './roomWords.ts'
import { SharingBoxes, SharingProblem } from './SharingCard.tsx'
import type { AddressBookState } from './useAddressBook.ts'

interface EmptyCardProps {
  engine: Engine | null
  book: AddressBookState
  /** The place of the empty cards on the window. */
  slot: Rect
  isOpen: boolean
  onSend: () => void
  onPutBack: () => void
  onGone: () => void
  announce: (text: string) => void
}

const SIZE = { width: 330, height: 338 }
/** The fifth box needs more space. */
const FIFTH = 28

/**
 * The empty card. The reader writes an address or an invite link on its front. The back has the complete address and what the friend will see. Only
 * the word on the back sends something.
 */
export function EmptyCard({ engine, book, slot, isOpen, onSend, onPutBack, onGone, announce }: EmptyCardProps) {
  const { draft } = book.friends
  const card = useRef<CardHandle>(null)
  // The card keeps its size while it is out.
  const [size] = useState({ width: SIZE.width, height: SIZE.height + (progressOf(book.sharing.wings) === null ? 0 : FIFTH) })
  const wantsBack = draft.phase !== 'WRITING'
  // The words change while the reader sees only the edge of the card.
  const [isBack, setIsBack] = useState(wantsBack)
  const [shown, setShown] = useState(draft)
  if (isBack === wantsBack && shown !== draft) setShown(draft)
  useLayoutEffect(() => {
    if (isBack === wantsBack) return
    playSound('paper')
    card.current?.turnOver(() => {
      setIsBack(wantsBack)
    })
  }, [isBack, wantsBack])
  const side = { book, draft: shown, onPutBack, announce }
  return (
    <CardInHand ref={card} engine={engine} label={t('friends.new.title')} place={placeCard(slot, size)} slot={slot} isOpen={isOpen} focusKey={String(isBack)} onGone={onGone}>
      {isBack ? <Back {...side} onSend={onSend} /> : <Front {...side} />}
    </CardInHand>
  )
}

interface SideProps extends Pick<EmptyCardProps, 'book' | 'onPutBack' | 'announce'> {
  draft: AddressBookState['friends']['draft']
}

function Front({ book, draft, onPutBack, announce }: SideProps) {
  const { friends, friendsModel } = book
  const isAlone = !friends.otherInstancesAllowed
  const noteId = useId()
  const line = useRef<HTMLInputElement>(null)
  const { text, problem } = draft
  // A link has a secret, and React copies a `value` into the markup of the page.
  useLayoutEffect(() => {
    if (line.current && line.current.value !== text) line.current.value = text
  }, [text])
  useEffect(() => {
    if (problem) announce(problem)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem])
  const turn = (event: SyntheticEvent) => {
    event.preventDefault()
    playSound('pen')
    friendsModel.checkRecipient()
    line.current?.focus({ preventScroll: true })
  }
  return (
    <form className="friend-form" onSubmit={turn} noValidate>
      <p className="friend-name">{t('friends.new.title')}</p>
      <label className="friend-line" data-problem={problem !== null}>
        <span>{t(isAlone ? 'friends.new.line.alone' : 'friends.new.line')}</span>
        <input
          ref={line}
          type="text"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          maxLength={600}
          aria-invalid={problem !== null}
          aria-describedby={noteId}
          onChange={(event) => { friendsModel.typeRecipient(event.target.value) }}
        />
      </label>
      <p id={noteId} className="friend-note" data-problem={problem !== null}>
        {problem ?? t(isAlone ? 'friends.new.hint.alone' : 'friends.new.hint')}
      </p>
      <div className="friend-ways">
        <button type="submit" className="paper-word">{t('friends.new.turn')}</button>
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.card.put-back')}</button>
      </div>
    </form>
  )
}

function Back({ book, draft, onSend, onPutBack, announce }: SideProps & { onSend: () => void }) {
  const { friends, friendsModel, sharing, sharingModel } = book
  const { recipient, foreignOrigin } = draft
  const problem = friends.problem?.text ?? null
  useEffect(() => {
    if (problem !== null) announce(problem)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem])
  return (
    <>
      <p className="friend-address friend-to">{recipient}</p>
      <div className="friend-says">
        {problem !== null && <p className="friend-note" data-problem>{problem}</p>}
        {foreignOrigin != null && <p className="friend-note">{t('friends.new.origin', { origin: foreignOrigin, own: window.location.origin })}</p>}
        <p>{t('friends.new.back.text', { rooms: seenRooms(sharing) })}</p>
        {sharing.isLoaded && <SharingBoxes sharing={sharing} model={sharingModel} />}
        <SharingProblem sharing={sharing} model={sharingModel} />
      </div>
      <div className="friend-ways">
        <button type="button" className="paper-word" onClick={onSend}>{t('friends.new.send')}</button>
        <button type="button" className="paper-word" onClick={() => { friendsModel.changeRecipient() }}>{t('friends.new.change')}</button>
        <button type="button" className="paper-word" data-quiet onClick={onPutBack}>{t('friends.card.put-back')}</button>
      </div>
    </>
  )
}
