import type { ButtonItem, RoomItem } from '../objects/RoomObject.ts'
import type { DeskControls } from '../useDesk.ts'
import type { KeeperSide } from './KeeperSide.ts'
import type { KeyTag } from './keyTag.ts'
import { keyLabel, sideLabel } from './words.ts'

/**
 * What an administrator can do at the desk. Without the role, the list is empty, so the page has no element and no word
 * of the keeper's side.
 *
 * @param side `null` without the 3D scene. The items are in a plain list then
 */
export function describeKeeper(side: KeeperSide | null, desk: Pick<DeskControls, 'view' | 'isKeeper' | 'isAtKeeper' | 'setAtKeeper'>, tag: KeyTag): RoomItem[] {
  const { view, isKeeper, isAtKeeper, setAtKeeper } = desk
  if (!isKeeper || view === 'library') return []
  const key: ButtonItem = {
    role: 'button',
    name: 'keeper-key',
    label: keyLabel(tag, isAtKeeper),
    hotspot: () => side?.keySpot ?? null,
    onFocus: () => side?.showKey(),
    use: () => {
      setAtKeeper(!isAtKeeper)
    },
  }
  if (!isAtKeeper) return [key]
  return [
    { role: 'group', name: 'keeper-side', label: sideLabel(), hasTabStops: true, items: [key] },
    // The arrow keys do the same.
    {
      role: 'button',
      name: 'keeper-board',
      label: sideLabel(),
      isPointerOnly: true,
      hotspot: () => side?.boardSpot ?? null,
      use: () => undefined,
      ...(side ? { grab: (point) => side.grabBoard(point) } : {}),
    },
  ]
}
