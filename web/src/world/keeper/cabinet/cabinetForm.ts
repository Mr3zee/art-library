import { BufferAttribute, Matrix4, PlaneGeometry, Shape, SphereGeometry, type BufferGeometry } from 'three'
import { layFelt } from '../../objects/feltCap.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { nearTurned } from '../../objects/nearTurned.ts'
import { createPaper } from '../../objects/paperSheet.ts'
import { at, facing } from '../../objects/parts.ts'
import { extrude, tube } from '../../objects/shapes.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { KEY } from '../keyForm.ts'
import { CABINET, DOOR, HANG, HOOK, HOOKS, INSIDE, LABEL, SHEET, SLOT, TAG, type HookName } from './cabinetPlan.ts'

type Rect = readonly [number, number, number, number]
const HALF = CABINET.width / 2
const SIDE = HALF - INSIDE.half
/** No light comes to the wood behind the sill. */
const DARK = 0.3

/** All wood that never moves: the base with its panel, the sides, the sill, and the cornice. */
export function buildCabinetWood(): BufferGeometry {
  const wood = new SolidBuilder()
  const { foot, height, depth, width } = CABINET
  // The base and its lid have an opening for the keys, see `SLOT`.
  const aside = SLOT.half
  const around = (x: number, y: number, back: number, front: number, wide: number, tall: number, bevel: number, seed: number) => {
    wood.block({ x, y, z: back, width: wide, height: tall, depth: SLOT.back - back, bevel, grain: 'x', seed })
    wood.block({ x, y, z: SLOT.front, width: wide, height: tall, depth: front - SLOT.front, bevel, grain: 'x', seed: seed + 20 })
    for (const [end, turn] of [[x, 40], [aside, 41]] as const) wood.block({ x: end, y, z: SLOT.back, width: x + wide - aside, height: tall, depth: SLOT.front - SLOT.back, bevel: 0.1, grain: 'x', seed: seed + turn })
  }
  around(1 - HALF, 0, -depth, -2, width - 2, foot - 8, 1, 1101)
  for (const [y, tall, seed] of [[0, 15, 1102], [foot - 18, 11, 1103]] as const) wood.block({ x: 0.6 - HALF, y, z: -3, width: width - 1.2, height: tall, depth: 4, bevel: 1.2, grain: 'x', seed })
  for (const [x, seed] of [[0.6 - HALF, 1104], [HALF - 14.6, 1105]] as const) wood.block({ x, y: 14.6, z: -3, width: 14, height: foot - 32.2, depth: 3.8, bevel: 1.2, grain: 'y', seed })
  around(-HALF - 3, foot - 9, -depth - 1, 10, width + 6, 8.6, 2.4, 1106)
  const low = foot - 0.8
  for (const [x, seed] of [[-HALF, 1107], [HALF - SIDE, 1108]] as const) wood.block({ x, y: low, z: -depth, width: SIDE, height: height - low - 6, depth, bevel: 0.8, grain: 'y', seed })
  const across = { x: -INSIDE.half - 0.4, width: 2 * INSIDE.half + 0.8, grain: 'x' } as const
  wood.block({ ...across, y: INSIDE.high, z: -depth, height: height - 6 - INSIDE.high, depth, bevel: 0.8, seed: 1109 })
  // The keys go down behind the sill, into the base.
  wood.block({ ...across, y: low, z: -9, height: INSIDE.sill - low, depth: 8.4, bevel: 1.2, seed: 1110 })
  for (const [back, front] of [[INSIDE.back - 4, SLOT.back], [SLOT.front, -8]] as const) wood.block({ ...across, y: low, z: back, height: 1.4, depth: front - back, bevel: 0.2, seed: 1111, tint: DARK })
  wood.block({ x: -HALF - 3, y: height - 7, z: -depth - 1, width: width + 6, height: 7, depth: depth + 11, bevel: 2.2, grain: 'x', seed: 1112 })
  return wood.build()
}

/** The three hooks, and the hinges of the door. The axis of a hinge never moves. */
export function buildCabinetBrass(): BufferGeometry {
  const brass = new SolidBuilder()
  const rose = [[3.1, 0], [3.1, 0.35], [2.7, 0.7], [1.9, 0.8], [1.5, 1.05], [0, 1.1]] as const
  const { y, arm, out } = HOOK
  for (const x of Object.values(HOOKS)) {
    brass.add(nearTurned(rose, 1), facing(x, y, INSIDE.back))
    brass.add(tube([[0, 0, 0.4], [0, 0, 2.4], [0, 0, out - 1.4], [0, 0.5, out - 0.4], [0, 1.6, out]], arm, 5, 9), at(x, y, INSIDE.back))
    brass.add(new SphereGeometry(0.95, 10, 6), at(x, y + 1.6, INSIDE.back + out))
  }
  for (const height of [DOOR.low + 16, DOOR.high - 30]) brass.add(nearTurned([[0, 0], [1.2, 0.4], [2, 1.4], [2, 12.6], [1.2, 13.6], [0, 14]], 1.4), at(DOOR.hinge + 0.6, height, 3))
  return brass.build()
}

/** The felt behind the keys. */
export function buildCabinetFelt(): BufferGeometry {
  const { half, low, high, back } = INSIDE
  const [width, height] = [2 * half + 0.6, high - low + 4.6]
  // The net is fine enough for the soft shadows, see `shadeFelt`.
  const felt = new PlaneGeometry(width, height, 48, 44).translate(0, low - 4 + height / 2, back)
  felt.setAttribute('tint', new BufferAttribute(new Float32Array(felt.getAttribute('position').count).fill(1), 1))
  return layFelt(felt, 'y')
}

/** The soft shadow of a key, from the middle of its hook: the middle of each spot, its size, and how dark it is. The lamp is above and to the left. */
const SHADOW = [[2.4, -14, 13, 8, 0.4], [2.6, -36, 4.6, 22, 0.5], [9, -51, 6.5, 7.5, 0.4]] as const
/** The wood around the felt keeps the light from its edges: how far, and how much. */
const EDGES = { top: 26, side: 12, dark: 0.45 } as const

/** Darkens the felt behind the keys. So a shadow is no drawing of its own. @param shares how much of the shadow each hook has */
export function shadeFelt(felt: BufferGeometry, shares: Readonly<Record<HookName, number>>) {
  const [position, tint] = [felt.getAttribute('position'), felt.getAttribute('tint')]
  const { half, high } = INSIDE
  for (let index = 0; index < position.count; index++) {
    const [x, y] = [position.getX(index), position.getY(index)]
    let light = 1 - EDGES.dark * Math.max(Math.exp(-(((high - y) / EDGES.top) ** 2)), Math.exp(-(((half - Math.abs(x)) / EDGES.side) ** 2)))
    for (const [hook, share] of Object.entries(shares) as [HookName, number][]) {
      if (share === 0) continue
      for (const [aside, down, wide, tall, dark] of SHADOW) light *= 1 - share * dark * Math.exp(-(((x - HOOKS[hook] - aside) / wide) ** 2) - ((y - HOOK.y - down) / tall) ** 2)
    }
    tint.setX(index, light)
  }
  tint.needsUpdate = true
}

/** The door: a frame, a rail below the glass, a panel, and a turned knob. The axis of the hinges is the origin, and the door goes to the left from there. */
export function buildDoor(): BufferGeometry {
  const wood = new SolidBuilder()
  const { low, high, thick, rim, glass } = DOOR
  const width = CABINET.width - 0.8
  for (const [x, seed] of [[-width, 1131], [-rim - 0.4, 1132]] as const) wood.block({ x, y: low, z: 0.2, width: rim, height: high - low, depth: thick, bevel: 1.1, grain: 'y', seed })
  const across = { x: rim - width - 0.4, width: width - 2 * rim + 0.4, z: 0.2, depth: thick - 0.3, bevel: 1.1, grain: 'x' } as const
  for (const [y, tall, seed] of [[low, rim, 1133], [glass - rim, rim, 1134], [high - rim, rim, 1135]] as const) wood.block({ ...across, y, height: tall, seed })
  wood.block({ ...across, y: low + rim - 0.5, height: glass - 2 * rim - low + 1, z: 1.6, depth: 2.4, bevel: 0.3, seed: 1136 })
  wood.add(nearTurned([[2.6, 0], [2.4, 1.4], [1.7, 2.6], [2, 4], [3.6, 5.8], [4.1, 7.6], [3.6, 9.3], [2, 10.4], [0, 10.7]], 2), facing(-width + rim / 2, glass + 6, thick), 0.7, 1137)
  return wood.build()
}

/** The pane. `uv.x` is how thick the glass is, see `createGlass`: only its cut edge is thick, and the frame hides it. */
export function buildPane(): BufferGeometry {
  const { rim, glass, high } = DOOR
  const [width, height] = [CABINET.width - 2 * rim, high - rim - glass]
  const pane = new PlaneGeometry(width + 1, height + 1, 8, 6).translate(-CABINET.width / 2, glass + height / 2, 3)
  const [uv, normal, position] = [pane.getAttribute('uv'), pane.getAttribute('normal'), pane.getAttribute('position')]
  for (let index = 0; index < uv.count; index++) {
    // Old glass isn't quite flat, so the light goes over it in one soft line.
    const [across, up] = [(position.getX(index) + CABINET.width / 2) / width, (position.getY(index) - glass) / height - 0.5]
    const [nx, ny] = [0.05 * across + 0.012 * Math.sin(up * 9), 0.05 * up + 0.012 * Math.sin(across * 11)]
    const long = Math.hypot(nx, ny, 1)
    normal.setXYZ(index, nx / long, ny / long, 1 / long)
    uv.setXY(index, 0, 0)
  }
  // The reader sees the open door from its other side. A second face needs no shader of its own, as a glass with two sides does.
  const back = pane.clone()
  const [turned, order] = [back.getAttribute('normal'), back.getIndex()]
  for (let index = 0; index < turned.count; index++) turned.setXYZ(index, -turned.getX(index), -turned.getY(index), -turned.getZ(index))
  if (order) back.setIndex(Array.from(order.array).reverse())
  return joinGeometries([pane, back])
}

/** The words above a hook. */
export const buildHookLabel = (hook: keyof typeof HOOKS, rect: Rect): BufferGeometry =>
  createPaper(LABEL.width, LABEL.height, rect, { thickness: 0.4, corner: 0.8 }).applyMatrix4(at(HOOKS[hook], LABEL.y + LABEL.height, INSIDE.back + 0.5))

const LINE = 0.9
const AROUND = 96
/** The way from the joint of the three rings of the bow to the outer edge of the outline. @param angle from the shaft, against the clock */
function awayFromJoint(angle: number, inset: number): number {
  const { away, rings, radius } = KEY.bow
  const round = radius + 0.9 - inset
  return Math.max(5.5 - inset, ...rings.map((ring) => {
    const aside = angle - Math.PI - ring
    const across = round ** 2 - (away * Math.sin(aside)) ** 2
    return across < 0 || Math.cos(aside) < 0 ? 0 : away * Math.cos(aside) + Math.sqrt(across)
  }))
}

/** The painted outline of a key, where the copy has its place: around the bow, down the shaft, and around the bit. @param rect a part of the picture without words */
export function buildOutline(rect: Rect): BufferGeometry {
  const [shaft, tip] = [3.2, -KEY.length / 2 - 0.8]
  const [bit, out] = [{ low: tip + 5, high: tip + 17.6 }, 11.2]
  const draw = (inset: number) => {
    const [side, right] = [shaft - inset, out - inset]
    const shape = new Shape().moveTo(side, bit.high - inset)
    // From the shaft around the bow, against the clock.
    let start = 0
    while (Math.sin(start) * awayFromJoint(start, inset) < side) start += 0.01
    for (let step = 0; step <= AROUND; step++) {
      const angle = start + ((2 * Math.PI - 2 * start) * step) / AROUND
      const away = awayFromJoint(angle, inset)
      shape.lineTo(Math.sin(angle) * away, KEY.joint - Math.cos(angle) * away)
    }
    return shape.lineTo(-side, tip + inset + 2).quadraticCurveTo(-side, tip + inset, 0, tip + inset).quadraticCurveTo(side, tip + inset, side, bit.low + inset).lineTo(right, bit.low + inset).lineTo(right, bit.high - inset).closePath()
  }
  const shape = draw(0)
  shape.holes.push(draw(LINE))
  return flatPaper(extrude(shape, 0.12, 0.01, 1, 40), rect).applyMatrix4(at(HOOKS.COPY, HANG.y, INSIDE.back))
}

/** A thing in the color of one place of the picture. */
function flatPaper(geometry: BufferGeometry, rect: Rect): BufferGeometry {
  const like = createPaper(1, 1, rect)
  const { count } = geometry.getAttribute('position')
  for (const [name, attribute] of Object.entries(like.attributes)) {
    if (name in geometry.attributes && name !== 'uv') continue
    const copy = attribute.clone()
    copy.array = new (attribute.array.constructor as Float32ArrayConstructor)(count * attribute.itemSize)
    Object.assign(copy, { count })
    for (let index = 0; index < count; index++) {
      for (let part = 0; part < attribute.itemSize; part++) copy.setComponent(index, part, name === 'pictureRect' ? rect[part] ?? 0 : name === 'uv' ? 0.5 : name === 'tint' ? 1 : attribute.getComponent(0, part))
    }
    geometry.setAttribute(name, copy)
  }
  for (const name of Object.keys(geometry.attributes)) if (!(name in like.attributes)) geometry.deleteAttribute(name)
  return geometry
}

/** The tag below a key with its twine. The middle of the key is the origin. @param twine a part of the picture with the color of the twine */
export function buildKeyTag(rect: Rect, twine: Rect): BufferGeometry {
  const { width, height, below } = TAG
  const top = -KEY.length / 2 - below
  const paper = createPaper(width, height, rect, { thickness: 0.45, corner: 1.4, curl: 0.5 }).translate(0, top, 0.4)
  // The twine goes through the ring and down behind the shaft of the key.
  const [ring, hole] = [KEY.ring.y - KEY.ring.hole, top - 1.2]
  const loop = [[-0.9, ring + 1.6, 1.6], [-2.6, ring - 5, 0.2], [-3.4, 0, -1.6], [-2.4, -KEY.length / 2 + 2, -1], [-0.6, top + 1, 0.4], [0, hole, 1.1], [0.6, top + 1, 0.4], [2.4, -KEY.length / 2 + 2, -1], [2.8, 0, -1.6], [2.2, ring - 5, 0.2], [0.9, ring + 1.6, 1.6]] as const
  return joinGeometries([paper, flatPaper(tube(loop, 0.4, 5, 6), twine)])
}

/** The red cord of the copy: a loop through the ring that hangs down at both sides of the shaft. The middle of the key is the origin. */
export function buildCord(rect: Rect): BufferGeometry {
  const ring = KEY.ring.y - KEY.ring.hole
  const loop = [[-1, ring + 2, 1.9], [-3.6, ring - 3, 2.6], [-8.4, 2, 1], [-9.4, -14, 0.4], [-5, -24, 0.6], [0.6, -27, 0.8], [5.6, -21, 0.6], [6.4, -6, 0.6], [6, 5, 1.2], [3.2, ring - 3, 2.6], [1, ring + 2, 1.9]] as const
  return flatPaper(tube(loop, 0.75, 6, 8), rect)
}

/** The folded document on the inner side of the door. The axis of the hinges is the origin. */
export function buildDocument(rect: Rect): BufferGeometry {
  const { width, height, low } = SHEET
  const turned = new Matrix4().makeRotationY(Math.PI)
  const sheet = (shift: number, words: Rect) => createPaper(width, height, words, { thickness: 0.4, corner: 0.6, curl: 0.9, seed: shift }).applyMatrix4(at(-CABINET.width / 2 + shift * 0.8, DOOR.low + low + height + shift * 0.7, -0.3 - (1 - shift) * 0.7).multiply(turned))
  const blank: Rect = [rect[0] + rect[2] * 0.004, rect[1] + rect[3] * 0.996, 0, 0]
  return joinGeometries([sheet(0, rect), sheet(1, blank)])
}

/** The soft shadow of the cabinet on the desk. */
export const buildCabinetShade = (): BufferGeometry => new PlaneGeometry(CABINET.width + 40, CABINET.depth + 36).rotateX(-Math.PI / 2).translate(0, 0.3, -CABINET.depth / 2 + 4)
