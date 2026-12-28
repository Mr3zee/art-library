import { BufferAttribute, PlaneGeometry, type BufferGeometry } from 'three'
import { tokens } from '../../design/design.ts'
import { addFrame, addScrew } from './parts.ts'
import { GRAIN_TILE, SolidBuilder } from './SolidBuilder.ts'

export const HOLDER_SIDE = 9

export function labelSize() {
  return { width: tokens['size.label-width'] + 18, height: Math.min(tokens['size.plank'] * 0.78, 17) }
}

/** The hand doesn't push a label into the floor. @returns the lowest place of the middle of a label in the hand */
export const lowestInHand = (floor: number) => floor + labelSize().height / 2 + 2

/** The size of the paper in its holder. */
export function labelPaper() {
  const { width, height } = labelSize()
  return { width: width - HOLDER_SIDE * 2 + 1, height: height - 2 }
}

/** The holder with the middle of its back at the origin. */
export function buildHolder(): BufferGeometry {
  const brass = new SolidBuilder()
  const { width, height } = labelSize()
  addFrame(brass, -width / 2 + HOLDER_SIDE - 1, -height / 2, 0, width - 2 * HOLDER_SIDE + 2, height, 1.6)
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - HOLDER_SIDE / 2)
    // The inner corners of the tab are behind the frame.
    const tab = HOLDER_SIDE + 0.4
    brass.plate({ x: side === 1 ? width / 2 - tab : -width / 2, y: -height / 2 + 1.4, z: 0, width: tab, height: height - 2.8, depth: 1.5, bevel: 0.6, round: 3, crown: 0.26, corners: 5 })
    addScrew(brass, x, 0, 1.4, 2, side * 0.6)
  }
  return brass.build()
}

/** The shadow of the frame on its paper, in millimeters from each edge. The lamp is above, so the shadow of the upper bar is the widest one. */
const FRAME_SHADE = { top: 3.4, side: 2, bottom: 1.4, dark: 0.66 }

/** The paper of a shelf label. It lies in its frame, so its edges are in the shadow of the bars. */
export function paperInFrame(width: number, height: number): BufferGeometry {
  const paper = new PlaneGeometry(width, height, 3, 3)
  const [position, uv] = [paper.getAttribute('position'), paper.getAttribute('uv')]
  const [tint, spread] = [new Float32Array(position.count), new Float32Array(position.count * 2)]
  const [xs, ys] = [[0, FRAME_SHADE.side, width - FRAME_SHADE.side, width], [height, height - FRAME_SHADE.top, FRAME_SHADE.bottom, 0]]
  for (let index = 0; index < position.count; index++) {
    const [column, row] = [index % 4, Math.floor(index / 4)]
    const [x, y] = [xs[column] ?? 0, ys[row] ?? 0]
    position.setXY(index, x - width / 2, y - height / 2)
    uv.setXY(index, x / width, y / height)
    spread.set([1 + x / GRAIN_TILE.length, 1 + y / GRAIN_TILE.width], index * 2)
    tint[index] = column % 3 === 0 || row % 3 === 0 ? FRAME_SHADE.dark : 1
  }
  paper.setAttribute('tint', new BufferAttribute(tint, 1))
  paper.setAttribute('spread', new BufferAttribute(spread, 2))
  return paper
}
