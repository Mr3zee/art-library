import type { BookView } from 'art-library-client'
import type { WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { CameraRig } from '../CameraRig.ts'
import type { ItemMaterials } from '../materials/itemMaterials.ts'
import type { Materials, SharedMaterials } from '../materials/materials.ts'
import type { Room } from '../room.ts'
import type { Motor } from '../springs.ts'
import type { BookField } from './BookField.ts'
import type { CoverShelf } from './CoverShelf.ts'
import type { PulledBook } from './PulledBook.ts'
import type { SpineAtlas } from './SpineAtlas.ts'

/** What a room has on its boards. Today there is one kind, and the engine reads only these members. */
export interface ItemKind {
  readonly name: 'book'
  createMaterials(shared: SharedMaterials, tokens: Tokens): { materials: ItemMaterials; dispose: () => void }
  create(parts: ItemParts): ItemsOnBoards
}

export interface ItemParts {
  renderer: WebGLRenderer
  materials: Materials
  motor: Motor
  rig: CameraRig
  room: Room
}

/** The items of one room. They live as long as the room stands. */
export interface ItemsOnBoards {
  /** The pictures of the texts on the items. */
  atlas: SpineAtlas
  covers: CoverShelf
  field: BookField
  /** The item in front of the reader. */
  pulled: PulledBook
  /** Finds the lines of the text on an item before the item comes into the view. */
  planText: (context: CanvasRenderingContext2D, item: BookView) => void
  /** The texts get other widths. */
  forgetFonts: () => void
}
