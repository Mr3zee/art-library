import { tokens } from '../../design/design.ts'
import type { LampLight } from '../rooms/RoomDescription.ts'

/** The warm lamp of a study. It hangs near to the furniture, so the corners of the room are darker. */
export const WARM_LIGHT: LampLight = {
  color: tokens['color.light'],
  power: tokens['light.lamp'],
  distance: tokens['light.lamp-distance'],
  around: tokens['light.environment'],
  fromWalls: 0,
}
