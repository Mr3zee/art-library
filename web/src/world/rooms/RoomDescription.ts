import type { BookcaseView } from 'art-library-client'
import type { BufferGeometry, Material } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { SoundName } from '../../sound/recipes.ts'
import type { ShutterLook } from '../first/looks.ts'
import type { FriendsDescription } from '../friends/FriendsDescription.ts'
import type { ItemKind } from '../books/itemKind.ts'
import type { Materials, SharedMaterials } from '../materials/materials.ts'
import type { SurfaceRecipe, WoodColors } from '../materials/surfaces.ts'
import type { PlacedInCrate } from '../objects/crateForm.ts'
import type { CartPlan } from '../objects/plans.ts'
import type { LetterRange } from '../objects/drawerLetters.ts'
import type { SolidBuilder } from '../objects/SolidBuilder.ts'
import type { Role, RoomObjects } from '../objects/roles.ts'
import type { Room, Shape } from '../room.ts'
import type { CrateWords } from '../objects/crateWords.ts'
import type { ShelfWords } from '../objects/shelfWords.ts'
import type { Side } from '../ways.ts'

/** The part of the library that a room shows. The server has the same names. */
export type Wing = 'BOOKS' | 'VIDEO' | 'GAMES'

/** The card catalog of a room. The motion of the drawers, their cards, and the way of a new item are the same in all rooms. */
export interface CatalogDescription {
  /** The wing of the records that the drawers have. `null` is the catalog of the books, which has its own view model. */
  readonly records: 'VIDEO' | 'GAMES' | null
  /** What a drawer has for the reader. Without a `side`, all drawers have the same cards, and the last one that the reader used comes first. */
  readonly opens: (drawer: number, count: number) => { side: 'find' | 'hand' | null; letters: LetterRange | null }
  /** The drawer that brings the filled card of an item. @param last the drawer that the reader opened last */
  readonly correctsIn: (last: number, count: number) => number
  /** Says where a new item is. @param shelf `null` for the cart */
  readonly added: (shelf: string | null, title: string) => string
}

/**
 * Everything that differs between two rooms. The engine draws a description and never asks which room it is. The value of a room and the code
 * that only this room needs are in a folder beside this file, and they load as a script of their own, see `rooms.ts`.
 */
export interface RoomDescription {
  readonly id: string
  readonly wing: Wing
  /** What stands on the boards. */
  readonly items: ItemKind
  /** The part of the reader's library that stands in this room. */
  readonly library: (view: BookcaseView) => BookcaseView
  /** The part of the crate that stands in this room. The other rooms keep theirs. */
  readonly crated: (books: readonly PlacedInCrate[]) => readonly PlacedInCrate[]
  readonly crateWords: CrateWords
  readonly shelfWords: ShelfWords
  /** The places and the measures of the furniture: the bays, the rows, the base, the cart, and the place of each object. */
  readonly layout: (shape: Shape, tokens: Tokens) => Room
  readonly look: RoomLook
  readonly catalog: CatalogDescription
  /** What hides the room while it loads. The page knows it before this script, see `first/looks.ts`. */
  readonly shutter: ShutterLook
  readonly furniture: FurnitureBuilders
  /** The objects that the user can use, in the order of the Tab key. The desk of the reader comes after them: it is the same in all rooms. */
  readonly objects: RoomObjects
  readonly friends: FriendsDescription
  /** What holds each object. Nothing hangs in the air. */
  readonly fixings: Readonly<Partial<Record<Role, Fixing>>>
  readonly sounds: RoomSounds
  readonly visit: VisitDescription
  /** What stands beside the room, in front of the wall up to the column of the next room. */
  readonly extensions: Readonly<Record<Side, Extension>>
  readonly budgets: RoomBudgets
}

export interface WallColors {
  wall: string
  lowerWall: string
}

/** A paint or a metal of one color. */
export interface PaintLook {
  color: string
  metalness: number
  roughness: number
  /** Fine lines of a brush, as on the brass. */
  isBrushed?: boolean
  /** Polished metal, as the brass: it shows the room with hard light and deep darkness, and its edges are worn. */
  isMetal?: boolean
}

/** The light of the lamp in a room. */
export interface LampLight {
  color: string
  /** The light on the fronts of the furniture. */
  power: number
  /** The way from the lamp's light to the furniture, in parts of the width of the room. A far light is more even. */
  distance: number
  /** The light around the furniture: a dark room with a lamp and a window. Metal shows it. */
  around: number
  /** The even light that white walls and a white ceiling give back from all sides, in parts of `around`. */
  fromWalls: number
}

/** The names of the shelves: printed paper in a frame, or embossed tape. */
export interface LabelLook {
  /** The holder with the middle of its back at the origin. It has the size of `labelSize`. */
  holder: () => BufferGeometry
  metal: 'brass' | PaintLook
  /** The size of the letters in millimeters. A long name gets smaller ones. */
  letters: number
  /** `null` is paper with a dark print. */
  tape: { ground: string; ink: string; roughness: number } | null
  /** The colors of the label for a new shelf. `null` is the same as `tape`. */
  spareTape: { ground: string; ink: string } | null
}

/** The doors in front of the free space of a bay. */
export interface DoorLook {
  /** The lower edge of the middle rail of a high door, in parts of its height. */
  rail: number
  /**
   * Adds what the hand takes to the brass of the left door. The right door has the same brass after a half turn, so its middle is at half the height.
   *
   * @param x the middle of the upright of the frame at the free edge. The field of the door is at its left.
   * @param z the front of the frame
   */
  addPull: (brass: SolidBuilder, x: number, y: number, z: number) => void
}

export interface RoomLook {
  /** The paper on the wall. */
  wall: { surface: SurfaceRecipe; color: string }
  /** The boards or the paint below it. */
  lowerWall: { surface: SurfaceRecipe; color: string }
  /** The tint of the wood of the desk, or a wood of its own. */
  floor: string | WoodColors
  /** The wood of the furniture. A room with the wood of the desk needs no picture of its own. */
  wood: WoodColors | 'as the desk'
  lampShade: string
  label: LabelLook
  doors: DoorLook
  /** The box of the things that the user gives away. `null` is wood without paint. */
  cratePaint: string | null
  /** The cover of the address book. */
  bookCloth: string
  /**
   * The paints and the metals that only the things of this room have. The code of the room gives them their names. A function makes a material with
   * a shader that only this room has. The engine releases it with the room.
   */
  paints: Readonly<Record<string, PaintLook | ((shared: SharedMaterials) => Material)>>
  /** The mark of the things that the hand uses. */
  hand: { color: string; metalness: number; roughness: number }
  light: LampLight
  /** How strong the light around the furniture is with the lamp off. */
  nightLight: number
}

/** An object of the room, a part of the furniture (the cabinet, or the trolley or the wheel of the wishlist), or a thing beside the room. */
export type ShadedThing = Role | 'cabinet' | 'cart' | 'chair' | 'projector'

/** A solid part of the room that no hand moves. */
export interface Piece {
  geometry: BufferGeometry
  material: Material
  /** The collision checks know the piece by this name. A piece without a name isn't solid. */
  name?: string
  /** See `DRAW_ORDER`. */
  order?: number
  /** The piece is there only in the own room of the reader, or only in the room of a friend. */
  onlyFor?: 'reader' | 'guest'
  /** The piece is the painted shade of this thing. The room draws it only while the thing stands there. */
  of?: ShadedThing
  castsShadow?: boolean
  /** The shadow comes from a coarser form of the piece, without the details that are smaller than this, in millimeters. See `coarsenShadow`. */
  shadowCell?: number
  receivesShadow?: boolean
}

/** Each builder gives new pieces. The engine puts them into the room and releases them. It calls the builders in any order, so none of them needs another one. */
export interface FurnitureBuilders {
  /** The wall, its lower part, the rails, and the floor. */
  walls(room: Room, materials: Materials): Piece[]
  /** The parts of the cabinet that don't move with its boards: the sides, the base with its feet, and the top. */
  cabinet(room: Room, materials: Materials, tokens: Tokens): Piece[]
  /** The boards and the back, from the top of the first board down. */
  boards(room: Room, rows: number, tokens: Tokens): BufferGeometry
  /** The trolley of the wishlist. A room with a reading wheel has none, see `WheelObject`. */
  cart?(room: Room, plan: CartPlan, materials: Materials, tokens: Tokens): Piece[]
  cartBoards?(room: Room, rows: number, tokens: Tokens): BufferGeometry
  /** What the boards of the cart hang on. It moves with them, and it has the same origin. */
  cartCarrier?(room: Room, rows: number, tokens: Tokens): BufferGeometry
  /** The dark places where the furniture stands on the floor, and where metal lies on the wall. Each one names its thing, see `Piece.of`. */
  shades(room: Room, materials: Materials, tokens: Tokens): Piece[]
}

export type Fixing = 'wall' | 'floor' | 'opening' | 'ceiling' | 'cabinet' | 'cart' | 'boards'

export interface RoomSounds {
  /** The shelves pass a row, and they stop. */
  row: SoundName
  stop: SoundName
}

/** The room of a friend is the same room with these differences. */
export interface VisitDescription {
  colors: WallColors
  /** The tools and the signs of the own room. A friend's room has none of them. */
  hidden: readonly Role[]
  /** The names of the items that a guest can use. The other things are only furniture. */
  usable: readonly string[]
}

/** One thing that stands beside the room (P-139). It is there only on a side with a way to another room, and nobody uses it. */
export interface Extension {
  /** @param middle the middle of the extension in the room */
  build(middle: number, room: Room, materials: Materials): Piece[]
}

/** The most that the room costs. See "Performance budgets" in `docs/architecture.md`. */
export interface RoomBudgets {
  /** Each light costs time in each pixel, also a light without shadows. */
  lights: number
  /** For the room at rest. In the film room, it is also the limit for each state of an open can or an open series. */
  textures: number
  /** Bytes of the pictures of the texts on the items. */
  textBytes: number
  /** The shaders of the whole visit. Firefox needs up to 250 ms for each of them on the first one. */
  programs: number
  /** In one frame. */
  drawCalls: number
  triangles: number
}
