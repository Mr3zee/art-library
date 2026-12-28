import { hash } from '../../../design/noise.ts'
import { addBase, addName, board, FLOOR, type FigureForm } from '../../figures/figureForms.ts'
import { clothPart, spinePart } from '../../figures/figurePicture.ts'
import { PaintedBuilder } from '../../figures/PaintedBuilder.ts'
import { at } from '../../objects/parts.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { withoutBack } from '../../objects/withoutBack.ts'

const CASE = { width: 110, depth: 36, height: 91, shelves: [6, 47], board: 3 } as const
/** The books of one half of a shelf stand between these two places. */
const HALVES = [[4.6 - CASE.width / 2, -2.2], [2.2, CASE.width / 2 - 4.6]] as const

/** A bookcase of oak with four rows of books, and a reading lamp with a green shade on it. */
export function buildFigure(): FigureForm {
  const [oak, brass, painted] = [new SolidBuilder(), new SolidBuilder(), new PaintedBuilder()]
  addBase(oak, 12)
  const { width, depth, height, shelves, board: thick } = CASE
  const add = (...block: Parameters<typeof board>) => { oak.block(board(...block)) }
  add(-width / 2 - 2, FLOOR, -depth, width + 4, 6, depth + 2, { bevel: 1.4 })
  for (const x of [-width / 2, width / 2 - 4]) add(x, FLOOR + 6, -depth, 4, height - 6, depth)
  add(-1.6, FLOOR + 6, -depth, 3.2, height - 6, depth - 1)
  add(2 - width / 2, FLOOR + 6, -depth, width - 4, height - 6, 2, { tint: 0.28 })
  for (const y of shelves) add(3 - width / 2, FLOOR + y, 1 - depth, width - 6, thick, depth - 2)
  // The two steps of the cornice.
  add(-width / 2 - 1.6, FLOOR + height, -depth - 1, width + 3.2, 3, depth + 3)
  add(-width / 2 - 3.6, FLOOR + height + 3, -depth - 2, width + 7.2, 3.4, depth + 6, { bevel: 1.5 })
  let book = 0
  for (const shelf of shelves) for (const [left, right] of HALVES) {
    for (let x = left; ; book++) {
      const wide = 3.6 + hash(book, 1, 41) * 2.4
      if (x + wide > right) break
      addBook(painted, book, x, FLOOR + shelf + thick, wide, 29 + hash(book, 2, 41) * 7)
      x += wide + 0.15
    }
  }
  const lamp = at(30, FLOOR + height + 6.4, -16)
  brass.add(turned([[8.6, 0], [8, 1.4], [4, 2.6], [1.1, 3.2], [0.9, 4], [0.9, 19.5], [1.6, 20], [1.6, 21], [0, 21.4]]), lamp)
  brass.add(turned([[2.4, 0], [2.2, 1], [0.9, 1.6], [1.5, 2.6], [1.1, 3.8], [0, 4.2]]), lamp.clone().multiply(at(0, 24.6, 0)))
  // The shade is closed below, because the reader never looks into it.
  painted.with('lampShade').add(turned([[0, 14.6], [12.4, 14.2], [13, 14.4], [12.7, 16.8], [10.8, 20.2], [7, 23.2], [2.6, 25], [0, 25.2]]), lamp)
  addName(painted, 'books', 'bookName')
  return { oak: withoutBack(oak.build()), brass: withoutBack(brass.build()), painted: withoutBack(painted.build()) }
}

/** The covers with the pages between them, and a round spine in front. */
function addBook(painted: PaintedBuilder, index: number, x: number, y: number, width: number, height: number) {
  const [front, depth] = [-4 - hash(index, 3, 41) * 1.6, 24]
  // Each spine is there about two times, and never beside itself.
  const look = (index * 7) % 24
  painted.with(clothPart(look)).block({ x, y, z: front - depth, width, height, depth, bevel: 0.25, grain: 'y', seed: 1 })
  painted.with('pages').block({ x: x + 0.6, y: y + height - 1, z: front - depth, width: width - 1.2, height: 1.05, depth: depth - 1.4, bevel: 0.05, grain: 'y', seed: 1 })
  painted.front({ x: x + width / 2, y, z: front - 0.1, width, height, proud: 1.1, round: 'x' }, spinePart(look))
}
