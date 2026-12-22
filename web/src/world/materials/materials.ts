import { Color, DoubleSide, MeshStandardMaterial, Vector2, type Material, type WebGLRenderer } from 'three'
import type { Tokens } from '../../design/schema.ts'
import type { Binding } from '../books/caseGeometry.ts'
import { Baker } from './bake.ts'
import { createBookShadow, createCoverMaterial, createPagesMaterial, createRibbonMaterial, type BookUniforms } from './bookMaterial.ts'
import { createEnvironment } from './environment.ts'
import { createShelfShadow, createSolidMaterial, type ShelfUniforms } from './solidMaterial.ts'
import { bakeSurfaces } from './surfaces.ts'

const SURFACE_OF = { CLOTH: 'cloth', LEATHER: 'leather', PAPER: 'paper' } as const

export type Materials = ReturnType<typeof createMaterials>

/** Creates all materials of the room and draws their textures. */
export function createMaterials(renderer: WebGLRenderer, tokens: Tokens, textureQuality: number) {
  const baker = new Baker(renderer, textureQuality)
  const surfaces = bakeSurfaces(baker, tokens)
  const environment = createEnvironment(renderer, tokens)
  const shelves: Record<'bookcase' | 'cart', ShelfUniforms> = {
    bookcase: { uRange: { value: [0, 0] }, uRow: { value: [1, 0] } },
    cart: { uRange: { value: [0, 0] }, uRow: { value: [1, 0] } },
  }
  const book: BookUniforms = {
    uAtlas: { value: null },
    uAtlasTexel: { value: [0, 0] },
    uClip: { value: [0, 0, 0, 0] },
    uSpace: { value: 1 },
  }
  const wood = (shelf?: ShelfUniforms) =>
    createSolidMaterial(
      {
        map: surfaces.oak.color,
        normalMap: surfaces.oak.normal,
        roughness: tokens['material.wood.roughness'],
      },
      { hasRoots: true, ...(shelf ? { shelf } : {}) },
    )
  const brass = (shelf?: ShelfUniforms) =>
    createSolidMaterial(
      {
        color: tokens['color.brass.base'],
        metalness: 1,
        roughness: tokens['material.brass.roughness'],
        normalMap: surfaces.brass.normal,
      },
      { detail: surfaces.brass.detail, tile: surfaces.brass.tile, ...(shelf ? { shelf } : {}) },
    )
  const label = (shelf: ShelfUniforms) =>
    createSolidMaterial({ color: tokens['color.paper.light'], roughness: 0.9 }, { shelf })

  const all = {
    wood: wood(),
    shelfWood: { bookcase: wood(shelves.bookcase), cart: wood(shelves.cart) },
    brass: brass(),
    darkBrass: createSolidMaterial({ color: tokens['color.brass.dark'], metalness: 0.8, roughness: 0.55 }),
    shelfBrass: { bookcase: brass(shelves.bookcase), cart: brass(shelves.cart) },
    label: { bookcase: label(shelves.bookcase), cart: label(shelves.cart) },
    shelfShadow: { bookcase: createShelfShadow(shelves.bookcase), cart: createShelfShadow(shelves.cart) },
    wall: createSolidMaterial(
      { color: tokens['color.wall.base'], roughness: 1, normalMap: surfaces.plaster.normal },
      { detail: surfaces.plaster.detail, tile: surfaces.plaster.tile },
    ),
    floor: createSolidMaterial(
      {
        map: surfaces.oak.color,
        color: new Color(tokens['color.floor.base']).multiplyScalar(1.6),
        normalMap: surfaces.oak.normal,
        roughness: tokens['material.wood.roughness'] * 0.85,
      },
      { hasRoots: true },
    ),
    endpaper: createSolidMaterial(
      { color: tokens['color.paper.light'], roughness: 0.95, normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile },
    ),
    enamel: new MeshStandardMaterial({ color: tokens['color.shade.base'], roughness: tokens['material.enamel.roughness'], side: DoubleSide }),
    enamelInside: new MeshStandardMaterial({
      color: tokens['color.paper.light'],
      roughness: 0.6,
      side: DoubleSide,
      emissive: tokens['color.light'],
    }),
    bulb: new MeshStandardMaterial({ color: tokens['color.paper.light'], emissive: tokens['color.light'] }),
    rubber: new MeshStandardMaterial({ color: tokens['color.rubber'], roughness: 0.85 }),
    felt: new MeshStandardMaterial({
      color: tokens['color.ribbon.dropped'],
      roughness: 1,
      normalMap: surfaces.cloth.normal,
      normalScale: new Vector2(0.5, 0.5),
    }),
    feather: new MeshStandardMaterial({ roughness: 0.95, side: DoubleSide, vertexColors: true }),
    cover: {
      CLOTH: createCoverMaterial('CLOTH', surfaces.cloth, book, tokens),
      LEATHER: createCoverMaterial('LEATHER', surfaces.leather, book, tokens),
      PAPER: createCoverMaterial('PAPER', surfaces.paper, book, tokens),
    },
    pages: createPagesMaterial(surfaces.pages, book, tokens),
    ribbon: createRibbonMaterial(book),
    bookShadow: createBookShadow(book),
  }
  /** A cover for the book in front of the reader, which has its own picture. */
  const createOwnCover = (binding: Binding, cover: Parameters<typeof createCoverMaterial>[4]) =>
    createCoverMaterial(binding, surfaces[SURFACE_OF[binding]], book, tokens, cover)

  return {
    ...all,
    createOwnCover,
    environment: environment.texture,
    book,
    shelves,
    dispose: () => {
      baker.dispose()
      environment.dispose()
      for (const value of Object.values(all)) {
        const materials = 'isMaterial' in value ? [value] : (Object.values(value) as Material[])
        for (const material of materials) material.dispose()
      }
    },
  }
}
