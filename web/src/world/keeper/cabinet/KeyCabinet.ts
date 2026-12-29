import { Color, Group, Mesh, Sphere, Vector2, Vector3, type BufferGeometry } from 'three'
import { tokens } from '../../../design/design.ts'
import { playSound } from '../../../sound/player.ts'
import type { SharedMaterials } from '../../materials/materials.ts'
import { createSolidMaterial } from '../../materials/solidMaterial.ts'
import type { PictureParts } from '../../PictureParts.ts'
import { createGlass } from '../../objects/deskPaints.ts'
import { Handled } from '../../objects/handled.ts'
import { joinGeometries } from '../../objects/joinGeometries.ts'
import { at } from '../../objects/parts.ts'
import { patchOf, type PaperText, type TextSheet } from '../../objects/TextSheet.ts'
import { SOLID } from '../../solidMarks.ts'
import { MovingParts } from '../box/MovingParts.ts'
import type { CabinetAction } from './cabinetAction.ts'
import { buildCabinetFelt, buildCord, buildDocument, buildDoor, buildHookLabel, buildKeyTag, buildOutline, buildPane, shadeFelt } from './cabinetForm.ts'
import { CABINET, DOOR, HOOKS, LABEL, LETTER, SHEET, TAG } from './cabinetPlan.ts'
import { documentTitle, hookLabel, inGroups, waitingTag } from './cabinetWords.ts'
import { HangingKey, PLACE } from './HangingKey.ts'
import { shadowOnWay } from './keyWay.ts'

const SECOND = tokens['motion.turn'] / 1000
const SWING = { duration: SECOND * 1.5, bounce: 0 }
const CARRY = { duration: SECOND * 1.5, bounce: 0 }
const PULL = { duration: SECOND * 1.35, bounce: 0 }
const TYPED = { font: 'font.typewriter', weight: 400 } as const

export interface CabinetLook {
  /** What the server knows about the key. `null` without a domain. */
  key: { id: string; hasCopy: boolean; nextId: string | null } | null
  /** All known libraries refuse the key, so its tag is red. */
  isRefused: boolean
  /** The action of the first motion, or `null`. */
  offered: CabinetAction | null
  /** The hand has the document from the door. */
  isDocumentInHand: boolean
}

/** The parts of the mesh with all papers, in their order. */
const PARTS = ['labels', 'outline', 'cord', 'document', 'tag', 'nextTag'] as const
type Part = (typeof PARTS)[number]
/** The papers in the picture, in their order. */
const PAPERS = { inUse: 0, copy: 1, document: 2, tag: 3, nextTag: 4, twine: 5, cord: 6 } as const

/**
 * The key cabinet: the steel key that is in use, the brass copy, and the place for a new key. The library makes its keys itself, so they come out of the slot
 * in the base and go back into it. The copy is in the hand of the keeper, so it comes from above. Its body and its hooks never move, so they are parts of the
 * meshes of the ledger's stand. The keys have the form of the brass key on its board, so they send no bytes of their own.
 */
export class KeyCabinet {
  readonly group = new Group()
  /** All parts without words. They can go to the graphics card before the walk, and the picture with the words goes there in parts, see `PictureParts`. */
  readonly solids = new Group()
  /** Turns around the axis of the hinges. */
  readonly door = new Group()
  private readonly steel: ReturnType<typeof createSolidMaterial>
  private readonly glass = createGlass()
  private readonly paper: ReturnType<SharedMaterials['recipes']['paper']>
  private readonly green: ReturnType<SharedMaterials['recipes']['felt']>
  private readonly keys: Readonly<Record<'inUse' | 'copy' | 'next', Mesh>>
  private readonly papers: Mesh
  private readonly felt = buildCabinetFelt()
  private parts: MovingParts | null = null
  private readonly sending: PictureParts
  private readonly swing = new Handled(0, 0.0004, SWING)
  private readonly inUse = new HangingKey('SLOT', CARRY)
  private readonly next = new HangingKey('SLOT', CARRY)
  private readonly copy = new HangingKey('HAND', CARRY)
  /** The way of the document from 0 in the door to 1 above the window. */
  private readonly taken = new Handled(0, 0.0004, PULL)
  private wantsOpen = false
  /** Above the window, in millimeters over the cabinet. */
  private above = 2000
  /** The shadows that are on the felt now. */
  private shaded = ''
  private sheet: { picture: TextSheet; first: number } | null = null
  private look: CabinetLook | null = null

  /** @param form the brass key, see `BrassKey` */
  constructor({ deskWood, keyBrass, surfaces, recipes }: Pick<SharedMaterials, 'deskWood' | 'keyBrass' | 'surfaces' | 'recipes'>, form: BufferGeometry, sending: PictureParts) {
    this.sending = sending
    this.steel = createSolidMaterial(
      { color: new Color(tokens['color.pad.steel']).multiplyScalar(0.8), metalness: tokens['material.brass.metalness'], roughness: tokens['material.brass.roughness'] * 0.8, normalMap: surfaces.brass.normal, normalScale: new Vector2(0.2, 0.2) },
      { detail: surfaces.brass.detail, tile: surfaces.brass.tile, isOnDesk: true, isMetal: true },
    )
    this.paper = recipes.paper(undefined, true)
    // The same felt as the one of the key board, with the shadows of the keys.
    this.green = recipes.felt(tokens['color.pad.tin'], true, true)
    this.keys = { inUse: new Mesh(form, this.steel), copy: new Mesh(form, keyBrass), next: new Mesh(form, this.steel) }
    this.papers = new Mesh(undefined, this.paper)
    const [door, felt] = [new Mesh(buildDoor(), deskWood), new Mesh(this.felt, this.green)]
    for (const mesh of [door, felt, ...Object.values(this.keys)]) mesh.userData[SOLID] = true
    this.door.add(door, new Mesh(buildPane(), this.glass))
    this.door.position.set(DOOR.hinge, 0, 0)
    this.solids.add(felt, this.door, ...Object.values(this.keys))
    this.group.add(this.solids, this.papers)
    this.group.position.set(CABINET.x, 0, CABINET.z)
    this.apply()
  }

  /** @returns whether something changes in the picture */
  show(look: CabinetLook): boolean {
    const isFirst = this.look === null
    this.look = look
    const { inUse, next, copy } = this
    const { key, offered } = look
    // A key with another tag is another thing for the eye, so the red tag also comes with a key out of the slot.
    inUse.wanted = key && `${look.isRefused ? 'REFUSED' : 'GOOD'} ${key.id}`
    inUse.isHeld = offered === 'REPLACE'
    next.wanted = key?.nextId ?? null
    next.isHeld = offered === 'FINISH_REPLACEMENT'
    copy.wanted = key && (key.hasCopy || offered === 'CONFIRM_COPY') ? 'COPY' : null
    copy.isHeld = key?.hasCopy === false
    if (isFirst) {
      for (const each of [inUse, next, copy]) each.jump()
      this.writeAgain()
      this.apply()
      return true
    }
    return this.isMoving
  }

  setOpen(isOpen: boolean) {
    this.wantsOpen = isOpen
  }

  /** @param above the height over the cabinet where nobody sees a thing, in millimeters */
  setAbove(above: number) {
    this.above = above
  }

  /** The door is shut and at rest, so the cloth can come over it. */
  get isShut(): boolean {
    return this.swing.value === 0 && this.swing.isAtRest
  }

  private get isWideOpen(): boolean {
    return this.swing.value === 1 && this.swing.isAtRest
  }

  /** The copy and the document go through the opening of the door, so it stays open until they are at their places. */
  private get goalOfDoor(): number {
    return Number(this.wantsOpen || (this.isWideOpen && this.isHandInside))
  }

  private get isHandInside(): boolean {
    return this.copy.isMoving || !this.taken.isAtRest || this.taken.value !== this.goalOfDocument
  }

  private get goalOfDocument(): number {
    return Number(this.look?.isDocumentInHand ?? false)
  }

  get isMoving(): boolean {
    if (this.look === null) return false
    return !this.swing.isAtRest || this.swing.value !== this.goalOfDoor || this.inUse.isMoving || this.next.isMoving || (this.isWideOpen && this.isHandInside)
  }

  step(seconds: number) {
    if (!this.isMoving) return
    const { swing, taken, inUse, next, copy, goalOfDoor, goalOfDocument } = this
    if (swing.target !== goalOfDoor) {
      swing.aim(goalOfDoor)
      playSound('slide-out', { weight: 0.4 })
    }
    // The hand is in the cabinet only while the door stands wide open.
    if (this.isWideOpen) {
      this.carry(copy, seconds)
      if (taken.target !== goalOfDocument) {
        taken.aim(goalOfDocument)
        playSound('paper', { weight: 0.3 })
      }
      taken.step(seconds)
    }
    swing.step(seconds)
    if (this.carry(inUse, seconds)) this.writeAgain()
    this.carry(next, seconds)
    this.apply()
  }

  /** @returns whether the key has another tag now */
  private carry(key: HangingKey, seconds: number): boolean {
    const was = key.value
    const isChanged = key.step(seconds)
    if (was !== PLACE.onHook && key.value === PLACE.onHook) playSound('stamp', { weight: 0.2 })
    return isChanged
  }

  private apply() {
    const { keys, above } = this
    this.door.rotation.y = this.swing.value * DOOR.open
    this.door.updateMatrix()
    const away = at(0, 0, 0).makeScale(0, 0, 0)
    const poseOf = (mesh: Mesh, key: HangingKey, x: number) => {
      const { y, z } = key.placeIn(above)
      mesh.position.set(x, y, z)
      mesh.visible = key.shown !== null && key.value !== PLACE.away
      return mesh.visible ? at(x, y, z) : away
    }
    const poses: Readonly<Record<Part, ReturnType<typeof at>>> = {
      labels: at(0, 0, 0),
      outline: at(0, 0, 0),
      tag: poseOf(keys.inUse, this.inUse, HOOKS.IN_USE),
      cord: poseOf(keys.copy, this.copy, HOOKS.COPY),
      nextTag: poseOf(keys.next, this.next, HOOKS.NEXT),
      document: this.look?.key && this.taken.value < 1 ? this.door.matrix.clone().multiply(at(0, this.taken.value * above, 0)) : away,
    }
    PARTS.forEach((part, index) => { this.parts?.move(index, poses[part]) })
    const shares = { IN_USE: shadowOnWay('SLOT', this.inUse.value), COPY: shadowOnWay('HAND', this.copy.value), NEXT: shadowOnWay('SLOT', this.next.value) }
    const shaded = Object.values(shares).join()
    if (shaded === this.shaded) return
    this.shaded = shaded
    shadeFelt(this.felt, shares)
  }

  get texts(): PaperText[] {
    const [state = '', id = ''] = this.inUse.shown?.split(' ') ?? []
    const red = { ground: tokens['color.ink.stamp'], ink: tokens['color.leather.light'] }
    const label = { ...TYPED, width: LABEL.width, height: LABEL.height, size: LETTER, lines: 1, isInkCentered: true }
    const tag = { ...TYPED, width: TAG.width, height: TAG.height, size: LETTER, lines: TAG.lines }
    const thread = (twine: string): PaperText => ({ ...TYPED, text: '', width: 6, height: 6, size: 1, lines: 1, patches: { twine, paper: tokens['color.leather.light'] } })
    return [
      { ...label, text: hookLabel('IN_USE') },
      { ...label, text: hookLabel('COPY') },
      { ...TYPED, text: documentTitle(), width: SHEET.width, height: SHEET.height, size: LETTER * 1.3, lines: 2 },
      { ...tag, text: inGroups(id), tape: state === 'REFUSED' ? red : null },
      { ...tag, text: waitingTag() },
      thread(tokens['color.twine']),
      thread(tokens['color.ink.stamp']),
    ]
  }

  /** @param picture has `texts`, and `first` is the place of the first one */
  setPicture(picture: TextSheet, first: number) {
    this.sheet = { picture, first }
    this.paper.map = picture.texture
    this.paper.needsUpdate = true
    const rect = (name: keyof typeof PAPERS) => picture.rectOf(first + PAPERS[name])
    const color = ([x, y, width, height]: readonly [number, number, number, number]) => [x + width / 2, y + height / 2, 0, 0] as const
    this.parts?.dispose()
    // The ball is around the shut cabinet. A larger one would reach into the view at the card, and the room would draw the papers there.
    this.parts = new MovingParts([
      buildLabels(rect('inUse'), rect('copy')),
      buildOutline(color(patchOf(rect('twine'), 'paper'))),
      buildCord(color(patchOf(rect('cord'), 'color'))),
      buildDocument(rect('document')),
      buildKeyTag(rect('tag'), color(patchOf(rect('twine'), 'color'))),
      buildKeyTag(rect('nextTag'), color(patchOf(rect('twine'), 'color'))),
    ], new Sphere(new Vector3(0, (CABINET.foot + CABINET.height) / 2, 0), CABINET.width * 0.8))
    this.papers.geometry = this.parts.geometry
    this.apply()
  }

  /** Only the ID of the key comes from the server. Nobody sees the tag while it changes. */
  private writeAgain() {
    const { sheet } = this
    const text = this.texts[PAPERS.tag]
    if (!sheet || !text) return
    const place = sheet.picture.write(sheet.first + PAPERS.tag, text)
    if (place) this.sending.change(sheet.picture.texture, place)
  }

  /** For the tests. */
  probe() {
    const { inUse, copy, next } = this
    return { door: this.swing.value, keys: { inUse: inUse.value, copy: copy.value, next: next.value }, tag: this.texts[PAPERS.tag]?.text ?? '', document: this.taken.value }
  }

  dispose() {
    this.parts?.dispose()
    // The keys have the form of the brass key, which disposes it.
    this.group.traverse((thing) => {
      if (thing instanceof Mesh && !Object.values(this.keys).includes(thing as Mesh)) (thing as Mesh).geometry.dispose()
    })
    for (const material of [this.steel, this.glass, this.paper, this.green]) material.dispose()
  }
}

function buildLabels(inUse: Parameters<typeof buildHookLabel>[1], copy: Parameters<typeof buildHookLabel>[1]): BufferGeometry {
  return joinGeometries([buildHookLabel('IN_USE', inUse), buildHookLabel('COPY', copy)])
}
