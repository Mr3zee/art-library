import type { KeptThingsView, BookcaseView, createBookcaseViewModel, createSettingsViewModel, SettingsView, ShelvesView } from 'art-library-client'
import type { Box3, Group } from 'three'
import type { ItemKind } from '../books/itemKind.ts'
import type { Area } from '../books/Actor.ts'
import type { Engine } from '../Engine.ts'
import type { FriendsState } from '../friends/FriendsState.ts'
import type { Materials } from '../materials/materials.ts'
import type { Room } from '../room.ts'
import type { Motor } from '../springs.ts'
import type { CrateControls } from '../useCrate.ts'
import type { DeliveryControls } from '../useDelivery.ts'
import type { Travel } from '../Travel.ts'
import type { Side, Ways } from '../ways.ts'
import type { DeskControls } from '../useDesk.ts'
import type { CrateWords } from './crateWords.ts'
import type { RoomLook } from '../rooms/RoomDescription.ts'
import type { LampObject } from './LampObject.ts'
import type { CartPlan } from './plans.ts'
import type { WaitingLetter } from './Letters.ts'

/** The place where an item reacts to the pointer, in millimeters of the room. The focus draws a line of light around it. */
export interface Hotspot {
  box: Box3
  /** A higher number is nearer to the reader. */
  order: number
  onHover?: (isHovered: boolean) => void
}

/** The 3D part of an object. It lives as long as the engine. */
export interface Body {
  readonly group: Group
  /** The boards of the bookcase carry the object and move it. Without it, the object has a fixed place in the room. */
  readonly isOnBoards?: boolean
  /** The engine sets it. The object calls it in each frame in which it moves, because its shadow moves too. */
  onMove: () => void
  /** Draws the texts again. @param density pixels for one millimeter */
  print?: (density: number) => void
  /** The words of the reader on it. A thing without them has only words of the app, and their letters come with the first files of the fonts. */
  readonly texts?: readonly string[]
  dispose: () => void
}

/** What the engine gives to a new 3D object. */
export interface BodyParts {
  materials: Materials
  room: Room
  /** The things of the room, for the words of its objects. */
  crateWords: CrateWords
  look: RoomLook
  /** The size of an item of this room. */
  sizeOf: ItemKind['sizeOf']
  cart: CartPlan
  motor: Motor
  travels: Record<Area, Travel>
  /** The lamp of the room that leaves. The light goes on as it was there. */
  lampBefore: Pick<LampObject, 'light'> | null
}

/** What the labels of the shelves do. A label that is still on its way to the server ends first. */
export interface LabelActions {
  edit: (shelfId: string) => void
  add: () => void
  move: (shelfId: string, index: number) => void
}

/** The open drawer of the card catalog. */
export interface CatalogDrawer {
  /** The drawers that are open for the card or for new books. */
  openDrawers: readonly number[]
  /** The drawer whose card is in front of the reader, or `null`. */
  cardDrawer: number | null
  /** Takes the card out of a drawer, or puts it away. */
  toggle: (index: number) => void
}

/** The labels of the removed shelves on the ring. */
export interface OldLabelsControls {
  view: KeptThingsView
  /** The ring is in front of the reader, or on its way there or back. */
  isInFront: boolean
  open: () => void
  /** The shelf comes back. @param index its position in the bookcase, or `null` for the old one */
  hangUp: (id: string, index: number | null) => void
}

/** The ways to the rooms beside this one. */
export interface WayControls {
  ways: Ways
  /** The next room can come at once. */
  isReady: (side: Side) => boolean
  /** The reader is near the sign, so the next room gets ready. */
  prepare: (side: Side) => void
  go: (side: Side) => void
}

/** What an object knows about the app, for each render of React. */
export interface RoomState {
  /** `null` in a browser without WebGL, and while the graphics card starts again. */
  engine: Engine | null
  /** `false` when the lists stand in place of the room. */
  hasScene: boolean
  view: BookcaseView
  model: ReturnType<typeof createBookcaseViewModel>
  /** Asks for the newest version of the library in the room. */
  reload: () => void
  settings: SettingsView
  settingsModel: ReturnType<typeof createSettingsViewModel>
  shelves: ShelvesView
  labelActions: LabelActions
  oldLabels: OldLabelsControls
  catalog: CatalogDrawer
  crate: CrateControls
  delivery: DeliveryControls
  desk: DeskControls
  /** The object for friends. */
  friends: FriendsState
  /** The letters in the rack, the front one first. */
  letters: { waiting: readonly WaitingLetter[]; isOpen: boolean; open: () => void }
  way: WayControls
  /** The library and the fonts are there. */
  isReady: boolean
  /** The book that had the focus last. */
  lastFocusedId: () => string | null
  /** Reads a text to a user with a screen reader. */
  announce: (text: string) => void
  /** Gives the focus of the keyboard to an item. */
  focusItem: (name: string) => void
  /** Renders again after a change of the state of a 3D object. */
  refresh: () => void
}

/** A point of the room under the pointer, in millimeters, on the plane of the bookcase front. */
export interface GrabPoint {
  x: number
  y: number
}

/** The hand holds an item. */
export interface Grip {
  /** A long press of a finger picked the item up. */
  onLift?: () => void
  move?: (point: GrabPoint) => void
  /** @param isClick the press was short and didn't move */
  end: (point: GrabPoint, isClick: boolean) => void
  cancel?: () => void
}

interface ItemBase {
  /** The unique name of the item in the room. */
  name: string
  /** The text for a screen reader. */
  label: string
  /** The keyboard and the mirror have the action under another name. */
  isPointerOnly?: boolean
  /** `null` while the item isn't there. The pointer asks for it in each frame. */
  hotspot: () => Hotspot | null
  /** The keyboard comes to the item, for example to bring its shelf into the view. */
  onFocus?: () => void
}

interface PressItem extends ItemBase {
  /** A click, or Enter. */
  use: () => void
  /** Another way for the keyboard, when the pointer needs one more step. */
  useWithKeys?: () => void
  /** The item is something to pull. Then the pointer calls it instead of `use`. */
  grab?: (point: GrabPoint) => Grip
  /** A finger picks the item up only after a long press. An earlier move scrolls, as it does over a book. */
  needsLongPress?: boolean
}

export interface ButtonItem extends PressItem {
  role: 'button'
  isExpanded?: boolean
  /** The item is this book in the crate. The hand takes it as a book from a shelf. */
  bookId?: string
  /** Space takes the item into the hand. */
  lift?: () => void
  /** A finger that starts on this item can pull the next room in. */
  isWay?: boolean
  /** The pointer can use the item while it holds the duster. */
  isForDuster?: boolean
}

export interface SwitchItem extends PressItem {
  role: 'switch'
  isOn: boolean
}

export interface SliderItem extends ItemBase {
  role: 'slider'
  /** From 0. */
  value: number
  last: number
  valueText: string
  set: (value: number) => void
  /** The points of `grab` are on the plane at this depth. Without it, they are on the plane of the bookcase front. */
  depth?: number
  grab: (point: GrabPoint) => Grip
}

/** Items that belong together: the arrow keys go from one to the next. */
export interface MenuItem {
  role: 'menu'
  name: string
  label: string
  items: ButtonItem[]
  /** The arrow keys up and down. */
  onStep: (step: 1 | -1) => void
  onLeave: () => void
}

/** Items in one object that is always there. It is one stop of the Tab key, and the arrow keys go from one item to the next. */
export interface GroupItem {
  role: 'group'
  name: string
  label: string
  /** A sentence below the label. */
  note?: string | undefined
  /** Each item is a stop of the Tab key, and the arrow keys are for the room. */
  hasTabStops?: boolean
  items: ButtonItem[]
}

export type Item = ButtonItem | SwitchItem | SliderItem
export type RoomItem = Item | MenuItem | GroupItem

/**
 * An object of the room. This is the only place that connects its 3D part, the state of the app, and its actions. The
 * pointer, the keyboard, and the screen reader all use the items of `describe`.
 */
export interface RoomObject<B extends Body = Body> {
  create(parts: BodyParts): B
  /** Gives the state of the app to the 3D part, after each render. The same state again must change nothing. */
  update?(body: B, state: RoomState): void
  /**
   * What the user can do with the object. Without the 3D scene, the body is `null`, and the items are in a plain list. An
   * object that makes no sense there has no items then.
   */
  describe?(body: B | null, state: RoomState): RoomItem[]
  /** The object moves through the room, so the collision checks compare it with the other things. */
  readonly isMover?: boolean
}

/** The members that other code can use. A room can have another class with the same ones. */
export type Public<T> = { [Key in keyof T]: T[Key] }

/** Keeps the type of the 3D part. */
export function defineObject<B extends Body>(object: RoomObject<B>): RoomObject<B> {
  return object
}
