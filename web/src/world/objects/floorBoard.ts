import { BufferAttribute, BufferGeometry, Matrix4 } from 'three'
import { hash } from '../../design/noise.ts'
import { GRAIN_TILE, type SolidBuilder } from './SolidBuilder.ts'

/** A part of the floor, seen from above. */
export interface FloorPart {
  left: number
  right: number
  back: number
  front: number
}

/** `SolidBuilder.add` multiplies the texture coordinates of a geometry by these numbers. */
const OF_ADD = [0.1, 0.2] as const
const BEVEL_MM = 2.2
/** Two boards meet end to end without a groove. The edges are a little worn, and not the same at each joint. */
const END_BEVEL_MM = { least: 0.25, more: 0.45 }
/** Dirt fills the groove between two boards, and almost no light gets into it: the brightness at the edge of the board, at the lip, and below it. In a hole, the cut wood is in the shade. */
const GROOVE = { edge: 0.42, lip: 0.12, below: 0.04 }
const CUT = { edge: 1, lip: 0.62, below: 0.3 }

interface Cell extends FloorPart {
  /** The sides where the board ends. At the other ones, it goes on in the next cell. */
  ends: Readonly<Record<keyof FloorPart, boolean>>
  /** Where the round edge of a side runs against wood at an inner corner of a hole. The wood shows there. */
  corners: readonly { side: keyof FloorPart; at: keyof FloorPart }[]
}

/** The way to the next cell on each side, in columns and lines. */
const WAYS = { left: [-1, 0], right: [1, 0], back: [0, -1], front: [0, 1] } as const
const ACROSS = { left: ['back', 'front'], right: ['back', 'front'], back: ['left', 'right'], front: ['left', 'right'] } as const
const SIDES = ['front', 'back', 'left', 'right'] as const

/** A joint between two boards keeps this distance to a hole, as a carpenter does it. Otherwise the reader sees the end of a board in the hole. */
const JOINT_MM = 40

/** The place of a joint along the boards. It moves away from the edge of a hole. */
export function jointAt(x: number, holes: readonly FloorPart[]): number {
  const edges = holes.flatMap(({ left, right }) => [left, right]).sort((a, b) => a - b)
  return edges.reduce((place, edge) => Math.abs(place - edge) < JOINT_MM ? edge + JOINT_MM : place, x)
}

const cutsOf = (from: number, to: number, edges: readonly number[]) => [...new Set([from, ...edges.filter((edge) => edge > from + 0.1 && edge < to - 0.1), to])].sort((a, b) => a - b)

/** The rest of a board around some holes, in rectangles. */
export function cellsOf(board: FloorPart, allHoles: readonly FloorPart[]): Cell[] {
  const holes = allHoles.filter(({ left, right, back, front }) => left < board.right && right > board.left && back < board.front && front > board.back)
  const xs = cutsOf(board.left, board.right, holes.flatMap(({ left, right }) => [left, right]))
  const zs = cutsOf(board.back, board.front, holes.flatMap(({ back, front }) => [back, front]))
  const isWood = (column: number, line: number) => {
    const [left, right, back, front] = [xs[column], xs[column + 1], zs[line], zs[line + 1]]
    if (left === undefined || right === undefined || back === undefined || front === undefined) return false
    const [x, z] = [(left + right) / 2, (back + front) / 2]
    return !holes.some((hole) => x > hole.left && x < hole.right && z > hole.back && z < hole.front)
  }
  return xs.slice(1).flatMap((right, column) => zs.slice(1).flatMap((front, line) => isWood(column, line)
    ? [{
        left: xs[column] ?? 0, right, back: zs[line] ?? 0, front,
        ends: { left: !isWood(column - 1, line), right: !isWood(column + 1, line), back: !isWood(column, line - 1), front: !isWood(column, line + 1) },
        corners: SIDES.flatMap((side) => ACROSS[side].flatMap((at) => {
          const [[x, z], [alongX, alongZ]] = [WAYS[side], WAYS[at]]
          return !isWood(column + x, line + z) && isWood(column + alongX, line + alongZ) && isWood(column + x + alongX, line + z + alongZ) ? [{ side, at }] : []
        })),
      }]
    : []))
}

/**
 * Lays one board of the floor, with its grain along X. The grain goes on around the holes, and only the real edges of the wood are round, so nobody
 * sees that the board has parts.
 */
export function layBoard(floor: SolidBuilder, board: FloorPart, holes: readonly FloorPart[], { top, thickness, seed, tint }: { top: number; thickness: number; seed: number; tint: number }) {
  const bevel = Math.min(BEVEL_MM, (board.front - board.back) / 3, (board.right - board.left) / 3)
  /** The edge at the left or at the right: the end of the board, or an edge of a hole. */
  const atSide = (x: number) => x === board.left || x === board.right ? Math.min(bevel, END_BEVEL_MM.least + hash(seed, x === board.left ? 7 : 8, 5) * END_BEVEL_MM.more) : bevel
  const [middleX, middleZ] = [(board.left + board.right) / 2, (board.back + board.front) / 2]
  // Each board lies as the carpenter took it: some of them are turned around, so the same knot is never in the same place.
  const [turnU, turnV] = [hash(seed, 12, 5) < 0.5 ? -1 : 1, hash(seed, 13, 5) < 0.5 ? -1 : 1]
  for (const { left, right, back, front, ends, corners } of cellsOf(board, holes)) {
    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    const shades: number[] = []
    const inner = { left: left + (ends.left ? atSide(left) : 0), right: right - (ends.right ? atSide(right) : 0), back: back + (ends.back ? bevel : 0), front: front - (ends.front ? bevel : 0) }
    /** Four points, against the clock for a reader in front of the face. */
    const face = (points: readonly (readonly [x: number, y: number, z: number])[], normalsOfPoints: readonly (readonly [number, number, number])[], shade: readonly number[] = [1, 1, 1, 1]) => {
      const start = positions.length / 3
      points.forEach(([x, y, z], index) => {
        positions.push(x, y, z)
        normals.push(...(normalsOfPoints[index] ?? [0, 1, 0]))
        uvs.push((turnU * (x - middleX)) / GRAIN_TILE.length / OF_ADD[0], (turnV * (z - middleZ + top - y)) / GRAIN_TILE.width / OF_ADD[1])
        shades.push(shade[index] ?? 1)
      })
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    }
    const up = [0, 1, 0] as const
    face([[inner.left, top, inner.front], [inner.right, top, inner.front], [inner.right, top, inner.back], [inner.left, top, inner.back]], [up, up, up, up])
    for (const [isEnd, out, one, two] of [
      [ends.front, [0, 0, 1], [[inner.left, inner.front], [left, front]], [[inner.right, inner.front], [right, front]]],
      [ends.back, [0, 0, -1], [[inner.right, inner.back], [right, back]], [[inner.left, inner.back], [left, back]]],
      [ends.left, [-1, 0, 0], [[inner.left, inner.back], [left, back]], [[inner.left, inner.front], [left, front]]],
      [ends.right, [1, 0, 0], [[inner.right, inner.front], [right, front]], [[inner.right, inner.back], [right, back]]],
    ] as const) {
      if (!isEnd) continue
      const [[x0, z0], [outX0, outZ0]] = one
      const [[x1, z1], [outX1, outZ1]] = two
      const [low, bottom] = [top - (out[0] === 0 ? bevel : Math.abs(outX0 - x0)), top - thickness]
      // A side of the board itself is in a groove. All others are cut wood in a hole.
      const isDirty = out[0] === 0 ? outZ0 === (out[2] > 0 ? board.front : board.back) : outX0 === (out[0] > 0 ? board.right : board.left)
      const { edge, lip, below } = isDirty ? GROOVE : CUT
      // The light doesn't turn at the lip. Otherwise each groove would be a line of light, and not a line of shadow.
      face([[outX0, low, outZ0], [outX1, low, outZ1], [x1, top, z1], [x0, top, z0]], [up, up, up, up], [lip, lip, edge, edge])
      // The reader is always in front of the floor, so the lower part of a rear side is never visible.
      if (out[2] === -1 && isDirty && ends.front) continue
      // The lamp shines flat along the sides, so with their own direction each pore would be a white streak. A hole shows the ends of the grooves too.
      face([[outX0, bottom, outZ0], [outX1, bottom, outZ1], [outX1, low, outZ1], [outX0, low, outZ0]], [up, up, up, up], [below, below, lip, lip])
    }
    const outer = { left, right, back, front }
    for (const { side, at } of corners) {
      const isAlongX = side === 'left' || side === 'right'
      const place = (across: number, y: number) => isAlongX ? [across, y, outer[at]] as const : [outer[at], y, across] as const
      const low = top - Math.abs(outer[side] - inner[side])
      const [a, b, c] = [place(inner[side], top), place(outer[side], low), place(outer[side], top)]
      // The wood of the next cell looks to this one.
      const turn = isAlongX ? (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) : (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
      const isOut = turn > 0 === (at === 'back' || at === 'left')
      face(isOut ? [a, b, c, c] : [a, c, b, b], [up, up, up, up], [CUT.edge, CUT.lip, CUT.lip, CUT.lip])
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
    geometry.setAttribute('shade', new BufferAttribute(new Float32Array(shades), 1))
    geometry.setIndex(indices)
    // The same tone as `SolidBuilder.block` gives to a piece with this seed.
    floor.add(geometry, new Matrix4(), tint * (0.93 + hash(seed, 1, 5) * 0.14), seed)
  }
}
