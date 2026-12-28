import { BufferAttribute, BufferGeometry } from 'three'
import { hash } from '../../../design/noise.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'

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
  /** The height of the axis of the sprocket. Below it, the film goes around this radius. With the radius 0, the strip ends at the axis. */
  axis: { y: number; radius: number }
  /** The film goes into its slot here. */
  end: number
}

export const FILM_THICK = 0.3
/** The film from the front of the sprocket to the slot in the plate. */
export const AROUND = 1.28
const DIAGONAL = Math.SQRT1_2
/** The slope of the light at the two edges of the film. */
const CURL = 0.4

type Placed = readonly [x: number, y: number, z: number, nx: number, ny: number, nz: number]

/** The place of a point of the strip and the direction of the side that looks to the reader below the bar. @param x from the left edge. @param y along the strip */
export function placeOnFilm({ left, width, z, turn, bar, side, axis }: FilmWay, x: number, y: number): Placed {
  if (y < axis.y) {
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
  from: axis.y - AROUND * axis.radius,
  to: turn + width / 2 + Math.PI * bar * DIAGONAL + left - end,
})
/** A bend has this many flat parts. */
const PARTS = 14
/** A line across the strip. A leaning one runs along the bar: it goes down by 1 mm for each millimeter to the right. `y` is its place on the left edge. */
interface Line {
  y: number
  lean: 0 | 1
}
/** The lines of the bend around the bar. All of them run along it, so each part between two lines is really flat. */
const bendOf = ({ width, turn, bar }: FilmWay): Line[] =>
  Array.from({ length: PARTS + 1 }, (_, part) => ({ y: turn + width / 2 + (part / PARTS) * Math.PI * bar * Math.SQRT2, lean: 1 }))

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
  // A film curls across its width, so a lamp is a soft line along it. The curl is too low to see in the form, so only the light has it.
  const [lx, ly, lz] = placeOnFilm(way, x - 0.05, y)
  const [rx, ry, rz] = placeOnFilm(way, x + 0.05, y)
  const curl = ((x / way.width) * 2 - 1) * CURL * 10
  const [cx, cy, cz] = [nx + (rx - lx) * curl, ny + (ry - ly) * curl, nz + (rz - lz) * curl]
  const long = Math.hypot(cx, cy, cz) * face
  return [px + nx * off, py + ny * off, pz + nz * off, cx / long, cy / long, cz / long]
}

/** The strip with its two faces and its two cut edges. The two rows of holes are open: `FilmPrint` has the film between two holes. */
export function foldedFilm(way: FilmWay, fine = 1): BufferGeometry {
  const { width, axis } = way
  const { from, to } = endsOf(way)
  const lines: Line[] = [{ y: from, lean: 0 }]
  const round = Math.ceil((axis.y - from) / (0.8 / fine))
  for (let part = 1; part <= round; part++) lines.push({ y: from + ((axis.y - from) * part) / round, lean: 0 })
  const bend = bendOf(way)
  // A line across the strip comes before and after the bend, where the leaning lines leave its two edges.
  lines.push({ y: (bend[0]?.y ?? 0) - width, lean: 0 }, ...bend, { y: bend.at(-1)?.y ?? 0, lean: 0 }, { y: to, lean: 0 })
  const mesh = new Mesh()
  lines.slice(1).forEach((until, index) => {
    const start = lines[index] ?? until
    const along = (x: number, v: number) => start.y - start.lean * x + (until.y - until.lean * x - start.y + start.lean * x) * v
    for (const [left, right] of [[0, HOLE.margin], [HOLE.margin + HOLE.width, width - HOLE.margin - HOLE.width], [width - HOLE.margin, width]] as const) {
      for (const face of [1, -1]) {
        mesh.patch((u, v) => {
          const x = left + u * (right - left)
          return onFace(way, x, along(x, v), (face * FILM_THICK) / 2)
        }, right - left > 2 ? 4 : 1, 1, 1, face === 1)
      }
    }
    for (const x of [0, width]) {
      mesh.patch((u, v) => {
        const [px, py, pz, nx, ny, nz] = placeOnFilm(way, x, along(x, v))
        const off = (u - 0.5) * FILM_THICK
        const [bx, by, bz] = placeOnFilm(way, width - x, along(x, v))
        return [px + nx * off, py + ny * off, pz + nz * off, (px - bx) / width, (py - by) / width, (pz - bz) / width]
      }, 1, 1, 1.5, x === 0)
    }
  })
  return mesh.build()
}

/** The distance of two holes, and of two frames. */
export const HOLE_MM = 3.8
export const FRAME_MM = 2 * HOLE_MM
/** `from`: the lower end of the first hole of a frame. */
const HOLE = { width: 1.8, height: 1.9, margin: 1, from: 0.95 }
/** The middles of the two rows of holes, from the left edge, and the first hole from the lower end of the strip. The teeth of the sprocket are in them. */
export const HOLE_ROWS = (width: number) => [HOLE.margin + HOLE.width / 2, width - HOLE.margin - HOLE.width / 2] as const
export const FIRST_HOLE = HOLE.from + HOLE.height / 2

/** The frames of the strips of one loop, and the film between their holes. `move` puts them on their places along it, so they go around the bar and into the slot. */
export class FilmPrint {
  readonly geometry: BufferGeometry
  /** The corners of the triangles of the print. The ones of the strips come after them. */
  readonly corners: number
  private readonly ways: readonly FilmWay[]
  private shifts: readonly number[] = []

  /** @param strips the film under the print, in the same geometry. It doesn't move. */
  constructor(ways: readonly FilmWay[], strips: readonly BufferGeometry[] = []) {
    this.ways = ways
    const print = this.draw(ways.map(() => 0)).build()
    this.corners = print.index?.count ?? 0
    this.geometry = strips.length > 0 ? joinGeometries([print, ...strips]) : print
  }

  /** @param shifts how far each strip went along its way, in millimeters */
  move(shifts: readonly number[]) {
    if (shifts.every((shift, index) => Math.abs(shift - (this.shifts[index] ?? NaN)) < 1e-4)) return
    this.shifts = shifts
    const { positions, normals, tints } = this.draw(shifts)
    for (const [name, values] of [['position', positions], ['normal', normals], ['tint', tints]] as const) {
      const attribute = this.geometry.getAttribute(name) as BufferAttribute
      attribute.array.set(values)
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, values.length)
      attribute.needsUpdate = true
    }
  }

  private draw(shifts: readonly number[]): Mesh {
    const mesh = new Mesh()
    this.ways.forEach((way, index) => { drawPrint(mesh, way, shifts[index] ?? 0) })
    return mesh
  }
}

function drawPrint(mesh: Mesh, way: FilmWay, shift: number) {
  const { width, turn, axis } = way
  const { from, to } = endsOf(way)
  // One frame comes in at the start while another one goes into the slot.
  const slots = Math.ceil((to - from) / FRAME_MM) + 1
  const bend = bendOf(way)
  const [low, high] = [(bend[0]?.y ?? 0) - width, bend.at(-1)?.y ?? 0]
  const done = Math.floor(shift / FRAME_MM)
  const rest = shift - done * FRAME_MM
  for (let slot = 0; slot < slots; slot++) {
    const start = from + (slot - 1) * FRAME_MM
    const y = start + rest
    // The place of the slot in the list, and not of its frame, chooses the form. So the number of the points never changes.
    const isBent = start + 2 * FRAME_MM > low && start < high
    const isRound = start < axis.y
    // Behind the bar, the reader sees the other face. In front of it, only the first one.
    const faces = start > turn + width * 1.6 ? [-1] : start < turn - width * 1.2 ? [1] : [1, -1]
    const frame = slot - done
    for (const face of faces) {
      const patch = (left: number, bottom: number, wide: number, tall: number, tint: number, over = 0.08) => {
        const [floor, top] = [bottom, bottom + tall].map((value) => Math.max(from, Math.min(to, value))) as [number, number]
        const place = (x: number, at: number) => onFace(way, x, at, face * (FILM_THICK / 2 + over))
        if (!isBent) {
          mesh.patch((u, v) => place(left + u * wide, floor + v * (top - floor)), 1, isRound ? 4 : 1, tint, face === 1)
          return
        }
        // Cut the picture along the lines of the bend, so it lies on the flat parts of the film. A line that misses the picture stays at its corner.
        const [first, last] = [floor + left, top + left + wide]
        const cuts = [first, first + Math.min(wide, top - floor), last - Math.min(wide, top - floor), last, ...bend.map((line) => Math.max(first, Math.min(last, line.y)))].sort((a, b) => a - b)
        cuts.slice(1).forEach((until, index) => {
          const since = cuts[index] ?? until
          mesh.patch((u, v) => {
            const sum = v === 0 ? since : until
            const [least, most] = [Math.max(left, sum - top), Math.min(left + wide, sum - floor)]
            const x = least + (most - least) * u
            return place(x, sum - x)
          }, 1, 1, tint, face === 1)
        })
      }
      // A frame is a small picture: a sky above, and something dark below.
      const ground = 1.8 + hash(frame >> 2, 1, 21) * 2.2
      const tone = 0.42 + hash(frame >> 2, 2, 21) * 0.5
      const side = HOLE.margin + HOLE.width + 1.1
      patch(side, y + 0.6, width - 2 * side, ground, tone * 0.34)
      patch(side, y + 0.6 + ground, width - 2 * side, FRAME_MM - 1.2 - ground, tone)
      for (const x of [HOLE.margin, width - HOLE.margin - HOLE.width]) for (const each of [0, 1]) patch(x, y + each * HOLE_MM + HOLE.from + HOLE.height, HOLE.width, HOLE_MM - HOLE.height, 1, 0)
    }
  }
}
