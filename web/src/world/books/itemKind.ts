import type { BookView } from 'art-library-client'
import type { BufferGeometry, Color, Group, Material, Mesh, WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { SoundName } from '../../sound/recipes.ts'
import type { CameraRig } from '../CameraRig.ts'
import type { ItemMaterials } from '../materials/itemMaterials.ts'
import type { Materials, SharedMaterials } from '../materials/materials.ts'
import type { Room } from '../room.ts'
import type { Motor } from '../springs.ts'
import type { CoverShelf } from './CoverShelf.ts'
import type { ItemBox, ItemSize } from './itemBox.ts'
import type { ItemField } from './ItemField.ts'
import type { PulledBook } from './PulledBook.ts'
import type { SpineAtlas } from './SpineAtlas.ts'
import type { LightTableHost } from '../films/lightTableHost.ts'
import type { PicturePart } from '../films/posterPicture.ts'
import type { SeriesOnTable } from '../films/OpenCase.ts'

export type { ItemBox, ItemSize }

/** How an item is on its board: its edge looks to the reader, it lies on its side in a stack, or its front looks to the reader (P-158). */
export type Position = 'standing' | 'lying' | 'face-out'

/** One of the three positions for one kind. All lengths are in millimeters. */
export interface PositionOfKind {
  /** The width that the item takes on its board. Nothing else is there, also not behind an item that shows its front. */
  widthOf: (size: ItemSize) => number
  /** The height of the lowest point over the board. It is negative in a groove. */
  rise: number
  /** The item leans back on its stand by this angle, in degrees. */
  back: number
  /** The item goes up this much before it comes out, and down after it is in. The parts of the furniture that hold it are lower. */
  lift: number
  /** What the item does under the pointer: the head comes out, the whole item comes out, or it goes up. */
  hover: { isTipping: boolean; out: number; up: number }
}

export type PositionsOfKind = Readonly<Record<Position, PositionOfKind | null>>

/** How the items of a kind lie on each other. */
export interface StackOfKind {
  most: number
  /** The air between two items while one of them comes out or goes in. */
  air: number
}

/** The place of a mark of the user on an item, for each position. It is `null` where the reader doesn't see it. */
export interface Marks {
  status: ItemBox | null
  rating: ItemBox | null
}

/** One solid part of all items of a kind: one draw call. The shader makes each item from this shape and from the numbers of `PartOfItem`. */
export interface PartOfKind {
  readonly name: string
  readonly createGeometry: () => BufferGeometry
  /** The triangles of one item. Each new kind changes the budget of its room, so the number is here. */
  readonly triangles: number
  readonly materialOf: (materials: Materials) => Material
  /** The part has the text and the front cover. Each item has exactly one part with pictures. */
  readonly hasPictures?: true
  /** The part is a cloth that hangs down and swings with the item. */
  readonly isCloth?: true
  /** The part is there only while the item shows its front, and it unfolds while the item turns. */
  readonly shownOn?: 'front'
  /** The part is there only while the item shows its front or turns, always with its full size. Nobody sees it on the other items. */
  readonly isOnlyWithFront?: true
  /**
   * The cover draws the soft shadow of this part, so the part casts none. A thin thing that lies almost on the cover has only spots in the picture of
   * the shadows, where it is a little away from the cover.
   */
  readonly isShadowDrawn?: true
  /** The part has plain forms for its shadow. Both numbers are corners of its triangles, see `castFrom`. */
  readonly shadow?: { readonly cast: number; readonly seen: number }
  /** The part goes around the head of the item while the item turns its front to the reader. @param turned how far it is turned, from 0 to 1 */
  readonly around?: (item: BookView, turned: number) => { x: number; z: number; angle: number; deep: number }
  /** The last two numbers of the attribute `shares` when they change with the turn. */
  readonly sharesAt?: (look: PartOfItem, turned: number) => readonly [number, number]
  /** The item stands on this part while it shows its front. */
  readonly isStand?: true
  /** The part shows this place of the print on the edge, in millimeters from its left upper corner. */
  readonly printOf?: (item: BookView) => { x: number; y: number; width: number; height: number }
  /** @returns `null` when the item doesn't have the part */
  readonly of: (item: BookView, size: ItemSize) => PartOfItem | null
}

/** One part of one item. */
export interface PartOfItem {
  /** The attribute `bookSize`. */
  size: readonly [number, number, number]
  /** The place of the part in the item. */
  offset: readonly [number, number, number]
  color?: Color
  /** The first three numbers of the attribute `traits`. For a cloth, only the first one counts: its stiffness. */
  traits: readonly [number, number, number]
  /** The stand has open legs up to this height, and its solid part is above them. */
  legs?: number
  /** The last two numbers of the attribute `shares`, for a part with pictures or with a print. The default is 0 and 0. */
  shares?: readonly [number, number]
}

/** What is printed on the edge. The texts of all items near the view are in one texture. */
export interface EdgeFace {
  /** The width of the thickest item, for the size of the canvas. */
  widest: number
  /** The size of the print of an item. */
  sizeOf: (item: BookView) => { width: number; height: number }
  /** Finds the lines of the text. It is the most work of a text. @returns `false` when they are known */
  plan: (context: CanvasRenderingContext2D, item: BookView) => boolean
  clear: (context: CanvasRenderingContext2D) => void
  /** Draws the print. One unit is one millimeter, and the origin is the left upper corner. */
  paint: (context: CanvasRenderingContext2D, item: BookView) => void
  /** The fonts changed, so the known lines are wrong. */
  forget: () => void
}

/** The picture on the front. The pictures of all items near the view are in one texture. */
export interface FrontFace {
  /** The size of one picture in pixels. Both are multiples of `WHOLE_PX`, see `smallVersions.ts`. */
  width: number
  height: number
  /** The part of its picture that an item shows, or `null` for the middle. Without it, all items of the kind show the middle. */
  partOf?: (item: BookView) => PicturePart | null
  /** Draws a front without a picture. */
  drawTitle: (context: CanvasRenderingContext2D, item: BookView, width: number, height: number) => void
}

/**
 * Everything that differs between two kinds of items on the boards. The field, the actors, and the pictures read these members and never ask
 * which kind it is, see `itemKind.test.ts`.
 */
export interface ItemKind {
  readonly name: string
  /** The papers that the reader has on the screen while the item is in front of them. */
  readonly opensAs: 'book' | 'film'
  /** The reader can take this item. The other ones stay on their boards. */
  readonly canOpen: (item: BookView) => boolean
  /** The part of the window for the slip with a problem while an item is open. Without it, the slip is beside or below the item. */
  readonly slipArea?: (width: number, height: number) => { width: number; height: number }
  readonly sizeOf: (item: BookView) => ItemSize
  /** From 0 to 1. It changes the speed of the motions and the sounds. */
  readonly weightOf: (item: BookView) => number
  /** The distance from the front of the board to the item. No two items are equally far in. */
  readonly restOf: (item: BookView) => number
  /** A position that is `null` doesn't exist for an item of this size. */
  readonly positionsOf: (size: ItemSize) => PositionsOfKind
  readonly stack: StackOfKind | null
  /** A standing item can lean on the one beside it, and it swings when another one lands. */
  readonly canLean: boolean
  /** In the order of drawing. */
  readonly parts: readonly PartOfKind[]
  /** The solid parts, for the pointer and for the check of the collisions. */
  readonly boxesOf: (size: ItemSize) => readonly ItemBox[]
  readonly marksOf: (item: BookView, size: ItemSize, position: Position) => Marks
  readonly edge: EdgeFace
  readonly front: FrontFace
  readonly sounds: { readonly lift: SoundName; readonly land: SoundName; readonly plunge: SoundName }
  /** The text of the item for a screen reader. */
  readonly describe: (item: BookView) => string
  /** The name of a shelf with its items for a screen reader. @param name `null` for the cart */
  readonly describeRow: (name: string | null, count: number) => string
  /** A kind with its own atlas gives it to `shared.keepItemsApart`, see `smallVersions.ts`. */
  createMaterials(shared: SharedMaterials, tokens: Tokens): { materials: ItemMaterials; dispose: () => void }
  /** Most kinds only call `createItems` here. */
  create(parts: ItemParts): ItemsOnBoards
}

export interface ItemParts {
  renderer: WebGLRenderer
  materials: Materials
  motor: Motor
  rig: CameraRig
  room: Room
}

/** The item in front of the reader. A book opens, and another kind can have its own motion. */
export type OpenItem = { [Name in Exclude<keyof PulledBook, 'plate'>]: PulledBook[Name] } & {
  /** From 0 to 1: how much of the light behind the open thing is back, for a thing that comes from the furniture. Without it, the room is dark. */
  readonly brightness?: number
  /** The bookplate of a book, or the label on the card of a film. */
  readonly plate?: PulledBook['plate']
  /** The strip and the cards of a series. Only the kind with series has it. */
  readonly series?: SeriesOnTable
  /** What the light table needs. Only a kind with posters has it. */
  readonly host?: LightTableHost
  readonly group: Group
  /**
   * Things with the materials that nothing in the room shows before the first item is open. The engine compiles their shaders before the first
   * frame. Without them, the first opening stops for each new shader.
   */
  readonly later: readonly Mesh[]
}

/** The items of one room. They live as long as the room stands. */
export interface ItemsOnBoards {
  /** The pictures of the texts on the items. */
  atlas: SpineAtlas
  covers: CoverShelf
  field: ItemField
  /** The item in front of the reader. */
  pulled: OpenItem
}
