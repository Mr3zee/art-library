import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Vector3 } from 'three'
import { turned } from './turned.ts'

/**
 * A ring of the bottle: a half of its width, its height, how square it is, and how much glass the reader looks through there. 2 is a circle. With a
 * larger number, the ring is a square with round corners and with sides that bend out a little, so a line of light runs over each side.
 */
type Ring = readonly [half: number, y: number, square: number, thick?: number]

const SQUARE = 7
/** The foot of the glass is a thick block, and the ink stands on it up to its level. */
const [FLOOR, LEVEL] = [4.4, 17.4]
/** The ink reaches the wall of the glass, which is thinner than the one of the neck. */
const FILLED = 17.35

/** The outer side of a square bottle, in millimeters: a thick foot, straight sides, shoulders, and a short round neck with a lip. */
export const BOTTLE: readonly Ring[] = [
  [16.8, 0, SQUARE, 0.5], [17.8, 0.7, SQUARE, 0.5], [18, 1.8, SQUARE, 0.42], [18, FLOOR - 0.5, SQUARE, 0.3], [18, FLOOR, SQUARE], [18, 19.6, SQUARE], [18, 21, SQUARE], [17.6, 22.6, 6.2], [16.4, 24, 5.2],
  [13.6, 25.7, 3.6], [10.4, 27.2, 2.2], [9.1, 28.8, 2], [8.9, 31.4, 2], [10.2, 32, 2, 0.2], [10.7, 33, 2, 0.3], [10.2, 33.9, 2, 0.3], [9.2, 34.2, 2, 0.3], [7.6, 34.2, 2, 0.3],
]
/** The inner side of the glass above the ink. Its outline beside the outer one shows how thick the wall is. */
const INNER: readonly Ring[] = [[16.9, LEVEL + 0.6, SQUARE], [16.9, 20.8, SQUARE], [15.4, 23, 5.2], [12.2, 24.8, 3.4], [8.6, 26.6, 2.2], [7.5, 28.6, 2], [7.5, 34, 2]]
/** The ink climbs a little at the glass, and this thin line takes the light. */
const LINE: readonly Ring[] = [[FILLED + 0.1, LEVEL - 0.1, SQUARE, 0.7], [FILLED + 0.1, LEVEL + 0.2, SQUARE, 0.7]]
const INK: readonly (readonly Ring[])[] = [[[FILLED - 0.5, FLOOR - 0.4, SQUARE], [FILLED, FLOOR, SQUARE], [FILLED, LEVEL, SQUARE]], [[FILLED, LEVEL, SQUARE], [0, LEVEL, SQUARE]]]
/** The cork as [radius, height]. It is wider at its top, its upper edge is worn round, and its lower part is in the neck. */
export const CORK = [[7.3, 29.6], [7.5, 34], [8.3, 39.2], [8.2, 40.3], [7.6, 41.1], [6.6, 41.5], [0, 41.6]] as const

/** The points around the bottle. */
const AROUND = 48
/** The samples between two rings, before the ones that nobody sees go away. */
const SAMPLES = 6
/** The bottle is near to the reader: the largest distance of its outline to the real curve in millimeters, and the largest turn between two rings. */
const FINE = { chord: 0.03, turn: 0.42 }
/** The inner side is only a faint line behind the outer one. */
const FAINT = { chord: 0.06, turn: 0.6 }
/** The picture of the cork covers a square of this size, in millimeters. */
const CORK_TILE = 24

/** The distance of the outline from the axis in one direction. */
function reach(half: number, square: number, angle: number): number {
  return half / (Math.abs(Math.cos(angle)) ** square + Math.abs(Math.sin(angle)) ** square) ** (1 / square)
}

/** A round corner needs more points than a side, so the points are closer there. @param way 0 to 1 around the bottle */
function cornerWay(way: number): number {
  const turn = way * 4
  const part = turn - Math.floor(turn)
  return ((Math.floor(turn) + part + Math.sin(part * Math.PI * 2) * 0.1) * Math.PI) / 2
}

/** The smooth way through the rings of a piece. A straight part gets no more rings. */
function smoothRings(rings: readonly Ring[], { chord, turn: most } = FINE): readonly Ring[] {
  if (rings.length < 3) return rings
  const curve = new CatmullRomCurve3(rings.map(([half, y]) => new Vector3(half, y, 0)), false, 'centripetal')
  const count = (rings.length - 1) * SAMPLES
  const samples = Array.from({ length: count + 1 }, (_, index): Ring => {
    const [{ x, y }, first] = [curve.getPoint(index / count), Math.min(rings.length - 2, Math.floor(index / SAMPLES))]
    const [low, high] = [rings[first], rings[first + 1]]
    const mix = (at: 2 | 3) => (low?.[at] ?? 0) + ((high?.[at] ?? 0) - (low?.[at] ?? 0)) * (index / SAMPLES - first)
    return [x, y, mix(2), mix(3)]
  })
  const wayOf = (one: Ring, two: Ring) => Math.atan2(two[1] - one[1], two[0] - one[0])
  const kept: Ring[] = []
  let from = 0
  samples.forEach((ring, index) => {
    const [start, next] = [samples[from], samples[index + 1]]
    if (index === 0 || !start || !next) {
      kept.push(ring)
      return
    }
    const way = wayOf(start, next)
    const isEven = samples.slice(from + 1, index + 1).every(([x, y]) => Math.abs((x - start[0]) * Math.sin(way) - (y - start[1]) * Math.cos(way)) < chord)
    const turn = Math.abs(wayOf(start, samples[from + 1] ?? next) - wayOf(ring, next))
    // Between two of the given rings, the glass gets thicker evenly, so it needs no ring there. Each given ring with another thickness stays.
    const isEvenGlass = start[3] === next[3] || Math.floor(from / SAMPLES) === Math.floor(index / SAMPLES)
    if (isEven && Math.min(turn, Math.PI * 2 - turn) < most && isEvenGlass) return
    kept.push(ring)
    from = index
  })
  return kept
}

/** Pieces from rings, each one from below to its top. A piece is smooth, and an edge is between two pieces. `uv.x` is how thick the glass is. */
function loft(pieces: readonly (readonly Ring[])[]): BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (const rings of pieces) {
    const start = positions.length / 3
    rings.forEach(([half, y, square, thick = 0], ring) => {
      for (let index = 0; index < AROUND; index++) {
        const angle = cornerWay(index / AROUND)
        const away = reach(half, square, angle)
        positions.push(Math.cos(angle) * away, y, Math.sin(angle) * away)
        uvs.push(thick, 0)
        if (ring === 0) continue
        const [high, next] = [start + ring * AROUND + index, start + ring * AROUND + ((index + 1) % AROUND)]
        indices.push(high - AROUND, high, next - AROUND, next - AROUND, high, next)
      }
    })
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** The complete glass. The desk hides its lower side. The far pieces come first, so the near ones lie over them. */
export const buildGlass = (): BufferGeometry => loft([smoothRings(INNER, FAINT), LINE, smoothRings(BOTTLE)])
export const buildInk = (): BufferGeometry => loft(INK)

/** The cork with the size of its pores. Its picture lies flat on the top. */
export function buildCork(): BufferGeometry {
  const geometry = turned(CORK)
  const [position, normal, uv] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) {
    const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
    // `uv.x` goes from the one side of the seam to the other one, also where the angle jumps.
    if (normal.getY(index) > 0.6) uv.setXY(index, x / CORK_TILE, z / CORK_TILE)
    else uv.setXY(index, (uv.getX(index) / uv.getX(position.count - 1)) * 2, y / CORK_TILE)
  }
  return geometry
}
