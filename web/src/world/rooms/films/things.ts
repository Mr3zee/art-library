import { Color, Mesh, PlaneGeometry } from 'three'
import { tokens } from '../../../design/design.ts'
import colors from '../../../design/films.colors.json' with { type: 'json' }
import { hash } from '../../../design/noise.ts'
import { t } from '../../../texts/texts.ts'
import { createDrawers, type DrawerForm } from '../../objects/CatalogDrawers.ts'
import { crate as woodenCrate, CrateObject } from '../../objects/CrateObject.ts'
import { CRATE } from '../../objects/crateForm.ts'
import { lettersOf } from '../../objects/drawerLetters.ts'
import { DRAWER_DEPTH, DRAWER_FREE_MM, NEW_CARDS_MM } from '../../objects/plans.ts'
import { duster as featherDuster, DusterObject } from '../../objects/DusterObject.ts'
import { lamp as pendantLamp, LampObject, type ShadeForm } from '../../objects/LampObject.ts'
import { labelPaper, labelSize } from '../../objects/labelForm.ts'
import { addKnob, addRules, addScrew, at, KNOB_ROSE, knobShadow } from '../../objects/parts.ts'
import { barShadows } from '../../objects/plainShadow.ts'
import { defineObject, type BodyParts } from '../../objects/RoomObject.ts'
import { SolidBuilder } from '../../objects/SolidBuilder.ts'
import { SOLID } from '../../solidMarks.ts'
import { frontOfPlate, hoop, softPlate } from './forms.ts'
import { DRAWERS } from './layout.ts'
import { ORANGE, paintOf, PAINTS } from './paints.ts'

/** A dome of enamel. */
const DOME: ShadeForm = {
  outside: [[12, 0], [16, -0.8], [24, -3.2], [33.6, -7.4], [42, -13], [49, -20], [54.6, -28.4], [58.2, -36]],
  inside: [[56.6, -36], [53, -28.6], [47.4, -20.8], [40.6, -14.4], [32.4, -9], [23, -4.8], [10, -2.4]],
}

export const lamp = defineObject({ ...pendantLamp, create: (parts) => new LampObject(parts, DOME) })

/** The duster of the first room with an orange handle. */
export const duster = defineObject({ ...featherDuster, create: (parts) => new DusterObject(parts, { handle: paintOf(parts.materials, 'orange'), metal: paintOf(parts.materials, 'chrome') }) })

/** A flat holder for a tape: a plate, and a lip around it that is higher than the tape. */
function addHolder(metal: SolidBuilder, x: number, y: number, z: number, width: number, height: number) {
  metal.add(softPlate({ width, height, depth: 0.7, bevel: 0.3, round: 2, corners: 6, steps: 2 }), at(x, y, z))
  const lip = { z: z + 0.2, depth: 1.5, bevel: 0.5, seed: 4 }
  for (const low of [y + 0.1, y + height - 1.5]) metal.block({ ...lip, x: x + 1, y: low, width: width - 2, height: 1.4, grain: 'x' })
  for (const from of [x + 0.1, x + width - 1.6]) metal.block({ ...lip, x: from, y: y + 1, width: 1.5, height: height - 2, grain: 'y' })
}

const DRAWER_LABEL = { width: 78, height: 13.4 }
const FRONT_MM = 16
/** The raised field on the front of a drawer. Its edge gives the front a form in each light. */
const FIELD = { inset: 4.2, height: 1.1 }
/** The front of the field. The knob stands on it. */
const FACE_MM = 1
/** The radius of the knob. */
const KNOB_MM = 5
/** The box of a drawer is narrower than its front by this on each side, so the frame of the cabinet hides behind the front. */
const BOX_MM = 4

/** Index cards that many hands used: each one has its own height, tone, and tilt, and a guide with a tab stands before each group. */
function addCards(paper: SolidBuilder, left: number, bottom: number, width: number, height: number) {
  const [first, last] = [-DRAWER_DEPTH + 6, -FRONT_MM - DRAWER_FREE_MM - NEW_CARDS_MM]
  const pitch = 2.3
  const count = Math.floor((last - first) / pitch)
  for (let card = 0; card < count; card++) {
    const z = first + card * pitch
    const [one, two, three] = [hash(card, 1, 31), hash(card, 2, 31), hash(card, 3, 31)]
    const isGuide = card % 9 === 5
    const sheet = { y: bottom, z, depth: isGuide ? 0.8 : 1.5 + one * 0.5, bevel: 0.15, grain: 'x', seed: card } as const
    const tall = height - 1.6 + one * 0.7
    paper.block({ ...sheet, x: left + two * 0.8, width: width - 0.8, height: tall, tint: isGuide ? 0.74 : 0.86 + three * 0.2 })
    // The reader sees the front of the first card.
    if (card === count - 1) addRules(paper, { left: left + two * 0.8 + 1, right: left + two * 0.8 + width - 1.8, top: bottom + tall, bottom, z: z + sheet.depth })
    if (!isGuide) continue
    const tab = width * 0.22
    paper.block({ ...sheet, x: left + 3 + ((card * 7) % 3) * (width - tab - 6) * 0.5, y: bottom + tall - 1, width: tab, height: 5, tint: 0.74 })
  }
}

const CARDS: DrawerForm = {
  frontMm: FRONT_MM,
  build: ({ width, height }) => {
    const front = new SolidBuilder()
    const brass = new SolidBuilder()
    const paper = new SolidBuilder()
    front.add(softPlate({ width: width - 1.2, height: height - 1.2, depth: FRONT_MM - 0.6 - FIELD.height, bevel: 1.9, round: 3.2, corners: 6, steps: 4 }), at(0.6, 0.6, -FRONT_MM + 1.6))
    const field = { width: width - 1.2 - 2 * FIELD.inset, height: height - 1.2 - 2 * FIELD.inset }
    const corner = 0.6 + FIELD.inset
    front.add(softPlate({ ...field, depth: FIELD.height + 1, bevel: FIELD.height, round: 1.8, corners: 6, steps: 3 }), at(corner, corner, FACE_MM - FIELD.height - 1))
    front.contact({ x: width / 2, y: height * 0.28, z: FACE_MM, radius: KNOB_MM * KNOB_ROSE * 0.97, reach: KNOB_MM * 0.8, bottom: corner + FIELD.height }, frontOfPlate(corner + field.width / 2, corner + field.height / 2))
    const box = { y: 2.4, width: width - 2 * BOX_MM, height: height * 0.72 }
    const long = { z: -DRAWER_DEPTH, depth: DRAWER_DEPTH - FRONT_MM + 2, bevel: 0.5 } as const
    // The strokes of the brush go across the grain that the builder knows, so along the box.
    for (const x of [BOX_MM, width - BOX_MM - 3]) front.block({ ...long, grain: 'y', x, y: box.y, width: 3, height: box.height, seed: 43, tint: 0.94 })
    front.block({ ...long, grain: 'x', x: BOX_MM, y: box.y, width: box.width, height: 2, seed: 44, tint: 0.88 })
    addCards(paper, BOX_MM + 5, box.y + 2, box.width - 11, box.height - 2)
    const label = { x: (width - DRAWER_LABEL.width) / 2, y: height * 0.56, ...DRAWER_LABEL }
    // The tape lies in a brass holder with a lip around it.
    addHolder(brass, label.x - 1.8, label.y - 1.6, 0.9, label.width + 3.6, label.height + 3.2)
    const holder = barShadows(brass.build())
    addKnob(brass, width / 2, height * 0.28, FACE_MM, KNOB_MM)
    return { wood: front.build(), brass: brass.build(), brassShadow: [...holder, knobShadow(width / 2, height * 0.28, FACE_MM, KNOB_MM)], paper: paper.build(), label: { ...label, z: 2 } }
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

/** Two stripes from a brush. The paint is thin where the brush got dry, its edges aren't straight, and boxes rubbed pieces of it off. */
function buildStripes(width: number, front: number) {
  const stripes = new SolidBuilder()
  const parts = 90
  for (const [y, tall] of [[11, 5], [19, 2]] as const) {
    const plane = new PlaneGeometry(width, tall, parts, 4)
    const position = plane.getAttribute('position')
    const uv = plane.getAttribute('uv')
    for (let index = 0; index < position.count; index++) {
      const [column, row] = [index % (parts + 1), Math.floor(index / (parts + 1))]
      uv.setXY(index, (position.getY(index) / 1300) * 10, (position.getX(index) / 325) * 5)
      if (row === 0 || row === 4) position.setY(index, position.getY(index) + (hash(column, row, 41 + y) - 0.5) * 0.45)
    }
    stripes.add(plane, at(0, y + tall / 2, front + 0.12), (x, high) => {
      const column = Math.round(((x + width / 2) / width) * parts)
      return 0.82 + hash(column >> 3, 1, 43 + y) * 0.16 + hash(column, Math.round(high), 47) * 0.12
    })
  }
  return stripes.build()
}

const NIGHT_ON_PACKING = new Color(1.25, 1.65, 2.6)

/** The transport box of a film exchange: ivory paint, steel corners, and two orange stripes. */
class FilmCrate extends CrateObject {
  constructor(parts: BodyParts) {
    super(parts)
    const { materials } = parts
    const [width, height, front] = [tokens['size.crate-width'], tokens['size.crate-height'], CRATE.depth]
    // The sheet on the crate is brown packing paper, so it stands out from the ivory paint.
    materials.crateTag.color.set(colors.packing)
    // Brown paper would be yellow in the light of the moon, and as dark as its ink.
    materials.crateTag.night.uNightPage.value.multiply(NIGHT_ON_PACKING)
    const steel = new SolidBuilder()
    for (const side of [-1, 1]) {
      for (const y of [1, height - CORNER - 1]) {
        const x = side * (width / 2 - CORNER / 2 + 1) - CORNER / 2
        // One bent sheet around the corner. It is pressed on the boards, which are not all equal.
        steel.add(softPlate({ width: CORNER, height: CORNER, depth: 1.8, bevel: 0.6, round: 2.6, corners: 8, steps: 3 }), at(x, y, front + 0.4))
        steel.block({ x: side * (width / 2 + 0.3) - 0.8, y, z: front - CORNER, width: 1.6, height: CORNER, depth: CORNER + 2, bevel: 0.5, grain: 'z', seed: 3 })
        addScrew(steel, x + CORNER / 2, y + CORNER / 2, front + 2.2, 2, y)
      }
    }
    const mesh = new Mesh(steel.build(), paintOf(materials, 'chrome'))
    const paint = new Mesh(buildStripes(width - 40, front), paintOf(materials, 'stripe'))
    mesh.receiveShadow = paint.receiveShadow = true
    mesh.userData[SOLID] = true
    this.group.add(mesh, paint)
  }
}

export const crate = defineObject({ ...woodenCrate, create: (parts) => new FilmCrate(parts) })

/** A flat holder of chrome with two screws. The tape lies on it, inside of a low rim. */
export function buildTapeHolder() {
  const holder = new SolidBuilder()
  const { width, height } = labelSize()
  holder.add(softPlate({ width, height: height + 1.2, depth: 0.9, bevel: 0.4, round: 2.8, corners: 12, steps: 3 }), at(-width / 2, -height / 2 - 0.6, -0.3))
  const [tape, wall] = [labelPaper(), 0.8]
  holder.add(hoop({ width: tape.width + 2 * wall - 0.2, height: tape.height + 2 * wall - 0.2, depth: 1.5, wall, round: 1.1, bevel: 0.35, corners: 6 }), at(-tape.width / 2 - wall + 0.1, -tape.height / 2 - wall + 0.1, 0.1))
  for (const side of [-1, 1]) addScrew(holder, side * (width / 2 - 4.4), 0, 0.6, 1.9, side * 0.6)
  return holder.build()
}
