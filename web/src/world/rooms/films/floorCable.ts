import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Curve, TubeGeometry, Vector3 } from 'three'

type Point = readonly [x: number, y: number, z: number]

export const CABLE_RADIUS = 2.7
/** The socket on the floor, and the plug in it: a flat round body whose sleeve leaves at the side, in the direction `turn` around Y. The unit is a millimeter. */
export const SOCKET = { x: 192, z: -214, radius: 23, height: 4.4, screws: 17.2 } as const
export const PLUG = { radius: 11.4, height: 12, turn: -1.1, axis: 5.6, sleeve: 27 } as const

/** A place on the axis of the sleeve, so far from the middle of the plug. */
const onSleeve = (far: number, down = 0): Point => [SOCKET.x + Math.cos(PLUG.turn) * far, SOCKET.height + PLUG.axis - down, SOCKET.z - Math.sin(PLUG.turn) * far]
const LIES = CABLE_RADIUS + 0.1

/** The space for the cable and its socket ends here, from the middle of the table. The column of the room begins 219 mm from it. */
export const SPACE = 218
/** The part of the cable on the floor: out of the sleeve, down to the floor, and in a slack curve to the place below the edge of the table. */
export const ON_FLOOR: readonly Point[] = [onSleeve(PLUG.sleeve - 6), onSleeve(PLUG.sleeve + 2, 0.4), onSleeve(PLUG.sleeve + 13, 4.2), [213, LIES, -165], [212, LIES, -150], [206.5, LIES, -139], [198, LIES, -133.4], [189, LIES, -134.6]]
/** From the floor up to the edge of the table. It hangs by its own weight: a wide soft curve above the floor, and then a slack line that is steeper and steeper. */
const RISES: readonly Point[] = [[181.6, 9, -140], [178.6, 25, -148], [177.2, 52, -156], [176.6, 92, -161], [177.2, 142, -165], [177, 196, -167]]

/** A smooth line through the points. Between two of them, the curve can swing below them, and the floor holds it there. */
const lineOf = (points: readonly Point[]) => {
  const line = new CatmullRomCurve3(points.map((point) => new Vector3(...point)), false, 'centripetal')
  return new CatmullRomCurve3(line.getSpacedPoints(120).map(({ x, y, z }) => new Vector3(x, Math.max(LIES, y), z)), false, 'centripetal')
}

/** The most that the cable turns between two rings, and the longest straight part without a ring, in millimeters. */
const MOST = { turn: 0.13, long: 26 } as const

/** The same line with its places close together where it bends. So a bend is round, and a straight part has few triangles. */
class ByBend extends Curve<Vector3> {
  readonly rings: number
  private readonly line: Curve<Vector3>
  private readonly stops: number[] = []

  constructor(line: Curve<Vector3>) {
    super()
    this.line = line
    const [parts, long] = [600, line.getLength()]
    const cost = [0]
    let last = line.getTangentAt(0)
    for (let part = 1; part <= parts; part++) {
      const way = line.getTangentAt(part / parts)
      cost.push((cost.at(-1) ?? 0) + way.angleTo(last) / MOST.turn + long / parts / MOST.long)
      last = way
    }
    const all = cost.at(-1) ?? 1
    this.rings = Math.ceil(all)
    for (let ring = 0, part = 0; ring <= this.rings; ring++) {
      while (part < parts && (cost[part] ?? 0) < (ring / this.rings) * all) part++
      this.stops.push(part / parts)
    }
  }

  override getPointAt(share: number, target?: Vector3) {
    return this.line.getPointAt(this.stops[Math.round(share * this.rings)] ?? share, target)
  }

  override getTangentAt(share: number, target?: Vector3) {
    return this.line.getTangentAt(this.stops[Math.round(share * this.rings)] ?? share, target)
  }
}

/** The complete cable. @param end the last points, at the projector */
export function floorCable(end: readonly Point[]): BufferGeometry {
  const line = new ByBend(lineOf([...ON_FLOOR, ...RISES, ...end]))
  return new TubeGeometry(line, line.rings, CABLE_RADIUS, 12)
}

/** How far the soft shadow of a thing on the floor goes, from its middle, and how high it lies above the floor. */
const SHADE = { cable: 8.5, socket: 15, above: 0.5 } as const

/**
 * The shadow where the cable and the socket touch the floor, for `footShade`: complete in the middle, and none at the edges.
 * The shadow of the cable gets narrower where the cable comes up from the floor.
 */
export function contactShade(): BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const line = lineOf([...ON_FLOOR, ...RISES.slice(0, 1)])
  const parts = 90
  for (let part = 0; part <= parts; part++) {
    const [{ x, y, z }, way] = [line.getPointAt(part / parts), line.getTangentAt(part / parts)]
    const flat = Math.hypot(way.x, way.z) || 1
    const strength = Math.max(0, 1 - (y - LIES) / 9)
    const half = SHADE.cable * Math.max(0.35, strength)
    for (const side of [-1, 0, 1]) {
      positions.push(x - (way.z / flat) * side * half, SHADE.above, z + (way.x / flat) * side * half)
      uvs.push(0.5, 0.5 + 0.5 * (side === 0 ? 1 - strength : side))
    }
    if (part === parts) continue
    const at = part * 3
    for (const left of [at, at + 1]) indices.push(left, left + 1, left + 4, left, left + 4, left + 3)
  }
  const [start, around] = [positions.length / 3, 48]
  for (let step = 0; step <= around; step++) {
    const angle = (step / around) * Math.PI * 2
    for (const [radius, share] of [[SOCKET.radius - 2, 0.5], [SOCKET.radius + SHADE.socket, 1]] as const) {
      positions.push(SOCKET.x + Math.cos(angle) * radius, SHADE.above, SOCKET.z + Math.sin(angle) * radius)
      uvs.push(0.5, share)
    }
    if (step === around) continue
    const at = start + step * 2
    indices.push(at, at + 3, at + 1, at, at + 2, at + 3)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(positions.map((_, index) => Number(index % 3 === 1))), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geometry.setIndex(indices)
  return geometry
}
