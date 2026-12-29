import type { BookView, RatingView } from 'art-library-client'
import { CanvasTexture, Color, Matrix4, type InstancedMesh, type IUniform, type Material, type Texture } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { lettersSoFar, tokens } from '../../design/design.ts'
import type { ItemParts } from '../books/itemKind.ts'
import { fade } from '../books/spineColors.ts'
import { createShelfCan } from './canGeometry.ts'
import { seasonNumber } from './canShader.ts'
import { bandColors, familyOf } from './paintBand.ts'
import { paintRating, writeFit } from './paintStrip.ts'
import { CAN_IN_CASE, SEASON_CAN, slotOf } from './seriesPlan.ts'
import { createItems, FREE } from './singleItem.ts'

/** What the rim of the can of a season shows. */
export interface CanPrint {
  /** The number, two digits of a year, "S" for the specials, or an empty text for the one can of a series without seasons. */
  label: string
  state: string
  rating: RatingView | null
}

const MOST_CANS = 20
/** The orange sticker with the number on the lid. The print has one for each can, below each other at the right side of the rims. */
export const NUMBER_MM = 22
const NUMBERS_IN_COLUMN = Math.floor(SEASON_CAN.height / NUMBER_MM)
/** The places on the rim, in millimeters below its upper end. */
const RIM = { rule: 101.5, sticker: 114, dot: 131, rating: 147, end: 165 } as const
const STICKER_RADIUS = 7.4
/** So many cans beside each other show one poster. More of them show it again. */
const CANS_OF_POSTER = 6
/** The second number of the look of a can: which part of the poster its rim has, see `canShader.ts`. The rims of up to six cans together show one picture. */
export function posterOnRim(index: number, count: number): number {
  const first = Math.floor(index / CANS_OF_POSTER) * CANS_OF_POSTER
  return seasonNumber(index - first, Math.min(CANS_OF_POSTER, count - first))
}

/** The cans of the seasons in the open case. They have the shape and the shader of a film can, and their own print on the rims. */
export class SeasonCans {
  readonly mesh: InstancedMesh
  private readonly attributes: ReturnType<typeof createItems>['attributes']
  private readonly canvas = document.createElement('canvas')
  private readonly print: IUniform<Texture | null>
  private texture: CanvasTexture | null = null
  private count = 0
  private key = ''
  private readonly matrix = new Matrix4()

  /** @param print the uniform of the material with the texts on the rims */
  constructor(material: Material, print: IUniform<Texture | null>, parts: ItemParts) {
    this.print = print
    const { mesh, attributes } = createItems(createShelfCan(), material, MOST_CANS, parts)
    this.mesh = mesh
    this.attributes = attributes
  }

  /** The width of the print in millimeters. */
  private get across(): number {
    return this.count * SEASON_CAN.thickness + Math.ceil(this.count / NUMBERS_IN_COLUMN) * NUMBER_MM
  }

  /** The place of the print of one can in the texture, as `atlasRect`. */
  rectOf(index: number): readonly [number, number, number, number] {
    const { thickness } = SEASON_CAN
    return [(index * thickness) / this.across, 0, thickness / this.across, 1]
  }

  private numberAt(index: number): { x: number; y: number } {
    return { x: this.count * SEASON_CAN.thickness + Math.floor(index / NUMBERS_IN_COLUMN) * NUMBER_MM, y: (index % NUMBERS_IN_COLUMN) * NUMBER_MM }
  }

  /** The place of the number of one can in the texture. */
  numberOf(index: number): readonly [number, number, number, number] {
    const { x, y } = this.numberAt(index)
    return [x / this.across, y / SEASON_CAN.height, NUMBER_MM / this.across, NUMBER_MM / SEASON_CAN.height]
  }

  /** @param pixels for one millimeter */
  build(series: BookView, cans: readonly CanPrint[], pixels: number, hasPicture: boolean) {
    this.count = Math.min(MOST_CANS, cans.length)
    this.mesh.count = this.count
    const { thickness, height, depth } = SEASON_CAN
    this.canvas.width = Math.ceil(this.across * pixels)
    this.canvas.height = Math.ceil(height * pixels)
    this.texture?.dispose()
    this.texture = new CanvasTexture(this.canvas)
    this.texture.premultiplyAlpha = true
    // The first line is the upper end, as in the atlas. `prepareCell` can't read a cell that goes up.
    this.texture.flipY = false
    this.print.value = this.texture
    this.key = ''
    const paper = new Color(bandColors(series).paper)
    const { bookSize, traits, atlasRect } = this.attributes
    for (let index = 0; index < this.count; index++) {
      bookSize.setXYZ(index, thickness, height, depth)
      traits.setXYZW(index, series.variation / 10_000 + index * 0.07, posterOnRim(index, this.count), 0, FREE)
      atlasRect.setXYZW(index, ...this.rectOf(index))
      this.mesh.setColorAt(index, paper)
    }
    this.setPicture(hasPicture)
    for (const each of [...Object.values(this.attributes), this.mesh.instanceColor]) if (each) each.needsUpdate = true
    this.paint(series, cans)
    this.hide(null)
  }

  /** The rims show this part of the poster together, see `rectOfPart`. */
  setPart(rect: readonly [number, number, number, number]) {
    const { coverRect } = this.attributes
    for (let index = 0; index < this.count; index++) coverRect.setXYZW(index, ...rect)
    coverRect.needsUpdate = true
  }

  setPicture(hasPicture: boolean) {
    const { shares } = this.attributes
    for (let index = 0; index < this.count; index++) shares.setXY(index, hasPicture ? 2 : 1, 1)
    shares.needsUpdate = true
  }

  /** The place of this can is empty, because it is in front of the reader. */
  hide(away: number | null) {
    for (let index = 0; index < this.count; index++) {
      const size = index === away ? 0 : 1
      this.mesh.setMatrixAt(index, this.matrix.makeScale(size, size, size).setPosition(slotOf(index, this.count), CAN_IN_CASE.foot, -CAN_IN_CASE.front))
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }

  /** @returns `false` when the print is the same */
  paint(series: BookView, cans: readonly CanPrint[]): boolean {
    const key = JSON.stringify([series.itemId, cans, lettersSoFar()])
    const context = this.canvas.getContext('2d')
    if (!context || key === this.key) return false
    this.key = key
    const { thickness, height } = SEASON_CAN
    const { ink } = bandColors(series)
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, this.canvas.width, this.canvas.height)
    const pixels = this.canvas.height / height
    const wide = this.canvas.width / this.across
    cans.slice(0, this.count).forEach((can, index) => {
      context.setTransform(pixels, 0, 0, pixels, index * thickness * wide, 0)
      paintRim(context, can, thickness / 2, ink)
      const { x, y } = this.numberAt(index)
      context.setTransform(pixels, 0, 0, pixels, x * wide, y * pixels)
      if (can.label) paintNumber(context, can.label)
    })
    if (this.texture) this.texture.needsUpdate = true
    return true
  }

  clear() {
    this.print.value = null
    this.texture?.dispose()
    this.texture = null
  }

  dispose() {
    this.clear()
    this.mesh.geometry.dispose()
    this.mesh.dispose()
  }
}

/** The round sticker with the number, the dot for what the reader saw, and the rating. */
function paintRim(context: CanvasRenderingContext2D, { label, state, rating }: CanPrint, middle: number, ink: string) {
  const disc = (y: number, radius: number, color: string) => {
    context.beginPath()
    context.fillStyle = color
    context.arc(middle, y, radius, 0, 2 * Math.PI)
    context.fill()
  }
  // Two printed rules, below the picture and above the lower end of the paper.
  context.fillStyle = ink
  for (const [y, line] of [[RIM.rule, 0.7], [RIM.rule + 1.5, 0.3], [RIM.end, 0.3], [RIM.end + 1.2, 0.7]] as const) context.fillRect(0, y, 2 * middle, line)
  if (label) {
    context.shadowColor = fade(tokens['color.shadow'], 0.55)
    context.shadowBlur = context.shadowOffsetY = context.getTransform().a * 0.7
    disc(RIM.sticker, STICKER_RADIUS, tokens['color.paper.light'])
    context.shadowColor = 'transparent'
    context.fillStyle = tokens['color.ink.print']
    writeFit(context, label, familyOf('font.spine.geometric'), { x: middle, y: RIM.sticker + 0.4, size: 10.5, least: 8.1, width: 2 * STICKER_RADIUS - 2.4, weight: 700 })
  }
  const radius = 4
  context.strokeStyle = ink
  context.lineWidth = 0.9
  context.beginPath()
  context.arc(middle, RIM.dot, radius - 0.45, 0, 2 * Math.PI)
  context.stroke()
  if (state === 'FINISHED') disc(RIM.dot, radius, ink)
  else if (state === 'IN_PROGRESS') {
    context.beginPath()
    context.fillStyle = ink
    context.arc(middle, RIM.dot, radius, Math.PI / 2, (3 * Math.PI) / 2)
    context.fill()
  }
  if (!rating) return
  disc(RIM.rating, STICKER_RADIUS, tokens['color.paper.light'])
  paintRating(context, rating, { x: middle, y: RIM.rating }, 8.1, STICKER_RADIUS - 1.2)
}

/** The number of the season on orange paper. The sticker is round, and its material cuts it, so the paper fills the square. */
function paintNumber(context: CanvasRenderingContext2D, label: string) {
  const middle = NUMBER_MM / 2
  context.fillStyle = colors.strip.next
  context.fillRect(0, 0, NUMBER_MM, NUMBER_MM)
  context.fillStyle = tokens['color.paper.light']
  writeFit(context, label, familyOf('font.spine.geometric'), { x: middle, y: middle * 1.04, size: middle * 1.35, least: middle * 0.5, width: middle * 1.5, weight: 700 })
}
