import { BufferAttribute, type BufferGeometry } from 'three'
import { addGrain } from './paperSheet.ts'
import { slab } from './shapes.ts'

/** The thickness of the card of a tag. */
export const CARD_MM = 0.7
/** The edge of the card has the color of its paper, a little inside of the picture. */
const INSIDE = 0.02

/**
 * A small card with a thickness and a punched hole near its upper edge. The middle of its upper edge is the origin, and its front shows a part of a
 * picture.
 *
 * @param hole its middle below the upper edge, and its radius, or `null` for a card without one
 * @param depth the thickness of the card
 */
export function createTagCard(width: number, height: number, rect: readonly [number, number, number, number], hole: { below: number; radius: number } | null, depth = CARD_MM): BufferGeometry {
  const card = slab({ width, height, depth, round: hole ? 1.8 : 0.5, bevel: 0.16, steps: 2, holes: hole ? [[width / 2, height - hole.below, hole.radius]] : [] })
  const [points, uv] = [card.getAttribute('position'), card.getAttribute('uv')]
  const inside = (share: number) => Math.min(1 - INSIDE, Math.max(INSIDE, share))
  for (let index = 0; index < points.count; index++) uv.setXY(index, inside(points.getX(index) / width), inside(points.getY(index) / height))
  card.setAttribute('tint', new BufferAttribute(new Float32Array(points.count).fill(1), 1))
  card.setAttribute('pictureRect', new BufferAttribute(new Float32Array(Array.from({ length: points.count }, () => rect).flat()), 4))
  return addGrain(card).translate(-width / 2, -height, 0)
}
