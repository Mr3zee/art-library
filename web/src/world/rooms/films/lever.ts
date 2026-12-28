import { Box3, BufferGeometry, CylinderGeometry, Group, Mesh, TorusGeometry, Vector3 } from 'three'
import type { LeverBuilder } from '../../objects/LeverObject.ts'
import { leverOf, MAX_ANGLE } from '../../objects/LeverObject.ts'
import { addScrew, at, facing, lying } from '../../objects/parts.ts'
import { castFrom, shareShadow } from '../../objects/plainShadow.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { AROUND, FilmPrint, FIRST_HOLE, foldedFilm, HOLE_ROWS, slotHeight, type FilmWay } from './foldedFilm.ts'
import { hoop, softPlate } from './forms.ts'
import { CART_LEVER_OUT_MM, LEVER_BELOW_MM, LEVER_OUT_MM } from './layout.ts'
import { paintOf } from './paints.ts'

/** The chrome plate behind it stands out by 3 mm at each side. */
const PLATE = { width: 46, below: LEVER_BELOW_MM - 3, above: 64 }
/** The axis of the crank, from the left end of the plate and from the axis of the lever. */
const HUB = { x: 23, y: -10 }
/** The window of the counter: a drum with the numbers of the shelves turns in it, and only this one number is in the window. So it is large enough to read across the room. */
const COUNTER = { y: -58, width: 36, size: 22, drum: { radius: 16, half: 0.8 } }
/** The film touches the sprocket. Its loop goes up in front of the plate and behind it. */
const SPROCKET = { y: 14, z: 0.4, radius: 7, teeth: 12 }
const FILM = { left: 5, width: 14, front: SPROCKET.z + SPROCKET.radius + 0.25, back: SPROCKET.z - SPROCKET.radius - 0.9 }
/** The two ends of the loop turn into the cabinet over bars this far below the upper end. */
const TURNS = { high: 26, low: 74 }
const BAR = { radius: 2.8, half: 12.4 }
/** The shadow of the plates and of the crank leaves out details that are smaller than this. */
const SHADOW_CELL = 2
/** The rod of the pointer, and the half of the length of the collar on it. */
const RAIL = { x: 37.2, z: -5.4, radius: 1.3, collar: 4.4 }

/**
 * The lever of the films: a crank turns a sprocket, and the sprocket moves a loop of film. Both ends of the loop go over a bar at 45 degrees
 * and through a slot into the cabinet, where the film moves the boards. A bracket holds the plate at the side of the cabinet.
 */
const buildFilmLever: LeverBuilder = (materials, way, size, area) => {
  const isSmall = area === 'cart'
  const out = (isSmall ? CART_LEVER_OUT_MM : LEVER_OUT_MM) / size
  const segments = isSmall ? 18 : 32
  const chrome = new SolidBuilder()
  const petrol = new SolidBuilder()
  const ivory = new SolidBuilder()
  const brass = new SolidBuilder()
  const { width, below, above } = PLATE

  chrome.plate({ x: -3, y: -below - 3, z: -6, width: width + 6, height: below + above + 6, depth: 4, bevel: 1.4, round: 11, corners: 12, crown: 0.04 })
  petrol.add(softPlate({ width, height: below + above, depth: 5, bevel: 1.6, round: 8 }), at(0, -below, -3))
  petrol.add(softPlate({ width: 35, height: way - above - 6, depth: 3, bevel: 1, round: 5 }), at(-0.5, above - 6, -11.4))
  // The film leaves the front of the plate through this opening.
  petrol.add(softPlate({ width: FILM.width + 3, height: 19, depth: 0.12, bevel: 0.05, round: 1.6, corners: 6, steps: 1 }), at(FILM.left - 1.5, 4.5, 2), 0.1)
  for (const x of [5.5, width - 5.5]) for (const y of [57, -77.5]) addScrew(chrome, x, y, 2, 2.4, x + y)

  // The scale: a wedge of marks on an ivory strip. The marks get longer to the end of the library.
  const marks = { bottom: 72, height: way - 91 }
  ivory.add(softPlate({ width: 8, height: way - 82, depth: 4.4, bevel: 0.7, round: 2.6, corners: 8, steps: 3 }), at(23.5, 68, -8.6))
  const count = isSmall ? 12 : 24
  for (let mark = 0; mark <= count; mark++) ivory.block({ x: 24.6, y: marks.bottom + (mark * marks.height) / count, z: -4.4, width: 1.2 + 4.4 * (1 - mark / count), height: 0.7, depth: 0.25, bevel: 0.05, grain: 'x', seed: 5, tint: 0.12 })

  const fold = { left: FILM.left, width: FILM.width, bar: BAR.radius, end: -out + 1.5 }
  const loop = {
    front: { ...fold, z: FILM.front, turn: way - TURNS.high, side: 1, axis: { y: SPROCKET.y, radius: SPROCKET.radius + 0.25 } },
    // The back of the loop goes in front of its bar, or it would touch the wall plate. It ends at the sprocket, behind the plate.
    back: { ...fold, z: FILM.back, turn: way - TURNS.low, side: -1, axis: { y: SPROCKET.y, radius: 0 } },
  } as const satisfies Record<string, FilmWay>
  const ways = [loop.front, loop.back]
  const print = new FilmPrint(ways, ways.map((each) => foldedFilm(each, isSmall ? 0.6 : 1)))
  for (const each of Object.values(loop)) {
    const { turn, z, side } = each
    const middle = { x: FILM.left + FILM.width / 2, z: z - side * BAR.radius }
    // The bar with a stud at each end, which holds it on the plate behind it.
    chrome.add(turned([[0, -BAR.half], [BAR.radius - 1, -BAR.half], [BAR.radius - 0.5, -BAR.half + 0.6], [BAR.radius - 0.5, BAR.half - 0.6], [BAR.radius - 1, BAR.half], [0, BAR.half]], segments, 2), at(middle.x, turn, middle.z).multiply(at(0, 0, 0).makeRotationZ(Math.PI / 4)))
    for (const end of [-1, 1]) {
      const reach = end * (BAR.half - 1.3) * Math.SQRT1_2
      const long = middle.z + 8.4
      chrome.add(turned([[2.4, 0], [2.2, 0.8], [1.3, 1.2], [1.3, long], [0, long]], 20, 1), facing(middle.x - reach, turn + reach, -8.4))
    }
    // The mouth of the slot at the side of the furniture.
    const slot = { y: slotHeight(each), z: z - 2 * side * BAR.radius }
    chrome.add(softPlate({ width: 9, height: 22, depth: 3, bevel: 0.9, round: 2.4, corners: 8, steps: 4 }), at(-out, slot.y - 11, slot.z + 4.5).multiply(at(0, 0, 0).makeRotationY(Math.PI / 2)))
    petrol.add(softPlate({ width: 2.4, height: FILM.width + 1.6, depth: 0.1, bevel: 0.04, round: 1, corners: 5, steps: 1 }), at(-out + 3, slot.y - FILM.width / 2 - 0.8, slot.z + 1.2).multiply(at(0, 0, 0).makeRotationY(Math.PI / 2)), 0.08)
  }
  // The guide covers the lower end of the visible film.
  chrome.add(softPlate({ width: 19.2, height: 6, depth: 1.8, bevel: 0.7, round: 1.8, corners: 8, steps: 4 }), at(2.4, 22, 8.6))
  for (const x of [3.6, 20.4]) chrome.add(turned([[1.1, 0], [1.1, 7], [0, 7]], 20, 1), facing(x, 25, 2))

  if (isSmall) {
    // Two brass clamps around the post of the trolley.
    const [inner, outer] = [6.7 / size, 8 / size]
    for (const y of [-24, 14]) {
      brass.add(turned([[inner, -5], [outer - 0.6, -5], [outer, -4.4], [outer, 4.4], [outer - 0.6, 5], [inner, 5], [inner, -5]], 64, 1), at(-out - 6.5 / size, y, 7 / size))
      // The lug goes from the ring behind the plate, and a screw holds it.
      brass.block({ x: -out - 1, y: y - 4, z: -9, width: out + 9, height: 8, depth: 3.4, bevel: 1, grain: 'x', seed: 6 })
      brass.block({ x: -out - 1.2, y: y - 4, z: -9, width: 3.4, height: 8, depth: 9 + 7 / size, bevel: 1, grain: 'z', seed: 6 })
    }
  } else {
    // A plate with four screws at the side of the cabinet, and two arms that carry the lever.
    chrome.block({ x: -out, y: -46, z: -56, width: 3.4, height: 82, depth: 52, bevel: 1.2, grain: 'y', seed: 6 })
    for (const y of [-38, 28]) for (const z of [-48, -26]) chrome.add(turned([[0, 0], [3.4, 0], [3, 1.4], [0, 1.9]].reverse() as [number, number][], 20, 1), at(-out + 3.4, y, z).multiply(at(0, 0, 0).makeRotationZ(-Math.PI / 2)))
    for (const y of [-34, 12]) {
      chrome.block({ x: -out + 0.5, y, z: -11, width: out + 8, height: 14, depth: 5, bevel: 1.3, grain: 'x', seed: 6, crown: 0.2 })
      addScrew(chrome, -out + 9, y + 7, -6, 2.6, y)
    }
  }

  // The sprocket. Its teeth are in the holes of the film.
  const sprocket = new SolidBuilder()
  sprocket.add(new CylinderGeometry(SPROCKET.radius, SPROCKET.radius, 15, 48), lying(0, 0, 0))
  // The first tooth is in the first hole of the front strip, and both go on together.
  const aroundFilm = SPROCKET.radius + 0.25
  for (const row of HOLE_ROWS(FILM.width)) for (let tooth = 0; tooth < SPROCKET.teeth; tooth++) {
    const angle = AROUND - FIRST_HOLE / aroundFilm - (tooth / SPROCKET.teeth) * Math.PI * 2
    sprocket.add(turned([[0.72, -0.4], [0.7, 0.5], [0.45, 1.05], [0, 1.2]], 10, 1), at(row - FILM.width / 2, 0, 0).multiply(at(0, 0, 0).makeRotationX(angle + Math.PI / 2)).multiply(at(0, SPROCKET.radius - 0.1, 0)))
  }
  const wheel = new Mesh(sprocket.build(), paintOf(materials, 'chrome'))
  wheel.position.set(FILM.left + 7, SPROCKET.y, SPROCKET.z)

  const arm = new SolidBuilder()
  arm.plate({ x: -5, y: -4.5, z: 0, width: 44, height: 9, depth: 3.4, bevel: 1.2, round: 4.4, corners: 12, crown: 0.05 })
  arm.add(turned([[8.4, -10], [8, -2.4], [7, 4.6], [5.8, 5.6], [0, 5.8]], segments, 2), facing(0, 0, 0))
  const ball = new SolidBuilder()
  ball.add(turned([[3.4, 0], [3.4, 3], [5, 5.4], [8.6, 10], [10, 16], [9.2, 21], [6, 24.4], [0, 25]], isSmall ? 36 : 64), facing(34, 0, 3))
  const crank = new Group()
  crank.position.set(HUB.x, HUB.y, 12.6)
  const hand = [new Mesh(arm.build(), paintOf(materials, 'chrome')), new Mesh(ball.build(), paintOf(materials, 'orange'))]
  crank.add(...hand)
  ivory.add(new TorusGeometry(17, 0.6, 8, isSmall ? 48 : 96), at(HUB.x, HUB.y, 2.2))

  // The pointer slides on a rod beside the scale. The rod stands in the edge of the plate, and a bracket on the long plate holds its upper end.
  const [rodFrom, rodTo] = [above + 1, way - 12]
  chrome.add(turned([[0, 0], [RAIL.radius, 0], [RAIL.radius, rodTo - rodFrom], [RAIL.radius - 0.4, rodTo - rodFrom + 0.4], [0, rodTo - rodFrom + 0.4]], 24, 1), at(RAIL.x, rodFrom, RAIL.z))
  chrome.add(softPlate({ width: 13, height: 2.4, depth: 5.4, bevel: 0.6, round: 1.1, corners: 6, steps: 3 }), at(RAIL.x + 2.4 - 13, way - 14.3, -8.8))
  const pointer = new SolidBuilder()
  pointer.add(turned([[RAIL.radius, -RAIL.collar], [2, -RAIL.collar], [2.5, 0.3 - RAIL.collar], [2.8, 0.9 - RAIL.collar], [2.8, RAIL.collar - 0.9], [2.5, RAIL.collar - 0.3], [2, RAIL.collar], [RAIL.radius, RAIL.collar]], 44, 3), at(RAIL.x, 0, RAIL.z))
  // The tip starts in the collar, so nothing of it stands out at the other side.
  pointer.add(turned([[2, 0], [1.9, 2.4], [0.5, 7], [0, 7.2]], 32, 2), at(RAIL.x, 0, RAIL.z).multiply(at(0, 0, 0).makeRotationZ(Math.PI / 2)))
  const arrow = new Mesh(pointer.build(), paintOf(materials, 'orange'))

  // The counter on its plate.
  const { radius, half } = COUNTER.drum
  const window = { width: COUNTER.width, height: 2 * radius * Math.sin(half) }
  const deep = radius * (1 - Math.cos(half))
  chrome.add(hoop({ width: window.width + 4, height: window.height + 4, depth: deep + 1.4, wall: 2.2, round: 2.6, bevel: 0.7 }), at(2, COUNTER.y - window.height / 2 - 2, 2))
  const flat = [new Mesh(ivory.build(), paintOf(materials, 'ivory')), ...(isSmall ? [new Mesh(brass.build(), materials.brass)] : []), wheel, arrow]
  // The film has a shadow on the plate and on the wall. The pictures on it don't need one of their own.
  const film = new Mesh(print.geometry, paintOf(materials, 'film'))
  castFrom(film, print.corners)
  const plates = [new Mesh(chrome.build(), paintOf(materials, 'chrome')), new Mesh(petrol.build(), paintOf(materials, 'petrol'))]
  shareShadow(plates, SHADOW_CELL)
  shareShadow(hand, SHADOW_CELL)
  return {
    parts: [...plates, crank, ...flat, film],
    flat: [...flat, ...plates.slice(1), ...hand.slice(1)],
    counter: { width: COUNTER.width, height: 2 * radius * half, size: COUNTER.size, drum: { ...COUNTER.drum, x: 4 + COUNTER.width / 2, y: COUNTER.y, z: 2.2 - radius * Math.cos(half) }, geometry: new BufferGeometry() },
    box: new Box3(new Vector3(-6, -below - 6, -8), new Vector3(68, above + 2, 40)),
    move: ({ tilt, position, share }) => {
      crank.rotation.z = tilt * MAX_ANGLE
      wheel.rotation.x = -position / ((SPROCKET.radius + 0.25) * size)
      // The front of the loop goes up with the boards, and its back comes down.
      print.move([position / size, -position / size])
      arrow.position.y = marks.bottom + marks.height * (1 - share)
    },
  }
}

export const lever = leverOf('bookcase', buildFilmLever)
export const cartLever = leverOf('cart', buildFilmLever)
