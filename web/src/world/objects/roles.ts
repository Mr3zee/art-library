import type { AddressBook } from './AddressBook.ts'
import type { BellObject } from './BellObject.ts'
import type { CatalogDrawers } from './CatalogDrawers.ts'
import type { CrateObject } from './CrateObject.ts'
import type { DeliveryCard } from './DeliveryCard.ts'
import type { DeskBell } from './DeskBell.ts'
import type { DeskObject } from './DeskObject.ts'
import type { DusterObject } from './DusterObject.ts'
import type { FriendsRack } from './FriendsRack.ts'
import type { LabelRing } from './LabelRing.ts'
import type { LampObject } from './LampObject.ts'
import type { Letters } from './Letters.ts'
import type { LeverObject } from './LeverObject.ts'
import type { LiftObject } from './LiftObject.ts'
import type { PinnedNote } from './PaperSigns.ts'
import type { Body, Public, RoomObject } from './RoomObject.ts'
import type { CabinetDoors, ShelfLabels } from './ShelfFittings.ts'
import type { SpareLabel } from './SpareLabel.ts'
import type { TrolleyObject } from './TrolleyObject.ts'
import type { WaySigns } from './WaySigns.ts'
import type { WheelObject } from './WheelObject.ts'
import type { WheelSign } from './WheelSign.ts'

/** The parts of the object for friends. Each form has its own ones, see `FriendsDescription`. A room with a form of its own adds the parts to this interface. */
export interface FriendsBodies {
  friendsRack?: Public<FriendsRack>
  addressBook?: Public<AddressBook>
  /** The letters that wait for the reader. A room without this role has no letters, and they wait in the room that has it. */
  letters?: Public<Letters>
}

/** What each object of a room can do, whatever it looks like: the lever can be a handle or a loop of film, and the bell can be a phone. */
interface RoleBodies {
  lever: Public<LeverObject>
  /** The reading wheel of the wishlist, with its crank. */
  wheel: Public<WheelObject>
  lamp: Public<LampObject>
  /** It reads the newest version of the library. */
  bell: Public<BellObject>
  duster: Public<DusterObject>
  /** The card catalog. */
  drawers: Public<CatalogDrawers>
  /** The lift for a single new thing. */
  lift: Public<LiftObject>
  note: Public<PinnedNote>
  /** The sign of the wishlist. */
  sign: Public<WheelSign>
  /** The names of the shelves. */
  labels: Public<ShelfLabels>
  spareLabel: Public<SpareLabel>
  oldLabels: Public<LabelRing>
  crate: Public<CrateObject>
  /** They close the free space of a bay. */
  doors: Public<CabinetDoors>
  /** It calls the front desk. */
  deskBell: Public<DeskBell>
  /** The ways to the rooms beside this one. */
  waySign: Public<WaySigns>
}

/** The objects with their own scripts. A room stands before they come, and it gets them later, see `StandingRoom.addLate`. */
export interface LateBodies {
  /** The card that says how many new books wait. Only a room for new books gets it and the trolley, see `hasDeliveries`. */
  delivery?: Public<DeliveryCard>
  /** The porter's trolley that brings a list of new books. */
  trolley?: Public<TrolleyObject>
}

export type LateRole = keyof LateBodies
export type Role = keyof RoleBodies | keyof FriendsBodies | LateRole
export type ObjectsOf<Parts extends { [Name in keyof Parts]?: Body }> = { readonly [Name in keyof Parts]: RoomObject<NonNullable<Parts[Name]>> }
export type RoomObjects = ObjectsOf<RoleBodies>

/** The 3D parts of a room, and the desk of the reader. */
export type Bodies = RoleBodies & FriendsBodies & LateBodies & { desk: DeskObject }
