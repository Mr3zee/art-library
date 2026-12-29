import type { Room } from '../room.ts'
import type { RoomDescription } from '../rooms/RoomDescription.ts'
import { pictureHeightOf } from '../visit/tentForm.ts'

/** The card stands on the bookcase, left of the bell. `x` is its middle, from the left end of the bookcase. */
export const DELIVERY_CARD = { width: 100, height: 46, x: 200, z: -14 } as const
/** The paper of the card from the front foot to the end of the fold. */
export const CARD_PAPER = { width: DELIVERY_CARD.width, height: pictureHeightOf(DELIVERY_CARD.height) } as const

/** The foot of the card in the room. */
export const cardPlace = ({ bookcase }: Pick<Room, 'bookcase'>) => ({ x: bookcase.left + DELIVERY_CARD.x, y: bookcase.top + 0.2, z: DELIVERY_CARD.z })

/** The name of the paint of the card and the trolley, see `RoomLook.paints`. */
export const TROLLEY_PAINT = 'trolley'

/** New books come only into a room with this paint. */
export const hasDeliveries = ({ look }: Pick<RoomDescription, 'look'>): boolean => TROLLEY_PAINT in look.paints
