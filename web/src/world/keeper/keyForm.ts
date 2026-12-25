import { Matrix4, Shape, SphereGeometry, TorusGeometry, type BufferGeometry } from 'three'
import { at } from '../objects/parts.ts'
import { extrude } from '../objects/shapes.ts'
import { SolidBuilder } from '../objects/SolidBuilder.ts'
import { turned } from '../objects/turned.ts'

/**
 * The form of the brass key, in millimeters. The shaft goes along X with its tip at the left, and its axis is the origin,
 * so a turn of the key is a turn around X. The bit hangs down.
 */
export const KEY = {
  length: 60,
  /** The largest distance of the metal from the axis, in the plane of the bow and across it. */
  bowHalf: 9.5,
  thickHalf: 2.9,
  /** The string goes around the outer end of the bow. This end is on the axis, so it stays there in a turn. */
  end: 28.6,
} as const

const TIP = -KEY.length / 2
/** Three rings make the bow. */
const BOW = { x: 20.4, away: 4.3, ring: 3.9, wire: 1.35 }
const BIT = { left: -25.6, width: 11.4, height: 9.4, thickness: 2.3 }

export function buildKey(): BufferGeometry {
  const brass = new SolidBuilder()
  // The profile goes along the shaft, from the tip to the bow.
  const shaft = [
    [0, TIP], [1, TIP + 0.15], [1.6, TIP + 0.9], [1.75, TIP + 2], [1.75, TIP + 3.4], [2.15, TIP + 3.9], [2.15, 4.4],
    [2.5, 4.7], [2.8, 5.4], [2.5, 6.1], [2.1, 6.5], [2.1, 7.1], [2.9, 7.7], [2.9, 8.5], [2.1, 9], [1.8, 9.6], [2.1, 10.2], [2.7, 11], [2.7, 11.7], [2, 12.6], [1.7, 14.4], [1.9, 17.2], [0, 17.6],
  ] as const
  // The lathe turns around Y, and the shaft goes along X.
  brass.add(turned(shaft, 36, 3), new Matrix4().makeRotationZ(-Math.PI / 2))
  for (const angle of [0, 1.98, -1.98]) {
    brass.add(new TorusGeometry(BOW.ring, BOW.wire, 16, 48), at(BOW.x + BOW.away * Math.cos(angle), (BOW.away + (angle === 0 ? 0 : 0.2)) * Math.sin(angle), 0))
  }
  brass.add(new SphereGeometry(2.3, 24, 16).scale(1, 1, 0.75), at(BOW.x - 0.4, 0, 0))
  brass.add(extrude(bitOutline(), BIT.thickness, 0.35, 3), at(BIT.left, 0, -BIT.thickness / 2))
  return brass.build()
}

/** The bit goes down from the axis. The wards of the lock pass through its cuts. */
function bitOutline(): Shape {
  const { width, height } = BIT
  const shape = new Shape()
  shape.moveTo(0, -1)
  const cuts = [
    [0, -5.2], [2.5, -5.2], [2.5, -6.5], [0, -6.5], [0, -height],
    [3.4, -height], [3.4, -7.9], [4.7, -7.9], [4.7, -height],
    [7.4, -height], [7.4, -6.2], [8.7, -6.2], [8.7, -height],
    [width, -height], [width, -4.6], [9.3, -4.6], [9.3, -3.4], [width, -3.4], [width, -1],
  ] as const
  for (const [x, y] of cuts) shape.lineTo(x, y)
  shape.closePath()
  return shape
}

/** Two turns of the string around the wire of the bow. */
export function buildLoop(radius: number): BufferGeometry {
  const string = new SolidBuilder()
  for (const y of [-0.9, 0.9]) string.add(new TorusGeometry(BOW.wire + radius, radius, 10, 28).rotateX(Math.PI / 2), at(KEY.end, y * radius, 0))
  return string.build()
}

/** A strand of the string with the length 1 along Y. The key pulls it to its real length. */
export function buildStrand(radius: number): BufferGeometry {
  const string = new SolidBuilder()
  string.add(turned([[radius, 0], [radius, 1]], 10, 1), at(0, 0, 0))
  return string.build()
}

/** A small eyelet of brass in the tag, with its hole. */
export function buildEyelet(): BufferGeometry {
  const brass = new SolidBuilder()
  brass.add(new TorusGeometry(1.7, 0.55, 10, 28).scale(1, 1, 0.8), at(0, 0, 0.2))
  return brass.build()
}
