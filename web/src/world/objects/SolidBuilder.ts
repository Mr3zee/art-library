import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import { hash } from '../../design/noise.ts'
import { facetsOf } from './roundness.ts'
import { rounded } from './turned.ts'

/** The direction of the grain. */
export type Grain = 'x' | 'y' | 'z'

export interface Block {
  /** The lower left back corner. */
  x: number
  y: number
  z: number
  width: number
  height: number
  depth: number
  bevel: number
  grain: Grain
  /** Two pieces with different seeds show different parts of the wood. */
  seed: number
  /** The brightness of the piece, around 1. */
  tint?: number
  /** How much the light turns from the middle of a face to its edges. Real sheet brass is never flat. */
  crown?: number
}

/** A flat piece with round corners. Its front looks to the reader. */
export interface Plate extends Omit<Block, 'grain' | 'seed'> {
  /** The radius of the corners. */
  round: number
  /** The fewest parts of a round corner. A large radius gets more, see `facetsOf`. */
  corners?: number
}

/** The pores of the end grain are dots, so the texture is this much shorter there. */
const END_GRAIN = 14

/**
 * The arcs of the rings on the end of a board: the distance to the middle of the tree in millimeters, how much closer the rings are, and the columns
 * that bend them. On an end that is `flat` times wider than high, for example of a shelf, an arc is almost a straight line.
 */
const ENDS = { least: 16, flat: 5, below: 70, rings: 3.4, column: 18, most: 4 }

/** The tile of the wood texture in millimeters. The other materials scale the coordinates. */
export const GRAIN_TILE = { length: 1300, width: 325 }

/** A small turned piece is from wood with a fine grain. */
const FINE_GRAIN = { length: 520, width: 95 }
/** The angle from the front of a turned piece where the picture of the wood goes back. */
const TURN_BACK = Math.PI * 0.78
/** From this width in millimeters, the reader sees the grain on a bevel. */
const SEEN_BEVEL = 1

/** The cosine of the largest angle between two facets that look like one curve. */
const SOFT_CORNER = 0.55

const FACES = [
  { normal: [1, 0, 0], right: [0, 0, -1], up: [0, 1, 0] },
  { normal: [-1, 0, 0], right: [0, 0, 1], up: [0, 1, 0] },
  { normal: [0, 1, 0], right: [1, 0, 0], up: [0, 0, -1] },
  { normal: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1] },
  { normal: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] },
  { normal: [0, 0, -1], right: [-1, 0, 0], up: [0, 1, 0] },
] as const
type Axis = readonly [number, number, number]

/** The `crown` of a plate. */
export const PLATE_CROWN = 0.16

/** The normal on the front of a plate. @param x from -0.5 at the left edge to 0.5. @param y from -0.5 at the lower edge to 0.5 */
export const crownNormal = (x: number, y: number, crown = PLATE_CROWN) => new Vector3(x * 2 * crown, y * 2 * crown, 1).normalize()

/** The part of the picture that a block shows, and its tint. */
function lookOfBlock({ width, height, depth, grain, seed, tint = 1 }: Block) {
  const along = 'xyz'.indexOf(grain)
  // A mirrored part of the picture is another board, and it is a little darker. A wall is wider than a board. The frame of the red cabinet has
  // seed 4: the stakeholder approved it as it is, so that seed isn't mirrored.
  const isBoard = [width, height, depth].every((length, axis) => axis === along || length < GRAIN_TILE.width)
  const [flipU, flipV] = [isBoard && hash(seed, 12, 5) >= 0.5 ? -1 : 1, isBoard && hash(seed, 13, 5) < 0.5 ? -1 : 1]
  return { offset: [hash(seed, 2, 5), hash(seed, 3, 5)] as const, flipU, flipV, tint: tint * (0.93 + hash(seed, 1, 5) * 0.14) * (flipU < 0 ? 0.95 : 1) }
}

/** The front of a block with its grain along X, for `SolidBuilder.contact`. */
export function frontOfBlock(block: Block) {
  const { offset, flipU, flipV, tint } = lookOfBlock(block)
  const [middleX, middleY] = [block.x + block.width / 2, block.y + block.height / 2]
  return { tint, uvAt: (x: number, y: number) => [(flipU * (x - middleX)) / GRAIN_TILE.length + offset[0], (flipV * (y - middleY)) / GRAIN_TILE.width + offset[1]] as const }
}

/** The ring of `SolidBuilder.contact`: its parts, how far it is over the board, and how dark it is beside the piece. `below` is more of it on the lower side. */
const CONTACT = { rings: 3, steps: 20, above: 0.06, dark: 0.42, below: 0.2 }

/** The vertices of one piece in the merged geometry. The collision check makes its volumes from them. */
export interface SolidPart {
  start: number
  end: number
  /** The back of a molding. Its geometry is only the front. */
  back?: number
  /** The object that the piece belongs to, if another object draws it. */
  owner?: string
  /** A frame. Things go through it, and its box is full, so the collision check leaves it out. */
  isHollow?: true
  /** A case with a paper in it. For the collision check, only its six sides are solid, and each one is so thick. */
  wall?: number
  /** The sides of the case that the paper goes through. The edge between two of them is solid. */
  open?: readonly CaseSide[]
  /** For a stiff piece whose points move in the geometry. The collision check needs its own directions, also while it turns. */
  moving?: MovingPiece
}

/** Where a piece is in its geometry now. */
export interface MovingPiece {
  place: Matrix4
  isHidden: boolean
}

/** A side of a case: its axis, and its end on the axis. */
export type CaseSide = `${'+' | '-'}${'x' | 'y' | 'z'}`

/** Marks a geometry that is a frame, see `SolidPart`. */
export function hollow(geometry: BufferGeometry): BufferGeometry {
  geometry.userData['isHollow'] = true
  return geometry
}

/**
 * Collects many pieces of one material in one geometry, so a bookcase is one draw call. Each block has beveled
 * edges with smooth normals, which catch the light like worked wood.
 */
export class SolidBuilder {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly uvs: number[] = []
  private readonly tints: number[] = []
  private readonly indices: number[] = []
  private readonly parts: SolidPart[] = []

  /**
   * The dark ring on a board around a piece that stands on it: little light comes between both. It has the grain and the color of the front of the board, so
   * nobody sees where it ends.
   *
   * @param front the coordinates of the texture and the tint of the board at a point of its front
   * @param reach how far the ring goes from the piece
   * @param bottom the lower edge of the flat front, where the ring ends
   */
  contact({ x, y, z, radius, reach, bottom }: { x: number; y: number; z: number; radius: number; reach: number; bottom: number }, front: { uvAt: (x: number, y: number) => readonly [number, number]; tint: number }) {
    const start = this.positions.length / 3
    for (let ring = 0; ring <= CONTACT.rings; ring++) {
      for (let step = 0; step <= CONTACT.steps; step++) {
        const angle = (step / CONTACT.steps) * 2 * Math.PI
        const away = radius + (ring / CONTACT.rings) * reach
        const [px, py] = [x + Math.cos(angle) * away, Math.max(bottom, y + Math.sin(angle) * away)]
        const share = Math.min(1, Math.max(0, (Math.hypot(px - x, py - y) - radius) / reach))
        this.positions.push(px, py, z + CONTACT.above)
        this.normals.push(0, 0, 1)
        this.uvs.push(...front.uvAt(px, py))
        // The light comes from above, so the ring is darker below.
        this.tints.push(front.tint * (1 - (1 - share) ** 2 * (CONTACT.dark - CONTACT.below * Math.sin(angle))))
        if (ring === CONTACT.rings || step === CONTACT.steps) continue
        const at = start + ring * (CONTACT.steps + 1) + step
        this.indices.push(at, at + CONTACT.steps + 1, at + CONTACT.steps + 2, at, at + CONTACT.steps + 2, at + 1)
      }
    }
    this.closePart(start)
  }

  private closePart(start: number, back?: number, isHollow = false) {
    this.parts.push({ start, end: this.positions.length / 3, ...(back === undefined ? {} : { back }), ...(isHollow && { isHollow }) })
  }

  block(block: Block): this {
    const { x, y, z, width, height, depth, grain, seed } = block
    const bevel = Math.min(block.bevel, width / 2.5, height / 2.5, depth / 2.5)
    const size: Axis = [width, height, depth]
    const start = this.positions.length / 3
    const along = 'xyz'.indexOf(grain)
    const { offset, flipU, flipV, tint } = lookOfBlock(block)
    const crown = block.crown ?? 0
    for (const { normal, right, up } of FACES) {
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const local = [0, 1, 2].map((axis) => {
          const half = (size[axis] ?? 0) / 2
          return (normal[axis] ?? 0) * half + ((right[axis] ?? 0) * a + (up[axis] ?? 0) * b) * (half - bevel)
        })
        this.positions.push(x + width / 2 + (local[0] ?? 0), y + height / 2 + (local[1] ?? 0), z + depth / 2 + (local[2] ?? 0))
        const tilted = new Vector3(...normal).addScaledVector(new Vector3(...right), a * crown).addScaledVector(new Vector3(...up), b * crown).normalize()
        this.normals.push(tilted.x, tilted.y, tilted.z)
        // The end grain has no axis along the grain, so it takes the two others.
        const across = [0, 1, 2].filter((axis) => axis !== along && normal[axis] === 0)
        const isEnd = normal[along] !== 0
        const v = (flipV * (local[across[0] ?? 0] ?? 0)) / GRAIN_TILE.width + offset[1]
        const u = (isEnd ? (local[across[1] ?? 0] ?? 0) * END_GRAIN : flipU * (local[along] ?? 0)) / GRAIN_TILE.length + offset[0]
        this.uvs.push(u, v)
        this.tints.push(isEnd ? tint * 0.7 : tint)
      }
    }
    for (let face = 0; face < 6; face++) {
      const first = start + face * 4
      if (FACES[face]?.normal[along] !== 0 && this.addEndGrain(first, seed)) continue
      this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
    this.closeBevels(start, bevel < SEEN_BEVEL ? null : along, flipU)
    this.closePart(start)
    return this
  }

  /**
   * The cut end of a board shows its rings as arcs around the middle of the tree, which is outside of the board. A narrow or a flat end shows only its pores.
   *
   * @param first the first of the four corners of the face
   * @returns `false` when the end is too narrow or too flat
   */
  private addEndGrain(first: number, seed: number): boolean {
    const corner = (index: number) => new Vector3().fromArray(this.positions, (first + index) * 3)
    const [low, right, , up] = [corner(0), corner(1), corner(2), corner(3)]
    const isWide = right.distanceTo(low) >= up.distanceTo(low)
    const [long, short] = isWide ? [right.sub(low), up.sub(low)] : [up.sub(low), right.sub(low)]
    const [length, height] = [long.length(), short.length()]
    if (length < ENDS.least || length > height * ENDS.flat) return false
    const start = this.positions.length / 3
    const normal = new Vector3().fromArray(this.normals, first * 3)
    const tint = this.tints[first] ?? 1
    const middle = [length * (0.2 + 0.6 * hash(seed, 17, 5)), -ENDS.below * (0.4 + hash(seed, 19, 5))] as const
    const columns = Math.min(ENDS.most, Math.ceil(length / ENDS.column))
    for (let column = 0; column <= columns; column++) {
      for (const side of [0, 1]) {
        const point = low.clone().addScaledVector(long, column / columns).addScaledVector(short, side)
        const [x, y] = [(column / columns) * length - middle[0], side * height - middle[1]]
        this.positions.push(point.x, point.y, point.z)
        this.normals.push(normal.x, normal.y, normal.z)
        this.uvs.push((Math.atan2(x, y) * ENDS.below * END_GRAIN) / GRAIN_TILE.length + hash(seed, 2, 5), (Math.hypot(x, y) * ENDS.rings) / GRAIN_TILE.width + hash(seed, 3, 5))
        this.tints.push(tint)
      }
      if (column === columns) continue
      const at = start + column * 2
      if (isWide) this.indices.push(at, at + 2, at + 3, at, at + 3, at + 1)
      else this.indices.push(at, at + 3, at + 2, at, at + 1, at + 3)
    }
    return true
  }

  /**
   * Connects the corners of the faces: twelve edges and eight corners. At the end of a board, the bevel has points of its own, and the grain of the long side
   * goes on in it. Between the grain of the long side and the pores of the end, the picture would be a blurred strip. It gets darker to the end, because cut
   * fibers drink the varnish. Along a board, the grain of the first side goes on in the bevel too. Otherwise the picture of the wood between the two sides is
   * pressed into the bevel, and its lines become a row of dots.
   *
   * @param along the axis of the grain, or `null` for a bevel that is too fine to show its picture
   */
  private closeBevels(start: number, along: number | null, flipU: number) {
    const isEnd = (index: number) => along !== null && FACES[Math.floor(index / 4)]?.normal[along] !== 0
    const twins = new Map<string, number>()
    /** The corner of an end with the grain that the corner of a long side has. Both numbers count from `start`. */
    const twin = (end: number, side: number) => {
      if (along === null) return end
      const isCut = isEnd(end)
      const name = `${String(end)} ${String(side)}`
      const found = twins.get(name)
      if (found !== undefined) return found
      const [from, to] = [(start + side) * 3, (start + end) * 3]
      const index = this.positions.length / 3 - start
      const way = (this.positions[to + along] ?? 0) - (this.positions[from + along] ?? 0)
      for (const list of [this.positions, this.normals]) list.push(list[to] ?? 0, list[to + 1] ?? 0, list[to + 2] ?? 0)
      const v = this.uvs[(start + side) * 2 + 1] ?? 0
      let on = 0
      if (!isCut) {
        const first = start + Math.floor(side / 4) * 4
        const middle = [0, 1, 2, 3].reduce((sum, each) => sum + (this.uvs[(first + each) * 2 + 1] ?? 0) / 4, 0)
        on = Math.sign(v - middle) * Math.hypot(...[0, 1, 2].map((axis) => (this.positions[to + axis] ?? 0) - (this.positions[from + axis] ?? 0))) / GRAIN_TILE.width
      }
      this.uvs.push((this.uvs[(start + side) * 2] ?? 0) + (flipU * way) / GRAIN_TILE.length, v + on)
      this.tints.push(this.tints[start + (isCut ? end : side)] ?? 1)
      twins.set(name, index)
      return index
    }
    const corner = (index: number) => {
      const at = (start + index) * 3
      const normal = [this.normals[at] ?? 0, this.normals[at + 1] ?? 0, this.normals[at + 2] ?? 0]
      const { right, up } = FACES[Math.floor(index / 4)] ?? FACES[0]
      const [a, b] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)[index % 4] ?? [0, 0]
      return [0, 1, 2].map((axis) => Math.sign((normal[axis] ?? 0) + (right[axis] ?? 0) * a + (up[axis] ?? 0) * b))
    }
    const signs = Array.from({ length: 24 }, (_, index) => corner(index))
    const groups = new Map<string, number[]>()
    signs.forEach((sign, index) => groups.set(sign.join(), [...(groups.get(sign.join()) ?? []), index]))
    const push = (a: number, b: number, c: number) => {
      const at = (index: number) => new Vector3().fromArray(this.positions, (start + index) * 3)
      const out = new Vector3()
      for (const index of [a, b, c]) out.add(new Vector3().fromArray(this.normals, (start + index) * 3))
      const cross = at(b).sub(at(a)).cross(at(c).sub(at(a)))
      if (cross.dot(out) >= 0) this.indices.push(start + a, start + b, start + c)
      else this.indices.push(start + a, start + c, start + b)
    }
    const corners = [...groups.values()]
    for (const group of corners) {
      const side = group.find((index) => !isEnd(index)) ?? 0
      const [a = 0, b = 0, c = 0] = group.map((index) => (index === side ? index : twin(index, side)))
      push(a, b, c)
    }
    for (let first = 0; first < corners.length; first++) {
      for (let second = first + 1; second < corners.length; second++) {
        const one = corners[first] ?? []
        const two = corners[second] ?? []
        // Two corners of the same edge differ in one direction, and they have two faces together.
        const same = one.flatMap((index) => {
          const other = two.find((each) => Math.floor(each / 4) === Math.floor(index / 4))
          return other === undefined ? [] : [[index, other] as const]
        })
        const [firstFace, secondFace] = same
        if (same.length !== 2 || !firstFace || !secondFace) continue
        const [long, other] = isEnd(firstFace[0]) ? [secondFace, firstFace] : [firstFace, secondFace]
        const [left, right] = [long, [twin(other[0], long[0]), twin(other[1], long[1])] as const]
        push(left[0], left[1], right[1])
        push(left[0], right[1], right[0])
      }
    }
  }

  /** Adds a brass plate: a round outline, a bevel around the front, and a face that is a little crowned. */
  plate({ x, y, z, width, height, depth, bevel, round, tint = 1, crown = PLATE_CROWN, corners = 4 }: Plate) {
    const middle = [x + width / 2, y + height / 2] as const
    const parts = Math.max(corners, Math.ceil(facetsOf(round) / 4))
    const outline = [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sideX = 1, sideY = 1], corner) =>
      Array.from({ length: parts + 1 }, (_, step) => {
        const angle = ((corner + step / parts) * Math.PI) / 2
        return { outX: Math.cos(angle), outY: Math.sin(angle), centerX: sideX * (width / 2 - round), centerY: sideY * (height / 2 - round) }
      }),
    )
    const start = this.positions.length / 3
    const push = (localX: number, localY: number, localZ: number, normal: Vector3) => {
      this.positions.push(middle[0] + localX, middle[1] + localY, z + localZ)
      this.normals.push(normal.x, normal.y, normal.z)
      this.uvs.push(localY / GRAIN_TILE.length, localX / GRAIN_TILE.width)
      this.tints.push(tint)
    }
    const face = (localX: number, localY: number) => crownNormal(localX / width, localY / height, crown)
    const back = new Vector3(0, 0, -1)
    push(0, 0, 0, back)
    push(0, 0, depth, face(0, 0))
    for (const { outX, outY, centerX, centerY } of outline) {
      const [edgeX, edgeY] = [centerX + outX * round, centerY + outY * round]
      const [innerX, innerY] = [edgeX - outX * bevel, edgeY - outY * bevel]
      const out = new Vector3(outX, outY, 0)
      push(edgeX, edgeY, 0, back)
      push(edgeX, edgeY, 0, out)
      push(edgeX, edgeY, depth - bevel, out)
      push(innerX, innerY, depth, face(innerX, innerY))
    }
    const at = (point: number, ring: number) => start + 2 + (point % outline.length) * 4 + ring
    outline.forEach((_, point) => {
      const next = point + 1
      this.indices.push(start, at(next, 0), at(point, 0), start + 1, at(point, 3), at(next, 3))
      for (const ring of [1, 2]) this.indices.push(at(point, ring), at(next, ring), at(next, ring + 1), at(point, ring), at(next, ring + 1), at(point, ring + 1))
    })
  }

  /**
   * Adds another geometry of three.js. The grain goes along the first texture coordinate. A round form gets the facets that its size needs, see `rounded`.
   *
   * @param tint the brightness: one number, or a function of the place in the geometry before `matrix`
   */
  add(geometry: BufferGeometry, matrix: Matrix4, tint: number | ((x: number, y: number, z: number) => number) = 1, seed = 0) {
    const form = rounded(geometry, Math.cbrt(Math.abs(matrix.determinant())))
    const source = form.clone().applyMatrix4(matrix)
    const own = form.getAttribute('position')
    /** The dirt in the hollows of a turned piece. */
    const shade = form.hasAttribute('shade') ? form.getAttribute('shade') : null
    const start = this.positions.length / 3
    const position = source.getAttribute('position')
    const normal = source.getAttribute('normal')
    const uv = source.getAttribute('uv')
    for (let index = 0; index < position.count; index++) {
      this.positions.push(position.getX(index), position.getY(index), position.getZ(index))
      this.normals.push(normal.getX(index), normal.getY(index), normal.getZ(index))
      this.uvs.push(uv.getX(index) * 0.1 + hash(seed, 2, 5), uv.getY(index) * 0.2 + hash(seed, 3, 5))
      this.tints.push((typeof tint === 'number' ? tint : tint(own.getX(index), own.getY(index), own.getZ(index))) * (shade?.getX(index) ?? 1))
    }
    const order = source.getIndex()
    for (let index = 0; index < (order?.count ?? position.count); index++) {
      this.indices.push(start + (order ? order.getX(index) : index))
    }
    this.closePart(start, undefined, geometry.userData['isHollow'] === true)
    source.dispose()
    form.dispose()
  }

  /**
   * Adds a piece of wood from the lathe. Its axis is the Y axis of the geometry. The texture goes along the axis and around the piece, with the rings cut
   * open where the piece gets thinner. It turns back near the back of the piece, so no seam and no twin of a pore is on the sides that the reader sees.
   */
  addTurned(geometry: BufferGeometry, matrix: Matrix4, seed: number, tint = 1) {
    const start = this.positions.length / 3
    const form = rounded(geometry, Math.cbrt(Math.abs(matrix.determinant())))
    const position = form.getAttribute('position')
    const radii = Array.from({ length: position.count }, (_, index) => Math.hypot(position.getX(index), position.getZ(index)))
    const widest = Math.max(...radii)
    const places = Array.from({ length: position.count }, (_, index) => {
      const angle = Math.atan2(position.getX(index), position.getZ(index))
      const turn = Math.abs(angle) < TURN_BACK ? angle : (Math.sign(angle) * (Math.PI - Math.abs(angle)) * TURN_BACK) / (Math.PI - TURN_BACK)
      const across = turn * widest + (radii[index] ?? 0) * 0.6
      return [position.getY(index) / FINE_GRAIN.length + hash(seed, 2, 5), across / FINE_GRAIN.width + hash(seed, 3, 5)] as const
    })
    this.add(form, matrix, tint)
    places.forEach(([u, v], index) => {
      this.uvs[(start + index) * 2] = u
      this.uvs[(start + index) * 2 + 1] = v
    })
  }

  /**
   * Pulls a profile of [z, y] points along X, for a molding. The points go from the bottom to the top at the front. The
   * light flows over a soft corner, and a sharp corner stays sharp.
   *
   * @param groove a hollow in the upper side: its front and its middle on Z, and its floor. The wood in front of it ends there for the collision check.
   */
  molding(profile: readonly (readonly [number, number])[], left: number, right: number, seed: number, groove?: { front: number; middle: number; floor: number }) {
    const facets = profile.slice(1).map(([z1, y1], index) => {
      const [z0, y0] = profile[index] ?? [0, 0]
      const length = Math.hypot(z1 - z0, y1 - y0) || 1
      return [-(z1 - z0) / length, (y1 - y0) / length] as const
    })
    const mean = (own: readonly [number, number], other: readonly [number, number] | undefined) => {
      if (!other || own[0] * other[0] + own[1] * other[1] < SOFT_CORNER) return own
      const [y, z] = [own[0] + other[0], own[1] + other[1]]
      const length = Math.hypot(y, z) || 1
      return [y / length, z / length] as const
    }
    let along = hash(seed, 3, 5)
    const back = Math.min(...profile.map(([z]) => z))
    facets.forEach((facet, index) => {
      const [z0, y0] = profile[index] ?? [0, 0]
      const [z1, y1] = profile[index + 1] ?? [0, 0]
      const lower = mean(facet, facets[index - 1])
      const upper = mean(facet, facets[index + 1])
      const start = this.positions.length / 3
      const next = along + Math.hypot(z1 - z0, y1 - y0) / GRAIN_TILE.width
      for (const [x, z, y, normal, v] of [[left, z0, y0, lower, along], [right, z0, y0, lower, along], [right, z1, y1, upper, next], [left, z1, y1, upper, next]] as const) {
        this.positions.push(x, y, z)
        this.normals.push(0, normal[0], normal[1])
        this.uvs.push(x / GRAIN_TILE.length + hash(seed, 2, 5), v)
        this.tints.push(1)
      }
      along = next
      this.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
      const isBeforeGroove = groove && Math.max(y0, y1) > groove.floor && Math.max(z0, z1) > groove.middle
      this.closePart(start, isBeforeGroove ? Math.min(z0, z1, groove.front) : back)
    })
  }

  /** Closes the end of a molding. The profile must not have a hollow at its back. */
  cap(profile: readonly (readonly [number, number])[], x: number, side: 1 | -1, seed: number) {
    const start = this.positions.length / 3
    const [backZ, bottomY] = [Math.min(...profile.map(([z]) => z)), Math.min(...profile.map(([, y]) => y))]
    for (const [z, y] of [[backZ, bottomY] as const, ...profile]) {
      this.positions.push(x, y, z)
      this.normals.push(side, 0, 0)
      this.uvs.push(z / GRAIN_TILE.width + hash(seed, 2, 5), y / GRAIN_TILE.width + hash(seed, 3, 5))
      this.tints.push(0.8)
    }
    for (let index = 1; index < profile.length; index++) {
      if (side === 1) this.indices.push(start, start + index + 1, start + index)
      else this.indices.push(start, start + index, start + index + 1)
    }
  }

  /**
   * The triangles from the front to the back. The graphics card computes no light for a triangle behind one that is already there. Triangles at the
   * same depth keep their order, because the last one of two equal faces is the visible one.
   */
  private nearestFirst(): number[] {
    const { positions, indices } = this
    const count = indices.length / 3
    const fronts = new Float64Array(count)
    const order = new Uint32Array(count)
    const z = (corner: number) => positions[(indices[corner] ?? 0) * 3 + 2] ?? 0
    for (let index = 0; index < count; index++) {
      fronts[index] = Math.max(z(index * 3), z(index * 3 + 1), z(index * 3 + 2))
      order[index] = index
    }
    order.sort((a, b) => (fronts[b] ?? 0) - (fronts[a] ?? 0) || a - b)
    const sorted = new Array<number>(indices.length)
    for (let corner = 0; corner < sorted.length; corner++) sorted[corner] = indices[(order[Math.floor(corner / 3)] ?? 0) * 3 + corner % 3] ?? 0
    return sorted
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2))
    geometry.setAttribute('tint', new BufferAttribute(new Float32Array(this.tints), 1))
    geometry.setIndex(this.nearestFirst())
    geometry.userData['parts'] = this.parts
    return geometry
  }
}
