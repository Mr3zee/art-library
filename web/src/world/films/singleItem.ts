import { Color, InstancedBufferAttribute, InstancedMesh, Matrix4, type BufferGeometry, type Material } from 'three'
import { setItemReach } from '../books/ItemInstances.ts'
import type { ItemParts } from '../books/itemKind.ts'
import { DRAW_ORDER } from '../drawOrder.ts'

/** The number for the shader: the furniture doesn't cut the item. */
export const FREE = 2

/** One item with the shader of all items. */
export interface Single {
  mesh: InstancedMesh
  /** @param text the place of the texts in the atlas @param front see `shares` in `bookMaterial.ts` */
  write: (size: readonly [number, number, number], traits: readonly [number, number, number, number], color: Color, text: readonly number[] | null, front: number) => void
  /** Another place of the picture. The usual one is a complete texture. */
  setPicture: (rect: readonly number[]) => void
}

/** Items outside of the shelves, with the shader of all items. */
export function createItems(geometry: BufferGeometry, material: Material, count: number, { materials }: ItemParts) {
  const values = (size: number) => new InstancedBufferAttribute(new Float32Array(count * size), size)
  const attributes = { bookSize: values(3), traits: values(4), atlasRect: values(4), coverRect: values(4), shares: values(2) }
  for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute)
  const mesh = new InstancedMesh(geometry, material, count)
  for (let index = 0; index < count; index++) {
    // The picture is a canvas, and its first line is its upper end.
    attributes.coverRect.setXYZW(index, 0, 1, 1, -1)
    mesh.setMatrixAt(index, new Matrix4())
    mesh.setColorAt(index, new Color(1, 1, 1))
  }
  mesh.customDepthMaterial = materials.bookShadow
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.renderOrder = DRAW_ORDER.openBook
  setItemReach(mesh, attributes.bookSize, attributes.traits, materials.book)
  return { mesh, attributes }
}

export function createSingle(geometry: BufferGeometry, material: Material, parts: ItemParts): Single {
  const { mesh, attributes: { bookSize, traits, atlasRect, coverRect, shares } } = createItems(geometry, material, 1, parts)
  return {
    mesh,
    setPicture: (rect) => {
      coverRect.set(rect)
      coverRect.needsUpdate = true
    },
    write: (size, trait, color, text, front) => {
      bookSize.setXYZ(0, ...size)
      traits.setXYZW(0, ...trait)
      atlasRect.set(text ?? [0, 0, 0, 0])
      shares.setXY(0, front, text ? 1 : 0)
      mesh.setColorAt(0, color)
      for (const each of [bookSize, traits, atlasRect, shares, mesh.instanceColor]) if (each) each.needsUpdate = true
    },
  }
}
