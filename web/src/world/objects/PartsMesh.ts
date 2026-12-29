import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, Vector3, type Mesh } from 'three'
import { addGrain } from './paperSheet.ts'
import type { MovingPiece, SolidPart } from './SolidBuilder.ts'

/** A place in a picture: the left lower corner and the size, from 0 to 1. */
export type PictureRect = readonly [left: number, bottom: number, width: number, height: number]

/** One piece of a part. Its texture coordinates go from 0 to 1 over the place of the picture that `dress` gives to its `slot`. */
export interface PartPiece {
  geometry: BufferGeometry
  slot: string
  /** The part throws the shadow of these pieces. A label is flat, so nobody sees its shadow. */
  hasShadow?: boolean
}

interface Range {
  start: number
  end: number
}

const NOWHERE = new Matrix4().makeScale(0, 0, 0)
/** It equals no other place, so the next `place` writes the points. */
const UNKNOWN = new Matrix4().makeScale(NaN, NaN, NaN)

/**
 * Many small things that move by themselves and are one drawing. Each part keeps its own form, and `place` writes its points at its place. A part has some
 * hundred points, so this costs less than a drawing of its own. All parts have one material with one picture, and `dress` gives a piece another place of it.
 */
export class PartsMesh {
  readonly geometry = new BufferGeometry()
  private readonly own: { position: Float32Array; normal: Float32Array }
  /** `corners`: the end of its triangles in the index, when no piece of it has a shadow. */
  private readonly parts: { range: Range; pieces: Map<string, Range>; states: Map<string, MovingPiece>; matrix: Matrix4; corners: number | null }[] = []
  /** The first corners of the triangles are the ones of the pieces with a shadow. */
  private readonly inShadow: number
  private readonly point = new Vector3()
  private readonly turn = new Matrix3()

  /** @param ownerOf the thing that a part belongs to, for the collision check. `null` for a part that bends, because its box says nothing about it */
  constructor(parts: readonly (readonly PartPiece[])[], ownerOf: (part: number) => string | undefined | null = () => undefined) {
    const [position, normal, uv, tint, indices]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []]
    const solid: SolidPart[] = []
    const others: number[] = []
    for (const [part, pieces] of parts.entries()) {
      const owner = ownerOf(part)
      const [start, slots, matrix] = [position.length / 3, new Map<string, Range>(), new Matrix4()]
      const states = new Map<string, MovingPiece>()
      for (const { geometry, slot, hasShadow = false } of pieces) {
        const moving: MovingPiece = { place: matrix, isHidden: false }
        states.set(slot, moving)
        const first = position.length / 3
        position.push(...geometry.getAttribute('position').array)
        normal.push(...geometry.getAttribute('normal').array)
        uv.push(...geometry.getAttribute('uv').array)
        const count = geometry.getAttribute('position').count
        for (let at = 0; at < count; at++) tint.push(geometry.hasAttribute('tint') ? geometry.getAttribute('tint').getX(at) : 1)
        for (const piece of (geometry.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: count }]) if (owner !== null) solid.push({ ...piece, start: first + piece.start, end: first + piece.end, moving, ...(owner !== undefined && { owner }) })
        for (let at = 0; at < (geometry.index?.count ?? count); at++) (hasShadow ? indices : others).push(first + (geometry.index?.getX(at) ?? at))
        if (slots.has(slot)) throw new Error(`Two pieces of a part have the slot "${slot}".`)
        slots.set(slot, { start: first, end: first + count })
        geometry.dispose()
      }
      this.parts.push({ range: { start, end: position.length / 3 }, pieces: slots, states, matrix, corners: pieces.some(({ hasShadow }) => hasShadow) ? null : others.length })
    }
    this.own = { position: new Float32Array(position), normal: new Float32Array(normal) }
    for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['tint', tint, 1]] as const) this.geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size))
    // The grain is of the part at its own place, so it moves with the part.
    addGrain(this.geometry)
    this.geometry.setAttribute('pictureRect', new BufferAttribute(new Float32Array((position.length / 3) * 4), 4))
    this.inShadow = indices.length
    this.geometry.setIndex([...indices, ...others])
    // The collision check finds each piece.
    this.geometry.userData['parts'] = solid
  }

  /** @param matrix where the part is, or `null` for a part that isn't there. @returns `true` when it moved */
  place(part: number, matrix: Matrix4 | null): boolean {
    const found = this.parts[part]
    const next = matrix ?? NOWHERE
    if (!found || found.matrix.equals(next)) return false
    found.matrix.copy(next)
    const [position, normal] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('normal')]
    this.turn.setFromMatrix4(next)
    for (let at = found.range.start; at < found.range.end; at++) {
      this.point.fromArray(this.own.position, at * 3).applyMatrix4(next).toArray(position.array, at * 3)
      if (matrix) this.point.fromArray(this.own.normal, at * 3).applyMatrix3(this.turn).toArray(normal.array, at * 3)
    }
    for (const [slot, { isHidden }] of found.states) {
      if (!isHidden) continue
      const { start, end } = found.pieces.get(slot) ?? { start: 0, end: 0 }
      this.point.set(0, 0, 0).applyMatrix4(next)
      for (let at = start; at < end; at++) this.point.toArray(position.array, at * 3)
    }
    // Only this part goes to the graphics card.
    for (const attribute of [position, normal] as BufferAttribute[]) attribute.addUpdateRange(found.range.start * 3, (found.range.end - found.range.start) * 3)
    position.needsUpdate = normal.needsUpdate = true
    return true
  }

  /** Takes a piece away, or brings it back. All its points are at the origin of its part then. The next `place` shows it. */
  show(part: number, slot: string, isShown: boolean) {
    const found = this.parts[part]
    const state = found?.states.get(slot)
    if (!found || !state || state.isHidden !== isShown) return
    state.isHidden = !isShown
    found.matrix.copy(UNKNOWN)
  }

  /** Gives each point of a part its own place, for a thing that bends. @param write gets the point and its normal as they were built, and changes them */
  bend(part: number, write: (point: Vector3, normal: Vector3) => void) {
    const found = this.parts[part]
    if (!found) return
    found.matrix.identity()
    const [position, normal] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('normal')]
    const up = new Vector3()
    for (let at = found.range.start; at < found.range.end; at++) {
      write(this.point.fromArray(this.own.position, at * 3), up.fromArray(this.own.normal, at * 3))
      this.point.toArray(position.array, at * 3)
      up.toArray(normal.array, at * 3)
    }
    for (const attribute of [position, normal] as BufferAttribute[]) attribute.addUpdateRange(found.range.start * 3, (found.range.end - found.range.start) * 3)
    position.needsUpdate = normal.needsUpdate = true
  }

  /** Lets a mesh with this geometry throw the shadow of the pieces that have one. */
  castShadow(mesh: Mesh) {
    mesh.castShadow = true
    mesh.onBeforeShadow = () => { this.geometry.setDrawRange(0, this.inShadow) }
    mesh.onAfterShadow = () => { this.drawParts() }
  }

  /** Shows a place of the picture on a piece. */
  dress(part: number, slot: string, rect: PictureRect) {
    const range = this.parts[part]?.pieces.get(slot)
    if (!range) return
    const rects = this.geometry.getAttribute('pictureRect') as BufferAttribute
    for (let at = range.start; at < range.end; at++) rects.setXYZW(at, ...rect)
    // Only this piece goes to the graphics card: the slip changes its place in the picture in the frame in which books and strings move too.
    rects.addUpdateRange(range.start * 4, (range.end - range.start) * 4)
    rects.needsUpdate = true
  }

  /** The last parts cost no triangles while they are away. */
  private drawParts() {
    let last = this.parts.length - 1
    while (last > 0 && this.parts[last]?.corners !== null && this.parts[last]?.matrix.equals(NOWHERE)) last--
    const corners = this.parts[last]?.corners ?? null
    this.geometry.setDrawRange(0, corners === null ? Infinity : this.inShadow + corners)
  }

  /** After the last `place` of a frame. The culling and the line of the focus read the bounds. */
  settle() {
    this.drawParts()
    this.geometry.computeBoundingBox()
    this.geometry.computeBoundingSphere()
  }
}
