import { BufferGeometry, CircleGeometry, CylinderGeometry, Matrix4, PlaneGeometry, Shape, SphereGeometry, TorusGeometry } from 'three'
import { DESK } from '../deskPlan.ts'
import { addScrewOnTop } from './deskForm.ts'
import { nearTurned } from './nearTurned.ts'
import { at, facing } from './parts.ts'
import { extrude, tube } from './shapes.ts'
import { SolidBuilder } from './SolidBuilder.ts'

const { rail } = DESK

/** The end of the rail: a high part and a flat foot. The left foot is longer, because it carries the pulley. */
const BRACKET = { height: 3.4, foot: 15, long: 31, flat: 1.3 }
/** One side of the rail as [distance to its middle, y]: a flat strip on the wood, and a round bead on it for the shoe that runs there. */
const STRIP = [[rail.base, -0.05], [rail.base, 0.25], [4.7, 0.4]] as const
const BEAD_ON_STRIP = [[rail.bead, 0.4], [rail.bead, 0.8], [1.42, 1.15], [0.95, 1.52], [0, rail.height]] as const

const CORD = 0.55
/** The wheel is half in a slot of the foot. `groove` is the radius where the cord lies. The cord goes over the wheel and down through the slot. */
export const PULLEY = { x: -715, y: 2.3, groove: rail.cord - CORD - 2.3, radius: 4.3, width: 2.8, slot: { half: 4.6, depth: 2 } } as const
/** The cord goes through an eye here. The ball at the hook is too large for it, so the weight can't pull the hook away. */
const EYE = { from: -710, to: -708.4 }
/** The cord ends in the ball of the hook, so far before the middle of the ring. */
const BALL = { x: -2.9, radius: 0.9 }

/** The tooth turns around its low end. `down` is the angle, in radians, that takes all of it below the wood. */
export const TOOTH = { length: rail.catch.to - rail.catch.from, down: 0.37, z: 117.4, depth: 7.4 } as const
/** The brass plate of the catch is as high as the wood, so the shoe goes over it. */
const PLATE = { from: rail.catch.from - 11, to: rail.catch.to + 4, z: 115.9, depth: 10.4, top: 0.1 }

const DARK = 0.07
/** The reader sees these small parts from near, so they keep all their facets. `SolidBuilder` gives a ball or a ring only the ones for its size. */
const fine = (geometry: BufferGeometry) => new BufferGeometry().copy(geometry)
const lookingUp = (x: number, y: number, z: number) => at(x, y, z).multiply(new Matrix4().makeRotationX(-Math.PI / 2))

/** The rail along the desk top. A bracket with a screw holds each of its ends, and the high part of the bracket stops what runs on the rail. */
export function addRail(brass: SolidBuilder) {
  const { left, right, z, base, stop } = rail
  // Two pieces: the collision check sees each one as solid from its front to its back.
  for (const side of [STRIP, BEAD_ON_STRIP]) {
    const front = side.map(([away, y]) => [z + away, y] as const)
    const back = side.filter(([away]) => away > 0).map(([away, y]) => [z - away, y] as const)
    brass.molding([...front, ...back.reverse()], left - stop, right + stop, 887)
  }
  const wide = 2 * base + 3
  for (const [end, side, foot] of [[left, -1, BRACKET.long], [right, 1, BRACKET.foot]] as const) {
    const [high, flat] = [end + (side * stop) / 2, end + side * (stop + foot / 2 - 1)]
    brass.block({ x: high - stop / 2, y: 0, z: z - wide / 2, width: stop, height: BRACKET.height, depth: wide, bevel: 1.4, grain: 'z', seed: 889, crown: 0.3 })
    brass.block({ x: flat - foot / 2, y: 0, z: z - wide / 2, width: foot, height: BRACKET.flat, depth: wide, bevel: 0.5, grain: 'z', seed: 889, crown: 0.3 })
    addScrewOnTop(brass, end + side * (stop + foot - 7.5), BRACKET.flat, z, 2.2, 0.6)
  }
  addPulleyFrame(brass)
  addCatchPlate(brass)
}

/** The slot in the foot, the two cheeks with the axle of the wheel, and the eye for the cord. */
function addPulleyFrame(brass: SolidBuilder) {
  const { x, y, slot } = PULLEY
  const { z, cord } = rail
  brass.add(new PlaneGeometry(2 * slot.half, 2 * slot.depth), lookingUp(x, BRACKET.flat + 0.02, z), DARK)
  const cheek = new Shape().moveTo(-1.7, BRACKET.flat - 0.3).lineTo(1.7, BRACKET.flat - 0.3).lineTo(1.3, y).absarc(0, y, 1.3, 0, Math.PI, false).closePath()
  for (const side of [-1, 1]) {
    const middle = z + side * (slot.depth + 0.8)
    brass.add(extrude(cheek, 1.2, 0.15, 2, 14), at(x, 0, middle - 0.6), 1, 893)
    if (side > 0) brass.add(nearTurned([[0.9, 0], [0.82, 0.3], [0.5, 0.5], [0, 0.58]], 4), facing(x, y, middle + 0.58))
  }
  const post = new Shape().moveTo(-1.9, BRACKET.height - 1).lineTo(1.9, BRACKET.height - 1).lineTo(1.9, cord).absarc(0, cord, 1.9, 0, Math.PI, false).closePath()
  brass.add(extrude(post, EYE.to - EYE.from, 0.25, 2, 14), at(EYE.to, 0, z).multiply(new Matrix4().makeRotationY(-Math.PI / 2)), 1, 895)
  brass.add(fine(new TorusGeometry(0.95, 0.35, 12, 32)), at(EYE.to, cord, z).multiply(new Matrix4().makeRotationY(Math.PI / 2)))
}

/** The flat plate around the slot of the tooth, with two screws. */
function addCatchPlate(brass: SolidBuilder) {
  const { from, to, z, depth, top } = PLATE
  brass.block({ x: from, y: top - 0.6, z, width: to - from, height: 0.6, depth, bevel: 0.04, grain: 'x', seed: 897, crown: 0.2, tint: 2.6 })
  brass.add(new PlaneGeometry(TOOTH.length + 1.6, TOOTH.depth + 0.6), lookingUp(rail.catch.from + TOOTH.length / 2 + 0.3, top + 0.01, TOOTH.z + TOOTH.depth / 2), DARK)
  for (const [away, turn] of [[2.6, 0.5], [7.8, -0.4]] as const) {
    const screw = lookingUp(from + 5.2, top + 0.01, z + away)
    brass.add(new CircleGeometry(1.6, 24), screw, 0.35)
    brass.add(new CircleGeometry(1.45, 24), screw.clone().multiply(at(0, 0, 0.005)), 0.95)
    brass.add(new PlaneGeometry(2.6, 0.45), screw.clone().multiply(at(0, 0, 0.01)).multiply(new Matrix4().makeRotationZ(turn)), 0.12)
  }
}

/** The tooth of the catch. Its low end is the origin. Its face is an arc around this end, so it never rubs on the shoe when it moves. */
export function buildTooth(): BufferGeometry {
  // The wide round of its edges catches the light of the lamp, as the lip of the shoe does.
  const bevel = 1.1
  const radius = TOOTH.length - bevel
  const [top, bottom] = [0.243, -0.12]
  const side = new Shape().moveTo(bevel, -1.1).lineTo(radius * Math.cos(top), radius * Math.sin(top)).absarc(0, 0, radius, top, bottom, true).lineTo(bevel, radius * Math.sin(bottom) - 0.4).closePath()
  const brass = new SolidBuilder()
  brass.add(extrude(side, TOOTH.depth, bevel, 5, 8), at(0, 0, TOOTH.z), 1.25, 899)
  return brass.build()
}

/** The wheel with five holes, which show that it turns. Its middle is the origin, and its axle goes along Z. */
export function buildWheel(): BufferGeometry {
  const { groove, radius, width } = PULLEY
  const brass = new SolidBuilder()
  const [low, high] = [-width / 2, width / 2]
  brass.add(nearTurned([
    [0, low], [radius - 0.3, low], [radius, low + 0.25], [radius, low + 0.5], [groove, -0.4], [groove, 0.4], [radius, high - 0.5], [radius, high - 0.25], [radius - 0.3, high],
    [groove + 0.1, high], [groove - 0.2, high - 0.4], [1.4, high - 0.4], [1.2, high], [0, high],
  ], 3), facing(0, 0, 0))
  for (let hole = 0; hole < 5; hole++) {
    const angle = (hole * Math.PI * 2) / 5
    brass.add(new CircleGeometry(0.62, 24), at(2.15 * Math.cos(angle), 2.15 * Math.sin(angle), high - 0.37), DARK)
  }
  return brass.build()
}

/** The end of the cord over the wheel and down through the slot. */
export function buildCordOnWheel(): BufferGeometry {
  const reach = PULLEY.groove + CORD
  const around = Array.from({ length: 7 }, (_, step) => {
    const angle = Math.PI / 2 + (step * Math.PI) / 12
    return [Math.cos(angle) * reach, Math.sin(angle) * reach, 0] as const
  })
  return tube([...around, [-reach, BRACKET.flat - PULLEY.y + 0.05, 0]], CORD, 3, 8)
}

/** One millimeter of the cord, from the wheel to the right. */
export const buildCord = (): BufferGeometry => new CylinderGeometry(CORD, CORD, 1, 8, 1, true).rotateZ(Math.PI / 2).translate(0.5, 0, 0)

/** One millimeter of the soft shadow of the cord. The lamp is high and in front, so the shadow is behind the rail. */
export function buildCordShade(): BufferGeometry {
  const shade = new PlaneGeometry(1, 4.4).rotateX(-Math.PI / 2).translate(0.5, 0, 0)
  const uv = shade.getAttribute('uv')
  for (let index = 0; index < uv.count; index++) uv.setX(index, 0.5)
  return shade
}

/** The hook with its ball. The middle of the ring that it holds is the origin. */
export function buildHook(): BufferGeometry {
  const brass = new SolidBuilder()
  brass.add(fine(new SphereGeometry(BALL.radius, 24, 16)), at(BALL.x, 0, 0))
  // The wire goes in front of the ring, through it, and back behind it.
  brass.add(tube([[BALL.x, 0, 0.1], [-2.2, 0, 0.75], [-1.3, 0, 0.95], [-0.7, 0, 0.4], [-0.75, 0, -0.45], [-1.3, 0, -0.9], [-2, 0, -0.95]], 0.34, 6, 12), new Matrix4())
  return brass.build()
}
/** The cord goes so far, from the wheel to the ball. @param hook the place of the hook on the desk */
export const cordTo = (hook: number): number => hook + BALL.x - PULLEY.x

/** The ring on what runs on the rail. @param left its left end. The ring is `rail.ring` before it, at the height of the cord */
export function addRing(brass: SolidBuilder, left: number, bottom: number, y: number, z: number) {
  const lug = new Shape().moveTo(-2.4, bottom).lineTo(2.4, bottom).lineTo(1.9, y).absarc(0, y, 1.9, 0, Math.PI, false).closePath()
  brass.add(extrude(lug, 1.25, 0.2, 2, 14), at(left + 1.25, 0, z).multiply(new Matrix4().makeRotationY(-Math.PI / 2)), 1, 891)
  brass.add(fine(new TorusGeometry(1.7, 0.4, 12, 40)), at(left - rail.ring, y, z))
}
