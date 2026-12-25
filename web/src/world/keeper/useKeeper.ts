import type { LetterView } from 'art-library-client'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { tokens } from '../../design/design.ts'
import { planDesk } from '../deskPlan.ts'
import type { Engine } from '../Engine.ts'
import type { Framing } from '../framing.ts'
import { useLateScript } from '../lateScript.ts'
import type { RoomItem } from '../objects/RoomObject.ts'
import type { DeskControls } from '../useDesk.ts'
import { keeperStops } from './keeperPlan.ts'
import { keeperScript } from './keeperScript.ts'
import { tagOf, type BrassKeyFacts } from './keyTag.ts'

/** What the room does with the keeper's side. */
export interface KeeperControls {
  items: RoomItem[]
  /** A key of the keyboard at the keeper's side. Returns `true` when the key did something */
  press: (key: string) => boolean
}

/** The keeper's side of the desk. Without the role `ADMINISTRATOR`, it loads nothing, builds nothing, and has no items. */
export function useKeeper({ engine, desk, letters, framing }: {
  /** `null` without the 3D scene */
  engine: Engine | null
  desk: DeskControls
  letters: readonly LetterView[]
  framing: Framing
}): KeeperControls {
  const { isKeeper, isAtKeeper, view } = desk
  const script = useLateScript(keeperScript)
  const module = script.phase === 'ready' ? script.module : null
  // The key goes back into the slot after the role is gone, so the 3D part leaves later than the items.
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
    side?.setStops(keeperStops({ width, plan: planDesk(framing, tokens) }))
    // Only the size of the window changes the stops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, width, height])
  const tag = tagOf(factsOf(letters))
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

/** The letter about the key of this library has two of the facts. No answer of the server that the room reads has the state of the proxy. */
function factsOf(letters: readonly LetterView[]): BrassKeyFacts {
  const letter = letters.find(({ kind }) => kind === 'INSTANCE_KEY')
  return { isKeyRefused: letter?.isKeyRejected ?? false, isCopyMissing: letter?.isBackupMissing ?? false, proxy: 'UNKNOWN' }
}
