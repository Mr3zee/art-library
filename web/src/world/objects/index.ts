import { addressBook } from './AddressBook.ts'
import { bell } from './BellObject.ts'
import { drawers } from './CatalogDrawers.ts'
import { crate } from './CrateObject.ts'
import { deskBell } from './DeskBell.ts'
import { desk } from './DeskObject.ts'
import { duster } from './DusterObject.ts'
import { friendsRack } from './FriendsRack.ts'
import { letters } from './Letters.ts'
import { lamp } from './LampObject.ts'
import { cartLever, lever } from './LeverObject.ts'
import { oldLabels } from './LabelRing.ts'
import { note, sign } from './PaperSigns.ts'
import type { RoomItem, RoomObject, RoomState } from './RoomObject.ts'
import { doors, labels } from './ShelfFittings.ts'
import { spareLabel } from './SpareLabel.ts'

/** All objects of the room, in the order of the Tab key. */
const roomObjects = { lever, cartLever, lamp, bell, duster, drawers, note, sign, labels, spareLabel, oldLabels, crate, doors, deskBell, friendsRack, addressBook, letters, desk }

type RoomObjects = typeof roomObjects
export type Bodies = { [Name in keyof RoomObjects]: ReturnType<RoomObjects[Name]['create']> }

const names = Object.keys(roomObjects) as (keyof RoomObjects)[]
const objectOf = (name: keyof RoomObjects) => roomObjects[name] as unknown as RoomObject

export function createBodies(parts: Parameters<RoomObject['create']>[0]): Bodies {
  return Object.fromEntries(names.map((name) => [name, objectOf(name).create(parts)])) as unknown as Bodies
}

export function updateBodies(bodies: Bodies, state: RoomState) {
  for (const name of names) objectOf(name).update?.(bodies[name], state)
}

export function describeItems(state: RoomState): RoomItem[] {
  return names.flatMap((name) => objectOf(name).describe?.(state.engine?.objects[name] ?? null, state) ?? [])
}
