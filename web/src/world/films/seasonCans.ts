import type { BookView, RatingView } from 'art-library-client'
import { CanvasTexture, Color, InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, type IUniform, type Material, type Texture } from 'three'
import colors from '../../design/films.colors.json' with { type: 'json' }
import { lettersSoFar, tokens } from '../../design/design.ts'
import { setItemReach } from '../books/ItemInstances.ts'
import type { ItemParts } from '../books/itemKind.ts'
import { DRAW_ORDER } from '../drawOrder.ts'
import { createShelfCan } from './canGeometry.ts'
import { bandColors, familyOf } from './paintBand.ts'
import { paintRating, writeFit } from './paintStrip.ts'
import { CAN_IN_CASE, SEASON_CAN, slotOf } from './seriesPlan.ts'
import { FREE } from './singleItem.ts'

/** What the rim of the can of a season shows. */
export interface CanPrint {
  /** The number, two digits of a year, "S" for the specials, or an empty text for the one can of a series without seasons. */
  label: string
  state: string
  rating: RatingView | null
}

const MOST_CANS = 20
/** The places on the rim, in millimeters below its upper end. */
const RIM = { sticker: 116, dot: 137, rating: 156 } as const
const STICKER_RADIUS = 7.6
/** So many cans beside each other show one poster. More of them show it again. */
const CANS_OF_POSTER = 6
/** The part of the poster that the shader puts on the rim of a can of the usual thickness, see `CROP` in `canShader.ts`. */
const SHOWN = { width: (0.46 * 1.5 * SEASON_CAN.thickness) / 29, middle: 0.14 + 0.23 }

/** The place of a poster on the rim of one can. The rims together show one picture. */
export function coverOnRim(index: number, count: number): readonly [number, number, number, number] {
  const cans = Math.min(count, CANS_OF_POSTER)
  const width = 1 / cans / SHOWN.width
  const left = ((index % cans) + 0.5) / cans - width / 2
  // The upper edge of a canvas is at 1. The faces of a poster are in its upper half.
  return [left, 1 - 0.34 + SHOWN.middle * width, width, -width]
}

/** The cans of the seasons in the open case. They have the shape and the shader of a film can, and their own print on the rims. */
export class SeasonCans {
  readonly mesh: InstancedMesh
  private readonly attributes: Record<'bookSize' | 'traits' | 'atlasRect' | 'coverRect' | 'shares', InstancedBufferAttribute>
  private readonly canvas = document.createElement('canvas')
  private readonly print: IUniform<Texture | null>
  private texture: CanvasTexture | null = null
  private count = 0
  private key = ''
  private readonly matrix = new Matrix4()

  /** @param print the uniform of the material with the texts on the rims */
  constructor(material: Material, print: IUniform<Texture | null>, { materials }: ItemParts) {
    this.print = print
    const geometry = createShelfCan()
    const values = (size: number) => new InstancedBufferAttribute(new Float32Array(MOST_CANS * size), size)
    this.attributes = { bookSize: values(3), traits: values(4), atlasRect: values(4), coverRect: values(4), shares: values(2) }
    for (const [name, attribute] of Object.entries(this.attributes)) geometry.setAttribute(name, attribute)
    this.mesh = new InstancedMesh(geometry, material, MOST_CANS)
    for (let index = 0; index < MOST_CANS; index++) this.mesh.setColorAt(index, new Color(1, 1, 1))
    this.mesh.customDepthMaterial = materials.bookShadow
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = DRAW_ORDER.openBook
    setItemReach(this.mesh, this.attributes.bookSize, this.attributes.traits, materials.book)
  }

  /** The place of the print of one can in the texture, as `atlasRect`. */
  rectOf(index: number): readonly [number, number, number, number] {
    return [index / this.count, 1, 1 / this.count, -1]
  }

  /** @param pixels for one millimeter */
  build(series: BookView, cans: readonly CanPrint[], pixels: number, hasPicture: boolean) {
    this.count = Math.min(MOST_CANS, cans.length)
    this.mesh.count = this.count
    const { thickness, height, depth } = SEASON_CAN
    this.canvas.width = Math.ceil(this.count * thickness * pixels)
    this.canvas.height = Math.ceil(height * pixels)
    this.texture?.dispose()
    this.texture = new CanvasTexture(this.canvas)
    this.texture.premultiplyAlpha = true
    this.texture.minFilter = LinearMipmapLinearFilter
    this.texture.magFilter = LinearFilter
    this.print.value = this.texture
    this.key = ''
    const paper = new Color(bandColors(series).paper)
    const { bookSize, traits, atlasRect, coverRect, shares } = this.attributes
    for (let index = 0; index < this.count; index++) {
      bookSize.setXYZ(index, thickness, height, depth)
      traits.setXYZW(index, series.variation / 10_000 + index * 0.07, 0, 0, FREE)
      atlasRect.setXYZW(index, ...this.rectOf(index))
      coverRect.setXYZW(index, ...coverOnRim(index, this.count))
      this.mesh.setColorAt(index, paper)
    }
    this.setPicture(hasPicture)
    for (const each of [bookSize, traits, atlasRect, coverRect, shares, this.mesh.instanceColor]) if (each) each.needsUpdate = true
    this.paint(series, cans)
    this.hide(null)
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
      this.mesh.setMatrixAt(index, this.matrix.makeScale(size, size, size).setPosition(slotOf(index), CAN_IN_CASE.foot, -CAN_IN_CASE.front))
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
    cans.slice(0, this.count).forEach((can, index) => {
      context.setTransform(pixels, 0, 0, pixels, (index * this.canvas.width) / this.count, 0)
      paintRim(context, can, thickness / 2, ink)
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
  if (label) {
    disc(RIM.sticker, STICKER_RADIUS, tokens['color.paper.light'])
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

/** The orange sticker with the number on the poster of a season. */
export function drawSeasonSticker(label: string) {
  return (context: CanvasRenderingContext2D, width: number) => {
    if (!label) return
    const radius = width * 0.13
    context.save()
    context.translate(radius * 1.25, radius * 1.25)
    context.beginPath()
    context.fillStyle = colors.strip.next
    context.arc(0, 0, radius, 0, 2 * Math.PI)
    context.fill()
    context.fillStyle = tokens['color.paper.light']
    writeFit(context, label, familyOf('font.spine.geometric'), { x: 0, y: radius * 0.04, size: radius * 1.35, least: radius * 0.5, width: radius * 1.5, weight: 700 })
    context.restore()
  }
}
