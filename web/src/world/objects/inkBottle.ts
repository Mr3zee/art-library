import { BufferAttribute, BufferGeometry } from 'three'

/**
 * A ring of the bottle: a half of its width, its height, and how square it is. 2 is a circle. With a larger number, the ring is a square with
 * round corners and with sides that bend out a little, so a line of light runs over each side.
 */
type Ring = readonly [half: number, y: number, square: number]

const SQUARE = 7
/** A square bottle of thick glass, in millimeters: a foot, straight sides, shoulders, and a short round neck with a lip. */
export const BOTTLE: readonly Ring[] = [
  [16.6, 0, SQUARE], [17.6, 0.5, SQUARE], [18, 1.6, SQUARE], [18, 21, SQUARE], [17.7, 22.4, 6.4], [16.8, 23.6, 5.6], [14.6, 25.2, 4.2], [11.6, 26.7, 2.8], [9.6, 27.8, 2.1],
  [8.9, 29.2, 2], [8.8, 31.4, 2], [9.4, 31.7, 2], [10.4, 32.2, 2], [10.7, 33, 2], [10.4, 33.8, 2], [9.4, 34.2, 2], [8, 34.2, 2],
]
/** The cork as [radius, height]. It is wider at its top, and a part of it is in the neck. */
export const CORK = [[8, 33.4], [8.5, 40.4], [8.2, 41.1], [7.6, 41.4], [0, 41.4]] as const

/** The distance of the outline from the axis in one direction. */
function reach(half: number, square: number, angle: number): number {
  return half / (Math.abs(Math.cos(angle)) ** square + Math.abs(Math.sin(angle)) ** square) ** (1 / square)
}

function toGeometry(positions: readonly number[], indices: readonly number[]): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array((positions.length / 3) * 2), 2))
  geometry.setIndex([...indices])
  geometry.computeVertexNormals()
  return geometry
}

/** The ink stands in the glass. The foot of the glass is thicker than its walls, and the ink climbs a little at them. */
export const INK: readonly Ring[] = [[14.6, 3.6, SQUARE], [15.8, 4.1, SQUARE], [16.2, 5.2, SQUARE], [16.2, 18.4, SQUARE], [15.6, 17.8, SQUARE], [14.4, 17.5, SQUARE], [0, 17.5, SQUARE]]

/** A piece from rings, from below to its top. */
function loft(rings: readonly Ring[], around: number): BufferGeometry {
  const positions = rings.flatMap(([half, y, square]) => Array.from({ length: around }, (_, index) => {
    const angle = cornerWay(index / around)
    const away = reach(half, square, angle)
    return [Math.cos(angle) * away, y, Math.sin(angle) * away]
  }).flat())
  const indices = rings.slice(1).flatMap((_, ring) => Array.from({ length: around }, (_, index) => {
    const [low, next] = [ring * around + index, ring * around + ((index + 1) % around)]
    return [low, low + around, next, next, low + around, next + around]
  }).flat())
  return toGeometry(positions, indices)
}
/** The complete glass. The cork hides its opening, and the desk its lower side. */
export const buildGlass = (): BufferGeometry => loft(BOTTLE, 56)
export const buildInk = (): BufferGeometry => loft(INK, 40)

/** A round corner needs more points than a side, so the points are closer there. @param way 0 to 1 around the bottle */
function cornerWay(way: number): number {
  const turn = way * 4
  const part = turn - Math.floor(turn)
  return ((Math.floor(turn) + part + Math.sin(part * Math.PI * 2) * 0.1) * Math.PI) / 2
}
