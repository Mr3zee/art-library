import { Group, Mesh, type BufferGeometry, type MeshStandardMaterial } from 'three'
import { tokens } from '../../design/design.ts'
import { t } from '../../texts/texts.ts'
import { Spring, type Motor } from '../springs.ts'
import type { LabelLook } from '../rooms/RoomDescription.ts'
import { createPaper } from './paperSheet.ts'
import { shareShadow } from './plainShadow.ts'
import { addFrame, addScrew, at } from './parts.ts'
import { defineObject, type Body, type BodyParts } from './RoomObject.ts'
import { slab } from './shapes.ts'
import { GRAIN_TILE, SolidBuilder } from './SolidBuilder.ts'
import { createTagCard } from './tagCard.ts'
import { TextSheet, type PaperText } from './TextSheet.ts'
import { SIGN_MM, type WheelSize } from './wheelPlan.ts'

/** The board is a panel with a raised field, which starts so far from its edge. */
const FIELD = { edge: 9, depth: 1.8 }
/** The papers on the front and on the back, without their brass frames. The front has the small label of the wishlist, and the reason needs more space. */
const FRONT = { width: 120, height: 19 }
const BACK = { width: 168, height: 56 }
const REASON_SIZE = 1.25
/** An embossed tape in a room whose labels are of tape: its thickness, and the slope of its light at its two long edges. */
const TAPE = { thickness: 1, bend: 0.4 }
/** The frame stands out over the paper by this much. */
const FRAME_MM = 1.4
/** The shadow doesn't show details that are smaller than this. */
const SHADOW_CELL = 5

/** The way from the middle of the board to the face of its field. */
const FACE_MM = SIGN_MM.depth / 2 + FIELD.depth

type Refusal = 'wheel.refusal' | 'wheel.film.refusal'

/**
 * The sign of a reading wheel: a panel of the wood of the wheel, with a small label in a frame. It hangs on the still axle between the two trays in front, and it closes the space between them.
 * When the wheel doesn't take a thing, the board turns around the axle and shows the reason on its back.
 */
export class WheelSign implements Body {
  readonly group = new Group()
  private readonly turn = new Spring(0, 0.003, tokens['motion.swing'])
  private readonly motor: Motor
  private readonly refusal: Refusal
  private readonly sides: readonly [front: MeshStandardMaterial, back: MeshStandardMaterial]
  private readonly geometries: BufferGeometry[] = []
  private readonly papers: Mesh[] = []
  private readonly tape: LabelLook['tape']
  private sheet: TextSheet | null = null
  onMove: () => void = () => undefined

  constructor({ materials, room, motor, look }: Pick<BodyParts, 'materials' | 'room' | 'motor' | 'look'>, { axle }: WheelSize, refusal: Refusal) {
    this.motor = motor
    this.refusal = refusal
    this.tape = look.label.tape
    this.sides = [materials.sign, materials.refusal]
    const { left, right, height, depth } = SIGN_MM
    const width = right - left
    this.group.position.set(room.cart.left + (left + right) / 2, axle.y, axle.z)
    const [wood, brass] = [new SolidBuilder(), new SolidBuilder()]
    const board = slab({ width, height, depth, round: 3, bevel: 1.4, steps: 4 })
    // The grain goes along the board, in its real size.
    const grain = board.getAttribute('uv')
    for (let index = 0; index < grain.count; index++) grain.setXY(index, (grain.getX(index) * 10) / GRAIN_TILE.length, (grain.getY(index) * 5) / GRAIN_TILE.width)
    wood.add(board, at(-width / 2, -height / 2, depth / 2), 1, 501)
    for (const side of [0, 1]) wood.block({ x: -width / 2 + FIELD.edge, y: -height / 2 + FIELD.edge, z: side ? -depth / 2 - FIELD.depth : depth / 2 - 0.5, width: width - 2 * FIELD.edge, height: height - 2 * FIELD.edge, depth: FIELD.depth + 0.5, bevel: 1.6, grain: 'x', seed: 502 + side })
    for (const [z, paper] of [[FACE_MM, FRONT], [-FACE_MM - FRAME_MM, BACK]] as const) addFrame(brass, -paper.width / 2 - 2, -paper.height / 2 - 2, z, paper.width + 4, paper.height + 4, FRAME_MM)
    for (const side of [-1, 1]) addScrew(brass, side * (FRONT.width / 2 + 7), 0, FACE_MM, 1.8, side)
    const parts = [new Mesh(wood.build(), materials.wood), new Mesh(brass.build(), materials.plainBrass)]
    shareShadow(parts, SHADOW_CELL)
    for (const part of parts) part.receiveShadow = true
    this.group.add(...parts)
  }

  /** Draws the two sides. @param density pixels for one millimeter */
  print(density: number) {
    const texts: PaperText[] = [
      { ...FRONT, text: t('wheel.sign'), size: tokens['size.sign-text'], font: 'font.label', tape: this.tape, lines: 1 },
      { ...BACK, text: t(this.refusal), size: tokens['size.sign-note'] * REASON_SIZE, font: 'font.label', color: 'color.night-ink.print', lines: 3 },
    ]
    this.sheet?.texture.dispose()
    this.sheet = new TextSheet(texts, density * 1.1)
    for (const side of this.sides) {
      side.map = this.sheet.texture
      side.needsUpdate = true
    }
    for (const paper of this.papers.splice(0)) this.group.remove(paper)
    for (const geometry of this.geometries.splice(0)) geometry.dispose()
    texts.forEach(({ width, height }, index) => {
      const rect = this.sheet?.rectOf(index) ?? [0, 0, 1, 1]
      const geometry = this.tape && index === 0 ? buildTape(FRONT, rect) : createPaper(width, height, rect).translate(0, height / 2, FACE_MM + 0.4)
      // The back is upside down, because the board turns around its long side.
      if (index === 1) geometry.rotateX(Math.PI)
      const paper = new Mesh(geometry, this.sides[index === 0 ? 0 : 1])
      paper.receiveShadow = true
      this.geometries.push(geometry)
      this.papers.push(paper)
      this.group.add(paper)
    })
    this.showBack()
  }

  /** The board hides the words on its back until it turns. */
  private showBack() {
    const [, back] = this.papers
    if (back) back.visible = this.group.rotation.x !== 0
  }

  refuse(isRefused: boolean) {
    this.turn.aim(isRefused ? Math.PI : 0)
    if (!this.turn.isAtRest) this.motor.start(this.step)
  }

  private readonly step = (seconds: number): boolean => {
    const isTurning = this.turn.step(seconds)
    this.group.rotation.x = this.turn.value
    this.showBack()
    this.onMove()
    return isTurning
  }

  dispose() {
    this.motor.stop(this.step)
    this.sheet?.texture.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

/** The tape is a thick strip that lies on the wood. It bends a little across its length, so a lamp is a soft line on it. */
function buildTape({ width, height }: { width: number; height: number }, rect: readonly [number, number, number, number]): BufferGeometry {
  const tape = createTagCard(width, height, rect, null, TAPE.thickness).translate(0, height / 2, FACE_MM + TAPE.thickness - 0.02)
  const [position, normal] = [tape.getAttribute('position'), tape.getAttribute('normal')]
  for (let index = 0; index < position.count; index++) if (normal.getZ(index) > 0.9) normal.setXYZ(index, normal.getX(index), (position.getY(index) / height) * 2 * TAPE.bend, 1)
  return tape
}

/** @param refusal the words on the back for the things of this room */
export const wheelSignOf = (size: WheelSize, refusal: Refusal) =>
  defineObject({
    create: (parts) => new WheelSign(parts, size, refusal),
    update: (body, { view }) => {
      body.refuse(view.isRefused || view.notice?.isFromCart === true)
    },
  })
