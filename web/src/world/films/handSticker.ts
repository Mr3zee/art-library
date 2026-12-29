import type { BookView } from 'art-library-client'
import { Color, InstancedBufferAttribute, type InstancedMesh, type Material } from 'three'
import { cellOf } from '../books/ItemInstances.ts'
import type { ItemParts, ItemSize } from '../books/itemKind.ts'
import type { SpineAtlas } from '../books/SpineAtlas.ts'
import { LID, POSTER } from './canForm.ts'
import { edgeSize, filmSticker } from './filmMarks.ts'
import { NUMBER_MM } from './seasonCans.ts'
import { SEASON_CAN } from './seriesPlan.ts'
import { createItems, createSingle, FREE, type Single } from './singleItem.ts'

/** The sticker with the rating on the can or on the travel case in the hand. It is the same as on the shelf, so nothing changes when the hand takes the item. */
export class HandSticker {
  readonly mesh: InstancedMesh
  private readonly attributes: ReturnType<typeof createItems>['attributes']
  private readonly shares = new InstancedBufferAttribute(new Float32Array(4), 4)

  constructor(parts: ItemParts) {
    const { mesh, attributes } = createItems(filmSticker.createGeometry(), filmSticker.materialOf(parts.materials), 1, parts)
    // The round corners of the paper are in the last two numbers.
    mesh.geometry.setAttribute('shares', this.shares)
    // It is too thin for a shadow that the reader sees.
    mesh.castShadow = false
    mesh.visible = false
    this.mesh = mesh
    this.attributes = attributes
  }

  /** @param item the item with the print of the sticker, as it is on its board @param size the size of the item in the hand */
  write(item: BookView, size: ItemSize, atlas: SpineAtlas) {
    const { mesh, shares, attributes: { bookSize, traits, coverRect } } = this
    const look = filmSticker.of(item, size)
    const print = filmSticker.printOf?.(item)
    const cell = atlas.find(item)
    mesh.visible = look !== null && print !== undefined && cell?.isPainted === true
    if (!look || !print || !cell?.isPainted) return
    mesh.position.set(...look.offset)
    bookSize.setXYZ(0, ...look.size)
    traits.setXYZW(0, ...look.traits, FREE)
    coverRect.set(cellOf(edgeSize(item), print, cell.rect))
    shares.setXYZW(0, 1, 0, ...(look.shares ?? [0, 0]))
    if (look.color) mesh.setColorAt(0, look.color)
    for (const each of [bookSize, traits, coverRect, shares, mesh.instanceColor]) if (each) each.needsUpdate = true
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.dispose()
  }
}

/** The number is this far from the two edges of the label, in parts of its size. */
const NUMBER_AWAY = 0.125
const NUMBER_THICK_MM = 0.3

/** The round orange sticker with the number of the season, on the left upper corner of the label. */
export class NumberSticker {
  readonly mesh: InstancedMesh
  private readonly sticker: Single

  /** @param material reads the print of the cans, see `SeasonCans.numberOf` */
  constructor(material: Material, parts: ItemParts) {
    this.sticker = createSingle(filmSticker.createGeometry(), material, parts)
    this.mesh = this.sticker.mesh
    this.mesh.geometry.setAttribute('shares', new InstancedBufferAttribute(new Float32Array([1, 0, NUMBER_MM / 2, 0]), 4))
    this.mesh.castShadow = false
    this.mesh.visible = false
    const { thickness, height } = SEASON_CAN
    const away = NUMBER_AWAY * NUMBER_MM
    this.mesh.position.set(thickness - LID.recess, height / 2 + POSTER.height / 2 - away - NUMBER_MM, -height / 2 + POSTER.width / 2 - away)
  }

  /** @param place the place of the number in the print, or `null` for a can without one */
  show(place: readonly [number, number, number, number] | null) {
    this.mesh.visible = place !== null
    if (!place) return
    this.sticker.setPicture(place)
    this.sticker.write([NUMBER_THICK_MM, NUMBER_MM, NUMBER_MM], [0.5, 0, 0, FREE], new Color(1, 1, 1), null, 1)
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.dispose()
  }
}
