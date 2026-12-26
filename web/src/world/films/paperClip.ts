import { CurvePath, LineCurve3, TubeGeometry, Vector3, type BufferGeometry, type Curve } from 'three'

/** A usual paper clip, in millimeters: three round turns of one wire, one inside of the other. */
const WIRE_MM = 0.42
const TURNS = [
  { x: 0.4, y: 6.2, radius: 2.6, side: 1 },
  { x: 0, y: -6.6, radius: 3, side: -1 },
  { x: 0.6, y: 3.6, radius: 2.2, side: 1 },
] as const
/** The long side of the clip is behind the note and the card, so the wire goes around their edge there. Y = 1 is the edge. */
const [FRONT_Z, BACK_Z] = [1.35, 0.75]

/** Half of a circle from the left to the right, or back. */
class Turn extends LineCurve3 {
  private readonly turn: { x: number; y: number; radius: number; side: number }
  private readonly z: readonly [number, number]
  private readonly from: number

  constructor(turn: Turn['turn'], from: 1 | -1, z: readonly [number, number]) {
    super()
    this.turn = turn
    this.from = from
    this.z = z
  }

  override getPoint(share: number, target = new Vector3()): Vector3 {
    const { x, y, radius, side } = this.turn
    const angle = share * Math.PI
    return target.set(x + this.from * Math.cos(angle) * radius, y + side * Math.sin(angle) * radius, this.z[0] + (this.z[1] - this.z[0]) * share)
  }

  override getTangent(share: number, target = new Vector3()): Vector3 {
    return target.copy(this.getPoint(Math.min(1, share + 0.001))).sub(this.getPoint(Math.max(0, share - 0.001))).normalize()
  }
}

/** The clip that holds the private note on a card: one bent wire. Its middle is at the upper edge of the note. */
export function createPaperClip(): BufferGeometry {
  const [outer, lower, inner] = TURNS
  const path = new CurvePath<Vector3>()
  const line = (from: Vector3, to: Vector3) => { path.add(new LineCurve3(from, to)) }
  const turn = (each: (typeof TURNS)[number], from: 1 | -1, z: readonly [number, number]) => {
    const curve: Curve<Vector3> = new Turn(each, from, z)
    const last = path.curves.at(-1)
    if (last) line(last.getPoint(1), curve.getPoint(0))
    path.add(curve)
  }
  line(new Vector3(outer.x - outer.radius, -2.4, FRONT_Z), new Vector3(outer.x - outer.radius, 0, FRONT_Z))
  turn(outer, -1, [FRONT_Z, FRONT_Z])
  turn(lower, 1, [FRONT_Z, FRONT_Z])
  turn(inner, -1, [FRONT_Z, BACK_Z])
  const last = path.curves.at(-1)?.getPoint(1)
  if (last) line(last, new Vector3(last.x, -3, BACK_Z))
  return new TubeGeometry(path, 120, WIRE_MM, 8)
}
