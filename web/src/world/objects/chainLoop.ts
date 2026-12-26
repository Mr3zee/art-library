import { Matrix4, TorusGeometry, type BufferGeometry, type InstancedMesh } from 'three'
import { SolidBuilder } from './SolidBuilder.ts'

/** The usual distance between two links. The loop has complete links only, so the real distance is a little different. */
const LINK_MM = 5.4
const WIRE_MM = 0.6
/** Half of the width of a link, to the middle of its wire. */
const HALF_MM = 1.9
/** From the middle of a link to the middle of each round end. */
const END_MM = 1.42

/** A closed chain around two wheels, one above the other. The middle of the lower wheel is the origin. */
export interface ChainLoop {
  /** From the middle of a wheel to the middle of the chain on it. */
  radius: number
  /** Between the middles of the wheels. */
  high: number
}

export const lengthOf = ({ radius, high }: ChainLoop) => 2 * high + 2 * Math.PI * radius

/** The number of the links. It is even, because each link is a quarter turn from the next one. */
export const countLinks = (loop: ChainLoop) => 2 * Math.round(lengthOf(loop) / LINK_MM / 2)

/** The place on the chain at a distance from the left side of the lower wheel, clockwise, and the angle of the chain there: 0 goes up. */
export function placeOnLoop({ radius, high }: ChainLoop, distance: number): { x: number; y: number; angle: number } {
  const half = Math.PI * radius
  const all = 2 * high + 2 * half
  const way = ((distance % all) + all) % all
  if (way < high) return { x: -radius, y: way, angle: 0 }
  if (way < high + half) {
    const turn = (way - high) / radius
    return { x: -Math.cos(turn) * radius, y: high + Math.sin(turn) * radius, angle: -turn }
  }
  if (way < 2 * high + half) return { x: radius, y: 2 * high + half - way, angle: Math.PI }
  const turn = (way - 2 * high - half) / radius
  return { x: Math.cos(turn) * radius, y: -Math.sin(turn) * radius, angle: Math.PI - turn }
}

/** A link has two straight sides and two round ends. All corners of its form are in the ends, so the few that it has are enough. */
export function buildLink(isSmall: boolean): BufferGeometry {
  const ofEnd = isSmall ? 4 : 6
  const around = 2 * (ofEnd + 1)
  const wire = new TorusGeometry(HALF_MM, WIRE_MM, 4, around)
  const [place, normal] = [wire.getAttribute('position'), wire.getAttribute('normal')]
  for (let index = 0; index < place.count; index++) {
    const step = index % (around + 1) % around
    const side = step <= ofEnd ? 1 : -1
    const angle = ((step <= ofEnd ? step : step - 1) / ofEnd) * Math.PI
    const reach = Math.hypot(place.getX(index), place.getY(index))
    const out = Math.hypot(normal.getX(index), normal.getY(index)) * Math.sign(reach - HALF_MM + 1e-6)
    place.setXY(index, Math.cos(angle) * reach, Math.sin(angle) * reach + side * END_MM)
    normal.setXY(index, Math.cos(angle) * out, Math.sin(angle) * out)
  }
  const link = new SolidBuilder()
  link.add(wire, new Matrix4())
  return link.build()
}

const QUARTER = new Matrix4().makeRotationY(Math.PI / 2)
const link = new Matrix4()
const turn = new Matrix4()

/** Puts all links on their places. @param shift how far the chain went, clockwise */
export function layLinks(chain: InstancedMesh, loop: ChainLoop, shift: number) {
  const step = lengthOf(loop) / chain.count
  for (let index = 0; index < chain.count; index++) {
    const { x, y, angle } = placeOnLoop(loop, index * step + shift)
    link.makeTranslation(x, y, 0).multiply(turn.makeRotationZ(angle))
    if (index % 2 === 1) link.multiply(QUARTER)
    chain.setMatrixAt(index, link)
  }
  chain.instanceMatrix.needsUpdate = true
}
