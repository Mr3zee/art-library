import { Color, type IUniform, type MeshPhysicalMaterial, type Texture } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { Binding } from '../books/caseGeometry.ts'
import { createBookShadow, createCoverMaterial, createPagesMaterial, createRibbonMaterial, type BookUniforms } from './bookMaterial.ts'
import { disposeMaterials } from './furnitureMaterials.ts'
import type { SharedMaterials } from './materials.ts'
import type { createSolidMaterial } from './solidMaterial.ts'

const SURFACE_OF = { CLOTH: 'cloth', LEATHER: 'leather', PAPER: 'paper' } as const

/** The materials of the film cans on the boards and in front of the reader, which differ only in their pictures, and of the things in the open can. */
type SolidMaterial = ReturnType<typeof createSolidMaterial>

export interface CanMaterials {
  shelf: MeshPhysicalMaterial
  hand: MeshPhysicalMaterial
  /** The travel cases on the boards. */
  case: MeshPhysicalMaterial
  reel: SolidMaterial
  /** The film on the reel, seen from its edge. */
  film: SolidMaterial
  /** The strip with the status. Its map is the print of the open film. */
  leader: SolidMaterial
  /** The clip that holds the private note on the card. */
  clip: SolidMaterial
  /** The cans of the seasons in an open travel case, and the one of them that is out. Their rims have an own print. */
  season: MeshPhysicalMaterial
  seasonHand: MeshPhysicalMaterial
  /** The paper of the number on the lid of a season. */
  seasonNumber: MeshPhysicalMaterial
  seasonPrint: IUniform<Texture | null>
  /** The travel case in front of the reader. Its texts can be in another texture than the ones on the boards. */
  caseHand: MeshPhysicalMaterial
  casePrint: IUniform<Texture | null>
  /** The picture on the front of the case in the hand: the covers of all items, or the poster in the hand while the light table is there. */
  casePicture: IUniform<Texture | null>
  /** The strip with the episodes, and its back. */
  strip: SolidMaterial
  stripBack: SolidMaterial
  /** The labels on the short sides of the cases of a long series. */
  tag: SolidMaterial
  /** The bar at the end of the strip. */
  leather: SolidMaterial
  /** The loose end of the strap, in the color of the status. */
  strap: SolidMaterial
  /** The arrows beside the row of the season that is out. */
  tip: SolidMaterial
  /** The picture on the lid in front of the reader. */
  poster: IUniform<Texture | null>
}

/** Only the room of the films has cans. */
const noCans: CanMaterials | null = null as CanMaterials | null

export type ItemMaterials = ReturnType<typeof createItemMaterials>['materials']

/** Creates the materials of the books in one room. Their values depend on the shelves of the room. */
export function createItemMaterials({ surfaces }: SharedMaterials, tokens: Tokens) {
  const book: BookUniforms = {
    uAtlas: { value: null },
    uAtlasTexel: { value: [0, 0] },
    uClip: { value: [0, 0, 0, 0] },
    uDrawer: { value: 0 },
    uSpace: { value: 1 },
    uFocus: { value: new Color(tokens['color.focus']).multiplyScalar(1.4) },
  }
  /** The covers of the books on the boards. */
  const covers: IUniform<Texture | null> = { value: null }
  const all = {
    cover: {
      CLOTH: createCoverMaterial('CLOTH', surfaces.cloth, book, tokens, covers),
      LEATHER: createCoverMaterial('LEATHER', surfaces.leather, book, tokens, covers),
      PAPER: createCoverMaterial('PAPER', surfaces.paper, book, tokens, covers),
    },
    /** The paper of the rating on the front of an item. It shows a part of the texts on the edges. */
    sticker: createCoverMaterial('PAPER', surfaces.paper, book, tokens, book.uAtlas),
    pages: createPagesMaterial(surfaces.pages, book, tokens),
    ribbon: createRibbonMaterial(book, tokens),
    bookShadow: createBookShadow(book),
  }
  /** A cover for the book in front of the reader, which has its own picture. */
  const createOwnCover = (binding: Binding, cover: IUniform<Texture | null>) =>
    createCoverMaterial(binding, surfaces[SURFACE_OF[binding]], book, tokens, cover, false)
  return {
    materials: { ...all, book, covers, createOwnCover, can: noCans },
    dispose: () => {
      disposeMaterials(all)
    },
  }
}
