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

export function createSingle(geometry: BufferGeometry, material: Material, { materials }: ItemParts): Single {
  const values = (size: number) => new InstancedBufferAttribute(new Float32Array(size), size)
  const [bookSize, traits, atlasRect, coverRect, shares] = [values(3), values(4), values(4), values(4), values(2)]
  // The picture is a canvas, and its first line is its upper end.
  coverRect.setXYZW(0, 0, 1, 1, -1)
  for (const [name, attribute] of Object.entries({ bookSize, traits, atlasRect, coverRect, shares })) geometry.setAttribute(name, attribute)
  const mesh = new InstancedMesh(geometry, material, 1)
  mesh.setMatrixAt(0, new Matrix4())
  mesh.setColorAt(0, new Color(1, 1, 1))
  mesh.customDepthMaterial = materials.bookShadow
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.renderOrder = DRAW_ORDER.openBook
  setItemReach(mesh, bookSize, traits, materials.book)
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
