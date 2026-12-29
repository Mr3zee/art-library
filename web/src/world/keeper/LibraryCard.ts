import { BufferGeometry, Mesh, type Texture } from 'three'
import { tokens } from '../../design/design.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import { createSolidMaterial } from '../materials/solidMaterial.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { addGrain, createPaper, PAPER_MM } from '../objects/paperSheet.ts'
import { fitPaper, TextSheet, type PaperText } from '../objects/TextSheet.ts'
import { SOLID } from '../solidMarks.ts'
import { LIBRARY_CARD } from './libraryCardForm.ts'
import type { CardLine } from './libraryCardText.ts'

/** The picture has this many times the pixels of the room, because its small print has small letters. */
const SHARPNESS = 2
/** The smallest letters of a long line, in parts of their size. A longer line ends with an ellipsis. */
const LEAST = 0.5
const FONT = 'font.print'
/** The words of the actions have the type and the inks of all such words. */
const ACTIONS: Partial<Record<CardLine['name'], Pick<PaperText, 'font' | 'color'>>> = { copy: { font: 'font.typewriter', color: 'color.ink.stamp' }, back: { font: 'font.typewriter', color: 'color.ink.pencil' } }

/** The size of the letters, in millimeters. The letters of a long name get smaller, on the desk and in the hand in the same way. */
export function sizeOf({ name, text, width, size, lines }: CardLine): number {
  if (lines > 1) return size
  const natural = fitPaper({ text, width: Infinity, size, font: ACTIONS[name]?.font ?? FONT, weight: 400, lines: 1 }).width
  return size * Math.max(LEAST, Math.min(1, width / natural))
}

/** The side of the piece of bare paper in the picture, in millimeters. */
const BLANK = 2

/** Ink on the card. A sheet of its own has edges that catch the light, and a print has none. */
function printOf(paper: BufferGeometry): BufferGeometry {
  const [tint, normal] = [paper.getAttribute('tint'), paper.getAttribute('normal')]
  for (let point = 0; point < tint.count; point++) {
    tint.setX(point, 1)
    normal.setXYZ(point, 0, 0, 1)
  }
  return paper
}

/** The card of the library in its block on the desk. In the hand, it is a sheet of `LibraryCardInHand`. */
export class LibraryCard {
  readonly mesh: Mesh
  private readonly paper: ReturnType<SharedMaterials['recipes']['paper']>
  /** The paper of the card in the hand. Its words are in the page, so it has no picture. */
  readonly inHand: ReturnType<typeof createSolidMaterial>
  /** How much of the light of a paper in the hand the card has, from 0 on the desk to 1. */
  readonly setLight: (share: number) => void
  private sheet: TextSheet | null = null
  private lines: readonly CardLine[] = []
  private density = 0

  constructor({ recipes, surfaces, createBookLight }: Pick<SharedMaterials, 'recipes' | 'surfaces' | 'createBookLight'>) {
    this.paper = recipes.paper(undefined, true)
    const { uniforms, setShare } = createBookLight()
    this.setLight = setShare
    this.inHand = createSolidMaterial(
      { color: tokens['color.paper.base'], roughness: tokens['material.paper.roughness'], normalMap: surfaces.paper.normal },
      { detail: surfaces.paper.detail, tile: surfaces.paper.tile, night: { ...uniforms, uOwnLight: { value: 1 } } },
    )
    this.mesh = new Mesh(new BufferGeometry(), this.paper)
    this.mesh.userData[SOLID] = true
    this.mesh.position.set(LIBRARY_CARD.x, LIBRARY_CARD.foot, LIBRARY_CARD.z)
    this.mesh.rotation.x = -LIBRARY_CARD.lean
  }

  /** Each question to the server has the same card again, so equal lines need no new picture. */
  write(lines: readonly CardLine[]) {
    if (JSON.stringify(lines) === JSON.stringify(this.lines)) return
    this.lines = lines
    if (this.density > 0) this.print(this.density)
  }

  get pictures(): readonly Texture[] {
    return this.sheet ? [this.sheet.texture] : []
  }

  get texts(): readonly string[] {
    return this.sheet?.texts ?? []
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    this.density = density
    this.release()
    const { width, height } = LIBRARY_CARD
    // Bare paper is the same everywhere, so a small piece of it is enough for the card.
    const blank: PaperText = { text: '', width: BLANK, height: BLANK, size: 1, font: FONT, lines: 1 }
    const texts = this.lines.map((line): PaperText => ({ text: line.text, width: line.width, height: line.height, size: sizeOf(line), font: FONT, weight: 400, lines: line.lines, ...ACTIONS[line.name] }))
    this.sheet = new TextSheet([blank, ...texts], density * SHARPNESS)
    this.paper.map = this.sheet.texture
    this.paper.needsUpdate = true
    const parts = [
      createPaper(width, height, this.sheet.rectOf(0), { thickness: PAPER_MM.card, seed: 95 }).translate(0, height, 0),
      ...this.lines.map((line, index) => printOf(createPaper(line.width, line.height, this.sheet?.rectOf(index + 1) ?? [0, 0, 1, 1], { corner: 0, thickness: 0 })).translate(line.left + (line.width - width) / 2, height - line.top, 0.04)),
    ]
    this.mesh.geometry.dispose()
    // One sheet has one grain.
    this.mesh.geometry = addGrain(joinGeometries(parts))
    for (const part of parts) part.dispose()
  }

  /** Frees the picture on the graphics card. The next drawing uploads it again. */
  release() {
    this.sheet?.texture.dispose()
  }

  dispose() {
    this.release()
    this.paper.dispose()
    this.inHand.dispose()
    this.mesh.geometry.dispose()
  }
}
