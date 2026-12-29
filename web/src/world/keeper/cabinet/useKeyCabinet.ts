import { createKeyCabinetViewModel, type KeyCabinetView } from 'art-library-client'
import { useEffect, useState } from 'react'
import { gateway } from '../../../gateway.ts'
import { useLatest } from '../../../useLatest.ts'
import { useViewModel } from '../../../useViewModel.ts'
import { CABINET_ACTIONS, type CabinetAction } from './cabinetAction.ts'

const createCabinet = () => createKeyCabinetViewModel(gateway)

export interface KeyCabinetControls {
  view: KeyCabinetView
  /** The action of the first motion, or `null`. */
  offered: CabinetAction | null
  /** The second motion has no answer from the server yet. */
  isMoving: boolean
  /** The reader is near the cabinet. */
  isNear: boolean
  /** The library has no address, so it has no key. */
  isEmpty: boolean
  /** The last answer of the server is missing, so a cloth is over the cabinet. */
  isCovered: boolean
  /** The hand has the document from the door. */
  isReading: boolean
  /** A slip with words is beside the keys. */
  hasSlip: boolean
  open: () => void
  /** One step back: the document, then the action, and then the reader. @returns `false` when the reader isn't near the cabinet */
  close: () => boolean
  /** The first motion of an action. */
  offer: (action: CabinetAction) => void
  confirm: () => void
  again: () => void
  read: () => void
  putBack: () => void
}

/** The key cabinet. The rules of its actions are in `KeyCabinetViewModel` of `shared/client`. @param isLoaded the server answered one time */
export function useKeyCabinet({ isAtKeeper, isLoaded, giveBack }: { isAtKeeper: boolean; isLoaded: boolean; giveBack: (item: string) => void }): KeyCabinetControls {
  const [view, model] = useViewModel(createCabinet)
  const [isNear, setIsNear] = useState(false)
  const [isReading, setIsReading] = useState(false)
  // The reader left the keeper's side, or isn't an administrator any more.
  if (!isAtKeeper && isNear) {
    setIsNear(false)
    setIsReading(false)
  }
  const { key, step } = view
  const isCovered = view.problem != null
  if (isReading && (isCovered || key == null)) setIsReading(false)
  const action = step.offered ?? step.running
  const offered = CABINET_ACTIONS.find((known) => known === action) ?? null
  const isMoving = step.running != null
  const isEmpty = isLoaded && key == null
  const latest = useLatest({ leave: () => { model.goBack() } })
  useEffect(() => {
    if (!isNear) latest.leave()
  }, [isNear, latest])
  return {
    view, offered, isMoving, isNear, isEmpty, isCovered, isReading,
    hasSlip: isNear && (isCovered || isEmpty || offered !== null || step.problem != null),
    open: () => {
      setIsNear(true)
      model.refresh()
    },
    close: () => {
      if (!isNear) return false
      if (isReading) setIsReading(false)
      // While the server decides, nothing goes back.
      else if (isMoving) return true
      else if (!isCovered && (offered !== null || step.problem != null)) model.goBack()
      else {
        setIsNear(false)
        giveBack('keeper-cabinet')
      }
      return true
    },
    offer: (wanted) => { model.offer(wanted) },
    confirm: () => { model.confirm() },
    again: () => { model.refresh() },
    read: () => { setIsReading(true) },
    putBack: () => { setIsReading(false) },
  }
}
