import { Box3, CylinderGeometry, Group, Mesh, TorusGeometry, Vector3 } from 'three'
import type { LeverBuilder } from '../../objects/LeverObject.ts'
import { leverOf, MAX_ANGLE } from '../../objects/LeverObject.ts'
import { addScrew, at, facing, lying } from '../../objects/parts.ts'
import { createPaper } from '../../objects/paperSheet.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { CART_LEVER_OUT_MM, LEVER_OUT_MM } from './layout.ts'
import { paintOf } from './paints.ts'

const PLATE = { width: 46, below: 64, above: 64 }
/** The axis of the crank, from the left end of the plate and from the axis of the lever. */
const HUB = { x: 23, y: -10 }
const COUNTER = { width: 38, height: 14 }
const FILM = { left: 5, width: 14, front: 7, back: -7.5 }
/** The distance of two holes, and of two frames. */
const HOLE_MM = 3.8
const FRAME_MM = 2 * HOLE_MM
/** The two ends of the loop turn into the cabinet this far below the upper end. */
const TURNS = { high: 26, low: 74 }

/**
 * The lever of the films: a crank turns a sprocket, and the sprocket moves a loop of film. Both ends of the loop go over a bar and through a slot
 * into the cabinet, where the film moves the boards. A bracket holds the plate at the side of the cabinet.
 */
const buildFilmLever: LeverBuilder = (materials, way, size, area) => {
  const isSmall = area === 'cart'
  const out = (isSmall ? CART_LEVER_OUT_MM : LEVER_OUT_MM) / size
  const segments = isSmall ? 18 : 32
  const chrome = new SolidBuilder()
  const petrol = new SolidBuilder()
  const ivory = new SolidBuilder()
  const film = new SolidBuilder()
  const brass = new SolidBuilder()
  const { width, below, above } = PLATE

  chrome.plate({ x: -3, y: -below - 3, z: -6, width: width + 6, height: below + above + 6, depth: 4, bevel: 1.4, round: 11 })
  petrol.plate({ x: 0, y: -below, z: -3, width, height: below + above, depth: 5, bevel: 1.6, round: 8 })
  petrol.plate({ x: -0.5, y: above - 6, z: -11.4, width: 35, height: way - above - 6, depth: 3, bevel: 1, round: 5 })
  for (const x of [5.5, width - 5.5]) for (const y of [57, -57.5]) addScrew(chrome, x, y, 2, 2.4, x + y)

  // The scale: marks on an ivory strip.
  const marks = { bottom: 72, height: way - 91 }
  ivory.plate({ x: 23.5, y: 68, z: -8.6, width: 8, height: way - 82, depth: 4.4, bevel: 0.7, round: 2.6, corners: 2 })
  for (let mark = 0; mark <= 16; mark++) ivory.block({ x: 24.4, y: marks.bottom + (mark * marks.height) / 16, z: -4.4, width: mark % 4 ? 2.6 : 4.8, height: 0.7, depth: 0.5, bevel: 0.1, grain: 'x', seed: 5, tint: 0.12 })

  const holes = new SolidBuilder()
  for (const [z, turn] of [[FILM.front, way - TURNS.high], [FILM.back, way - TURNS.low]] as const) {
    film.block({ x: FILM.left, y: 14, z, width: FILM.width, height: turn - 14, depth: 0.5, bevel: 0.1, grain: 'y', seed: 9 })
    // The film goes over the bar and to the left into its slot.
    film.block({ x: -out + 2, y: turn - 1, z: z - 0.8, width: out + FILM.left + 5, height: FILM.width, depth: 0.5, bevel: 0.1, grain: 'x', seed: 9 })
    chrome.add(new CylinderGeometry(2.8, 2.8, 24, segments), at(FILM.left + 7, turn + 5.6, z + 0.4).multiply(at(0, 0, 0).makeRotationZ(Math.PI / 4)))
    // The mouth of the slot at the side of the furniture.
    chrome.plate({ x: -out, y: turn - 5.5, z: z - 5, width: 5, height: 24, depth: 10, bevel: 1.2, round: 2, corners: 2 })
    // The frames and the holes move with the film. They end under the bar and behind the sprocket.
    if (z !== FILM.front) continue
    for (let y = 24; y < turn - 5; y += HOLE_MM) {
      for (const x of [1, FILM.width - 2.8]) holes.block({ x: FILM.left + x, y, z: z + 0.42, width: 1.8, height: 1.7, depth: 0.2, bevel: 0.05, grain: 'x', seed: 3 })
    }
    for (let y = 24; y < turn - 8; y += FRAME_MM) holes.block({ x: FILM.left + 4, y, z: z + 0.42, width: FILM.width - 8, height: 6, depth: 0.2, bevel: 0.05, grain: 'x', seed: 3, tint: 0.62 })
  }
  // The guide covers the lower end of the visible film.
  chrome.plate({ x: 3.4, y: 21, z: 8.6, width: 17.2, height: 6, depth: 1.8, bevel: 0.6, round: 1.6, corners: 2 })

  if (isSmall) {
    // Two brass clamps around the post of the trolley.
    for (const y of [-24, 14]) {
      brass.add(turned([[8.2 / size, -5], [9.6 / size, -4.4], [9.6 / size, 4.4], [8.2 / size, 5]], segments, 1), at(-out - 6.5 / size, y, 7 / size))
      brass.block({ x: -out, y: y - 4, z: -11, width: out + 5, height: 8, depth: 5, bevel: 1, grain: 'x', seed: 6 })
    }
  } else {
    // A plate with four screws at the side of the cabinet, and two arms that carry the lever.
    chrome.block({ x: -out, y: -46, z: -56, width: 3.4, height: 82, depth: 52, bevel: 0.8, grain: 'y', seed: 6 })
    for (const y of [-38, 28]) for (const z of [-48, -26]) brass.add(turned([[0, 0], [3.4, 0], [3, 1.4], [0, 1.9]].reverse() as [number, number][], 20, 1), at(-out + 3.4, y, z).multiply(at(0, 0, 0).makeRotationZ(-Math.PI / 2)))
    for (const y of [-34, 12]) {
      chrome.block({ x: -out + 0.5, y, z: -11, width: out + 8, height: 14, depth: 5, bevel: 1.3, grain: 'x', seed: 6, crown: 0.2 })
      addScrew(brass, -out + 9, y + 7, -6, 2.6, y)
    }
  }

  // The sprocket. Its teeth are in the holes of the film.
  const sprocket = new SolidBuilder()
  sprocket.add(new CylinderGeometry(7, 7, 15, segments), lying(0, 0, 0))
  for (const x of [-6.6, 6.6]) for (let tooth = 0; tooth < 12; tooth++) {
    const angle = (tooth / 12) * Math.PI * 2
    sprocket.block({ x: x - 0.45, y: Math.sin(angle) * 7.4 - 0.55, z: Math.cos(angle) * 7.4 - 0.55, width: 0.9, height: 1.1, depth: 1.1, bevel: 0.2, grain: 'x', seed: 4 })
  }
  const wheel = new Mesh(sprocket.build(), paintOf(materials, 'chrome'))
  wheel.position.set(FILM.left + 7, 14, 0.4)

  const arm = new SolidBuilder()
  arm.plate({ x: -5, y: -4.5, z: 0, width: 44, height: 9, depth: 3.4, bevel: 1.2, round: 4.4 })
  arm.add(turned([[8.4, -10], [8, -2.4], [7, 4.6], [5.8, 5.6], [0, 5.8]], segments, 2), facing(0, 0, 0))
  const ball = new SolidBuilder()
  ball.add(turned([[3.4, 0], [3.4, 3], [5, 5.4], [8.6, 10], [10, 16], [9.2, 21], [6, 24.4], [0, 25]], isSmall ? 24 : 48), facing(34, 0, 3))
  const crank = new Group()
  crank.position.set(HUB.x, HUB.y, 12.6)
  crank.add(new Mesh(arm.build(), paintOf(materials, 'chrome')), new Mesh(ball.build(), materials.hand))
  ivory.add(new TorusGeometry(17, 0.6, 8, isSmall ? 32 : 64), at(HUB.x, HUB.y, 2.2))

  const pointer = new SolidBuilder()
  pointer.add(turned([[0, -2.6], [3.4, -2.6], [3.6, -1.8], [1, 4.6], [0, 5.2]], 20, 1), at(37, 0, -5.4).multiply(at(0, 0, 0).makeRotationZ(Math.PI / 2)))
  pointer.block({ x: 34, y: -1.4, z: -9.6, width: 6, height: 2.8, depth: 3, bevel: 0.6, grain: 'x', seed: 8 })
  const arrow = new Mesh(pointer.build(), materials.hand)

  // The counter on its plate.
  chrome.plate({ x: 2, y: -52, z: 1.6, width: COUNTER.width + 4, height: COUNTER.height + 4, depth: 1.8, bevel: 0.8, round: 2.4, corners: 3 })
  const strip = new Mesh(holes.build(), paintOf(materials, 'ivory'))
  const flat = [new Mesh(ivory.build(), paintOf(materials, 'ivory')), new Mesh(film.build(), paintOf(materials, 'film')), new Mesh(brass.build(), materials.brass), strip, wheel, arrow]
  return {
    parts: [
      new Mesh(chrome.build(), paintOf(materials, 'chrome')), new Mesh(petrol.build(), paintOf(materials, 'petrol')), crank, ...flat,
    ],
    flat,
    counter: { ...COUNTER, geometry: createPaper(COUNTER.width, COUNTER.height, [0, 0, 0, 0]).translate(4 + COUNTER.width / 2, -50 + COUNTER.height, 3.7) },
    box: new Box3(new Vector3(-6, -below - 6, -8), new Vector3(68, above + 2, 40)),
    move: ({ tilt, position, share }) => {
      crank.rotation.z = tilt * MAX_ANGLE
      wheel.rotation.x = -position / (7 * size)
      // The film goes up with the boards. All frames look the same, so one of them is enough of a way.
      strip.position.y = ((((position / size) % FRAME_MM) + FRAME_MM) % FRAME_MM) - FRAME_MM / 2
      arrow.position.y = marks.bottom + marks.height * (1 - share)
    },
  }
}

export const lever = leverOf('bookcase', buildFilmLever)
export const cartLever = leverOf('cart', buildFilmLever)
