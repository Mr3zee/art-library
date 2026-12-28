import { Group, Mesh } from 'three'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import type { SharedMaterials } from '../materials/materials.ts'
import type { PictureParts } from '../PictureParts.ts'
import type { PaperText, TextSheet } from '../objects/TextSheet.ts'
import { SOLID } from '../solidMarks.ts'
import { Spring } from '../springs.ts'
import { buildSignBody, buildSignPapers, REACH, SIDE_PAPER, SIGN } from './signForm.ts'
import { goalOf, MODES, SIXTH, type Mode } from './signTurn.ts'
import { signText } from './words.ts'

const STILL = 0.002
const TURN = tokens['motion.turn'] / 1000
/** The hand turns the sign evenly. The body follows it on its chain, so it goes a little too far and swings back. */
const HAND = { duration: TURN * 1.1, bounce: 0 }
const BODY = { duration: TURN * 0.8, bounce: tokens['motion.settle'].bounce }
/** The letters on a side, in millimeters. */
const LETTER = 10

/**
 * The part of the sign "New readers" that turns: the body with its three papers. The brass arm and the shadow never move, so they are parts of the meshes
 * of the ledger's stand, see `Ledger`.
 */
export class NewReadersSign {
  readonly group = new Group()
  private readonly paper: ReturnType<SharedMaterials['recipes']['paper']>
  private readonly papers: Mesh
  private readonly hand = new Spring(0, STILL, HAND)
  private readonly body = new Spring(0, STILL, BODY)
  private readonly sending: PictureParts
  /** The picture with its three papers, and the place of the first one. */
  private sheet: { picture: TextSheet; first: number } | null = null
  private goal = 0
  /** `null` before the first answer of the server. The papers say no mode then. */
  private mode: Mode | null = null

  constructor({ deskWood, recipes }: Pick<SharedMaterials, 'deskWood' | 'recipes'>, sending: PictureParts) {
    this.sending = sending
    this.paper = recipes.paper(undefined, true)
    const wood = new Mesh(buildSignBody(), deskWood)
    this.papers = new Mesh(undefined, this.paper)
    wood.userData[SOLID] = true
    this.group.add(wood, this.papers)
    this.group.position.set(SIGN.x, SIGN.low, SIGN.z)
  }

  /** @param offered the mode of the first motion, or `null`. @returns whether something changes in the picture */
  show(mode: Mode | null, offered: Mode | null): boolean {
    if (mode === null) return false
    const isFirst = this.mode === null
    this.mode = mode
    const goal = goalOf(this.goal, mode, offered)
    if (isFirst) {
      this.goal = goal
      this.hand.jump(goal)
      this.body.jump(goal)
      this.writeAgain()
      return true
    }
    if (goal === this.goal) return false
    this.goal = goal
    playSound('slide-out', { weight: 0.15 })
    return true
  }

  /** The corners of the body now, in millimeters of the desk top. */
  corners(): { x: number; y: number; z: number }[] {
    return MODES.flatMap((_, index) => {
      const angle = this.group.rotation.y + Math.PI + index * 2 * SIXTH
      return [0, SIGN.height].map((up) => ({ x: SIGN.x + Math.sin(angle) * REACH, y: SIGN.low + up, z: SIGN.z + Math.cos(angle) * REACH }))
    })
  }

  get isMoving(): boolean {
    return this.body.value !== this.goal || !this.body.isAtRest
  }

  step(seconds: number) {
    if (!this.isMoving) return
    this.hand.aim(this.goal)
    this.hand.step(seconds)
    this.body.aim(this.hand.value)
    this.body.step(seconds)
    if (this.hand.isAtRest && this.body.isAtRest) this.body.jump(this.goal)
    this.group.rotation.y = -this.body.value * SIXTH
  }

  /** What the three sides say. */
  get texts(): PaperText[] {
    return MODES.map((mode) => ({ text: signText(this.mode === null ? null : mode), ...SIDE_PAPER, size: LETTER, font: 'font.typewriter', lines: 2 }))
  }

  /** @param picture has `texts`, and `first` is the place of the first one */
  setPicture(picture: TextSheet, first: number) {
    this.sheet = { picture, first }
    this.paper.map = picture.texture
    this.paper.needsUpdate = true
    this.papers.geometry.dispose()
    this.papers.geometry = buildSignPapers(MODES.map((_, index) => picture.rectOf(first + index)))
    this.group.rotation.y = -this.body.value * SIXTH
  }

  private writeAgain() {
    const { sheet } = this
    if (!sheet) return
    for (const [index, text] of this.texts.entries()) {
      const place = sheet.picture.write(sheet.first + index, text)
      if (place) this.sending.change(sheet.picture.texture, place)
    }
  }

  dispose() {
    this.paper.dispose()
    for (const mesh of this.group.children) if (mesh instanceof Mesh) (mesh as Mesh).geometry.dispose()
  }
}
