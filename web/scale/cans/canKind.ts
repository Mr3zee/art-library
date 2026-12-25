import { Color, type MeshPhysicalMaterial } from 'three'
import { tokens } from '../../src/design/design.ts'
import { ribbonColor } from '../../src/world/books/bookStyle.ts'
import { createPages, createRibbon } from '../../src/world/books/caseGeometry.ts'
import { createItems } from '../../src/world/books/createItems.ts'
import type { ItemBox, ItemKind, PartOfItem, PartOfKind } from '../../src/world/books/itemKind.ts'
import type { ItemField } from '../../src/world/books/ItemField.ts'
import { describeBook } from '../../src/world/books/text.ts'
import { createCoverMaterial } from '../../src/world/materials/bookMaterial.ts'
import { createItemMaterials } from '../../src/world/materials/itemMaterials.ts'
import { CanInHand } from './CanInHand.ts'
import { CAN, canBoxes, createCan } from './canShape.ts'

const TIN = new Color(0.36, 0.34, 0.29)
const BRASS = new Color(0.55, 0.4, 0.18)
const PAPER = new Color(0.85, 0.8, 0.68)
/** The two marks on the lid, near its edge: the end of the status cloth, and the sticker of the rating. */
const CLOTH_END: ItemBox = [[CAN.thickness, 138, -72], [CAN.thickness + 0.6, 174, -58]]
const STICKER: ItemBox = [[CAN.thickness, 20, -68], [CAN.thickness + 0.4, 33, -55]]
/** The cloth hangs in front of the band. */
const CLOTH = { y: 98, width: 8, length: 40 }

const boxPart = ([low, high]: ItemBox, color: Color): PartOfItem => ({
  size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]],
  offset: [low[0], low[1], high[2]],
  color,
  traits: [0.5, 0, 0],
})
const plate = { createGeometry: createPages, triangles: 10, materialOf: ({ cover }) => cover.PAPER } satisfies Partial<PartOfKind>

/** A shader of its own: the tin around the band. A real kind shares the shader of the books, see T-151. The tests need another one. */
function withOwnShader(material: MeshPhysicalMaterial, name: string, tin: string): MeshPhysicalMaterial {
  const patch = material.onBeforeCompile.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    patch(shader, renderer)
    const before = 'float roughnessFactor = roughness;'
    if (!shader.fragmentShader.includes(before)) throw new Error('The shader of the books changed.')
    shader.fragmentShader = shader.fragmentShader.replace(before, `if (vPart > 1.5 || (vPart < 0.5 && -vInBook.z > 0.24 * vBookSize.z)) diffuseColor.rgb = ${tin};\n${before}`)
  }
  material.customProgramCacheKey = () => name
  return material
}

/** Changes how the field of the new room gets its items, because the layout of the client knows only standing books. */
type Prepare = (field: ItemField) => void

/** The second kind, only for the tests: round cans in a groove, in a stack, and on a stand. They aren't the film cans of the product. */
export function createCans(prepare: Prepare): ItemKind {
  const cans: ItemKind = {
    name: 'test can',
    opensAs: 'book',
    canOpen: () => true,
    sizeOf: () => ({ thickness: CAN.thickness, height: CAN.diameter, depth: CAN.diameter }),
    weightOf: () => 0.4,
    restOf: () => 6,
    positionsOf: () => ({
      standing: { widthOf: ({ thickness }) => thickness + 1, rise: 0, back: 0, lift: 7, hover: { isTipping: false, out: 0, up: 4 } },
      lying: { widthOf: ({ height }) => height, rise: 3, back: 0, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
      'face-out': { widthOf: () => 190, rise: 7, back: 7, lift: 0, hover: { isTipping: false, out: 9, up: 0 } },
    }),
    stack: { most: 8, air: 6 },
    canLean: false,
    parts: [
      {
        name: 'can',
        createGeometry: () => createCan(32, 8),
        triangles: 156,
        materialOf: (materials) => (materials as unknown as { testCan: MeshPhysicalMaterial }).testCan,
        hasPictures: true,
        of: ({ variation }, { thickness, height, depth }) => ({ size: [thickness, height, depth], offset: [0, 0, 0], color: TIN, traits: [variation / 10_000, 0.2, 0] }),
      },
      {
        name: 'cloth',
        createGeometry: createRibbon,
        triangles: 16,
        materialOf: ({ ribbon }) => ribbon,
        isCloth: true,
        of: (item, { thickness }) => {
          const color = ribbonColor(item, new Color())
          return color && { size: [CLOTH.width, CLOTH.length, 1], offset: [(thickness - CLOTH.width) / 2, CLOTH.y, 0], color, traits: [2, 0, 0] }
        },
      },
      { ...plate, name: 'end of the cloth', of: (item) => { const color = ribbonColor(item, new Color()); return color && boxPart(CLOTH_END, color) } },
      { ...plate, name: 'sticker', of: ({ shelfRating }) => (shelfRating ? boxPart(STICKER, PAPER) : null) },
      { ...plate, name: 'stand', isStand: true, of: () => boxPart([[-4, -4, -150], [CAN.thickness + 4, -0.5, -34]], BRASS) },
    ],
    boxesOf: ({ thickness }) => canBoxes(thickness),
    marksOf: ({ ribbon, shelfRating }, { thickness }, position) => position === 'face-out'
      ? { status: ribbon ? CLOTH_END : null, rating: shelfRating ? STICKER : null }
      : { status: ribbon ? [[(thickness - CLOTH.width) / 2, CLOTH.y - CLOTH.length, 0], [(thickness + CLOTH.width) / 2, CLOTH.y, 2]] : null, rating: null },
    edge: {
      widest: 27,
      sizeOf: () => ({ width: CAN.thickness, height: CAN.diameter }),
      plan: () => false,
      clear: (context) => { context.clearRect(0, 0, context.canvas.width, context.canvas.height) },
      paint: (context, { title }) => {
        context.fillStyle = '#e8dcc0'
        context.fillRect(1.6, 0, CAN.thickness - 3.2, CAN.diameter)
        context.fillStyle = '#231c14'
        context.translate(CAN.thickness / 2, CAN.diameter * 0.2)
        context.rotate(Math.PI / 2)
        context.textBaseline = 'middle'
        context.font = `600 8px "${tokens['font.print']}"`
        context.fillText(title, 0, 0, CAN.diameter * 0.6)
      },
      forget: () => undefined,
    },
    front: {
      width: 128,
      height: 128,
      drawTitle: (context, { title }, width, height) => {
        context.fillStyle = '#e8dcc0'
        context.fillRect(width * 0.2, height * 0.38, width * 0.6, height * 0.24)
        context.fillStyle = '#231c14'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.font = `600 11px "${tokens['font.print']}"`
        context.fillText(title, width / 2, height / 2, width * 0.55)
      },
    },
    sounds: { lift: 'lift', land: 'thud', plunge: 'plunge' },
    describe: (item) => `Can: ${describeBook(item)}`,
    describeRow: (name, count) => `${name ?? 'Cart'}, ${String(count)} cans`,
    createMaterials: (shared, all) => {
      const { materials, dispose } = createItemMaterials(shared, all)
      const { surfaces } = shared
      const own = {
        testCan: withOwnShader(createCoverMaterial('PAPER', surfaces.paper, materials.book, all, materials.covers), 'test can', 'vec3(0.30, 0.28, 0.23) * (0.8 + 0.4 * detail.r)'),
        canInHand: withOwnShader(createCoverMaterial('PAPER', surfaces.paper, materials.book, all, materials.covers), 'test can in the hand', 'vec3(0.42, 0.38, 0.30) * (0.8 + 0.4 * detail.r)'),
      }
      return { materials: { ...materials, ...own }, dispose: () => { dispose(); for (const each of Object.values(own)) each.dispose() } }
    },
    create: (parts) => {
      const items = createItems(cans, parts, ({ atlas, covers, field }) => new CanInHand(parts, atlas, covers, field))
      prepare(items.field)
      return items
    },
  }
  return cans
}
