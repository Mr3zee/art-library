import { Mesh } from 'three'
import { tokens } from '../../../design/design.ts'
import { t } from '../../../texts/texts.ts'
import { createDrawers, type DrawerForm } from '../../objects/CatalogDrawers.ts'
import { crate as woodenCrate, CrateObject } from '../../objects/CrateObject.ts'
import { CRATE } from '../../objects/crateForm.ts'
import { lettersOf } from '../../objects/drawerLetters.ts'
import { addOldCards } from '../../objects/furniture.ts'
import { DRAWER_DEPTH } from '../../objects/plans.ts'
import { duster as featherDuster, DusterObject } from '../../objects/DusterObject.ts'
import { lamp as pendantLamp, LampObject, type ShadeForm } from '../../objects/LampObject.ts'
import { labelSize } from '../../objects/labelForm.ts'
import { addKnob, addScrew } from '../../objects/parts.ts'
import { defineObject, type BodyParts } from '../../objects/RoomObject.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { SOLID } from '../../solids.ts'
import { DRAWERS } from './layout.ts'
import { ORANGE, paintOf, PAINTS } from './paints.ts'

/** A dome of enamel. */
const DOME: ShadeForm = {
  outside: [[12, 0], [16, -0.8], [24, -3.2], [33.6, -7.4], [42, -13], [49, -20], [54.6, -28.4], [58.2, -36]],
  inside: [[56.6, -36], [53, -28.6], [47.4, -20.8], [40.6, -14.4], [32.4, -9], [23, -4.8], [10, -2.4]],
}

export const lamp = defineObject({ ...pendantLamp, create: (parts) => new LampObject(parts, DOME) })

/** The duster of the first room with an orange handle. */
export const duster = defineObject({ ...featherDuster, create: (parts) => new DusterObject(parts, { handle: parts.materials.hand, metal: paintOf(parts.materials, 'chrome') }) })

const DRAWER_LABEL = { width: 78, height: 13.4 }
const FRONT_MM = 16
/** The box of a drawer is narrower than its front by this on each side, so the frame of the cabinet hides behind the front. */
const BOX_MM = 4
const CARDS: DrawerForm = {
  frontMm: FRONT_MM,
  build: ({ width, height }) => {
    const front = new SolidBuilder()
    const brass = new SolidBuilder()
    const paper = new SolidBuilder()
    front.plate({ x: 0.6, y: 0.6, z: -FRONT_MM + 1.6, width: width - 1.2, height: height - 1.2, depth: FRONT_MM - 0.6, bevel: 1.7, round: 3.2, crown: 0.1 })
    const box = { y: 2.4, width: width - 2 * BOX_MM, height: height * 0.72 }
    const long = { z: -DRAWER_DEPTH, depth: DRAWER_DEPTH - FRONT_MM + 2, bevel: 0.5, grain: 'z' } as const
    for (const x of [BOX_MM, width - BOX_MM - 3]) front.block({ ...long, x, y: box.y, width: 3, height: box.height, seed: 43, tint: 0.94 })
    front.block({ ...long, x: BOX_MM, y: box.y, width: box.width, height: 2, seed: 44, tint: 0.88 })
    addOldCards(paper, { x: BOX_MM + 4.4, y: box.y + 2, width: box.width - 8.8, height: box.height - 2 }, FRONT_MM)
    const label = { x: (width - DRAWER_LABEL.width) / 2, y: height * 0.56, ...DRAWER_LABEL }
    // The tape is in a flat brass holder.
    brass.plate({ x: label.x - 1.8, y: label.y - 1.6, z: 0.9, width: label.width + 3.6, height: label.height + 3.2, depth: 0.9, bevel: 0.5, round: 2, corners: 2 })
    addKnob(brass, width / 2, height * 0.28, 1, 5)
    return { wood: front.build(), brass: brass.build(), paper: paper.build(), label: { ...label, z: 2 } }
  },
  front: (materials) => paintOf(materials, 'white'),
  // The drawer for new cards has the color of the hand.
  colorOf: (index, count) => (index === count - 1 ? ORANGE : PAINTS.ivory.color),
  textOf: (index, count) => (index === count - 1 ? t('films.drawer.new') : lettersOf(index, count - 1)),
  describe: (index, count) => (index === count - 1 ? t('films.drawer.new.spoken') : t('films.drawer.spoken', { letters: lettersOf(index, count - 1) })),
  // Each drawer has other films.
  plain: DRAWERS,
}

export const drawers = createDrawers(CARDS)

const CORNER = 15

/** The transport box of a film exchange: ivory paint, steel corners, and two orange stripes. */
class FilmCrate extends CrateObject {
  constructor(parts: BodyParts) {
    super(parts)
    const { materials } = parts
    const [width, height, front] = [tokens['size.crate-width'], tokens['size.crate-height'], CRATE.depth]
    const steel = new SolidBuilder()
    for (const side of [-1, 1]) {
      for (const y of [1, height - CORNER - 1]) {
        const x = side * (width / 2 - CORNER / 2 + 1) - CORNER / 2
        steel.plate({ x, y, z: front + 1.1, width: CORNER, height: CORNER, depth: 1.2, bevel: 0.5, round: 2.6, corners: 3 })
        steel.block({ x: side * (width / 2 + 1) - 0.6, y, z: front - CORNER, width: 1.2, height: CORNER, depth: CORNER + 2.2, bevel: 0.4, grain: 'z', seed: 3 })
        addScrew(steel, x + CORNER / 2, y + CORNER / 2, front + 2.2, 2, y)
      }
    }
    const mesh = new Mesh(steel.build(), paintOf(materials, 'chrome'))
    const stripes = new SolidBuilder()
    for (const [y, tall] of [[11, 5], [19, 2]] as const) stripes.block({ x: -width / 2 + 20, y, z: front + 0.02, width: width - 40, height: tall, depth: 0.5, bevel: 0.1, grain: 'x', seed: 2 })
    const paint = new Mesh(stripes.build(), paintOf(materials, 'orange'))
    mesh.receiveShadow = paint.receiveShadow = true
    mesh.userData[SOLID] = true
    this.group.add(mesh, paint)
  }
}

export const crate = defineObject({ ...woodenCrate, create: (parts) => new FilmCrate(parts) })

/** A flat holder of chrome with two screws. The tape lies on it. */
export function buildTapeHolder() {
  const holder = new SolidBuilder()
  const { width, height } = labelSize()
  holder.plate({ x: -width / 2, y: -height / 2 - 0.6, z: -0.3, width, height: height + 1.2, depth: 0.9, bevel: 0.4, round: 2.8, corners: 3 })
  for (const side of [-1, 1]) addScrew(holder, side * (width / 2 - 4.4), 0, 0.6, 1.9, side * 0.6)
  return holder.build()
}
