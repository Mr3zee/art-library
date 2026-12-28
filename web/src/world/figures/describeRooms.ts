import { roomName } from '../objects/WaySigns.ts'
import type { ButtonItem, RoomItem } from '../objects/RoomObject.ts'
import { t } from '../../texts/texts.ts'
import type { DeskControls } from '../useDesk.ts'
import type { FigureName } from './figurePlan.ts'
import type { RoomsSide } from './RoomsSide.ts'

/** The rooms of the reader and the ones that the reader can open. */
export interface RoomsOnDesk {
  /** From the left to the right. */
  order: readonly FigureName[]
  /** `null` until the server answers. */
  opened: readonly FigureName[] | null
  open: (name: FigureName) => void
}

/**
 * The sign "Rooms" at the reader's card, and the figures of the rooms.
 *
 * @param side `null` without the 3D scene. The items are in a plain list then
 * @param isAsking the figures ask for the first room. The desk has nothing else than the edge of the card to sign out (P-293)
 */
export function describeRooms(side: RoomsSide | null, { view, isAtKeeper, isAtRooms, setAtRooms, takeCard }: Pick<DeskControls, 'view' | 'isAtKeeper' | 'isAtRooms' | 'setAtRooms' | 'takeCard'>, { order, opened, open }: RoomsOnDesk, isAsking = false): RoomItem[] {
  if (view !== 'desk' || isAtKeeper) return []
  const sign: ButtonItem = {
    role: 'button',
    name: 'rooms-sign',
    label: isAtRooms ? t('rooms.back.spoken') : t('rooms.sign'),
    hotspot: () => side?.signSpot ?? null,
    use: () => {
      setAtRooms(!isAtRooms)
    },
  }
  if (!isAtRooms && !isAsking) return [sign]
  const figures = order.map((name): ButtonItem => {
    const isOpen = opened?.includes(name) ?? false
    const use = () => {
      if (isOpen) side?.bringToMiddle(name)
      // A press on the edge of the next figure first brings it into the view.
      else if (!side?.showFigure(name)) open(name)
    }
    return {
      role: 'button',
      name: `rooms-${name}`,
      label: t(isOpen ? 'rooms.figure.open.spoken' : 'rooms.figure.closed.spoken', { room: roomName(name) }),
      hotspot: () => side?.figureSpot(name) ?? null,
      onFocus: () => side?.showFigure(name),
      use,
      ...(side ? { grab: (point) => side.grab(point, use) } : {}),
    }
  })
  const leave: ButtonItem = { role: 'button', name: 'desk-leave', label: t('rooms.first.leave'), hotspot: () => side?.cardSpot ?? null, use: takeCard }
  return [
    isAsking
      ? { role: 'group', name: 'rooms', label: `${t('rooms.first.question')} ${t('rooms.first.later')}`, hasTabStops: true, items: figures }
      : { role: 'group', name: 'rooms', label: t('rooms.sign'), hasTabStops: true, items: [...figures, sign] },
    ...(isAsking ? [leave] : []),
    // The arrow keys do the same.
    {
      role: 'button',
      name: 'rooms-desk',
      label: t('rooms.sign'),
      isPointerOnly: true,
      hotspot: () => side?.topSpot ?? null,
      use: () => undefined,
      ...(side ? { grab: (point) => side.grab(point, () => undefined) } : {}),
    },
  ]
}
