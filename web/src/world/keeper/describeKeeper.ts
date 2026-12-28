import type { ButtonItem, Hotspot, RoomItem } from '../objects/RoomObject.ts'
import type { DeskControls } from '../useDesk.ts'
import type { KeeperSide } from './KeeperSide.ts'
import type { KeyTag } from './keyTag.ts'
import type { LedgerState } from './useLedger.ts'
import { modeAt } from './signTurn.ts'
import type { NewReadersControls } from './useNewReaders.ts'
import { keyLabel, ledgerSpoken, sideLabel, speakHalf } from './words.ts'

/**
 * What an administrator can do at the desk. Without the role, the list is empty, so the page has no element and no word
 * of the keeper's side.
 *
 * @param side `null` without the 3D scene. The items are in a plain list then
 */
export function describeKeeper(side: KeeperSide | null, desk: Pick<DeskControls, 'view' | 'isKeeper' | 'isAtKeeper' | 'setAtKeeper'>, tag: KeyTag, ledger: Pick<LedgerState, 'isThere' | 'open'>, sign: Pick<NewReadersControls, 'mode' | 'hasSlip' | 'turn' | 'goBack'>): RoomItem[] {
  const { view, isKeeper, isAtKeeper, setAtKeeper } = desk
  if (!isKeeper || view === 'library') return []
  /** The ledger in the hand is in front of all other things, so the pointer can't press them. The items stay, or the focus would have no end. */
  const free = (spot: Hotspot | undefined) => (ledger.isThere ? null : spot ?? null)
  const key: ButtonItem = {
    role: 'button',
    name: 'keeper-key',
    label: keyLabel(tag, isAtKeeper),
    hotspot: () => free(side?.keySpot),
    onFocus: () => side?.showKey(),
    use: () => {
      setAtKeeper(!isAtKeeper)
    },
  }
  if (!isAtKeeper) return [key]
  const book: ButtonItem = {
    role: 'button',
    name: 'keeper-ledger',
    label: ledgerSpoken(),
    hotspot: () => free(side?.ledgerSpot),
    onFocus: () => side?.showLedger(),
    use: () => {
      sign.goBack()
      ledger.open()
    },
  }
  // The slip has the words for the second motion, so a second press on the sign does nothing. The sign keeps its place for the pointer:
  // without it, the second click of a double click is a press into the room, and it puts the slip away.
  const halves = (['left', 'right'] as const).map((half): ButtonItem => ({
    role: 'button',
    name: `keeper-sign-${half}`,
    label: speakHalf(sign.mode, sign.mode && modeAt(half, sign.mode), half),
    hotspot: () => free(side?.signSpot(half)),
    onFocus: () => side?.showSign(),
    use: () => { if (!sign.hasSlip) sign.turn(half) },
  }))
  return [
    { role: 'group', name: 'keeper-side', label: sideLabel(), hasTabStops: true, items: [key, book, ...halves] },
    // The arrow keys do the same.
    {
      role: 'button',
      name: 'keeper-board',
      label: sideLabel(),
      isPointerOnly: true,
      hotspot: () => free(side?.boardSpot),
      use: () => undefined,
      ...(side ? { grab: (point) => side.grabBoard(point) } : {}),
    },
  ]
}
