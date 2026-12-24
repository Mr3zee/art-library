import { CART } from '../sections.ts'
import type { GrabPoint, RoomState } from './RoomObject.ts'

/** Puts the duster from the hand on a shelf, or back on its hook. */
export function putDuster({ engine, model, focusItem }: RoomState, { x, y }: GrabPoint) {
  const hit = engine?.locate(x, y)
  if (hit && hit.rowId !== CART) model.aimDuster(hit.rowId)
  else hangDuster({ model, focusItem })
}

export function hangDuster({ model, focusItem }: Pick<RoomState, 'model' | 'focusItem'>) {
  model.hangDuster()
  focusItem('duster')
}
