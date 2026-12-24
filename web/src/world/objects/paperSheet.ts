import { BufferAttribute, PlaneGeometry } from 'three'

/** A sheet that shows a part of a picture. The middle of its upper edge is the origin. */
export function createPaper(width: number, height: number, rect: readonly [number, number, number, number]): PlaneGeometry {
  const geometry = new PlaneGeometry(width, height, 6, 6).translate(0, -height / 2, 0)
  const count = geometry.getAttribute('position').count
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(count).fill(1), 1))
  geometry.setAttribute('pictureRect', new BufferAttribute(new Float32Array(Array.from({ length: count }, () => rect).flat()), 4))
  return geometry
}
