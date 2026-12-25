import { expectRoom } from 'art-library-client'
import { gateway } from '../../gateway.ts'
import { askedRoom } from '../first/askedRoom.ts'
import type { RoomDescription } from './RoomDescription.ts'
import { ROOMS } from './rooms.ts'

const known = ROOMS.find(({ id }) => id === askedRoom)
if (known) expectRoom(gateway, known.wing)
const first = known ?? ROOMS[0]

/** The room that the reader sees first. */
export const firstRoom: Promise<RoomDescription> = first.load().then(({ room }) => room)
