import type { AddressBook } from './AddressBook.ts'
import type { BellObject } from './BellObject.ts'
import type { CatalogDrawers } from './CatalogDrawers.ts'
import type { CrateObject } from './CrateObject.ts'
import type { DeskBell } from './DeskBell.ts'
import type { DeskObject } from './DeskObject.ts'
import type { DusterObject } from './DusterObject.ts'
import type { FriendsRack } from './FriendsRack.ts'
import type { LabelRing } from './LabelRing.ts'
import type { LampObject } from './LampObject.ts'
import type { Letters } from './Letters.ts'
import type { LeverObject } from './LeverObject.ts'
import type { CartSign, PinnedNote } from './PaperSigns.ts'
import type { RoomObject } from './RoomObject.ts'
import type { CabinetDoors, ShelfLabels } from './ShelfFittings.ts'
import type { SpareLabel } from './SpareLabel.ts'

/** The members that other code can use. A room can have another class with the same ones. */
type Public<T> = { [Key in keyof T]: T[Key] }

/** What each object of a room can do, whatever it looks like: the lever can be a handle or a loop of film, and the bell can be a phone. */
interface RoleBodies {
  lever: Public<LeverObject>
  cartLever: Public<LeverObject>
  lamp: Public<LampObject>
  /** It reads the newest version of the library. */
  bell: Public<BellObject>
  duster: Public<DusterObject>
  /** The card catalog. */
  drawers: Public<CatalogDrawers>
  note: Public<PinnedNote>
  /** The sign of the cart. */
  sign: Public<CartSign>
  /** The names of the shelves. */
  labels: Public<ShelfLabels>
  spareLabel: Public<SpareLabel>
  oldLabels: Public<LabelRing>
  crate: Public<CrateObject>
  /** They close the free space of a bay. */
  doors: Public<CabinetDoors>
  /** It calls the front desk. */
  deskBell: Public<DeskBell>
  friendsRack: Public<FriendsRack>
  addressBook: Public<AddressBook>
  /** The letters that wait for the reader, and the way on which they come. */
  letters: Public<Letters>
}

export type Role = keyof RoleBodies
export type RoomObjects = { readonly [Name in Role]: RoomObject<RoleBodies[Name]> }

/** The 3D parts of a room, and the desk of the reader. */
export type Bodies = RoleBodies & { desk: DeskObject }
