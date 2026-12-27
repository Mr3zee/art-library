import type { BookView } from 'art-library-client'
import { InstancedBufferAttribute, type InstancedMesh } from 'three'
import { cellOf } from '../books/ItemInstances.ts'
import type { ItemParts, ItemSize } from '../books/itemKind.ts'
import type { SpineAtlas } from '../books/SpineAtlas.ts'
import { edgeSize, filmSticker } from './filmMarks.ts'
import { createItems, FREE } from './singleItem.ts'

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
