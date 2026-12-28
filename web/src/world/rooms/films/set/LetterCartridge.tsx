import type { LetterView } from 'art-library-client'
import { useContext, useEffect, useState } from 'react'
import { playSound } from '../../../../sound/player.ts'
import { say, t } from '../../../../texts/texts.ts'
import { useLatest } from '../../../../useLatest.ts'
import type { Engine } from '../../../Engine.ts'
import type { FriendsState } from '../../../friends/FriendsState.ts'
import { nameIn } from '../../../friends/friendTexts.ts'
import { HolderContext, type Holder } from '../../../friends/holder.ts'
import { FriendSide, LetterWords } from '../../../friends/LetterWords.tsx'
import { titleOf } from '../../../friends/letterTitle.ts'
import { sendAnswer } from '../../../friends/sendAnswer.ts'
import type { LettersState } from '../../../friends/useLetters.ts'
import type { Rect } from '../../../papers/rect.ts'
import { CaseSheet } from './CaseSheet.tsx'
import { hasSheet, type LetterInHand } from './letterInHand.ts'

interface LetterCartridgeProps {
  engine: Engine
  held: LetterInHand
  letters: LettersState
  book: FriendsState
  slot: Rect
  /** The folded sheet, for a letter that has one: its cartridge, and its own place. */
  places: { cartridge: Rect; leaflet: Rect }
  sheetHolder: Holder
  signature: string
  onChange: (change: Partial<LetterInHand>) => void
  onPutBack: () => void
  onSharing: () => void
  onGone: () => void
  announce: (text: string) => void
}

/** The letter in the hand: its words on the label of the gray cartridge, or on the folded sheet in it. */
export function LetterCartridge({ engine, held, letters, book, slot, places, sheetHolder, signature, onChange, onPutBack, onSharing, onGone, announce }: LetterCartridgeProps) {
  const { Thing, place } = useContext(HolderContext)
  const { view, model } = letters
  const { question, answer, end, isSheetOut } = held
  const [last, setLast] = useState(held.letter)
  const current = view.letters.find(({ id }) => id === held.letter.id)
  if (current && current !== last) setLast(current)
  const letter = current ?? last
  const [isWritten, setIsWritten] = useState(false)
  const name = nameIn(letter)
  const problem = say(view.problem?.message)
  const isListed = current !== undefined
  // The server refused the answer, so the reader can give another one.
  const isRefused = answer !== null && isListed && !letter.isBusy && problem !== null
  const friend = book.friends.cards.find(({ address, condition }) => address === letter.address && condition !== 'SENT')
  // The list of the friends can come a moment after the list of the letters.
  const isGone = !isListed && end === null && held.isOpen && (answer === null || (answer === 'accept' && isWritten && !friend))
  const canFinish = end === null && answer !== null && !isListed && isWritten && (answer !== 'accept' || friend !== undefined)
  const { finish, refuse } = useLatest({
    finish: () => {
      if (answer === 'accept') {
        if (!friend) return
        announce(t('friends.set.letter.accepted.spoken', { name }))
        onChange({ end: { kind: 'friend', friendId: friend.id } })
      } else if (answer === 'confirm' || answer === 'put-away') {
        if (answer === 'confirm') announce(t('friends.letter.confirmed.spoken'))
        onChange({ end: { kind: 'posted' }, question: null })
      } else {
        announce(t('friends.set.letter.ended.spoken'))
        onChange({ end: { kind: 'falls' } })
      }
    },
    refuse: () => {
      setIsWritten(false)
      onChange({ answer: null, question: null })
    },
  })
  useEffect(() => {
    if (canFinish) finish()
  }, [canFinish, finish])
  useEffect(() => {
    if (isRefused) refuse()
  }, [isRefused, refuse])
  useEffect(() => {
    if (problem !== null) announce(problem)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem])
  useEffect(() => {
    if (isGone) announce(t('friends.letter.gone'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGone])
  const isLong = hasSheet(held.letter)
  const label = letter.address === null ? t('friends.letter.plain.spoken') : t('friends.letter.spoken', { name })
  const focusKey = `${question ?? ''} ${String(answer !== null)} ${String(isGone)}`
  const words = (
    <LetterWords
      {...{ letter, book, question, answer, isGone, problem, signature, onSharing, onPutBack }}
      onAsk={(next) => { onChange({ question: next }) }}
      onAnswer={(next) => {
        model.dismissProblem()
        onChange({ answer: next })
        if (next === 'accept') playSound('pen')
        sendAnswer(next, letter, model, book)
      }}
      onWritten={() => { setIsWritten(true) }}
      onSink={() => { onChange({ end: { kind: 'posted' }, question: null }) }}
      onDismiss={() => { model.dismissProblem() }}
    />
  )
  const isFriend = end?.kind === 'friend' && !isSheetOut
  return (
    <>
      <Thing engine={engine} label={label} place={place(slot, slot)} slot={slot} isOpen={held.isOpen || isSheetOut} isLifted={question !== null} isTorn={end?.kind === 'falls' && !isSheetOut} focusKey={isLong ? '' : focusKey} onGone={onGone}>
        {isFriend && friend ? <FriendSide card={friend} /> : isLong ? <ShortWords letter={letter} /> : words}
      </Thing>
      {isLong && isSheetOut && (
        <HolderContext value={sheetHolder}>
          <CaseSheet engine={engine} label={label} cartridge={places.cartridge} place={places.leaflet} isOpen={held.isOpen && end === null} focusKey={focusKey} onGone={() => { onChange({ isSheetOut: false }) }}>
            {words}
          </CaseSheet>
        </HolderContext>
      )}
    </>
  )
}

/** The label of a letter whose words are on its sheet. */
function ShortWords({ letter }: { letter: LetterView }) {
  return (
    <>
      <p className="friend-name" dir="auto">{titleOf(letter)}</p>
      {letter.address !== null && <p className="friend-address">{letter.address}</p>}
    </>
  )
}
