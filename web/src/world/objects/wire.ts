import { CylinderGeometry, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { at } from './parts.ts'
import type { SolidBuilder } from './SolidBuilder.ts'

type Point = readonly [x: number, y: number, z: number]

const AROUND = 10
const UP = new Vector3(0, 1, 0)

export interface WirePiece {
  from: Vector3
  to: Vector3
}

/** The tile of the brass in millimeters, in the texture coordinates before `SolidBuilder.add`. */
const TILE = { along: 130, around: 65 }

/** A round rod without ends. The lines of the brush go along it. Around it, the light on a thin rod would break into a row of dots. */
export function addRod(target: SolidBuilder, from: Vector3, to: Vector3, radius: number, seed = 0) {
  const way = to.clone().sub(from)
  const length = way.length()
  const rod = new CylinderGeometry(radius, radius, length, AROUND, 1, true)
  const uv = rod.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setXY(index, (uv.getY(index) * length) / TILE.along, (uv.getX(index) * 2 * Math.PI * radius) / TILE.around)
  target.add(rod, new Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(UP, way.normalize()), new Vector3(1, 1, 1)), 1, seed)
}

/** The straight pieces of a wire. Each corner between them is a round bend that begins `bend` before the corner. */
export function straightsOf(points: readonly Point[], bend: number): WirePiece[] {
  return points.slice(1).map((end, index) => {
    const [from, to] = [new Vector3(...(points[index] ?? end)), new Vector3(...end)]
    const way = to.clone().sub(from).normalize()
    return { from: from.addScaledVector(way, index === 0 ? 0 : bend), to: to.addScaledVector(way, index === points.length - 2 ? 0 : -bend) }
  })
}

/** Adds a round wire that goes through some points. Its pieces meet in the same circle, so there is no gap. Each corner is a right angle. */
export function addWire(target: SolidBuilder, points: readonly Point[], radius: number, bend = 0) {
  const pieces = straightsOf(points, bend)
  pieces.forEach(({ from, to }, index) => {
    const way = to.clone().sub(from).normalize()
    addRod(target, from, to, radius, index)
    const next = pieces[index + 1]
    if (!next || bend === 0) return
    const turned = next.to.clone().sub(next.from).normalize()
    // The bend goes around a point beside both pieces. A torus begins at its X axis and goes to its Y axis.
    const outward = turned.clone().negate()
    const middle = to.clone().addScaledVector(turned, bend)
    const axis = outward.clone().cross(way)
    target.add(new TorusGeometry(bend, radius, AROUND, 5, Math.PI / 2), new Matrix4().makeBasis(outward, way, axis).setPosition(middle), 1, index)
  })
  for (const end of [points[0], points.at(-1)]) if (end) target.add(new SphereGeometry(radius, AROUND, 4), at(...end))
}

/** The drop of solder where two wires cross. */
export function addSolder(target: SolidBuilder, points: readonly Point[], radius: number) {
  for (const point of points) target.add(new SphereGeometry(radius, AROUND, 6), at(...point), 0.94)
}
