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
  /** @param order each opened room exactly once, from the left to the right. Other rooms can come after them */
  reorder: (order: readonly FigureName[]) => void
}

/**
 * The sign "Rooms" at the reader's card, and the figures of the rooms.
 *
 * @param side `null` without the 3D scene. The items are in a plain list then
 * @param isAsking the figures ask for the first room. The desk has nothing else than the edge of the card to sign out (P-293)
 */
export function describeRooms(side: RoomsSide | null, { view, isAtKeeper, isAtRooms, setAtRooms, takeCard, isPasswordSet }: Pick<DeskControls, 'view' | 'isAtKeeper' | 'isAtRooms' | 'setAtRooms' | 'takeCard'> & Partial<Pick<DeskControls, 'isPasswordSet'>>, { order, opened, open, reorder }: RoomsOnDesk, isAsking = false): RoomItem[] {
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
  const own = order.filter((name) => opened?.includes(name))
  /** With two rooms, each one has one way to go. The button keeps its name after a move, so it keeps the focus. */
  const moveOf = (name: FigureName): ButtonItem => {
    const index = own.indexOf(name)
    const next = index === 0 ? 1 : index - 1
    return {
      role: 'button',
      name: `rooms-${name}-move`,
      label: t(next > index ? 'rooms.move.right.spoken' : 'rooms.move.left.spoken', { room: roomName(name) }),
      hotspot: () => side?.baseSpot(name) ?? null,
      onFocus: () => side?.showFigure(name),
      use: () => {
        const others = own.filter((each) => each !== name)
        side?.choose(name)
        reorder([...others.slice(0, next), name, ...others.slice(next)])
      },
    }
  }
  const figures = order.flatMap((name): ButtonItem[] => {
    const isOpen = opened?.includes(name) ?? false
    const use = () => {
      if (isOpen) side?.bringToMiddle(name)
      // A press on the edge of the next figure first brings it into the view.
      else if (!side?.showFigure(name)) open(name)
    }
    const figure: ButtonItem = {
      role: 'button',
      name: `rooms-${name}`,
      label: t(isOpen ? 'rooms.figure.open.spoken' : 'rooms.figure.closed.spoken', { room: roomName(name) }),
      hotspot: () => side?.figureSpot(name) ?? null,
      onFocus: () => side?.showFigure(name),
      use,
      ...(side ? { grab: (point) => side.grabFigure(name, point, use) } : {}),
    }
    return isOpen && own.length > 1 ? [figure, moveOf(name)] : [figure]
  })
  const leave: ButtonItem = { role: 'button', name: 'desk-leave', label: t('rooms.first.leave'), hotspot: () => side?.cardSpot ?? null, use: takeCard }
  return [
    isAsking
      ? { role: 'group', name: 'rooms', label: `${t('rooms.first.question')} ${t('rooms.first.later')}`, note: isPasswordSet ? t('desk.link.set') : undefined, hasTabStops: true, items: figures }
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
