import { askedRoom } from '../first/askedRoom.ts'
import type { RoomDescription } from './RoomDescription.ts'
import { ROOMS } from './rooms.ts'

const first = ROOMS.find(({ id }) => id === askedRoom) ?? ROOMS[0]

/** The room that the reader sees first. */
export const firstRoom: Promise<RoomDescription> = first.load().then(({ room }) => room)
