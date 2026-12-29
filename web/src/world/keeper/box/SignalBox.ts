import { Color, Group, Mesh, type Material, Sphere, Vector2, Vector3, type BufferGeometry, type Texture } from 'three'
import { tokens } from '../../../design/design.ts'
import { playSound } from '../../../sound/player.ts'
import type { SharedMaterials } from '../../materials/materials.ts'
import { createSolidMaterial, dropPicture } from '../../materials/solidMaterial.ts'
import { Handled } from '../../objects/handled.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { at } from '../../objects/parts.ts'
import { TextSheet, type PaperText } from '../../objects/TextSheet.ts'
import { SOLID } from '../../solidMarks.ts'
import { Spring } from '../../springs.ts'
import type { PictureParts } from '../../PictureParts.ts'
import type { BoxLook, LampLook } from './boxLook.ts'
import { buildFace, buildFlap, buildLens, buildMoving, buildTag, FLAP, MOVING, poseOf, poseOfFlap, TAG, type MovingPart } from './boxForm.ts'
import { BOX, goalOfLever, LETTER, placeOfLamp, SLOTS, type BoxPaperName } from './boxPlan.ts'
import { buildCloth, buildNotice, NOTICE } from './clothForm.ts'
import { engraveFace } from './facePicture.ts'
import { flapWords } from './boxWords.ts'
import { faceLines, faceWords, listTongues, noticeWords, tagWords } from './faceWords.ts'
import { paintLenses, rectOfLight } from './lensPicture.ts'
import { MovingParts } from './MovingParts.ts'
import { buildTongue, placeOnTongue, TONGUE, widthOfTongue } from './tongueForm.ts'

const SECOND = tokens['motion.turn'] / 1000
/** Brass against its stop, and a thing that hangs. */
const [STOP, HANGS] = [tokens['motion.travel'].bounce, tokens['motion.ribbon-fall'].bounce]
const [GUARD, LEVER, FALL] = [{ duration: SECOND * 0.55, bounce: STOP }, { duration: SECOND * 0.45, bounce: STOP }, { duration: SECOND * 0.3, bounce: HANGS }]
const [BACK, GLOW, PRINT, SWING] = [{ duration: SECOND * 0.35, bounce: 0 }, { duration: SECOND * 0.3, bounce: 0 }, { duration: SECOND * 1.4, bounce: 0 }, { duration: SECOND * 0.8, bounce: HANGS }]
const CRANK = { duration: SECOND * 1.6, bounce: 0 }
const CRANK_TURNS = 2
/** One lamp after the other, from the left to the right. */
const EACH = SECOND * 0.16
/** The turns of the small wheel in a second. */
const WHEEL_SPEED = 1.1
/** The guard is open so far before the lever moves. */
const FREE = 0.8
/** A picture near to the reader has this many times the pixels of the room. */
const SHARPNESS = 3.2
/** A lamp shines this much brighter than a white paper, and a dark one has this part of its light. */
const [SHINE, DARK] = [1.25, 0.32]
const LAMPS = 10
/** The paper in the hand has gone so many lengths of its visible part. */
const TAKEN = 2.6
const TAG_PART = LAMPS
const TONGUE_PART = LAMPS + 1
const NOTICE_PART = LAMPS + 2
const TYPED = { font: 'font.typewriter', isInkCentered: true, lines: 1 } as const
const LISTS = ['RULES', 'KNOWN'] as const
const COVER = { duration: SECOND * 1.35, bounce: 0 }

const paperOfTongue = (name: BoxPaperName, text: string): PaperText => ({ font: 'font.typewriter', text, width: widthOfTongue(SLOTS[name]), height: TONGUE.long, size: LETTER, lines: 1, head: TONGUE.long * 0.45 })

const isSame = (a: LampLook, b: LampLook) => a.light === b.light && a.flap?.word === b.flap?.word && a.flap?.form === b.flap?.form
const NO_RESULT: LampLook = { light: 'DARK', flap: null }

/** One lamp: what it shows now, and how far its light and its flap are. */
class Lamp {
  look = NO_RESULT
  readonly light = new Spring(0, 0.004, GLOW)
  readonly drop = new Spring(0, 0.002, FALL)
  get isBack(): boolean {
    return this.light.value === 0 && this.drop.value === 0 && this.light.isAtRest && this.drop.isAtRest
  }
}

/**
 * The signal box "Other libraries" on the desk of the keeper. Its wood and its brass that never move are parts of the meshes of the ledger's stand. The rest
 * is four draw calls: the engraved face, the brass that moves, the ten lenses, and the papers.
 */
export class SignalBox {
  readonly group = new Group()
  private readonly face: Mesh
  private readonly plate: ReturnType<typeof createSolidMaterial>
  private readonly brass: MovingParts
  private readonly glass: ReturnType<typeof createSolidMaterial>
  private readonly lenses: BufferGeometry
  private readonly paper: ReturnType<SharedMaterials['recipes']['paper']>
  private readonly papers = new Mesh()
  private parts: MovingParts | null = null
  private sheet: TextSheet | null = null
  private readonly guard = new Spring(0, 0.001, GUARD)
  private readonly lever = new Spring(0, 0.001, LEVER)
  private readonly crank = new Handled(0, 0.002, CRANK)
  private readonly speed = new Spring(0, 0.004, SWING)
  /** The door of the key cabinet beside the box is shut, so the cloth can come over both. */
  canCover = true
  /** From 0 above the window to 1 over the box. */
  private readonly cover = new Handled(0, 0.0004, COVER)
  /** Above the window, in millimeters over the box. */
  private above = 2000
  private readonly linen: Mesh
  private readonly hidden: readonly Mesh[]
  private readonly tag = new Spring(0, 0.002, SWING)
  private readonly printed = new Handled(0, 0.002, PRINT)
  private readonly lists = { RULES: new Handled(0, 0.002, PRINT), KNOWN: new Handled(0, 0.002, PRINT) }
  private wheel = 0
  private readonly lamps = Array.from({ length: LAMPS }, () => new Lamp())
  /** The time since the lamps began to light up, in seconds. */
  private since = 0
  private stripText: string | null = null
  private readonly sending: PictureParts
  /** The words of the flaps, in the order of their papers in the picture. The other papers come after them. */
  private words: readonly string[] = []
  private look: BoxLook | null = null

  constructor({ surfaces, recipes, deskBrass }: Pick<SharedMaterials, 'surfaces' | 'recipes' | 'deskBrass'>, sending: PictureParts) {
    this.sending = sending
    this.plate = createSolidMaterial(
      { color: tokens['color.brass.base'], metalness: tokens['material.brass.metalness'] * 0.6, roughness: tokens['material.brass.roughness'] * 1.5, normalMap: surfaces.brass.normal, normalScale: new Vector2(0.6, 0.6) },
      { detail: surfaces.brass.detail, tile: surfaces.brass.tile, hasPictures: true, isOnDesk: true, isMetal: true },
    )
    // The light of a page by night doesn't come from the room, so a lens shines by itself in the same shader.
    const shine = { uNight: { value: 1 }, uNightPage: { value: new Color().setScalar(SHINE) }, uDayPage: { value: 0 } }
    this.glass = createSolidMaterial({ map: paintLenses(), roughness: 0.2 }, { hasPictures: true, night: shine })
    this.paper = recipes.paper(undefined, true)
    const around = new Sphere(new Vector3(0, BOX.height / 2, 0), BOX.width)
    this.face = new Mesh(buildFace(), this.plate)
    this.brass = new MovingParts(buildMoving(), around)
    this.lenses = joinGeometries(this.lamps.map((_, index) => {
      const { x, y } = placeOfLamp(index)
      return buildLens().applyMatrix4(at(x, y, 0))
    }))
    this.papers.material = this.paper
    const [brass, lenses] = [new Mesh(this.brass.geometry, deskBrass), new Mesh(this.lenses, this.glass)]
    brass.userData[SOLID] = true
    const { cloth } = surfaces
    this.linen = new Mesh(buildCloth(), createSolidMaterial(
      { color: tokens['color.placeholder.cloth'], roughness: tokens['material.cloth.roughness'], normalMap: cloth.normal, normalScale: new Vector2(0.4, 0.4) },
      { detail: cloth.detail, tile: cloth.tile, isOnDesk: true },
    ))
    this.linen.userData[SOLID] = true
    this.hidden = [this.face, brass, lenses]
    this.group.add(...this.hidden, this.papers, this.linen)
    this.group.position.set(BOX.x, 0, BOX.z)
    this.apply()
  }

  private get goal(): number {
    return this.look ? goalOfLever(this.look.mode, this.look.offered) : 0
  }

  /** @returns whether something changes in the picture */
  show(look: BoxLook): boolean {
    const before = this.look
    this.look = look
    if (!before) this.cover.jump(this.goalOfCover)
    // Nobody sees the box below the cloth, so its parts are at their places when the cloth goes up.
    const isHidden = this.cover.value === 1
    if (!before || isHidden) {
      this.lever.jump(goalOfLever(look.mode, look.offered))
      this.guard.jump(Number(look.offered !== null))
      this.tag.jump(Number(look.isLocked))
      for (const name of LISTS) this.lists[name].jump(this.goalOfList(name))
      this.apply()
      return true
    }
    if (look.isTesting && !before.isTesting) {
      this.crank.aim(this.crank.target + CRANK_TURNS * 2 * Math.PI)
      this.speed.aim(1)
      playSound('slide-out', { weight: 0.5 })
    } else if (!look.isTesting && before.isTesting) this.speed.aim(0)
    if (look.offered !== before.offered || look.mode !== before.mode) playSound('slide-out', { weight: 0.3 })
    this.tag.aim(Number(look.isLocked))
    return this.isMoving
  }

  private get goalOfCover(): number {
    return Number((this.look?.isCovered ?? false) && this.canCover)
  }

  /** The cloth is out of the view, and it stays there. */
  get isBare(): boolean {
    return this.cover.value === 0 && !this.look?.isCovered
  }

  /** The cloth is over the box and over the cabinet beside it. */
  get isUnderCloth(): boolean {
    return this.cover.value === 1
  }

  /** The guard is open from the first motion until the lever stands at a position again. */
  private get wantsOpen(): boolean {
    return (this.look?.offered ?? null) !== null || this.lever.value !== this.goal || !this.lever.isAtRest
  }

  private lookOf(index: number): LampLook {
    return this.look?.lamps[index] ?? NO_RESULT
  }

  private get hasOldLamps(): boolean {
    return this.lamps.some((lamp, index) => !isSame(lamp.look, this.lookOf(index)))
  }

  private get wantedStrip(): string | null {
    return this.look?.strip ?? null
  }

  get isMoving(): boolean {
    const { look, guard, lever, crank, speed, tag, printed, lamps } = this
    if (!look) return false
    const isLeverMoving = this.wantsOpen !== (guard.value === 1) || !guard.isAtRest || !lever.isAtRest || lever.value !== this.goal
    const isTestMoving = !crank.isAtRest || speed.value !== 0 || speed.target !== 0
    const areLampsMoving = this.hasOldLamps || lamps.some(({ look: { flap }, light, drop }) => [light, drop].some((spring) => !spring.isAtRest || spring.value !== Number(flap !== null)))
    const isStripMoving = this.stripText !== this.wantedStrip || !printed.isAtRest || printed.value !== this.goalOfStrip
    const areListsMoving = LISTS.some((name) => !this.lists[name].isAtRest || this.lists[name].value !== this.goalOfList(name))
    return areListsMoving || isLeverMoving || isTestMoving || areLampsMoving || isStripMoving || !tag.isAtRest || !this.cover.isAtRest || this.cover.target !== this.goalOfCover
  }

  step(seconds: number) {
    // At rest, the graphics card keeps the forms that it has.
    if (!this.isMoving) return
    const { guard, lever, crank, speed } = this
    guard.aim(Number(this.wantsOpen))
    guard.step(seconds)
    if (guard.value > FREE) lever.aim(this.goal)
    const was = lever.value
    lever.step(seconds)
    if (was !== lever.value && lever.isAtRest) playSound('stamp', { weight: 0.4 })
    crank.step(seconds)
    speed.step(seconds)
    this.wheel += Math.max(0, speed.value) * WHEEL_SPEED * 2 * Math.PI * seconds
    this.tag.step(seconds)
    if (this.cover.target !== this.goalOfCover) {
      this.cover.aim(this.goalOfCover)
      playSound('paper', { weight: 0.6 })
    }
    this.cover.step(seconds)
    this.stepLamps(seconds)
    this.stepStrip(seconds)
    for (const name of LISTS) this.stepPaper(this.lists[name], this.goalOfList(name), seconds)
    this.apply()
  }

  /** The old results go first: all flaps go up, and all lamps go dark. Then the new ones come one after the other. */
  private stepLamps(seconds: number) {
    if (this.hasOldLamps) {
      this.since = 0
      for (const { light, drop } of this.lamps) {
        for (const spring of [light, drop]) {
          spring.configure(BACK)
          spring.aim(0)
          spring.step(seconds)
        }
      }
      // The new results wait until the hand lets go of the crank.
      if (this.lamps.some((lamp) => !lamp.isBack) || !this.crank.isAtRest) return
      this.lamps.forEach((lamp, index) => {
        lamp.look = this.lookOf(index)
        lamp.light.configure(GLOW)
        lamp.drop.configure(FALL)
      })
      this.buildPapers()
      return
    }
    this.since += seconds
    for (const [index, { look, light, drop }] of this.lamps.entries()) {
      if (look.flap === null || this.since < index * EACH) continue
      if (drop.target === 0) playSound('paper', { weight: 0.1 })
      for (const spring of [light, drop]) {
        spring.aim(1)
        spring.step(seconds)
      }
    }
  }

  /** How much of the strip is out of the slot. The hand pulls it down, out of the view. */
  private get goalOfStrip(): number {
    // The steps for a new domain come without a lamp, so they have nothing to wait for.
    const wait = this.lamps.some(({ look: { flap } }) => flap !== null) ? LAMPS * EACH : 0
    const isReady = this.cover.value === 0 && this.stripText !== null && this.stripText === this.wantedStrip && !this.hasOldLamps && this.since >= wait
    return !isReady ? 0 : this.look?.inHand === 'STRIP' ? TAKEN : 1
  }

  private goalOfList(name: (typeof LISTS)[number]): number {
    // The papers hang lower than the cloth, so they come out when it is gone.
    return !this.look?.hasLists || this.cover.value !== 0 ? 0 : this.look.inHand === name ? TAKEN : 1
  }

  /** The strip comes after the last lamp. An old one goes back into the box first. */
  private stepStrip(seconds: number) {
    const { printed: way } = this
    if (this.stripText !== this.wantedStrip && way.value === 0) {
      this.stripText = this.wantedStrip
      this.writeStrip()
      return
    }
    this.stepPaper(way, this.goalOfStrip, seconds)
  }

  private stepPaper(way: Handled, goal: number, seconds: number) {
    if (way.target !== goal) {
      way.aim(goal)
      playSound('paper', { weight: 0.3 })
    }
    way.step(seconds)
  }

  private apply() {
    const values: Readonly<Record<MovingPart, number>> = { lever: this.lever.value, guard: this.guard.value, crank: this.crank.value, wheel: this.wheel, pin: this.tag.value }
    for (const [index, part] of MOVING.entries()) this.brass.move(index, poseOf(part, values[part]))
    for (const [index, { drop }] of this.lamps.entries()) this.parts?.move(index, poseOfFlap(index, drop.value))
    this.parts?.move(TAG_PART, poseOf('pin', this.tag.value))
    this.hang()
    for (const [index, { value: out }] of [this.printed, this.lists.RULES, this.lists.KNOWN].entries()) {
      this.parts?.bend(index === 0 ? TONGUE_PART : NOTICE_PART + index, (point, normal) => {
        const { y, z, ny, nz } = placeOnTongue(out, -point.y)
        point.set(point.x, y, z)
        normal.set(0, ny, nz)
      })
    }
    this.light()
  }

  /** The cloth comes down from above the window with its paper, and it goes back up. Below it, the room draws nothing of the box that it hides. */
  private hang() {
    const { value } = this.cover
    const up = (1 - value) * this.above
    this.linen.position.y = up
    this.linen.visible = value > 0
    for (const mesh of this.hidden) mesh.visible = value < 1
    this.parts?.move(NOTICE_PART, at(0, NOTICE.y + up, 0))
  }

  /** @param above the height over the box where nobody sees the cloth, in millimeters */
  setAbove(above: number) {
    this.above = above
    this.hang()
  }

  /** Each lens shows its part of the picture, and its brightness is the light of its lamp. */
  private light() {
    const [rect, tint] = [this.lenses.getAttribute('pictureRect'), this.lenses.getAttribute('tint')]
    const each = tint.count / LAMPS
    this.lamps.forEach(({ look, light }, index) => {
      const isLit = look.light !== 'DARK' && light.value > 0
      const [x, y, width, height] = rectOfLight(isLit ? look.light : 'DARK')
      const bright = isLit ? DARK + (1 - DARK) * light.value : DARK
      for (let point = index * each; point < (index + 1) * each; point++) {
        rect.setXYZW(point, x, y, width, height)
        tint.setX(point, bright)
      }
    })
    rect.needsUpdate = tint.needsUpdate = true
  }

  get pictures(): readonly Texture[] {
    return [this.plate.map, this.sheet?.texture, this.glass.map].filter((picture) => picture != null)
  }

  get texts(): readonly string[] {
    return this.sheet?.texts ?? []
  }

  /** @param density pixels for one millimeter */
  print(density: number) {
    dropPicture(this.plate)
    this.plate.map = engraveFace(faceWords(), faceLines(), density * SHARPNESS)
    this.plate.needsUpdate = true
    this.sheet?.texture.dispose()
    this.words = flapWords()
    const tongues = listTongues()
    this.sheet = new TextSheet([
      ...this.words.map((text): PaperText => ({ ...TYPED, text, width: FLAP.width, height: FLAP.height, size: LETTER })),
      { ...TYPED, text: tagWords(), width: TAG.width, height: TAG.height, size: LETTER, lines: 2, head: TAG.head },
      this.stripPaper,
      { ...TYPED, text: noticeWords(), width: NOTICE.width, height: NOTICE.height, size: NOTICE.text, lines: 2 },
      ...LISTS.map((name) => paperOfTongue(name, tongues[name])),
    ], density * SHARPNESS)
    this.paper.map = this.sheet.texture
    this.paper.needsUpdate = true
    this.buildPapers()
  }

  private get stripPaper(): PaperText {
    return paperOfTongue('STRIP', this.stripText ?? '')
  }

  /** Only the strip has words that nobody knows before a test, so the rest of the picture stays. */
  private writeStrip() {
    const { sheet } = this
    const place = sheet?.write(this.words.length + 1, this.stripPaper)
    if (sheet && place) this.sending.change(sheet.texture, place)
  }

  private buildPapers() {
    const { sheet, words } = this
    if (!sheet) return
    this.parts?.dispose()
    this.parts = new MovingParts([
      ...this.lamps.map(({ look: { flap } }) => buildFlap(flap?.form ?? 'PAPER', sheet.rectOf(Math.max(0, words.indexOf(flap?.word ?? ''))))),
      buildTag(sheet.rectOf(words.length)),
      buildTongue(SLOTS.STRIP, sheet.rectOf(words.length + 1)),
      buildNotice(sheet.rectOf(words.length + 2)),
      ...LISTS.map((name, index) => buildTongue(SLOTS[name], sheet.rectOf(words.length + 3 + index))),
    ], new Sphere(new Vector3(0, BOX.height / 2, 0), BOX.width))
    this.papers.geometry = this.parts.geometry
    this.apply()
  }

  /** Frees the pictures on the graphics card. The next drawing uploads them again. */
  release() {
    dropPicture(this.plate)
    for (const picture of [this.sheet?.texture, this.glass.map]) picture?.dispose()
  }

  /** For the tests. */
  probe() {
    return { lever: this.lever.value, guard: this.guard.value, isTurning: this.speed.value > 0, strip: this.printed.value, lists: LISTS.map((name) => this.lists[name].value), cover: this.cover.value, lamps: this.lamps.map(({ look, light, drop }) => ({ light: light.value > 0 ? look.light : 'DARK', shine: light.value, drop: drop.value })) }
  }

  dispose() {
    this.parts?.dispose()
    this.brass.dispose()
    this.lenses.dispose()
    this.face.geometry.dispose()
    this.linen.geometry.dispose()
    this.release()
    for (const material of [this.plate, this.glass, this.paper, this.linen.material as Material]) material.dispose()
  }
}
