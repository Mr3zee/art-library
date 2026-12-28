import { createVisitedBookcaseViewModel, createVisitedBookViewModel, createVisitViewModel, type BookcaseView, type BookView } from 'art-library-client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { gateway } from '../../gateway.ts'
import { useLatest } from '../../useLatest.ts'
import { useViewModel } from '../../useViewModel.ts'
import type { Engine } from '../Engine.ts'
import type { PassageGoal, PassagePlace } from './passage.ts'
import { say } from '../../texts/texts.ts'
import { planWait } from './waitSign.ts'

const createVisit = () => createVisitViewModel(gateway)
const createBookcase = () => createVisitedBookcaseViewModel(gateway)
const createBook = () => createVisitedBookViewModel(gateway)

/** The room is still for this number of frames before the passage opens. */
const STILL_FRAMES = 3

/** The library that is in the room now. */
interface Shown {
  room: 'own' | 'friend'
  /** Another number for each change behind the passage. */
  number: number
  /** The last books of the friend. They stay until the passage covers them, also when the visit has ended. */
  view: BookcaseView | null
  /** The load of the friend's library that the books come from. */
  start: number
}

interface VisitParts {
  engine: Engine | null
  hasScene: boolean
  /** The reader has nothing in front of the own room: no open book, no paper, and no desk. */
  isOwnRoomFree: boolean
  /** The session ended. */
  isOut: boolean
}

/**
 * The visit in the library of a friend. It decides which library is in the room and where the passage between the two rooms should be. It
 * doesn't know what the passage is or how a visit begins, so both can change:
 *
 * - The entrance calls `start` with the ID of a friend, see `entrance.ts`.
 * - The passage gets `goal` and calls `onPlace`, see `useSlidingDoor.ts`.
 *
 * The library in the room changes only while the passage covers the room completely.
 */
export function useVisit({ engine, hasScene, isOwnRoomFree, isOut }: VisitParts) {
  const [visit, model] = useViewModel(createVisit)
  const [friendView, bookcaseModel] = useViewModel(createBookcase)
  const [{ book }, bookModel] = useViewModel(createBook)
  const [shown, setShown] = useState<Shown>({ room: 'own', number: 0, view: null, start: 0 })
  const [isEntered, setIsEntered] = useState(false)
  const [isLeaving, setIsLeaving] = useState(false)
  /** The visit began at the television set, and the set didn't give it to the passage yet. */
  const [isAtSet, setIsAtSet] = useState(false)
  const [place, setPlace] = useState<PassagePlace>('away')
  /** The change of the library after which the room was at rest last. */
  const [settled, setSettled] = useState(0)
  /** The open book. It stays until it is back on its board. */
  const [pulled, setPulled] = useState<BookView | null>(null)
  const [isReading, setIsReading] = useState(false)
  /** The mirror has all books of the library in the room. */
  const isMirrorFull = useRef(true)

  const { phase, progress } = visit
  const hasAnswer = (phase === 'LOADING' || phase === 'OPEN') && friendView.isLoaded
  const isFriendRoom = shown.room === 'friend'
  const isGoingOn = isFriendRoom && hasAnswer && !isLeaving && progress?.start === shown.start
  if (isGoingOn && shown.view !== friendView) setShown({ ...shown, view: friendView })
  if (book && isGoingOn && book !== pulled) setPulled(book)
  if (phase === 'OPEN' && isGoingOn && !isEntered) setIsEntered(true)
  if (!isFriendRoom && isEntered) setIsEntered(false)
  const isBookOpen = isGoingOn && !!book
  const isBookThere = pulled !== null
  const isSettled = settled === shown.number

  const wait = planWait({ isGoing: !isFriendRoom && phase !== 'HOME', isAtSet, hasAnswer, refusal: visit.refusal ? { text: say(visit.refusal.message), canTryAgain: visit.refusal.canTryAgain } : null })
  /** What the set shows. */
  const sign = wait === 'door' ? null : wait
  let goal: PassageGoal
  if (!isFriendRoom) goal = { kind: wait === 'door' && (isOwnRoomFree || place === 'shut') ? 'shut' : isSettled ? 'away' : 'shut' }
  else if (!isGoingOn) goal = { kind: isBookThere ? 'open' : 'shut' }
  else if (!isSettled) goal = { kind: 'shut' }
  else goal = isEntered ? { kind: 'open' } : { kind: 'ajar', share: progress.share }

  /** The library behind the passage is the right one already. */
  const isAtRest = isFriendRoom ? isGoingOn : !hasAnswer
  // The other library comes behind the passage.
  useEffect(() => {
    if (place !== 'shut' || goal.kind !== 'shut' || !isSettled || isAtRest) return
    const change = (next: Omit<Shown, 'number'>) => {
      setShown({ ...next, number: shown.number + 1 })
    }
    const request = requestAnimationFrame(() => {
      if (isLeaving) {
        model.leave()
        setIsLeaving(false)
        change({ room: 'own', view: null, start: 0 })
      } else if (hasAnswer) change({ room: 'friend', view: friendView, start: progress?.start ?? 0 })
      else if (phase === 'CLOSING') model.finishClosing()
      else change({ room: 'own', view: null, start: 0 })
    })
    return () => {
      cancelAnimationFrame(request)
    }
  }, [place, goal.kind, isSettled, isAtRest, hasAnswer, isLeaving, phase, progress, friendView, model, shown.number])

  // The friend's books were never in the room, so nothing must go away before the set shows the reason.
  const isEndedAtSet = sign !== null && phase === 'CLOSING'
  useEffect(() => {
    if (isEndedAtSet) model.finishClosing()
  }, [isEndedAtSet, model])

  // An open room asks for a newer version when the reader comes back to the window.
  useEffect(() => {
    if (!isFriendRoom) return
    const refresh = () => {
      model.refresh()
    }
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
    }
  }, [isFriendRoom, model])

  // The books of the friend go back before the passage closes.
  useEffect(() => {
    if (!isFriendRoom || isGoingOn) return
    bookModel.putBack()
    bookcaseModel.putBack()
  }, [isFriendRoom, isGoingOn, bookModel, bookcaseModel])
  useEffect(() => {
    if (!engine || !isFriendRoom) return
    if (isBookOpen) engine.open(book)
    else engine.close()
  }, [engine, isFriendRoom, isBookOpen, book])
  // Without the 3D scene, a book has no way to go back.
  if (!hasScene && pulled && !isBookOpen) setPulled(null)

  const isOwnAgain = !isFriendRoom && phase !== 'WAITING'
  const { endedCoverUrls } = visit
  /** Brings the library of the room into the engine. The books come with the next `arrange`. */
  const changeLibrary = () => {
    engine?.changeLibrary(isFriendRoom, shown.number, isFriendRoom && phase === 'LOADING')
  }
  // The pictures of the friend's books go when the own room is there again.
  useEffect(() => {
    if (!isOwnAgain || endedCoverUrls.length === 0) return
    engine?.covers.drop(endedCoverUrls)
    // The own books are there already, and some of them have lost their drawn titles.
    engine?.field.dressAll()
    model.forgetCovers()
  }, [engine, isOwnAgain, endedCoverUrls, model])

  // Nobody sees the motions behind the passage, so they end at once.
  useLayoutEffect(() => {
    if (isSettled) return
    engine?.setHidden(true)
    let request = 0
    let frames = -1
    let still = 0
    const look = () => {
      const isStill = isMirrorFull.current && (!engine || (engine.isSettled && engine.frames === frames))
      still = isStill ? still + 1 : 0
      frames = engine?.frames ?? -1
      if (still < STILL_FRAMES) request = requestAnimationFrame(look)
      else setSettled(shown.number)
    }
    request = requestAnimationFrame(look)
    return () => {
      cancelAnimationFrame(request)
      engine?.setHidden(false)
    }
  }, [engine, isSettled, shown.number])

  /** Goes home. The room of the friend stays until the passage covers it. */
  const goHome = () => {
    if (phase === 'HOME') return
    if (isFriendRoom) setIsLeaving(true)
    else model.leave()
  }
  const latest = useLatest({ goHome })
  useEffect(() => {
    if (isOut) latest.goHome()
  }, [isOut, latest])

  return {
    visit,
    /** The view of the friend's bookcase, or `null` in the own room. */
    view: isFriendRoom ? shown.view : null,
    isFriendRoom,
    /** Another number for each library that comes into the room. */
    libraryNumber: shown.number,
    /** From the wish to go to a friend until the own room is free again. */
    isActive: phase !== 'HOME' || isFriendRoom || goal.kind !== 'away' || place !== 'away',
    /** The passage is in the way, so nothing in the room reacts. */
    isBlocked: isFriendRoom ? !isGoingOn || goal.kind !== 'open' : phase !== 'HOME' || !isSettled,
    /** The first books are visible, and the reader can go in. */
    canEnter: goal.kind === 'ajar',
    isWaiting: phase === 'WAITING' && !isFriendRoom && !sign,
    sign,
    refusal: isFriendRoom || sign ? null : (visit.refusal ?? null),
    goal,
    /** The motion can be short: the library is there already. */
    isFast: phase === 'HOME' || phase === 'OPEN',
    onPlace: setPlace,
    onMirror: (isFull: boolean) => {
      isMirrorFull.current = isFull
    },
    changeLibrary,
    book: pulled,
    isBookOpen,
    isReading,
    setIsReading,
    openBook: (itemId: string) => {
      bookModel.pullOut(itemId)
    },
    closeBook: () => {
      bookModel.putBack()
    },
    forgetBook: () => {
      setPulled(null)
    },
    bookcaseModel,
    /** @param isAtSet the television set shows the wait, until `giveToPassage` */
    start: (friendId: string, isAtSet = false) => {
      setIsLeaving(false)
      setIsAtSet(isAtSet)
      model.start(friendId)
    },
    giveToPassage: () => {
      setIsAtSet(false)
    },
    enter: () => {
      setIsEntered(true)
    },
    tryAgain: () => {
      model.tryAgain()
    },
    refresh: () => {
      model.refresh()
    },
    goHome,
  }
}

export type Visit = ReturnType<typeof useVisit>
