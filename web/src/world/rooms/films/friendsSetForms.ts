import { Box3, BoxGeometry, BufferGeometry, CircleGeometry, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Path, PlaneGeometry, Shape, Vector2, Vector3 } from 'three'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { addScrew, at, facing } from '../../objects/parts.ts'
import { shadowBox } from '../../objects/plainShadow.ts'
import { extrude } from '../../objects/shapes.ts'
import { GRAIN_TILE, hollow, SolidBuilder, type SolidPart } from '../../objects/SolidBuilder.ts'
import { turned } from '../../objects/turned.ts'
import { hoop, plain, softPlate } from './forms.ts'
import { CARTRIDGE, DIVIDER, FRONT_Z, GLASS, LETTER_WAITS, OPENING, placeX, RACK, SET, SLOT } from './friendsSetPlan.ts'
import { NAME } from './nameFit.ts'
import type { PartPiece } from '../../objects/PartsMesh.ts'

/** The bent strip around the set. */
const CASE = { wall: 5, round: 11, bevel: 1.6, corners: 7 } as const
const [SET_RIGHT, RACK_RIGHT] = [SET.left + SET.width, RACK.left + RACK.width]
const [SET_BACK, RACK_BACK] = [FRONT_Z - SET.depth, FRONT_Z - RACK.depth]
/** The walls beside the open row are low, so the first and the last name are free from the side too. */
const LOW_WALL = 24
/** A dark tone for the inside of a thing. */
const INSIDE = 0.07

/** The brass panel at the right of the glass. */
const PANEL = { left: -367, bottom: 14, width: 58, height: 72, depth: 2.4 } as const
export const REEL = { x: -326.5, y: 65, radius: 13, z: -25.6 } as const
export const LAMP = { x: -326.5, y: 43.6, radius: 3.2 } as const
export const KNOB = { x: -326.5, y: 26.4, z: FRONT_Z, radius: 8 } as const
const PANEL_FRONT = FRONT_Z + 0.6

export const PLATES = { friends: { x: RACK.left + 4, y: 0.7, width: 52, height: 8.6 }, letters: { x: RACK_RIGHT - 56, y: 0.7, width: 52, height: 8.6 } } as const
/** The thumb wheel stands upright in the front of the base, and a small part of it is outside. */
export const WHEEL = { x: (PLATES.friends.x + PLATES.friends.width + PLATES.letters.x) / 2, y: 1, z: FRONT_Z - 9, radius: 11, height: 8, ribs: 28 } as const

/** A triangle that looks back more than this is never in the view: the camera is always in front of the set. */
const AWAY = -0.72

/** Leaves out the triangles that look to the wall. The points stay, because the parts of the geometry count them. */
function withoutBack(geometry: BufferGeometry): BufferGeometry {
  const { index } = geometry
  if (!index) throw new Error('The form has no index.')
  const position = geometry.getAttribute('position')
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  const seen: number[] = []
  for (let first = 0; first < index.count; first += 3) {
    const corners = [index.getX(first), index.getX(first + 1), index.getX(first + 2)] as const
    for (const [at, corner] of [a, b, c].entries()) corner.fromBufferAttribute(position, corners[at as 0])
    if (b.sub(a).cross(c.sub(a)).normalize().z >= AWAY) seen.push(...corners)
  }
  return geometry.setIndex(seen)
}

/** The walnut of the set and the rack, and the plain boxes for its shadow. */
export function buildWood(): { form: BufferGeometry; casters: BufferGeometry[] } {
  const wood = new SolidBuilder()
  const body = SET.height - SET.feet
  wood.add(hollow(hoop({ width: SET.width, height: body, depth: SET.depth, ...CASE })), at(SET.left, SET.feet, SET_BACK), 1, 31)
  const inner = { x: SET.left + 3, y: SET.feet + 3, width: SET.width - 6, height: body - 6 }
  wood.block({ ...inner, z: SET_BACK + 1, depth: 2.4, bevel: 0.3, grain: 'x', seed: 32 })
  const { above } = CARTRIDGE
  const { wall, lid } = RACK
  // The base, whose front has the plates. The wheel comes out of its opening.
  const [open, shut] = [WHEEL.x - WHEEL.radius * 0.72, WHEEL.x + WHEEL.radius * 0.72]
  wood.block({ x: RACK.left, y: 0, z: RACK_BACK, width: RACK.width, height: above, depth: RACK.depth - 14, bevel: 0.6, grain: 'x', seed: 34 })
  for (const [left, right] of [[RACK.left, open], [shut, RACK_RIGHT]] as const) wood.block({ x: left, y: 0, z: FRONT_Z - 14, width: right - left, height: above, depth: 14, bevel: 0.6, grain: 'x', seed: 34 })
  wood.block({ x: open - 0.5, y: above - 0.8, z: FRONT_Z - 14, width: shut - open + 1, height: 0.8, depth: 14, bevel: 0.2, grain: 'x', seed: 34 })
  const deep = FRONT_Z - RACK.depth
  const closed = { z: deep, depth: DIVIDER.front - deep }
  for (const [index, x] of [RACK.left, RACK_RIGHT - wall].entries()) {
    wood.block({ x, y: above, ...closed, width: wall, height: RACK.height - lid - above, bevel: 0.6, grain: 'y', seed: 36 + index })
    wood.block({ x, y: above, z: DIVIDER.front, width: wall, height: LOW_WALL, depth: FRONT_Z - DIVIDER.front, bevel: 1, grain: 'z', seed: 38 + index })
  }
  wood.block({ x: RACK.left, y: RACK.height - lid, ...closed, width: RACK.width, height: lid, bevel: 0.9, grain: 'x', seed: 40 })
  wood.block({ x: RACK.left + wall, y: above, z: deep, width: RACK.width - 2 * wall, height: RACK.height - lid - above, depth: 3.4, bevel: 0.2, grain: 'x', seed: 41, tint: INSIDE })
  // The wall between the row and the closed half, with an opening at the second and at the ninth place.
  const edges = [RACK.left + wall, ...OPENING.places.flatMap((place) => [placeX(place) - OPENING.width / 2, placeX(place) + OPENING.width / 2]), RACK_RIGHT - wall]
  for (let edge = 0; edge < edges.length; edge += 2) {
    const [left = 0, right = 0] = edges.slice(edge, edge + 2)
    wood.block({ x: left, y: above, z: DIVIDER.back, width: right - left, height: RACK.height - lid - above, depth: DIVIDER.front - DIVIDER.back, bevel: 0.4, grain: 'y', seed: 42 + edge, tint: 0.7 })
  }
  const box = (x: number, y: number, z: number, width: number, height: number, depth: number) => shadowBox(new Box3(new Vector3(x, y, z), new Vector3(x + width, y + height, z + depth)).expandByScalar(-0.5))
  return {
    form: withoutBack(wood.build()),
    casters: [
      box(SET.left + 1, SET.feet, SET_BACK, SET.width - 2, body, SET.depth - 6),
      box(RACK.left, 0, RACK_BACK, RACK.width, above, RACK.depth - 14),
      box(RACK.left, above, RACK_BACK, RACK.width, RACK.height - above, DIVIDER.front - RACK_BACK - 1),
      ...[RACK.left, RACK_RIGHT - wall].map((x) => box(x, above, DIVIDER.front, wall, LOW_WALL, FRONT_Z - DIVIDER.front)),
    ],
  }
}

/** The points of an arc without its last one, so no point of an outline is there twice: the bevel would get a notch there. */
const arc = (x: number, y: number, radius: number, from: number, turn: number, parts: number) => Array.from({ length: parts }, (_, step) => {
  const angle = from + (turn * step) / parts
  return new Vector2(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius)
})

/** The flat front of a plate has one light. Its triangles are long and thin here, and the light of the bevel would go across the whole plate in them. */
function flatten(plate: BufferGeometry, front: number): BufferGeometry {
  const [position, normal] = [plate.getAttribute('position'), plate.getAttribute('normal')]
  for (let first = 0; first < position.count; first += 3) {
    const corners = [first, first + 1, first + 2]
    if (corners.every((corner) => Math.abs(position.getZ(corner) - front) < 1e-3)) for (const corner of corners) normal.setXYZ(corner, 0, 0, 1)
  }
  return plate
}

/** The brass panel with the slot and the round window. */
function buildPanel(): BufferGeometry {
  const { left, bottom, width, height, depth } = PANEL
  const [bevel, round, quarter] = [1, 6, Math.PI / 2]
  const inset = bevel + round
  const corners = [[left + width - inset, bottom + inset, -quarter], [left + width - inset, bottom + height - inset, 0], [left + inset, bottom + height - inset, quarter], [left + inset, bottom + inset, 2 * quarter]] as const
  const shape = new Shape(corners.flatMap(([x, y, from]) => [...arc(x, y, round, from, quarter, 6), new Vector2(x + Math.cos(from + quarter) * round, y + Math.sin(from + quarter) * round)]))
  const [slotLeft, slotRight, low, high] = [SLOT.x - SLOT.width / 2 - bevel, SLOT.x + SLOT.width / 2 + bevel, SLOT.bottom - bevel, SLOT.bottom + SLOT.height + bevel]
  shape.holes.push(new Path([[slotLeft, low], [slotLeft, high], [slotRight, high], [slotRight, low]].map(([x, y]) => new Vector2(x, y))))
  shape.holes.push(new Path(arc(REEL.x, REEL.y, REEL.radius + bevel, 0, -2 * Math.PI, 48)))
  // The builder softens each form that three.js extruded, so this one must not look like one.
  const plate = plain(flatten(extrude(shape, depth, bevel, 1), depth))
  const [position, uv] = [plate.getAttribute('position'), plate.getAttribute('uv')]
  // The marks of the brush go across the panel, in their real size: `SolidBuilder.add` makes the coordinates smaller.
  for (let index = 0; index < position.count; index++) uv.setXY(index, (position.getX(index) / GRAIN_TILE.length) * 10, (position.getY(index) / GRAIN_TILE.width) * 5)
  return plate
}

/** The tape in its holder. Both sides of it have a screw. */
export const TAPE_IN = { side: 5, foot: 1.3 } as const

/** The holder for a tape that the drawers and the shelves of the cabinet have, in the size of the rack: a plate, a low rim around the tape, and two screws. */
function addHolder(brass: SolidBuilder, { x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  const { side, foot } = TAPE_IN
  brass.add(softPlate({ width, height, depth: 0.9, bevel: 0.4, round: 1.8, corners: 4, steps: 2 }), at(x, y, FRONT_Z))
  brass.add(rimOf({ width: width - 2 * side + 1.2, height: height - 2 * foot + 1.2, round: 0.9, corners: 2, section: [[0, 0], [0, 1.2], [0.25, 1.5], [0.5, 1.5], [0.7, 1.2], [0.7, 0.6]] }), at(x + side - 0.6, y + foot - 0.6, FRONT_Z + 0.2))
  for (const [index, at] of [x + side / 2 - 0.1, x + width - side / 2 + 0.1].entries()) addScrew(brass, at, y + height / 2, FRONT_Z + 0.9, 1.25, index * 0.9 + 0.5)
}

/** Brass, and in a dark tone the inside of the slot. The thumb wheel is a part of its own. */
export function buildMetal(): { fixed: BufferGeometry; wheel: BufferGeometry } {
  const brass = new SolidBuilder()
  brass.add(hollow(buildPanel()), at(0, 0, PANEL_FRONT - PANEL.depth))
  for (const [x, y] of [[PANEL.left + 3.4, PANEL.bottom + 3.4], [PANEL.left + PANEL.width - 3.4, PANEL.bottom + 3.4], [PANEL.left + PANEL.width - 3.4, PANEL.bottom + PANEL.height - 3.4], [PANEL.left + 3.4, PANEL.bottom + PANEL.height - 3.4]] as const) addScrew(brass, x, y, PANEL_FRONT, 1.2, x + y)
  // A rim around each opening, and the dark line beside it where the rim lies on the panel.
  const edge = { width: SLOT.width + 3.2, height: SLOT.height + 3.2 }
  const line = { width: edge.width + 1.1, height: edge.height + 1.1 }
  brass.add(rimOf({ ...line, round: 2.4, corners: 3, section: [[0, 0.12], [1.2, 0.12]] }), at(SLOT.x - line.width / 2, SLOT.bottom + SLOT.height / 2 - line.height / 2, PANEL_FRONT - 0.04), 0.16)
  brass.add(rimOf({ ...edge, round: 1.9, corners: 3, section: [[0, 0], [0, 0.8], [0.5, 1.3], [1, 1.3], [1.5, 0.8], [1.5, -2]] }), at(SLOT.x - edge.width / 2, SLOT.bottom + SLOT.height / 2 - edge.height / 2, PANEL_FRONT - 0.1))
  addRing(brass, REEL, REEL.radius + 2.6, 12, [[0, 0.12], [1.6, 0.12]], 0.16)
  addRing(brass, REEL, REEL.radius + 2, 12, [[0, 0], [0.1, 0.9], [1, 1.4], [1.9, 0.8], [2, -2]])
  // The tunnel behind the slot. The next letter comes through the opening in its left wall.
  const [slotLeft, slotRight] = [SLOT.x - SLOT.width / 2, SLOT.x + SLOT.width / 2]
  const tunnel = { z: SET_BACK + 4, depth: PANEL_FRONT - PANEL.depth - SET_BACK - 4, bevel: 0.1, grain: 'z', seed: 1, tint: INSIDE } as const
  const end = tunnel.z + tunnel.depth
  for (const [x, z] of [[slotLeft - 1, LETTER_WAITS.front], [slotRight, tunnel.z]] as const) brass.block({ ...tunnel, x, y: SLOT.bottom - 1, z, width: 1, height: SLOT.height + 2, depth: end - z })
  for (const y of [SLOT.bottom - 1, SLOT.bottom + SLOT.height]) brass.block({ ...tunnel, x: slotLeft, y, width: SLOT.width, height: 1 })
  brass.block({ x: slotLeft, y: SLOT.bottom, z: tunnel.z - 0.6, width: SLOT.width, height: SLOT.height, depth: 0.6, bevel: 0.1, grain: 'x', seed: 1, tint: INSIDE / 2 })
  // What the reader sees through the round window, around the reel, and between the frame of the glass and the panel.
  brass.block({ x: slotRight + 1.2, y: PANEL.bottom, z: REEL.z - 3, width: SET_RIGHT - CASE.wall - slotRight - 1.4, height: PANEL.height, depth: 1, bevel: 0.1, grain: 'x', seed: 1, tint: INSIDE })
  brass.block({ x: SET.left + 4, y: SET.feet + 4, z: FRONT_Z - 14, width: slotLeft - 1.4 - SET.left - 4, height: SET.height - SET.feet - 8, depth: 1, bevel: 0.1, grain: 'x', seed: 1, tint: INSIDE })
  addRing(brass, LAMP, LAMP.radius + 1.6, 6, [[0, 0], [0.2, 0.9], [1.2, 1.2], [1.6, 0.8], [1.6, 0]])
  addRing(brass, KNOB, KNOB.radius + 2.2, 9, [[0, 0], [0.2, 0.7], [2.2, 1]])
  for (const x of [SET.left + 18, SET_RIGHT - 24]) for (const z of [SET_BACK + 12, FRONT_Z - 20]) brass.add(turned([[2.4, 0], [2.8, 0.6], [3.4, SET.feet]]), at(x + 3, 0, z))
  for (const plate of Object.values(PLATES)) addHolder(brass, plate)
  const wheel = new SolidBuilder()
  // One disc with teeth. The ground between two teeth is dark.
  const tooth = (2 * Math.PI) / WHEEL.ribs
  const outline = Array.from({ length: WHEEL.ribs }, (_, rib) => ([[0, 0.9], [0.1, 0], [0.5, 0], [0.6, 0.9]] as const).map(([turn, low]) => new Vector2(Math.cos((rib + turn) * tooth), Math.sin((rib + turn) * tooth)).multiplyScalar(WHEEL.radius - low))).flat()
  wheel.add(plain(new ExtrudeGeometry(new Shape(outline), { depth: WHEEL.height, bevelEnabled: false })), new Matrix4().makeRotationX(-Math.PI / 2), (x, y) => (Math.hypot(x, y) < WHEEL.radius - 0.5 ? 0.3 : 1))
  return { fixed: withoutBack(brass.build()), wheel: wheel.build() }
}

/** The side of the corner in the picture of the tube that has the color of the lamp. The round corner of the frame covers it. */
export const LAMP_CORNER = 2.4
/** Its middle, as the texture coordinates of the lens have it. */
export const LAMP_POINT = { x: Math.fround(LAMP_CORNER / 2 / GLASS.width), y: Math.fround(1 - LAMP_CORNER / 2 / GLASS.height) } as const

/** The bulged glass in front of the tube. Its picture goes from edge to edge. */
export function buildGlass(): BufferGeometry {
  const glass = softPlate({ width: GLASS.width, height: GLASS.height, depth: 4.4, round: 13, bevel: 3.4, crown: 0.42, corners: 10, steps: 4 })
  const [position, uv] = [glass.getAttribute('position'), glass.getAttribute('uv')]
  for (let index = 0; index < position.count; index++) uv.setXY(index, position.getX(index) / GLASS.width, position.getY(index) / GLASS.height)
  glass.translate(GLASS.left, GLASS.bottom, FRONT_Z - 11.5)
  // The lens of the lamp shines with the light of the tube. Its color is in the corner of the picture that the frame hides.
  const lens = turned([[LAMP.radius, 0], [LAMP.radius * 0.86, 0.8], [LAMP.radius * 0.5, 1.4], [0, 1.6]], 24, 1).applyMatrix4(facing(LAMP.x, LAMP.y, PANEL_FRONT))
  const place = lens.getAttribute('uv')
  for (let index = 0; index < place.count; index++) place.setXY(index, LAMP_POINT.x, LAMP_POINT.y)
  return joinGeometries([glass, lens])
}

/** The orange knob. Its middle is the origin, and its mark is a dark line in the lacquer. */
export function buildKnob(): BufferGeometry {
  const knob = new SolidBuilder()
  const { radius: r } = KNOB
  knob.add(turned([[r * 0.96, 0], [r, 1], [r * 0.96, 2], [r * 0.82, 2.6], [r * 0.78, 6.4], [r * 0.72, 7.4], [r * 0.6, 7.9], [0, 8.1]], 32, 2), facing(0, 0, 0.8))
  knob.add(softPlate({ width: 1.2, height: 4, depth: 0.5, round: 0.55, bevel: 0.2, corners: 5, steps: 2 }), at(-0.6, 0.8, 8.6), 0.12)
  return knob.build()
}

/** An edge of a section with a larger turn than this is sharp. */
const SHARP = Math.cos(0.9)

/**
 * A frame with a drawn section, for the narrow rims that a `hoop` makes too heavy. The lower left corner of its back is the origin.
 *
 * @param section from the outer to the inner side: how far inside, and the height above the back
 */
function rimOf({ width, height, round, corners, section }: { width: number; height: number; round: number; corners: number; section: readonly (readonly [number, number])[] }): BufferGeometry {
  const way = ([[width - round, round], [width - round, height - round], [round, height - round], [round, round]] as const).flatMap(([x, y], corner) =>
    Array.from({ length: corners + 1 }, (_, step) => {
      const angle = ((corner - 1 + step / corners) * Math.PI) / 2
      return { x: x + Math.cos(angle) * round, y: y + Math.sin(angle) * round, outX: Math.cos(angle), outY: Math.sin(angle) }
    }))
  const faces = section.slice(1).map(([inside, z], index) => {
    const [lastInside, lastZ] = section[index] ?? [inside, z]
    const [across, up] = [inside - lastInside, z - lastZ]
    const length = Math.hypot(across, up)
    return { from: [lastInside, lastZ], to: [inside, z], out: up / length, front: across / length }
  })
  const [positions, normals, uvs, indices]: [number[], number[], number[], number[]] = [[], [], [], []]
  faces.forEach((face, index) => {
    for (const [[inside = 0, z = 0], other] of [[face.from, faces[index - 1]], [face.to, faces[index + 1]]] as const) {
      const isSoft = !!other && other.out * face.out + other.front * face.front > SHARP
      const normal = new Vector2(face.out + (isSoft ? other.out : 0), face.front + (isSoft ? other.front : 0)).normalize()
      for (const { x, y, outX, outY } of [...way, way[0] as (typeof way)[number]]) {
        positions.push(x - outX * inside, y - outY * inside, z)
        normals.push(outX * normal.x, outY * normal.x, normal.y)
        uvs.push(((x - outX * inside) / GRAIN_TILE.length) * 10, ((y - outY * inside) / GRAIN_TILE.width) * 5)
      }
    }
    const [low, row] = [index * 2 * (way.length + 1), way.length + 1]
    for (let step = 0; step < way.length; step++) indices.push(low + step, low + step + 1, low + row + step, low + step + 1, low + row + step + 1, low + row + step)
  })
  const rim = new BufferGeometry()
  rim.setAttribute('position', new Float32BufferAttribute(positions, 3)).setAttribute('normal', new Float32BufferAttribute(normals, 3)).setAttribute('uv', new Float32BufferAttribute(uvs, 2)).setIndex(indices)
  return hollow(rim)
}

/** A round rim on the panel around a point. */
function addRing(brass: SolidBuilder, { x, y }: { x: number; y: number }, radius: number, corners: number, section: readonly (readonly [number, number])[], tint = 1) {
  brass.add(rimOf({ width: 2 * radius, height: 2 * radius, round: radius, corners, section }), at(x - radius, y - radius, PANEL_FRONT), tint)
}

/** How far a point is inside a rectangle with round corners, whose left lower corner is the origin. */
function insideOf(x: number, y: number, width: number, height: number, round: number): number {
  const [dx, dy] = [Math.abs(x - width / 2) - width / 2 + round, Math.abs(y - height / 2) - height / 2 + round]
  return round - Math.hypot(Math.max(0, dx), Math.max(0, dy)) - Math.min(0, Math.max(dx, dy))
}

/** What the picture colors at the set: the ivory frame of the glass and the two tapes. */
export function buildPrinted(): PartPiece[] {
  const rim = 5
  const [width, height, round] = [GLASS.width + 2 * rim, GLASS.height + 2 * rim - 2, 15]
  const frame = new SolidBuilder()
  // The outer ring. It gets darker to the glass, because it leans into the set there.
  frame.add(rimOf({ width, height, round, corners: 9, section: [[0, 0], [0, 6.6], [0.3, 7.5], [1.1, 8], [1.7, 7.9], [3.4, 5.6], [3.6, 5.1], [3.6, 1]] }), at(GLASS.left - rim, GLASS.bottom - rim + 1, FRONT_Z - 6.6), (x, y) => 1 - 0.34 * Math.min(1, Math.max(0, insideOf(x, y, width, height, round) - 1) / 2.6))
  // One step lower, the seal that holds the glass.
  const step = 3.2
  frame.add(rimOf({ width: width - 2 * step, height: height - 2 * step, round: round - step, corners: 7, section: [[0, 4.6], [1.6, 4.6], [2.8, 3.6], [3.2, 2.6], [3.2, 0]] }), at(GLASS.left - rim + step, GLASS.bottom - rim + 1 + step, FRONT_Z - 8.2), 0.2)
  const { side, foot } = TAPE_IN
  const tape = ({ x, y, width: wide, height: tall }: { x: number; y: number; width: number; height: number }) => new PlaneGeometry(wide - 2 * side, tall - 2 * foot).translate(x + wide / 2, y + tall / 2, FRONT_Z + 1.05)
  return [
    { geometry: frame.build(), slot: 'frame' },
    { geometry: tape(PLATES.friends), slot: 'friends' },
    { geometry: tape(PLATES.letters), slot: 'letters' },
  ]
}

/** The reel behind the round window. Its middle is the origin. */
export const buildReel = (): PartPiece[] => [{ geometry: new CircleGeometry(REEL.radius + 0.4, 48), slot: 'reel' }]

/** The front of a cartridge: a frame with a window for the film, and below it a recess for the label. From the lower edge. */
const FACE = { rim: 1.35, deep: 0.9, label: { bottom: 1.6, top: 42.6 }, window: { bottom: 44, top: 49.4, side: 2.5 }, shoulder: { width: 2.2, height: 1.9 } } as const
/** The label is smaller than its recess, so its edge has a dark line around it. */
const LABEL = { bottom: 2.3, width: 10.7, top: 41.9, band: 2 } as const
/** The paper on the broad side. */
export const SIDE = { width: 54, height: 44, band: 2.4 } as const
/** The film behind the window. */
export const FILM = { width: CARTRIDGE.width - 2 * FACE.window.side, height: FACE.window.top - FACE.window.bottom } as const

/** The film comes out of the middle of the window. */
export const MOUTH_Y = (FACE.window.bottom + FACE.window.top) / 2

const rectangle = (left: number, bottom: number, right: number, top: number) => [[left, bottom], [left, top], [right, top], [right, bottom]].map(([x, y]) => new Vector2(x, y))

/** The paper band around the case of a letter. The one of a request is narrow and has no word. */
const BANDS = { wrap: { bottom: 5.5, top: 39 }, ring: { bottom: 17.3, top: 27.3 } } as const
/** The band lies on the case, and the label on the broad side lies on the band. */
const BAND_MM = 0.15
/** The word is a little smaller than a name, so it stays on the band. */
const WORD_SIZE = 0.86

/**
 * The case shows so far at both edges of the band, so two letters side by side read as two. On the front, the band still lies on the rim of the recess. On the
 * broad side, the front of the case takes a part of the edge.
 */
const BAND_EDGE = { front: 1, side: 1.8 } as const
/** The label on the broad side throws a narrow shadow on the band. The white band has almost the white of the label. */
const LABEL_SHADOW = { width: 0.4, tint: 0.3 } as const

/** The papers of a band: on the front, on the left side, and at both ends of the label on the right side. */
function buildBand({ bottom, top }: { bottom: number; top: number }): BufferGeometry {
  const [half, deep, middle] = [CARTRIDGE.width / 2, CARTRIDGE.depth / 2, (bottom + top) / 2]
  const paper = new SolidBuilder()
  paper.add(new PlaneGeometry(2 * (half - BAND_EDGE.front), top - bottom), at(0, middle, deep + BAND_MM))
  /** @param side -1 for the left side of the case, and 1 for the right one */
  const lay = (side: number, from: number, to: number, above = 0, tint = 1) => {
    paper.add(new PlaneGeometry(to - from, top - bottom).rotateY((side * Math.PI) / 2), at(side * (half + BAND_MM + above), middle, (from + to) / 2), tint)
  }
  const [end, label] = [deep - BAND_EDGE.side, SIDE.width / 2]
  lay(-1, -end, end)
  lay(1, label, end)
  lay(1, -end, -label)
  lay(1, label, label + LABEL_SHADOW.width, 0.03, LABEL_SHADOW.tint)
  lay(1, -label - LABEL_SHADOW.width, -label, 0.03, LABEL_SHADOW.tint)
  return paper.build()
}

/** The band of an accepted request. It slides down off the case. */
export const buildLooseBand = (): PartPiece[] => [{ geometry: buildBand(BANDS.ring), slot: 'ring' }]

/** What a letter has more than the cartridge of a friend. */
export function buildLetterBands(): PartPiece[] {
  const { wrap, ring } = BANDS
  const word = new PlaneGeometry(NAME.width * WORD_SIZE, NAME.height * WORD_SIZE).rotateZ(-Math.PI / 2).translate(0.2, (wrap.bottom + wrap.top) / 2, CARTRIDGE.depth / 2 + BAND_MM + 0.06)
  return [{ geometry: buildBand(wrap), slot: 'wrap' }, { geometry: buildBand(ring), slot: 'ring' }, { geometry: word, slot: 'word' }]
}

/** The leaflet of "You" stands out of the top so far, until the reader says what friends see. */
export const LEAFLET_TIP = 7
/** Its three leaves end at different heights, so the reader sees that it is folded. */
const LEAVES = [{ x: -1.3, low: 1.1 }, { x: 0, low: 0 }, { x: 1.3, low: 0.6 }]

/** Between the walls is enough space for the leaves. */
const CASE_WALL = 2
/** In the hand, a sheet leaves the case beside it, or above it in a narrow window. The tip of the leaflet comes out of the top. */
const SHEET_LEAVES = ['+y', '-z'] as const

/** The upper end of the folded leaflet in a cartridge. Its origin is the origin of the cartridge, and it is out completely. */
export function buildLeafletTip(): PartPiece[] {
  const paper = new SolidBuilder()
  const [inside, deep] = [3, CARTRIDGE.depth * 0.7]
  for (const [index, { x, low }] of LEAVES.entries()) {
    const height = LEAFLET_TIP + inside - low
    paper.add(plain(new BoxGeometry(1.1, height, deep)), at(x, CARTRIDGE.height - inside + height / 2, 0), index === 1 ? 1 : 0.86)
  }
  return [{ geometry: paper.build(), slot: 'leaflet' }]
}

/**
 * A cartridge. The middle of its lower edge is the origin, and its narrow side with the name looks to the reader.
 *
 * @param hasSheet "You" has a leaflet, and a letter can have a folded sheet. The collision check then knows that a paper goes in and out through two sides of the case
 */
export function buildCartridge(hasSheet = false): PartPiece[] {
  const { width, height, depth } = CARTRIDGE
  const half = width / 2
  const back = depth / 2 - FACE.deep
  /** The outline with its two shoulders. */
  const outlineOf = (bevel: number) => {
    const [x, y, step] = [half - bevel, height - bevel, FACE.shoulder]
    return [[-x, bevel], [x, bevel], [x, y - step.height], [x - step.width, y], [step.width - x, y], [-x, y - step.height]].map(([px, py]) => new Vector2(px, py))
  }
  const shell = new SolidBuilder()
  shell.add(plain(extrude(new Shape(outlineOf(0.5)), depth - FACE.deep, 0.5, 1)), at(0, 0, -depth / 2), (_, y, z) => (z > depth - FACE.deep - 0.01 && y > 1 ? 0.42 : 1))
  const bevel = 0.35
  const front = new Shape(outlineOf(bevel))
  const { label, window, rim } = FACE
  front.holes.push(new Path(rectangle(rim - half - bevel, label.bottom - bevel, half - rim + bevel, label.top + bevel)))
  front.holes.push(new Path(rectangle(window.side - half - bevel, window.bottom - bevel, half - window.side + bevel, window.top + bevel)))
  const frame = new SolidBuilder()
  frame.add(plain(flatten(extrude(front, FACE.deep + 0.3, bevel, 1), FACE.deep + 0.3)), at(0, 0, back - 0.3))
  const paperZ = back + 0.12
  const upper = new PlaneGeometry(LABEL.width, LABEL.band).translate(0, LABEL.top - LABEL.band / 2, paperZ)
  const paper = new SolidBuilder()
  paper.add(new PlaneGeometry(LABEL.width, LABEL.top - LABEL.band - LABEL.bottom), at(0, (LABEL.top - LABEL.band + LABEL.bottom) / 2, paperZ))
  // The left wall of the recess throws a narrow shadow on the paper.
  paper.add(new PlaneGeometry(0.7, LABEL.top - LABEL.band - LABEL.bottom), at(0.35 - LABEL.width / 2, (LABEL.top - LABEL.band + LABEL.bottom) / 2, paperZ + 0.03), 0.62)
  // The name goes down, as on the back of a book.
  const name = new PlaneGeometry(NAME.width, NAME.height).rotateZ(-Math.PI / 2).translate(0.2, (LABEL.bottom + LABEL.top - LABEL.band) / 2, paperZ + 0.06)
  const film = new PlaneGeometry(FILM.width, FILM.height).translate(0, (window.bottom + window.top) / 2, paperZ)
  const onSide = (geometry: BufferGeometry, y: number) => geometry.rotateY(Math.PI / 2).translate(half + 0.05, y, 0)
  const body = shell.build()
  if (hasSheet) body.userData['parts'] = (body.userData['parts'] as SolidPart[]).map((part): SolidPart => ({ ...part, wall: CASE_WALL, open: SHEET_LEAVES }))
  return [
    { geometry: body, slot: 'case', hasShadow: true },
    { geometry: frame.build(), slot: 'front' },
    { geometry: upper, slot: 'band' },
    { geometry: paper.build(), slot: 'paper' },
    { geometry: name, slot: 'name' },
    { geometry: film, slot: 'film' },
    { geometry: onSide(new PlaneGeometry(SIDE.width, SIDE.height), height / 2 - 1), slot: 'side' },
    { geometry: onSide(new PlaneGeometry(SIDE.width, SIDE.band), height / 2 - 1 + SIDE.height / 2 - SIDE.band / 2).translate(0.05, 0, 0), slot: 'sideBand' },
  ]
}
