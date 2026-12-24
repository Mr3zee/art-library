import { isDemo } from '../../demo.ts'
import type { RoomDescription } from './RoomDescription.ts'
import { ROOMS } from './rooms.ts'

/** The page of the demo has the room of `?room=<id>`, see `firstPicture.ts`. A real instance never reads it. */
const askedId = isDemo ? document.documentElement.dataset['room'] : undefined
const first = ROOMS.find(({ id }) => id === askedId) ?? ROOMS[0]

/** The room that the reader sees first. */
export const firstRoom: Promise<RoomDescription> = first.load().then(({ room }) => room)
