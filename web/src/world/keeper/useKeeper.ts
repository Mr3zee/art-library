import { createBrassKeyViewModel } from 'art-library-client'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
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

/** What the room does with the keeper's side. */
export interface KeeperControls {
  items: RoomItem[]
  /** A key of the keyboard at the keeper's side. Returns `true` when the key did something */
  press: (key: string) => boolean
}

const createKey = () => createBrassKeyViewModel(gateway)

/**
 * The keeper's side of the desk. Without the role `ADMINISTRATOR`, it loads nothing, builds nothing, and has no items. The view model
 * asks the server only with this role, and an answer 403 takes the role away.
 */
export function useKeeper({ engine, desk, framing }: {
  /** `null` without the 3D scene */
  engine: Engine | null
  desk: DeskControls
  framing: Framing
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
  // The script didn't load. The next look at the desk tries it again.
  useEffect(() => {
    if (isKeeper && view === 'desk' && keeperScript.read().phase === 'failed') keeperScript.load()
  }, [isKeeper, view])

  return {
    items: module?.describeKeeper(side, desk, tag) ?? [],
    press: (key) => {
      if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false
      return side?.goBy(key === 'ArrowRight' ? 1 : -1) ?? false
    },
  }
}
