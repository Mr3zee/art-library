import { createLettersViewModel, type LetterView } from 'art-library-client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { gateway } from '../../gateway.ts'
import { t } from '../../texts/texts.ts'
import { useLatest } from '../../useLatest.ts'
import { useViewModel } from '../../useViewModel.ts'
import type { Engine } from '../Engine.ts'
import { useLateScript } from '../lateScript.ts'
import { formOf } from '../objects/envelopeForm.ts'
import type { WaitingLetter } from '../objects/Letters.ts'
import type { Rect } from '../papers/rect.ts'
import { bookScript } from './bookScript.ts'
import { nextOrder, type RackOrder } from './letterOrder.ts'
import type { FriendsState } from './FriendsState.ts'

const createLetters = () => createLettersViewModel(gateway)

/**
 * The way of the letter in the hand.
 *
 * - `rising`: it comes up out of the rack, or it waits for its script.
 * - `open`: the reader has it.
 * - `back`: it goes into its envelope and into the rack.
 * - `torn` and `away`: it is answered. The envelope tears, or it sinks out of the window.
 * - `card`: the reader accepted it. Its sheet is the card of the friend now, and it goes into the address book.
 */
export type LetterPhase = 'rising' | 'open' | 'back' | 'torn' | 'away' | 'card'

export interface HeldLetter {
  /** The letter as it was. An answered letter isn't in the list any more, and the sheet still has the words. */
  letter: LetterView
  phase: LetterPhase
  /** The place in the address book for the new card, on the window. */
  slot: Rect | null
}

interface LetterParts {
  engine: Engine | null
  book: FriendsState
  /** The session ended, or a visit goes on. */
  isAway: boolean
  /** An item is open, on its way to the reader, or on its way back. */
  isItemOut: boolean
  /** The open book, the cards, and the labels go back first. */
  clearRoom: () => void
  /** Gives the focus to an object in the render that closes the letter. */
  giveBack: (name: string) => void
  announce: (text: string) => void
}

/** The letters of the room: their order in the rack, and the one in the hand. */
export function useLetters({ engine, book, isAway, isItemOut, clearRoom, giveBack, announce }: LetterParts) {
  const [view, model] = useViewModel(createLetters)
  const [rack, setRack] = useState<RackOrder>({ ids: [], isSettled: false })
  const order = rack.ids
  const [held, setHeld] = useState<HeldLetter | null>(null)
  const [isLost, setIsLost] = useState(false)
  const script = useLateScript(bookScript)
  /** What the reader wants after the letter is in the rack again. */
  const next = useRef<(() => void) | null>(null)

  // The rack changes only while no letter is in the hand.
  const ids = view.letters.map(({ id }) => id)
  const wanted = held ? rack : nextOrder(rack, view.letters, view.isComplete)
  if (wanted.isSettled !== rack.isSettled || wanted.ids.length !== order.length || wanted.ids.some((id, index) => id !== order[index])) setRack(wanted)
  const mark = JSON.stringify(order.map((id): WaitingLetter => {
    const letter = view.letters.find((each) => each.id === id)
    // A letter that the reader answered isn't in the list, but it is in the hand.
    return { id, form: letter ? formOf(letter) : id, kind: (letter ?? held?.letter)?.kind ?? 'OTHER', isNew: letter?.isRead !== true }
  }))
  // The same letters give the same list, so the rack has nothing to do.
  const waiting = useMemo(() => JSON.parse(mark) as WaitingLetter[], [mark])

  const hadLetters = useRef<ReadonlySet<string> | null>(null)
  const key = ids.join('\n')
  useEffect(() => {
    const before = hadLetters.current
    const now = new Set(key === '' ? [] : key.split('\n'))
    // The letters that waited before the sign-in are no news. They come in several answers.
    hadLetters.current = view.isComplete ? now : null
    // The number of the letters is no news (P-048).
    if (view.isComplete && before && [...now].some((id) => !before.has(id))) announce(t('friends.letters.came.spoken'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, view.isComplete])

  useEffect(() => {
    const look = () => { model.setPageVisible(document.visibilityState === 'visible') }
    const refresh = () => { model.refresh() }
    look()
    document.addEventListener('visibilitychange', look)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', look)
      window.removeEventListener('focus', refresh)
    }
  }, [model])

  const body = engine?.objects.letters
  const isRising = held?.phase === 'rising'
  const heldId = held?.letter.id
  const { onOut } = useLatest({
    onOut: (id: string) => {
      setHeld((now) => (now?.letter.id === id && now.phase === 'rising' ? { ...now, phase: 'open' } : now))
    },
  })
  const isReady = script.phase === 'ready'
  useEffect(() => {
    if (!isRising || heldId === undefined || !isReady) return
    if (body) body.take(heldId, () => { onOut(heldId) })
    else onOut(heldId)
  }, [isRising, heldId, isReady, body, onOut])
  if (isRising && script.phase === 'failed') {
    setHeld(null)
    setIsLost(true)
  }

  /** The letter goes into its envelope and behind the others in the rack. */
  const putBack = () => {
    if (held?.phase !== 'open') return
    model.dismissProblem()
    giveBack('letters')
    const { id } = held.letter
    body?.makeSpace(id)
    // With more letters than the rack holds, this one goes up the chute, and the next one comes down.
    setRack({ ids: [...order.filter((each) => each !== id), id], isSettled: true })
    setHeld({ ...held, phase: 'back' })
  }
  const canStay = !isAway
  const latest = useLatest({ putBack })
  useEffect(() => {
    if (!canStay && held?.phase === 'open') latest.putBack()
  }, [canStay, held, latest])
  // The address book closes at the end of a session, so the card has no place to go.
  if (!canStay && held?.phase === 'card') setHeld({ ...held, phase: 'away' })

  /** The next letter of the rack, or the address book when there is none. */
  const focusAfter = () => {
    giveBack(order.some((id) => id !== heldId && ids.includes(id)) ? 'letters' : 'friends')
  }
  return {
    view,
    model,
    waiting,
    held,
    /** The letter is in front of the reader, also on its way. */
    isThere: held !== null,
    /** The reader reads the letter, so the room behind it isn't active. */
    isOpen: held?.phase === 'rising' || held?.phase === 'open' || held?.phase === 'card',
    /** The script of the papers didn't load. */
    hasSlip: isLost,
    leaveSlip: () => {
      setIsLost(false)
      giveBack('letters')
    },
    open: () => {
      const letter = view.letters.find(({ id }) => id === order[0])
      if (held || !letter || isAway || isItemOut) return
      clearRoom()
      setIsLost(false)
      bookScript.load()
      model.dismissProblem()
      model.read(letter.id)
      setHeld({ letter, phase: 'rising', slot: null })
    },
    /** The reader takes one letter of a row. It is opened now, so its place is behind the others. */
    openOne: (id: string) => {
      model.dismissProblem()
      model.read(id)
      setRack({ ids: [...order.filter((each) => each !== id), id], isSettled: true })
    },
    putBack,
    /** Its script can need a long time, so the reader can leave it before it comes. */
    leave: () => {
      if (held?.phase === 'open') putBack()
      else if (isRising && !isReady) {
        giveBack('letters')
        setHeld(null)
      }
    },
    /** The letter goes into the rack, and then the address book opens at the card "What friends see". */
    showSharing: () => {
      next.current = book.openSharing
      putBack()
    },
    /** The answer is on the server. */
    tear: () => {
      if (held?.phase !== 'open') return
      focusAfter()
      setHeld({ ...held, phase: 'torn' })
    },
    sink: () => {
      if (held?.phase !== 'open') return
      focusAfter()
      setHeld({ ...held, phase: 'away' })
    },
    /** The sheet is the card of the new friend, and the address book comes for it. */
    becomeCard: () => {
      if (held?.phase === 'open') setHeld({ ...held, phase: 'card' })
    },
    setSlot: (slot: Rect) => {
      setHeld((now) => (now?.phase === 'card' ? { ...now, slot } : now))
    },
    onGone: () => {
      if (!held) return
      if (held.phase === 'back') body?.land(held.letter.id)
      if (held.phase === 'card') book.cardArrived()
      setHeld(null)
      const { current } = next
      next.current = null
      if (!isAway) current?.()
    },
  }
}

export type LettersState = ReturnType<typeof useLetters>
