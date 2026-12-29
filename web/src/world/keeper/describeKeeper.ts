import type { ButtonItem, Hotspot, RoomItem } from '../objects/RoomObject.ts'
import type { DeskControls } from '../useDesk.ts'
import type { KeeperSide } from './KeeperSide.ts'
import type { KeyTag } from './keyTag.ts'
import type { LedgerState } from './useLedger.ts'
import { modeAt } from './signTurn.ts'
import { boxSpoken } from './box/boxWords.ts'
import { cabinetLabel } from './cabinet/cabinetWords.ts'
import type { KeyCabinetControls } from './cabinet/useKeyCabinet.ts'
import type { SignalBoxControls } from './box/useSignalBox.ts'
import type { LibraryCardState } from './useLibraryCard.ts'
import type { NewReadersControls } from './useNewReaders.ts'
import { keyLabel, ledgerSpoken, libraryTake, sideLabel, speakHalf } from './words.ts'

/**
 * What an administrator can do at the desk. Without the role, the list is empty, so the page has no element and no word
 * of the keeper's side.
 *
 * @param side `null` without the 3D scene. The items are in a plain list then
 */
export function describeKeeper(side: KeeperSide | null, desk: Pick<DeskControls, 'view' | 'isKeeper' | 'isAtKeeper' | 'setAtKeeper'>, tag: KeyTag, ledger: Pick<LedgerState, 'isThere' | 'open'>, sign: Pick<NewReadersControls, 'view' | 'mode' | 'hasSlip' | 'isRunning' | 'turn' | 'goBack'>, card: Pick<LibraryCardState, 'isThere' | 'open' | 'whenHome'>, box: Pick<SignalBoxControls, 'isNear' | 'open'>, cabinet: Pick<KeyCabinetControls, 'isNear' | 'open'>): RoomItem[] {
  const { view, isKeeper, isAtKeeper, setAtKeeper } = desk
  if (!isKeeper || view === 'library') return []
  /** The ledger in the hand is in front of all other things, and near the signal box or the key cabinet, they aren't in the view. So the pointer can't press them. The items stay, or the focus would have no end. */
  const free = (spot: Hotspot | undefined) => (ledger.isThere || box.isNear || cabinet.isNear ? null : spot ?? null)
  const key: ButtonItem = {
    role: 'button',
    name: 'keeper-key',
    label: keyLabel(tag, isAtKeeper),
    hotspot: () => free(side?.keySpot),
    onFocus: () => side?.showKey(),
    use: () => {
      card.whenHome(() => { setAtKeeper(!isAtKeeper) })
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
      card.whenHome(() => {
        sign.goBack()
        ledger.open()
      })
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
    use: () => { if (!sign.hasSlip) card.whenHome(() => { sign.turn(half) }) },
  }))
  const signalBox: ButtonItem = {
    role: 'button',
    name: 'keeper-signal-box',
    label: boxSpoken(),
    hotspot: () => free(side?.boxSpot),
    onFocus: () => side?.showBoxPlace(),
    use: () => {
      card.whenHome(() => {
        sign.goBack()
        box.open()
      })
    },
  }
  const keyCabinet: ButtonItem = {
    role: 'button',
    name: 'keeper-cabinet',
    label: cabinetLabel(),
    hotspot: () => free(side?.cabinetSpot),
    onFocus: () => side?.showCabinetPlace(),
    use: () => {
      card.whenHome(() => {
        sign.goBack()
        cabinet.open()
      })
    },
  }
  const facts = sign.view.card
  const library: ButtonItem[] = facts ? [{
    role: 'button',
    name: 'keeper-library-card',
    label: libraryTake(facts.name),
    // Without this place, the second click of a double click would be a press into the room, and it would put the card back.
    hotspot: () => free(side?.cardSpot),
    onFocus: () => side?.showSign(),
    use: () => {
      if (card.isThere || sign.isRunning) return
      sign.goBack()
      card.open()
    },
  }] : []
  return [
    { role: 'group', name: 'keeper-side', label: sideLabel(), hasTabStops: true, items: [key, book, signalBox, keyCabinet, ...halves, ...library] },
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
