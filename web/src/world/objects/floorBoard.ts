import { BufferAttribute, BufferGeometry, Matrix4 } from 'three'
import { hash } from '../../design/noise.ts'
import { KNOT_SIDES, knotOf } from './knot.ts'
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
/** A knot lies on its board, so close that nobody sees a step. */
const KNOT_LIFT_MM = 0.06
/** Two boards meet end to end and touch there. The edges are a little worn, and not the same at each joint. */
const END_BEVEL_MM = { least: 0.4, more: 0.4 }
/**
 * Feet and mops leave dirt beside a joint, so the wood gets darker to it on this way. From far, a joint is thinner than a pixel, and without this soft
 * edge its line breaks into dashes.
 */
const WORN = { way: 7, shade: 0.76 }
/** Beside the wall, less light comes to the floor, and no broom gets there. */
const WALL_SHADE = [[0, 0.42], [15, 0.5], [26, 0.78], [60, 1]] as const
/** Dirt fills the groove between two boards, and almost no light gets into it: the brightness at the edge of the board, at the lip, and below it. In a hole, the cut wood is in the shade. */
const GROOVE = { edge: 0.42, lip: 0.12, below: 0.04 }
/**
 * The brightness of the thin line where two ends meet. It is the same everywhere in the line, and the line has only one point of the grain: with more of it,
 * a reader who looks along the joint sees a ribbed cord. The shader knows the joint by this and makes it fainter from far, see `JOINT` in `solidMaterial.ts`.
 */
export const JOINT_SHADE = 0.2
/** The saw leaves a sharp edge, and it catches the light. */
const CUT = { bevel: 0.7, edge: 1.24, lip: 0.6, below: 0.2 }
/** The lamp hangs at the right of a hole, so the end that looks to the left is in the shade. */
export const AWAY_SHADE = 0.62
/**
 * The cut end of a board shows its rings as arcs around the middle of the tree, which is below the board: how far below in millimeters, how much closer
 * the rings are than on the long side, how much shorter the pores are, and the parts that bend the arcs.
 */
const RINGS = { below: 46, closer: 3.6, shorter: 14, parts: 6 }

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

interface BoardLook {
  top: number
  thickness: number
  seed: number
  tint: number
  isClear?: boolean
  /** The wall stands on the back edge of the board. It has a shade there and no knot. */
  isAtWall?: boolean
}

/**
 * Lays one board of the floor, with its grain along X. The grain goes on around the holes, and only the real edges of the wood are round, so nobody
 * sees that the board has parts.
 *
 * @param look with `isClear`, the board has no knot and no soft shades: it has as few points as possible
 */
export function layBoard(floor: SolidBuilder, board: FloorPart, holes: readonly FloorPart[], look: BoardLook) {
  const { top, thickness, seed, tint, isClear = false, isAtWall = false } = look
  const bevel = Math.min(BEVEL_MM, (board.front - board.back) / 3, (board.right - board.left) / 3)
  /** The edge at the left or at the right: the end of the board, or an edge of a hole. */
  const atSide = (x: number) => x === board.left || x === board.right ? Math.min(bevel, END_BEVEL_MM.least + hash(seed, x === board.left ? 7 : 8, 5) * END_BEVEL_MM.more) : CUT.bevel
  const atLine = (z: number) => z === board.back || z === board.front ? bevel : CUT.bevel
  const [middleX, middleZ] = [(board.left + board.right) / 2, (board.back + board.front) / 2]
  // Each board lies as the carpenter took it: some of them are turned around, so the same knot is never in the same place.
  const [turnU, turnV] = [hash(seed, 12, 5) < 0.5 ? -1 : 1, hash(seed, 13, 5) < 0.5 ? -1 : 1]
  const knot = isClear || isAtWall ? null : knotOf(board, hash(seed, Math.round(board.back), 29) * 1e6 | 0)
  for (const { left, right, back, front, ends, corners } of cellsOf(board, holes)) {
    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    const shades: number[] = []
    const inner = { left: left + (ends.left ? atSide(left) : 0), right: right - (ends.right ? atSide(right) : 0), back: back + (ends.back ? atLine(back) : 0), front: front - (ends.front ? atLine(front) : 0) }
    /** @param grain the place of the board whose wood shows here */
    const push = (x: number, y: number, z: number, shade: number, [grainX, grainZ]: readonly [number, number] = [x, z + top - y]) => {
      positions.push(x, y, z)
      uvs.push((turnU * (grainX - middleX)) / GRAIN_TILE.length / OF_ADD[0], (turnV * (grainZ - middleZ)) / GRAIN_TILE.width / OF_ADD[1])
      shades.push(shade)
    }
    /** Four points, against the clock for a reader in front of the face. */
    const face = (points: readonly (readonly [x: number, y: number, z: number])[], shade: readonly number[] = [1, 1, 1, 1], grain?: readonly [number, number]) => {
      const start = positions.length / 3
      points.forEach(([x, y, z], index) => { push(x, y, z, shade[index] ?? 1, grain) })
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
    }
    /** The sawn end of the board in a hole, from its lower side to the sharp edge. */
    const cutEnd = (light: number, x: number, low: number, bottom: number, fromZ: number, toZ: number) => {
      const start = positions.length / 3
      const pith = { z: board.back + (board.front - board.back) * (0.25 + 0.5 * hash(seed, 17, 5)), y: bottom - RINGS.below * (0.5 + hash(seed, 19, 5)) }
      for (let part = 0; part <= RINGS.parts; part++) {
        const z = fromZ + ((toZ - fromZ) * part) / RINGS.parts
        for (const [y, shade] of [[bottom, CUT.below], [low, CUT.lip]] as const) {
          positions.push(x, y, z)
          uvs.push((Math.atan2(z - pith.z, y - pith.y) * RINGS.below * RINGS.shorter) / GRAIN_TILE.length / OF_ADD[0], (Math.hypot(z - pith.z, y - pith.y) * RINGS.closer) / GRAIN_TILE.width / OF_ADD[1])
          shades.push(y === low ? shade * light : shade)
        }
        const at = start + part * 2
        if (part < RINGS.parts) indices.push(at, at + 2, at + 3, at, at + 3, at + 1)
      }
    }
    // The upper side has more points beside a joint and beside the wall, and the wood gets darker there.
    const isJoint = { left: !isClear && left === board.left, right: !isClear && right === board.right }
    const nearWall = isAtWall && !isClear && back === board.back ? WALL_SHADE.map(([way, shade]) => [inner.back + way, shade] as const).filter(([z]) => z < inner.front) : []
    const columns = [[inner.left, isJoint.left ? WORN.shade : 1], ...(isJoint.left ? [[inner.left + WORN.way, 1]] : []), ...(isJoint.right ? [[inner.right - WORN.way, 1]] : []), [inner.right, isJoint.right ? WORN.shade : 1]] as [number, number][]
    const lines = [...(nearWall.length > 0 ? nearWall : [[inner.back, 1] as const]), [inner.front, 1] as const]
    const isWide = inner.right - inner.left > WORN.way * 2
    const across = isWide ? columns : [[inner.left, 1], [inner.right, 1]] as [number, number][]
    across.slice(1).forEach(([toX, toShade], column) => {
      const [fromX, fromShade] = across[column] ?? [toX, toShade]
      lines.slice(1).forEach(([toZ, near], line) => {
        const [fromZ, far] = lines[line] ?? [toZ, near]
        face([[fromX, top, toZ], [toX, top, toZ], [toX, top, fromZ], [fromX, top, fromZ]], [fromShade * near, toShade * near, toShade * far, fromShade * far])
      })
    })
    // The long grooves go on past a joint, and the joint stops at them.
    const [isLeftJoint, isRightJoint] = [ends.left && left === board.left, ends.right && right === board.right]
    const groove = { left: isLeftJoint ? left : inner.left, right: isRightJoint ? right : inner.right }
    const [behind, before] = [inner.back, inner.front]
    for (const [isEnd, out, one, two] of [
      [ends.front, [0, 0, 1], [[groove.left, inner.front], [left, front]], [[groove.right, inner.front], [right, front]]],
      [ends.back, [0, 0, -1], [[groove.right, inner.back], [right, back]], [[groove.left, inner.back], [left, back]]],
      [ends.left, [-1, 0, 0], [[inner.left, behind], [left, isLeftJoint ? behind : back]], [[inner.left, before], [left, isLeftJoint ? before : front]]],
      [ends.right, [1, 0, 0], [[inner.right, before], [right, isRightJoint ? before : front]], [[inner.right, behind], [right, isRightJoint ? behind : back]]],
    ] as const) {
      if (!isEnd) continue
      const [[x0, z0], [outX0, outZ0]] = one
      const [[x1, z1], [outX1, outZ1]] = two
      const [low, bottom] = [top - (out[0] === 0 ? Math.abs(outZ0 - z0) : Math.abs(outX0 - x0)), top - thickness]
      // A side of the board itself is in a groove. All others are cut wood in a hole.
      const isDirty = out[0] === 0 ? outZ0 === (out[2] > 0 ? board.front : board.back) : outX0 === (out[0] > 0 ? board.right : board.left)
      if (out[0] !== 0 && isDirty) {
        // Beside the wall, the joint gets darker together with the wood.
        lines.slice(1).forEach(([nearZ, nearLight], line) => {
          const [farZ, farLight] = lines[line] ?? [nearZ, nearLight]
          const [[fromZ, from], [toZ, to]] = out[0] < 0 ? [[farZ, farLight], [nearZ, nearLight]] : [[nearZ, nearLight], [farZ, farLight]]
          const shade = [from * JOINT_SHADE, to * JOINT_SHADE, to * JOINT_SHADE, from * JOINT_SHADE]
          face([[outX0, low, fromZ], [outX0, low, toZ], [x0, top, toZ], [x0, top, fromZ]], shade, [x0, middleZ])
          face([[outX0, bottom, fromZ], [outX0, bottom, toZ], [outX0, low, toZ], [outX0, low, fromZ]], shade, [x0, middleZ])
        })
        continue
      }
      const { edge, lip, below } = isDirty ? GROOVE : CUT
      face([[outX0, low, outZ0], [outX1, low, outZ1], [x1, top, z1], [x0, top, z0]], [lip, lip, edge, edge])
      // The reader is always in front of the floor, so the lower part of a rear side is never visible.
      if (out[2] === -1 && isDirty && ends.front) continue
      if (out[0] !== 0) cutEnd(out[0] < 0 ? AWAY_SHADE : 1, outX0, low, bottom, outZ0, outZ1)
      else face([[outX0, bottom, outZ0], [outX1, bottom, outZ1], [outX1, low, outZ1], [outX0, low, outZ0]], [below, below, lip, lip])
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
      face(isOut ? [a, b, c, c] : [a, c, b, b], [CUT.edge, CUT.lip, CUT.lip, CUT.lip])
    }
    if (knot && knot.place.left > inner.left && knot.place.right < inner.right && knot.place.back > inner.back && knot.place.front < inner.front) {
      for (const rings of knot.parts) {
        const start = positions.length / 3
        for (const { x, z, grain, shade } of rings.flat()) push(x, top + KNOT_LIFT_MM, z, shade, grain)
        for (let ring = 1; ring < rings.length; ring++) {
          for (let side = 0; side < KNOT_SIDES; side++) {
            const [inside, outside] = [start + (ring - 1) * (KNOT_SIDES + 1) + side, start + ring * (KNOT_SIDES + 1) + side]
            // All points of the pith are at one place, so only one triangle is between it and the next ring.
            const isPith = [0, 2].every((axis) => positions[inside * 3 + axis] === positions[inside * 3 + 3 + axis])
            if (!isPith) indices.push(inside, inside + 1, outside + 1)
            indices.push(inside, outside + 1, outside)
          }
        }
      }
    }
    // All light comes as on the top. At the lip, another direction would make a line of light of each groove. The lamp shines flat along the sides, and
    // each pore would be a white streak there.
    const normals = new Float32Array(positions.length).map((_, index) => index % 3 === 1 ? 1 : 0)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(normals, 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
    geometry.setAttribute('shade', new BufferAttribute(new Float32Array(shades), 1))
    geometry.setIndex(indices)
    // The same tone as `SolidBuilder.block` gives to a piece with this seed.
    floor.add(geometry, new Matrix4(), tint * (0.93 + hash(seed, 1, 5) * 0.14), seed)
  }
}
