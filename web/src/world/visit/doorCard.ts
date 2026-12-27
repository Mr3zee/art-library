import { BufferAttribute, BufferGeometry } from 'three'
import { hash } from '../../design/noise.ts'
import { roundedSheet } from '../objects/DeskCards.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'

/** The cut edge of the card looks to the side, so it is darker than the front. */
const EDGE_TINT = 0.74
/** A fiber for so many square millimeters. The reader sees the card from far away, so its fibers are larger than the ones of a card in the hand. */
const AREA = 105
const PIECES = 4

/**
 * The card with the name of the friend: stiff paper with a cut edge and short fibers. The words come from the page, so the card has no picture, and
 * the fibers are a part of its form.
 */
export function buildDoorCard(size: { width: number; height: number; thickness: number; corner: number }): BufferGeometry {
  const sheet = roundedSheet(size)
  const [normal, tint] = [sheet.getAttribute('normal'), sheet.getAttribute('tint')]
  for (let index = 0; index < tint.count; index++) if (normal.getZ(index) < 0.9) tint.setX(index, EDGE_TINT)
  const fibers = buildFibers(size)
  const card = joinGeometries([sheet, fibers])
  sheet.dispose()
  fibers.dispose()
  return card
}

function buildFibers({ width, height, thickness }: { width: number; height: number; thickness: number }): BufferGeometry {
  const [positions, tints, indices]: [number[], number[], number[]] = [[], [], []]
  const count = Math.round((width * height) / AREA)
  for (let fiber = 0; fiber < count; fiber++) {
    const part = (salt: number) => hash(fiber, salt, 41)
    const [long, angle, bend, wide] = [2.2 + part(4) * 4.6, part(3) * Math.PI, (part(8) - 0.5) * 1.6, 0.13 + part(7) * 0.1]
    const [x, y] = [(part(1) - 0.5) * (width - 8), (part(2) - 0.5) * (height - 8)]
    const light = part(5) < 0.7 ? 0.88 - part(6) * 0.12 : 1.07
    const start = positions.length / 3
    for (let at = 0; at <= PIECES; at++) {
      const share = at / PIECES - 0.5
      const [along, aside] = [share * long, bend * (share * share) * long]
      // A fiber gets thin at its ends.
      const half = wide * (1 - (2 * share) ** 4 * 0.8)
      for (const side of [-half, half]) {
        const [u, v] = [along, aside + side]
        positions.push(x + u * Math.cos(angle) - v * Math.sin(angle), y + u * Math.sin(angle) + v * Math.cos(angle), thickness / 2 + 0.03)
        tints.push(light)
      }
      if (at < PIECES) indices.push(start + 2 * at, start + 2 * at + 2, start + 2 * at + 1, start + 2 * at + 1, start + 2 * at + 2, start + 2 * at + 3)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(positions.map((_, index) => (index % 3 === 2 ? 1 : 0))), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(positions.flatMap((value, index) => (index % 3 === 0 ? [value / 1300, (positions[index + 1] ?? 0) / 325] : []))), 2))
  geometry.setAttribute('tint', new BufferAttribute(new Float32Array(tints), 1))
  geometry.setIndex(indices)
  return geometry
}
