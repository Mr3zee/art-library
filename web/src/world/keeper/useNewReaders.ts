import { createNewReadersViewModel, type NewReadersView } from 'art-library-client'
import { useEffect, useRef, useState } from 'react'
import { gateway } from '../../gateway.ts'
import { useLatest } from '../../useLatest.ts'
import { useViewModel } from '../../useViewModel.ts'
import { modeAt, type Half, type Mode } from './signTurn.ts'

const createSign = () => createNewReadersViewModel(gateway)

export interface NewReadersControls {
  view: NewReadersView
  /** `null` before the first answer of the server. */
  mode: Mode | null
  /** The mode of the first motion, or `null`. */
  offered: Mode | null
  /** The second motion has no answer from the server yet. */
  isRunning: boolean
  /** The slip with the words for the second motion, or with the reason why the sign doesn't turn, is in front of the reader. */
  hasSlip: boolean
  /** The first motion: this half of the sign comes to the front, and the sign stops halfway. */
  turn: (half: Half) => void
  /** The second motion. */
  confirm: () => void
  again: () => void
  /** The sign turns back, and the slip goes away. While the server decides, nothing turns back. @returns `false` when no slip is there */
  goBack: () => boolean
}

/**
 * The sign "New readers" (P-251). The rules of its two motions are in `NewReadersViewModel` of `shared/client`.
 *
 * @param onTurned called after the second motion turned the sign. Its words are in the late script
 */
export function useNewReaders({ isKeeper, isAtKeeper, giveBack, onTurned }: { isKeeper: boolean; isAtKeeper: boolean; giveBack: (item: string) => void; onTurned: (mode: Mode) => void }): NewReadersControls {
  const [view, model] = useViewModel(createSign)
  const mode = (view.mode ?? null) as Mode | null
  const isRunning = view.step.running != null
  const offered = (view.step.offered ?? view.step.running ?? null) as Mode | null
  /** The half that the reader pressed last. It gets the focus back. */
  const [pressed, setPressed] = useState<Half | null>(null)
  // The reader left the keeper's side.
  if (!isAtKeeper && pressed !== null) setPressed(null)
  // The answer to the change got lost, but the next answer says that the server has it: the sign turned, so there is nothing to explain.
  const hasStepProblem = view.step.problem != null && view.step.failed !== mode
  const hasSlip = isAtKeeper && pressed !== null && (offered !== null || hasStepProblem || (mode === null && view.problem != null))
  const latest = useLatest({
    giveBack,
    tellTurned: (now: Mode) => {
      if (pressed === null) return
      onTurned(now)
      giveBack(`keeper-sign-${pressed}`)
    },
  })
  useEffect(() => {
    if (isKeeper) model.refresh()
  }, [model, isKeeper, isAtKeeper])
  // The sign turns back. A choice that is on its way to the server stays.
  useEffect(() => {
    if (!isAtKeeper) model.goBack()
  }, [model, isAtKeeper])
  const lastOffered = useRef<Mode | null>(null)
  useEffect(() => {
    // The offered side is now the front, by the second motion or by another tab.
    if (offered === null && mode !== null && mode === lastOffered.current) latest.tellTurned(mode)
    lastOffered.current = offered
  }, [offered, mode, latest])
  return {
    view,
    mode,
    offered,
    isRunning,
    hasSlip,
    turn: (half) => {
      setPressed(half)
      if (mode === null) model.refresh()
      else model.offer(modeAt(half, mode))
    },
    confirm: () => { model.confirm() },
    again: () => { model.refresh() },
    goBack: () => {
      if (!hasSlip) return false
      if (isRunning) return true
      model.goBack()
      setPressed(null)
      latest.giveBack(`keeper-sign-${pressed}`)
      return true
    },
  }
}
