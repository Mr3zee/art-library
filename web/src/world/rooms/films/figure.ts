import { CylinderGeometry, Matrix4 } from 'three'
import { addBase, addName, board, FLOOR, type FigureForm } from '../../figures/figureForms.ts'
import { rimPart } from '../../figures/figurePicture.ts'
import { PaintedBuilder } from '../../figures/PaintedBuilder.ts'
import { addKnob, at, facing } from '../../objects/parts.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { withoutBack } from '../../objects/withoutBack.ts'
import { REEL, ROLLER, TOOTHED } from './filmWay.ts'
import { drilledDisc, softPlate } from './forms.ts'
import { addBody, ARMS, FRONT, Parts } from './projector.ts'

const CABINET = { width: 110, depth: 38, height: 65, legs: 8, floor: 22, wall: 3 } as const
/** The real projector has the scale 1 on its table, and its feet are at Y = 0. */
const SMALL = 0.186
const CAN = { radius: 17.6, width: 4.5, z: -19.2 } as const
/** The front of the drawers, from the lower to the upper edge. */
const DRAWER = { y: 11.6, height: 9.4, width: 24.7, pitch: 25.8 } as const

/** A cabinet of walnut with a row of film cans and four drawers, and the projector of the film room on it. */
export function buildFigure(): FigureForm {
  const [oak, walnut, brass, painted] = [new SolidBuilder(), new SolidBuilder(), new SolidBuilder(), new PaintedBuilder()]
  addBase(oak, 22)
  const { width, depth, height, legs, floor, wall } = CABINET
  const add = (...block: Parameters<typeof board>) => { walnut.block(board(...block)) }
  // The legs stand out a little.
  for (const side of [-1, 1]) for (const z of [-7, -31]) walnut.add(new CylinderGeometry(2.6, 1.5, 9, 16), at(side * 46, FLOOR + 4.4, z).multiply(new Matrix4().makeRotationZ(side * 0.16)), 0.95, 5)
  add(-width / 2, FLOOR + legs, -depth, width, 3, depth)
  add(-width / 2, FLOOR + floor, -depth, width, 2.6, depth)
  add(-width / 2 - 1, FLOOR + height - 4, -depth - 1, width + 2, 4, depth + 2, { bevel: 1.6 })
  for (const x of [-width / 2, width / 2 - wall]) add(x, FLOOR + legs, -depth, wall, height - legs - 3, depth - 1)
  painted.with('inside').block({ x: 1 - width / 2, y: FLOOR + legs + 1, z: -depth, width: width - 2, height: height - legs - 4, depth: 2, bevel: 0.1, grain: 'x', seed: 1 })
  for (let index = 0; index < 4; index++) {
    const x = (index - 1.5) * DRAWER.pitch
    painted.with(index === 3 ? 'orange' : 'drawer').plate({ x: x - DRAWER.width / 2, y: FLOOR + DRAWER.y, z: -4, width: DRAWER.width, height: DRAWER.height, depth: 3.4, bevel: 0.5, round: 0.9 })
    addKnob(brass, x, FLOOR + DRAWER.y + DRAWER.height / 2, -0.7, 1.7)
  }
  const [left, count] = [wall + 1.4 - width / 2, Math.floor((width - 2 * wall - 2) / (CAN.width + 0.2))]
  for (let index = 0; index < count; index++) addFilmCan(painted, index, left + (index + 0.5) * ((width - 2 * wall - 2.8) / count))
  addProjector(painted, at(-1, FLOOR + height, 0).multiply(new Matrix4().makeScale(SMALL, SMALL, SMALL)))
  addName(painted, 'films', 'filmName')
  return { oak: withoutBack(oak.build()), walnut: withoutBack(walnut.build()), brass: withoutBack(brass.build()), painted: withoutBack(painted.build()) }
}

/** A round can that stands on its rim. The reader sees the rim with its paper band. */
function addFilmCan(painted: PaintedBuilder, index: number, x: number) {
  const { radius, width, z } = CAN
  const y = FLOOR + CABINET.floor + 2.6
  painted.with('steel').add(new CylinderGeometry(radius, radius, width, 40), at(x, y + radius, z).multiply(new Matrix4().makeRotationZ(Math.PI / 2)), 0.7)
  const high = radius * 1.72
  painted.front({ x, y: y + radius - high / 2, z: z + Math.sqrt(radius ** 2 - (high / 2) ** 2) + 0.12, width, height: high, proud: radius - Math.sqrt(radius ** 2 - (high / 2) ** 2), round: 'y' }, rimPart(index * 7))
}

/** The body of the real projector, and reels with fewer edges: at this size, nobody sees more. */
function addProjector(painted: PaintedBuilder, place: Matrix4) {
  // The table with its cans, the reels, and the film are no parts of the figure. Each other part of the projector needs a color here.
  const paints = { sage: 'sage', graphite: 'graphite', dark: 'black', tube: 'black', steel: 'steel', ivory: 'ivory', orange: 'orange', glass: 'glass' } as const satisfies Record<Exclude<keyof Parts, 'wood' | 'brass' | 'film' | 'rolls' | 'discs' | 'plain'>, string>
  const parts = Object.assign(new Parts(), Object.fromEntries(Object.entries(paints).map(([name, paint]) => [name, painted.with(paint)])))
  addBody(parts, place)
  REEL.places.forEach(([x, y], index) => {
    const [fromX, fromY] = ARMS[index] ?? ARMS[0]
    const arm = softPlate({ width: 22, height: Math.hypot(x - fromX, y - fromY) + 22, depth: 9, round: 11, bevel: 2.6, corners: 5, steps: 2 }).translate(-11, -11, -9)
    painted.with('sage').add(arm, place.clone().multiply(at(fromX, fromY, FRONT - 12)).multiply(new Matrix4().makeRotationZ(-Math.atan2(x - fromX, y - fromY))))
    const { radius } = REEL
    const reel = place.clone().multiply(at(x, y, FRONT + 19.4)).multiply(new Matrix4().makeRotationZ(index === 0 ? 0.2 : -0.5))
    const holes = { reach: radius * 0.6, radius: radius * 0.255, first: 0.31, step: (Math.PI * 2) / 5, count: 5 }
    painted.with('reel').add(drilledDisc({ radius, inner: 7.4, depth: 3, holes, bevel: 1, crown: 0.22, parts: 14, around: 40 }), reel)
    painted.with('film').add(new CylinderGeometry(radius * (REEL.film[index] ?? 0.5), radius * (REEL.film[index] ?? 0.5), 14, 32), reel.clone().multiply(facing(0, 0, -8)))
    painted.with('steel').add(new CylinderGeometry(9, 9, 34, 16), reel.clone().multiply(facing(0, 0, -11)))
    painted.with('black').add(new CylinderGeometry(3.6, 3.6, 2, 12), reel.clone().multiply(facing(0, 0, 6.4)))
  })
  // The wheels and the rollers on the front, without the film between them.
  for (const [paint, radius, places] of [['steel', TOOTHED.radius, TOOTHED.places], ['black', ROLLER.radius, [...ROLLER.guides, ...ROLLER.pressers]]] as const) {
    for (const [x, y] of places) painted.with(paint).add(new CylinderGeometry(radius * 0.86, radius, 18, 20), place.clone().multiply(facing(x, y, FRONT + 11)))
  }
}
