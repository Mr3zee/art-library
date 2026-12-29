import { createSignalBoxViewModel, type SignalBoxView } from 'art-library-client'
import { useEffect, useState } from 'react'
import { gateway } from '../../../gateway.ts'
import { useLatest } from '../../../useLatest.ts'
import { useViewModel } from '../../../useViewModel.ts'
import { LEVER_MODES, type BoxPaperName, type LeverMode } from './boxPlan.ts'
import type { ListName } from './listWords.ts'
import { openSteps, type Steps } from './openSteps.ts'

/** After so many seconds of a test, the box says that it can take longer. */
const SLOW_SECONDS = 10

const createBox = () => createSignalBoxViewModel(gateway)

const modeOf = (mode: string | null | undefined): LeverMode | null => LEVER_MODES.find((known) => known === mode) ?? null

export interface SignalBoxControls {
  view: SignalBoxView
  /** `null` before the first answer of the server, and for a mode of a newer server. */
  mode: LeverMode | null
  /** The mode of the first motion, or `null`. */
  offered: LeverMode | null
  /** The second motion has no answer from the server yet. */
  isMoving: boolean
  /** The reader is near the box. */
  isNear: boolean
  /** The test takes long, so a strip in the slot says how long it can take. */
  isSlow: boolean
  /** The steps for a new domain, or `null` when none is left. */
  steps: Steps | null
  /** The strip in the middle slot has words that the reader can take: the results of a test, or the steps. */
  hasStrip: boolean
  /** The paper in the hand. */
  paper: BoxPaperName | null
  /** The last answer of the server is missing, so a cloth is over the box. */
  isCovered: boolean
  /** A slip with words is beside the lever. */
  hasSlip: boolean
  open: () => void
  /** One step back: the paper, then the lever, and then the reader. @returns `false` when the reader isn't near the box */
  close: () => boolean
  /** The first motion of the lever, or a press on a box that can't do it, which shows the reason. */
  offer: (mode: LeverMode) => void
  confirm: () => void
  test: () => void
  again: () => void
  take: (paper: BoxPaperName) => void
  putBack: () => void
  addRule: (list: ListName, pattern: string) => void
  removeRule: (id: string) => void
  putListProblemAway: () => void
}

/** The signal box "Other libraries". The rules of the lever and of the test are in `SignalBoxViewModel` of `shared/client`. */
export function useSignalBox({ isAtKeeper, giveBack }: { isAtKeeper: boolean; giveBack: (item: string) => void }): SignalBoxControls {
  const [view, model] = useViewModel(createBox)
  const [isNear, setIsNear] = useState(false)
  const [paper, setPaper] = useState<BoxPaperName | null>(null)
  /** The reader pressed the lever or the crank of a box without an address. */
  const [asked, setAsked] = useState(false)
  // The reader left the keeper's side, or isn't an administrator any more.
  if (!isAtKeeper && isNear) {
    setIsNear(false)
    setPaper(null)
    setAsked(false)
  }
  const { lever, test } = view
  /** The reader put the slip away that says why the last test gave no result. */
  const [isProblemRead, setIsProblemRead] = useState(false)
  // Without a problem, there is nothing to read, so the next one brings its slip.
  if (isProblemRead && test.problem == null) setIsProblemRead(false)
  const [isSlow, setIsSlow] = useState(false)
  if (isSlow && !test.isRunning) setIsSlow(false)
  useEffect(() => {
    if (!test.isRunning) return
    const timer = setTimeout(() => { setIsSlow(true) }, SLOW_SECONDS * 1000)
    return () => { clearTimeout(timer) }
  }, [test.isRunning])
  const offered = modeOf(lever.offered ?? lever.running)
  const isMoving = lever.running != null
  const steps = openSteps(view.domainSteps)
  const hasStrip = test.hasReport || (steps !== null && !test.isRunning)
  const isLocked = view.isLoaded && view.domain == null
  const isCovered = view.problem != null
  if (paper !== null && (isCovered || isLocked || (paper === 'STRIP' && !hasStrip))) setPaper(null)
  const hasSlip = isNear && (isCovered || offered !== null || lever.problem != null || (test.problem != null && !isProblemRead) || (isLocked && asked))
  const putBack = () => {
    setPaper(null)
    model.putListProblemAway()
  }
  const latest = useLatest({ leave: () => { model.leaveMode() } })
  useEffect(() => {
    if (!isNear) latest.leave()
  }, [isNear, latest])
  return {
    view,
    mode: modeOf(view.mode),
    offered,
    isMoving,
    isNear,
    isSlow,
    steps,
    hasStrip,
    paper,
    isCovered,
    hasSlip,
    open: () => {
      setIsNear(true)
      setAsked(false)
      model.refresh()
    },
    close: () => {
      if (!isNear) return false
      if (paper !== null) putBack()
      // While the server decides, nothing goes back.
      else if (isMoving) return true
      // Without an answer, the slip is all that the box has, so it goes with the reader.
      else if (hasSlip && !isCovered) {
        model.leaveMode()
        setAsked(false)
        setIsProblemRead(true)
      } else {
        setIsNear(false)
        giveBack('keeper-signal-box')
      }
      return true
    },
    offer: (mode) => {
      // Without an address, the press says why nothing moves.
      if (isLocked) setAsked(true)
      else model.offerMode(mode)
    },
    confirm: () => { model.confirmMode() },
    test: () => {
      if (isLocked) setAsked(true)
      else model.runTest()
    },
    again: () => { model.refresh() },
    take: setPaper,
    putBack,
    addRule: (list, pattern) => { model.addRule(list, pattern) },
    removeRule: (id) => { model.removeRule(id) },
    putListProblemAway: () => { model.putListProblemAway() },
  }
}
