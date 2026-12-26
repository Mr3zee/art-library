import { BufferAttribute, BufferGeometry } from 'three'
import { hash } from '../../../design/noise.ts'

/**
 * A strip of film that comes up from a sprocket, goes over a bar at 45 degrees, and leaves to the left, as over the bar of a film printer. The film is
 * never bent flat: each point of the strip has its place on the sprocket, in front of the bar, around it, or behind it.
 */
export interface FilmWay {
  /** The left edge of the strip, and its width. */
  left: number
  width: number
  /** The depth of the strip between the sprocket and the bar. */
  z: number
  /** The middle of the bar, and its radius. */
  turn: number
  bar: number
  /** 1: the bar is behind the film. -1: it is in front of it. */
  side: 1 | -1
  /** The height of the axis of the sprocket. Below it, the film goes around this radius. */
  axis?: { y: number; radius: number }
  /** The film goes into its slot here. */
  end: number
}

export const FILM_THICK = 0.3
/** The film from the front of the sprocket to the slot in the plate. */
const AROUND = 1.28
const DIAGONAL = Math.SQRT1_2

type Placed = readonly [x: number, y: number, z: number, nx: number, ny: number, nz: number]

/** The place of a point of the strip and the direction of the side that looks to the reader below the bar. @param x from the left edge. @param y along the strip */
export function placeOnFilm({ left, width, z, turn, bar, side, axis }: FilmWay, x: number, y: number): Placed {
  if (axis && y < axis.y) {
    const angle = (axis.y - y) / axis.radius
    return [left + x, axis.y - Math.sin(angle) * axis.radius, z - axis.radius * (1 - Math.cos(angle)), 0, -Math.sin(angle), Math.cos(angle)]
  }
  const [fromMiddle, up] = [x - width / 2, y - turn]
  // The way across the bar, and the place along it. A bend changes only the first one.
  const [across, along] = [(fromMiddle + up) * DIAGONAL, (up - fromMiddle) * DIAGONAL]
  const angle = Math.max(0, Math.min(Math.PI, across / bar))
  const reach = across <= 0 ? across : angle < Math.PI ? Math.sin(angle) * bar : Math.PI * bar - across
  const out = side * Math.sin(angle) * DIAGONAL
  return [left + width / 2 + (reach - along) * DIAGONAL, turn + (reach + along) * DIAGONAL, z - side * bar * (1 - Math.cos(angle)), out, out, Math.cos(angle)]
}

/** The middle of the strip where it goes to the left. */
export const slotHeight = ({ turn, bar }: Pick<FilmWay, 'turn' | 'bar'>) => turn + Math.PI * bar * DIAGONAL

/** The two ends of the strip, along it. */
const endsOf = ({ left, width, turn, bar, axis, end }: FilmWay) => ({
  from: axis ? axis.y - AROUND * axis.radius : turn - width * 3,
  to: turn + width / 2 + Math.PI * bar * DIAGONAL + left - end,
})
/** Here the strip is round, so it needs more points. */
const isBent = ({ width, turn, axis }: FilmWay, from: number, to: number) => (axis !== undefined && from < axis.y) || (to > turn - width * 0.6 && from < turn + width * 1.7)

class Mesh {
  readonly positions: number[] = []
  readonly normals: number[] = []
  readonly tints: number[] = []
  readonly indices: number[] = []

  patch(place: (u: number, v: number) => Placed, columns: number, rows: number, tint: number, isFront: boolean) {
    const start = this.positions.length / 3
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const [x, y, z, nx, ny, nz] = place(column / columns, row / rows)
        this.positions.push(x, y, z)
        this.normals.push(nx, ny, nz)
        this.tints.push(tint)
        if (row === rows || column === columns) continue
        const [a, b] = [start + row * (columns + 1) + column, start + (row + 1) * (columns + 1) + column]
        this.indices.push(...(isFront ? [a, a + 1, b + 1, a, b + 1, b] : [a, b + 1, a + 1, a, b, b + 1]))
      }
    }
  }

  build() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array((this.positions.length / 3) * 2), 2))
    geometry.setAttribute('tint', new BufferAttribute(new Float32Array(this.tints), 1))
    geometry.setIndex(this.indices)
    return geometry
  }
}

/** A point on one of the two faces. @param off the distance from the middle of the film. The back has a negative one */
function onFace(way: FilmWay, x: number, y: number, off: number): Placed {
  const [px, py, pz, nx, ny, nz] = placeOnFilm(way, x, y)
  const face = Math.sign(off)
  return [px + nx * off, py + ny * off, pz + nz * off, nx * face, ny * face, nz * face]
}

/** The strip with its two faces and its two cut edges. */
export function foldedFilm(way: FilmWay, fine = 1): BufferGeometry {
  const { width } = way
  const { from, to } = endsOf(way)
  const stops = [from]
  while ((stops.at(-1) ?? to) < to - 0.01) {
    const last = stops.at(-1) ?? to
    stops.push(Math.min(to, last + (isBent(way, last, last + 1) ? 0.8 / fine : 6)))
  }
  const mesh = new Mesh()
  stops.slice(1).forEach((until, index) => {
    const start = stops[index] ?? 0
    const along = (v: number) => start + (until - start) * v
    const columns = isBent(way, start, until) ? Math.round(10 * fine) : 1
    for (const face of [1, -1]) mesh.patch((u, v) => onFace(way, u * width, along(v), (face * FILM_THICK) / 2), columns, 1, 1, face === 1)
    for (const x of [0, width]) {
      mesh.patch((u, v) => {
        const [px, py, pz, nx, ny, nz] = placeOnFilm(way, x, along(v))
        const off = (u - 0.5) * FILM_THICK
        const [bx, by, bz] = placeOnFilm(way, width - x, along(v))
        return [px + nx * off, py + ny * off, pz + nz * off, (px - bx) / width, (py - by) / width, (pz - bz) / width]
      }, 1, 1, 1.5, x === 0)
    }
  })
  return mesh.build()
}

/** The distance of two holes, and of two frames. */
export const HOLE_MM = 3.8
export const FRAME_MM = 2 * HOLE_MM
const HOLE = { width: 1.8, height: 1.9, margin: 1 }

/** The frames and the holes of a strip. `move` puts them on their places along it, so they go around the bar and into the slot. */
export class FilmPrint {
  readonly geometry: BufferGeometry
  private readonly way: FilmWay
  private readonly from: number
  private readonly to: number
  private readonly slots: number
  private shift = NaN

  /** @param from the first frame along the strip */
  constructor(way: FilmWay, from = endsOf(way).from) {
    this.way = way
    const { to } = endsOf(way)
    this.from = from
    this.to = to
    // One frame comes in at the start while another one goes into the slot.
    this.slots = Math.ceil((to - from) / FRAME_MM) + 1
    this.geometry = this.draw(0).build()
  }

  /** @param shift how far the film went along its way, in millimeters */
  move(shift: number) {
    if (Math.abs(shift - this.shift) < 1e-4) return
    this.shift = shift
    const { positions, normals, tints } = this.draw(shift)
    for (const [name, values] of [['position', positions], ['normal', normals], ['tint', tints]] as const) {
      const attribute = this.geometry.getAttribute(name) as BufferAttribute
      attribute.array.set(values)
      attribute.needsUpdate = true
    }
  }

  private draw(shift: number): Mesh {
    const { way, from, to, slots } = this
    const { width, turn } = way
    const mesh = new Mesh()
    const done = Math.floor(shift / FRAME_MM)
    const rest = shift - done * FRAME_MM
    for (let slot = 0; slot < slots; slot++) {
      const start = from + (slot - 1) * FRAME_MM
      const y = start + rest
      const bent = isBent(way, start, start + 2 * FRAME_MM)
      const [columns, rows] = bent ? [4, 4] : [1, 1]
      // Behind the bar, the reader sees the other face. In front of it, only the first one.
      const faces = start > turn + width * 1.6 ? [-1] : start < turn - width * 1.2 ? [1] : [1, -1]
      const frame = slot - done
      for (const face of faces) {
        const patch = (left: number, low: number, wide: number, high: number, tint: number, off: number, parts: readonly [number, number]) => {
          mesh.patch((u, v) => onFace(way, left + u * wide, Math.max(from, Math.min(to, low + v * high)), face * (FILM_THICK / 2 + off)), parts[0], parts[1], tint, face === 1)
        }
        // A frame is a small picture: a sky above, and something dark below.
        const ground = 1.8 + hash(frame >> 2, 1, 21) * 2.2
        const tone = 0.42 + hash(frame >> 2, 2, 21) * 0.5
        patch(HOLE.margin + HOLE.width + 1.1, y + 0.6, width - 2 * (HOLE.margin + HOLE.width + 1.1), ground, tone * 0.34, 0.03, [columns, Math.max(1, rows / 2)])
        patch(HOLE.margin + HOLE.width + 1.1, y + 0.6 + ground, width - 2 * (HOLE.margin + HOLE.width + 1.1), FRAME_MM - 1.2 - ground, tone, 0.03, [columns, Math.max(1, rows / 2)])
        for (const x of [HOLE.margin, width - HOLE.margin - HOLE.width]) for (const each of [0, 1]) patch(x, y + each * HOLE_MM + 0.95, HOLE.width, HOLE.height, 0.07, 0.03, bent ? [2, 2] : [1, 1])
      }
    }
    return mesh
  }
}
