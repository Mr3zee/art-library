import { Matrix4, PlaneGeometry, Shape, type BufferGeometry } from 'three'
import { buildLink } from '../objects/chainLoop.ts'
import { joinGeometries } from '../objects/joinGeometries.ts'
import { nearTurned } from '../objects/nearTurned.ts'
import { createPaper } from '../objects/paperSheet.ts'
import { at } from '../objects/parts.ts'
import { extrude, tube } from '../objects/shapes.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'

/**
 * The sign "New readers": a hollow wooden body with three equal sides. It hangs on a chain from a brass arm, and it turns around the chain. The point
 * below the chain on the desk top is the origin. `low` is the height of its lower edge: the envelopes and the stamp of the rack are in front of it, so it
 * hangs above them.
 */
export const SIGN = { x: -1095, z: -110, low: 62, side: 94, height: 56, sides: 3 } as const
/** From the chain to an edge of the body. The body needs a circle of this radius for its turn. */
export const REACH = SIGN.side / Math.sqrt(3)
/** From the chain to a side. */
const DEEP = SIGN.side / (2 * Math.sqrt(3))
/** The bars of the frame around each paper. */
const BAR = 5
/** The paper of a side. The bars cover its edges. */
export const SIDE_PAPER = { width: SIGN.side - 2 * BAR - 2, height: SIGN.height - 2 * BAR - 2 } as const
const TOP = SIGN.low + SIGN.height
/** The arm: the place of its post beside the chain, and the height of its upper end. */
const ARM = { post: -66, top: TOP + 26, wire: 2.4 } as const
/** The highest point of the brass above the desk top. */
export const ARM_TOP = ARM.top + 1 + ARM.wire
/** The arm and the chain in front of a card that passes behind them: two thin outlines, from the chain and from the desk top. */
export const ARM_OUTLINES = [
  { left: ARM.post - ARM.wire, right: 4, low: ARM.top - 4, high: ARM_TOP },
  { left: -4, right: 4, low: TOP, high: ARM.top },
] as const
const TURN = (2 * Math.PI) / SIGN.sides

/** The place of a side: the middle of the side is in front of the chain, and its front looks out. */
const sideAt = (index: number) => new Matrix4().makeRotationY(index * TURN)

/** The wood of the body. */
export function buildSignBody(): BufferGeometry {
  const wood = new SolidBuilder()
  const { side, height } = SIGN
  for (let index = 0; index < SIGN.sides; index++) {
    const board = new SolidBuilder()
    board.block({ x: 1 - side / 2, y: 0.6, z: DEEP - 5, width: side - 2, height: height - 1.2, depth: 3, bevel: 0.4, grain: 'x', seed: 900 + index })
    for (const y of [0, height - BAR]) board.block({ x: 1.5 - side / 2, y, z: DEEP - 3, width: side - 3, height: BAR, depth: 3, bevel: 0.9, grain: 'x', seed: 910 + index + y })
    for (const x of [1.5 - side / 2, side / 2 - 1.5 - BAR]) board.block({ x, y: 0, z: DEEP - 3, width: BAR, height, depth: 3.2, bevel: 0.9, grain: 'y', seed: 920 + index })
    wood.add(board.build(), sideAt(index))
  }
  const triangle = new Shape()
  for (let index = 0; index < SIGN.sides; index++) {
    const angle = -Math.PI / 2 + index * TURN
    triangle[index === 0 ? 'moveTo' : 'lineTo'](Math.cos(angle) * (REACH - 4), Math.sin(angle) * (REACH - 4))
  }
  triangle.closePath()
  for (const y of [0.4, height - 3.4]) wood.add(extrude(triangle, 3, 0.4), at(0, y + 3, 0).multiply(new Matrix4().makeRotationX(Math.PI / 2)), 0.9, 930)
  return wood.build()
}

/** The papers of the three sides. @param rects the place of each paper in the picture */
export function buildSignPapers(rects: readonly (readonly [number, number, number, number])[]): BufferGeometry {
  const { width, height } = SIDE_PAPER
  const papers = rects.map((rect, index) => createPaper(width, height, rect, { thickness: 0 }).applyMatrix4(sideAt(index).multiply(at(0, SIGN.height - BAR - 1, DEEP - 1.6))))
  const whole = joinGeometries(papers)
  for (const paper of papers) paper.dispose()
  return whole
}

/** The foot, the arm, the chain, and the pin that holds the body. The body turns around the pin, and nothing of the brass moves. */
export function buildSignArm(): BufferGeometry {
  const { post, top, wire } = ARM
  const brass = new SolidBuilder()
  brass.add(nearTurned([[21, 0], [21, 1.4], [20, 2.6], [15, 3.6], [6, 5], [4, 7], [3.6, 9], [0, 9.2]], 2), at(post, 0, 0))
  const way = [[post, 6, 0], [post, 60, 0], [post, top - 12, 0], [post + 4, top - 3, 0], [post + 14, top, 0], [-30, top + 1, 0], [-6, top, 0], [0, top - 3, 0], [0.4, top - 6, 0]] as const
  brass.add(tube(way, wire, 12, 20), at(0, 0, 0))
  brass.add(nearTurned([[wire, 0], [3.6, 0.8], [3.6, 2], [wire, 2.8]], 2), at(post, 60, 0))
  const [high, low] = [top - 4, TOP + 5]
  const count = Math.max(2, Math.round((high - low) / 5.4))
  for (let index = 0; index < count; index++) {
    const link = buildLink(false)
    brass.add(link, at(0, high - ((index + 0.5) * (high - low)) / count, 0).multiply(new Matrix4().makeRotationY(index % 2 === 0 ? 0 : Math.PI / 2)))
  }
  brass.add(nearTurned([[4.4, 0], [4.2, 0.8], [1.7, 1.6], [1.5, 4.4], [2.2, 5], [1.6, 6], [0, 6.2]], 2), at(0, TOP, 0))
  return brass.build()
}

/** The soft shadows below the foot and below the body. */
export function buildSignShade(): BufferGeometry {
  const flat = (x: number, y: number, width: number, depth: number) => new PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(x, y, 0)
  return joinGeometries([flat(ARM.post + 4, 0.32, 56, 50), flat(6, 0.38, 112, 86)])
}
