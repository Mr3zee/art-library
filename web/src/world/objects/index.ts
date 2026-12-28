import type { StandingRoom } from '../StandingRoom.ts'
import { desk } from './DeskObject.ts'
import type { RoomDescription } from '../rooms/RoomDescription.ts'
import type { Role } from './roles.ts'
import type { Body, RoomItem, RoomObject, RoomState } from './RoomObject.ts'

/** The own objects of a room in the order of the Tab key. */
export function roomObjectsOf({ objects: { waySign, ...things }, friends }: Pick<RoomDescription, 'objects' | 'friends'>) {
  return { ...things, ...friends.objects, waySign }
}

/** The objects of a room in the order of the Tab key, and then the desk. */
export function* objectsOf(description: RoomDescription): Generator<[name: keyof StandingRoom['objects'], object: RoomObject]> {
  for (const [name, object] of Object.entries(roomObjectsOf(description))) yield [name as Role, object]
  yield ['desk', desk]
}

export function updateBodies({ description, objects }: Pick<StandingRoom, 'description' | 'objects'>, state: RoomState) {
  for (const [name, object] of objectsOf(description)) {
    const body = objects[name]
    if (body) object.update?.(body, state)
  }
}

/** @param description the room, also in a browser without the 3D scene */
export function describeItems(description: RoomDescription, state: RoomState): RoomItem[] {
  return [...objectsOf(description)].flatMap(([name, object]) => object.describe?.((state.engine?.objects[name] as Body | undefined) ?? null, state) ?? [])
}
