import { createBrassKeyViewModel } from 'art-library-client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { tokens } from '../../design/design.ts'
import { gateway } from '../../gateway.ts'
import { useViewModel } from '../../useViewModel.ts'
import { planDesk } from '../deskPlan.ts'
import type { Engine } from '../Engine.ts'
import type { Framing } from '../framing.ts'
import { useLateScript } from '../lateScript.ts'
import type { RoomItem } from '../objects/RoomObject.ts'
import type { DeskControls } from '../useDesk.ts'
import { keeperStops, keyAway } from './keeperPlan.ts'
import { keeperScript } from './keeperScript.ts'
import type { KeyTag } from './keyTag.ts'
import type { LedgerHandle } from './papers/LedgerPages.tsx'
import { useSignalBox } from './box/useSignalBox.ts'
import { useLedger } from './useLedger.ts'
import { useLibraryCard } from './useLibraryCard.ts'
import { useNewReaders } from './useNewReaders.ts'

/** What the room does with the keeper's side. */
export interface KeeperControls {
  items: RoomItem[]
  /** A key of the keyboard at the keeper's side. Returns `true` when the key did something */
  press: (key: string) => boolean
  /** The ledger or the signal box is in front of the reader. */
  isReading: boolean
  /** The words of the open ledger, and the slip when it doesn't open. */
  pages: ReactNode
  /** Closes the ledger. @returns `false` when nothing is open */
  close: () => boolean
}

const createKey = () => createBrassKeyViewModel(gateway)

/**
 * The keeper's side of the desk. Without the role `ADMINISTRATOR`, it loads nothing, builds nothing, and has no items. The view model
 * asks the server only with this role, and an answer 403 takes the role away.
 */
export function useKeeper({ engine, desk, framing, screen, giveBack, announce }: {
  /** `null` without the 3D scene */
  engine: Engine | null
  desk: DeskControls
  framing: Framing
  screen: { width: number; height: number }
  /** Gives the focus to an item of the room with the next render. */
  giveBack: (item: string) => void
  announce: (text: string) => void
}): KeeperControls {
  const { isKeeper, isAtKeeper, view } = desk
  const [key, model] = useViewModel(createKey)
  const tag = key.tag as KeyTag
  // The tag says what the server knows now, each time when the reader comes to the desk or to the keeper's side.
  const isAtDesk = view !== 'library'
  useEffect(() => {
    if (isKeeper && isAtDesk) model.refresh()
  }, [model, isKeeper, isAtDesk, isAtKeeper])
  const script = useLateScript(keeperScript)
  const module = script.phase === 'ready' ? script.module : null
  // The key goes out of the view after the role is gone, so the 3D part leaves later than the items.
  const [isInRoom, setIsInRoom] = useState(false)
  if (isKeeper && !isInRoom) setIsInRoom(true)
  const side = useMemo(() => (engine && module && isInRoom ? new module.KeeperSide(engine) : null), [engine, module, isInRoom])
  useLayoutEffect(() => {
    if (!engine || !side) return
    const remove = engine.addExtra('keeper', side)
    const leave = side.join(() => {
      setIsInRoom(false)
    })
    return () => {
      leave()
      remove()
    }
  }, [engine, side])

  const ledger = useLedger({ isAtKeeper, canOpen: module !== null, hasScene: engine !== null, giveBack })
  const pages = useRef<LedgerHandle>(null)
  const sign = useNewReaders({ isKeeper, isAtKeeper, giveBack, onTurned: (mode) => { if (module) announce(module.signText(mode)) } })

  const card = useLibraryCard({ isAtKeeper, giveBack })
  const facts = sign.view.card ?? null
  const box = useSignalBox({ isAtKeeper, giveBack })

  const { width, height } = framing
  useLayoutEffect(() => {
    const view = { width, plan: planDesk(framing, tokens) }
    side?.setStops(keeperStops(view), keyAway(view))
    // Only the size of the window changes the stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, width, height])
  useLayoutEffect(() => {
    side?.update({ isKeeper, isAtKeeper, tag })
  }, [side, isKeeper, isAtKeeper, tag])
  // After `update`: a side that doesn't know its keeper yet would leave the room when the sign wakes the desk.
  useLayoutEffect(() => {
    side?.showMode(sign.mode, sign.offered)
  }, [side, sign.mode, sign.offered])
  useLayoutEffect(() => {
    side?.writeCard(facts)
  }, [side, facts])
  useLayoutEffect(() => {
    if (module && (box.view.isLoaded || box.isCovered)) side?.showBox(module.lookOfBox(box))
  }, [module, side, box])
  /** The signal box is at its place in front of the reader. */
  const [isBoxStill, setIsBoxStill] = useState(false)
  if (isBoxStill && !box.isNear) setIsBoxStill(false)
  useLayoutEffect(() => {
    side?.setNear(box.isNear, () => { setIsBoxStill(true) })
  }, [side, box.isNear])
  // The script didn't load. The next look at the desk tries it again.
  useEffect(() => {
    if (isKeeper && view === 'desk' && keeperScript.read().phase === 'failed') keeperScript.load()
  }, [isKeeper, view])

  return {
    items: module?.describeKeeper(side, desk, tag, ledger, sign, card, box) ?? [],
    isReading: ledger.isOpen || box.isNear,
    pages: module && isInRoom ? (
      <>
        {ledger.isThere && <module.LedgerPages ref={pages} engine={engine} side={side} ledger={ledger} screen={screen} announce={announce} />}
        <module.LedgerSlip engine={engine} side={side} isOpen={ledger.hasSlip} screen={screen} onAgain={ledger.open} onLeave={ledger.close} />
        <module.SignalBoxFace engine={engine} side={side} box={box} isStill={isBoxStill} screen={screen} announce={announce} />
        <module.NewReadersSlip engine={engine} side={side} sign={sign} screen={screen} />
        {facts && card.isThere && <module.LibraryCardInHand engine={engine} side={side} state={card} card={facts} screen={screen} announce={announce} />}
      </>
    ) : null,
    close: () => (pages.current?.putBack() ?? false) || ledger.close() || box.close() || card.close() || sign.goBack(),
    press: (key) => {
      if (ledger.isThere) return pages.current?.press(key) ?? false
      if (box.isNear) return false
      if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false
      return side?.goBy(key === 'ArrowRight' ? 1 : -1) ?? false
    },
  }
}
