import { Box3, BufferGeometry, Group, MathUtils, Mesh, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { behind } from '../room.ts'
import { Spring, type Motor } from '../springs.ts'
import { WALL_Z } from './parts.ts'
import { createPaper, PAPER_MM } from './paperSheet.ts'
import { RING_HANG_MM, ringPlace } from './ringPlace.ts'
import { defineObject, type Body, type BodyParts, type GrabPoint, type Hotspot } from './RoomObject.ts'
import { labelPaper } from './labelForm.ts'
import { BEHIND, buildLoop, buildPin, buildStrings, hangOf, RING, RING_MIDDLE, type Strings } from './ringForm.ts'
import type { SpareLabel } from './SpareLabel.ts'

const FRONT_Z = 5.2
/** A label in the hand is in front of the books and of the crate. */
const HAND_Z = 82
/** The label goes to the side when it is this far in front of the furniture, and back only this near to its place. */
const FREE_Z = 60
const NEAR_MM = 1
/** The ring comes from above the room, in front of everything. Then it goes over the head of the pin, and drops onto the shaft. */
const COMES = { above: 90, over: 0.72, drops: 0.9 }
/** A shorter way of the hand is a click. */
const DRAG_MM = 9

export interface OldLabel {
  id: string
  name: string
}

/** The spare label prints the names of the old ones. */
type SpareText = Pick<SpareLabel, 'onPrint' | 'setNames' | 'rectOf'>

/**
 * The labels of the removed shelves on a brass ring. The ring hangs on a pin in the wall, and it is there only while it has a label. A label
 * comes from its shelf, and the user can pull the newest one back to a shelf.
 */

export class LabelRing implements Body {
  readonly group = new Group()
  /** The middle of the newest label. */
  readonly place: Vector3
  private readonly box: Box3
  private readonly hook: Vector3
  /** All of it except a label that leaves. The origin is the hook. */
  private readonly onHook = new Group()
  private readonly swinging = new Group()
  private readonly swing = new Spring(0, 0.002, tokens['motion.swing'])
  /** From 0 for a ring above the room to 1 for a ring on its pin. */
  private readonly there = new Spring(0, 0.002, { ...tokens['motion.settle'], bounce: 0 })
  /** The strings of the newest label, see `Strings`. */
  private readonly tied = new Spring(0, 0.01, { ...tokens['motion.wheel'], bounce: 0 })
  /** The labels go to their next places: from 1 when a new label came, or from -1 when the newest one left, to 0. */
  private readonly shift = new Spring(0, 0.01, tokens['motion.settle'])
  private readonly x = new Spring(0, 0.1, tokens['motion.follow'])
  private readonly y = new Spring(0, 0.1, tokens['motion.follow'])
  private readonly z = new Spring(0, 0.1, { ...tokens['motion.settle'], bounce: 0 })
  /** The bare pin. The ring on it has the pin in its own drawing. */
  private readonly pin: Mesh
  private readonly ring: Mesh
  private readonly rings: Readonly<Record<'loose' | 'onPin', BufferGeometry>>
  private readonly twine: Mesh
  private strung = ''
  /** All labels, or only the newest one while it is away from the other ones. */
  private readonly front: Mesh
  private readonly older: Mesh
  private readonly motor: Motor
  private labels: readonly OldLabel[] = []
  /** The number of the newest labels that are still on their way to the ring. */
  private expected = 0
  /** The reader has the ring in front. */
  private isAway = false
  /** The label that the hand gave to a shelf. */
  private takenId: string | null = null
  private hand: GrabPoint | null = null
  /** A label on its way to a shelf. The ring shows it until it is in front of the furniture, because the labels of the shelves have the light of the bookcase. */
  private leaving: (OldLabel & { place: Vector3 }) | null = null
  private readonly leavingPaper: Mesh
  private spare: SpareText | null = null
  private isFirst = true
  private printed = ''
  /** The newest label has a mesh of its own. */
  private isApart = false
  onMove: () => void = () => undefined

  constructor({ materials, room, motor }: BodyParts) {
    this.motor = motor
    const { x, y } = ringPlace(room)
    this.hook = behind(room, x, y, WALL_Z + 6)
    this.place = this.hook.clone().add(new Vector3(0, RING.label, FRONT_Z))
    const { width } = labelPaper()
    this.box = new Box3(this.hook.clone().add(new Vector3(-width / 2 - 3, -RING_HANG_MM, -4)), this.hook.clone().add(new Vector3(width / 2 + 3, 6, 10)))
    this.front = new Mesh(new BufferGeometry(), materials.spareLabel)
    this.older = new Mesh(new BufferGeometry(), materials.spareLabel)
    this.leavingPaper = new Mesh(new BufferGeometry(), materials.spareLabel)
    const loop = buildLoop(width)
    loop.twine.dispose()
    const pin = buildPin()
    this.pin = new Mesh(pin, materials.brass)
    // The pin is round, so it can swing with the ring, and both are one drawing.
    this.rings = { loose: loop.brass, onPin: mergeGeometries([loop.brass, pin]) }
    this.ring = new Mesh(this.rings.loose, materials.brass)
    this.twine = new Mesh(new BufferGeometry(), materials.twine)
    this.swinging.add(this.ring, this.twine, this.older, this.front)
    this.onHook.add(this.pin, this.swinging)
    this.onHook.position.copy(this.hook)
    this.group.add(this.onHook, this.leavingPaper)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    // The shadow of a thread is thinner than a point of the shadow picture.
    this.twine.castShadow = false
    this.placeRing()
    this.leavingPaper.visible = false
  }

  /** `null` while there is nothing to press. */
  get hotspot(): Hotspot | null {
    if (this.shown.length === 0 || this.isAway) return null
    return {
      order: 1,
      box: this.box,
      onHover: (isHovered) => {
        if (isHovered) this.touch(0.5)
      },
    }
  }

  private get shown(): readonly OldLabel[] {
    return this.labels.slice(this.expected).filter(({ id }) => id !== this.takenId)
  }

  /** The newest label isn't at its place on the ring. */
  private get isPulled(): boolean {
    return this.hand !== null || [this.x, this.y, this.z].some((spring) => !spring.isAtRest || spring.value !== 0)
  }

  /** The newest label that hangs on the ring now. */
  get frontId(): string | null {
    return this.shown[0]?.id ?? null
  }

  /** @param labels the newest one first @param spare it has the picture with the names */
  setLabels(labels: readonly OldLabel[], spare: SpareText, isAway: boolean) {
    // Each render of the room comes here, also when only the friends are new. The same labels draw no frame.
    const isSame = keyOf(labels) === keyOf(this.labels)
    if (isSame && this.spare === spare && this.isAway === isAway) return
    if (this.spare !== spare) {
      this.spare = spare
      spare.onPrint = () => {
        this.printed = ''
        this.build()
      }
    }
    if (this.takenId !== null && labels.map(({ id }) => id).join() !== this.labels.map(({ id }) => id).join()) this.takenId = null
    this.labels = labels
    this.isAway = isAway
    spare.setNames([...new Set([...labels, ...(this.leaving ? [this.leaving] : [])].map(({ name }) => name))].sort())
    this.build()
  }

  /** A label starts its way to the ring. @returns call it when the label is there */
  expect(): () => void {
    this.expected++
    // The label gets strings of its own.
    this.tied.jump(0)
    this.build()
    return () => {
      this.expected--
      if (this.shown.length > 1) this.shift.jump(1)
      this.shift.aim(0)
      this.build()
      this.touch()
    }
  }

  private build() {
    // The reader threw the last label away, and the empty ring left from the hand.
    if (this.isAway && this.labels.length === 0) this.there.jump(0)
    else this.there.aim(this.labels.length > 0 || this.isAway ? 1 : 0)
    // The ring that was there before the reader came doesn't come while the reader looks.
    if (this.isFirst && this.there.target === 1) {
      this.there.jump(1)
      this.tied.jump(1)
    }
    if (this.spare) this.isFirst = false
    const key = JSON.stringify([this.shown.map(({ id, name }) => [id, name]), this.isAway, this.mustPart])
    if (key !== this.printed) {
      this.printed = key
      const { width, height } = labelPaper()
      const papers = this.shown.map(({ name }, index) => {
        const { low, deep } = hangOf(index)
        return createPaper(width, height, this.spare?.rectOf(name) ?? [0, 0, 0, 0], { thickness: PAPER_MM.card, corner: 1.2, seed: index }).translate(0, RING.label + height / 2 - low, FRONT_Z - deep)
      })
      this.isApart = this.mustPart
      const newest = this.isApart ? 1 : papers.length
      for (const [mesh, parts] of [[this.front, papers.slice(0, newest)], [this.older, papers.slice(newest)]] as const) {
        mesh.geometry.dispose()
        mesh.visible = parts.length > 0
        mesh.geometry = parts.length > 0 ? mergeGeometries(parts) : new BufferGeometry()
      }
      for (const paper of papers) paper.dispose()
    }
    this.showLeaving()
    this.placeRing()
    this.motor.start(this.step)
  }

  /** Something moves the newest label or the other ones alone. */
  private get mustPart(): boolean {
    return this.isPulled || !this.shift.isAtRest
  }

  private placeRing() {
    const { swinging, pin, ring, there, isAway } = this
    const isOnPin = there.isAtRest && there.value === 1
    pin.visible = isAway || !isOnPin
    ring.geometry = isOnPin ? this.rings.onPin : this.rings.loose
    swinging.visible = !isAway && there.value > 0.005
    // Before it drops, the head of the pin is in the middle of the ring.
    const above = (COMES.above - this.hook.y) * (1 - MathUtils.smoothstep(there.value, 0, COMES.over))
    const front = (HAND_Z - this.hook.z) * (1 - MathUtils.smoothstep(there.value, COMES.over, COMES.drops))
    swinging.position.set(0, above - RING_MIDDLE * (1 - MathUtils.smoothstep(there.value, COMES.drops, 1)), front)
    const shift = this.shift.value
    this.older.position.set(0, shift * BEHIND.low, shift * BEHIND.deep)
    // A new label is at its place already, but the next one comes from behind.
    const next = Math.min(0, shift)
    this.front.position.set(this.x.value, this.y.value + next * BEHIND.low, this.z.value + next * BEHIND.deep)
    this.tie()
  }

  /** Each visible label has two strings. The ones of a label that comes or goes slip out of the knot and into it. */
  private tie() {
    const [out, shift] = [this.tied.value, this.shift.value]
    const newest: Strings = { ...hangOf(0), out }
    const shown = this.shown.slice(0, BEHIND.visible + 1).map((_, index): Strings => {
      const { low, deep } = hangOf(index)
      const from = index === 0 ? Math.min(0, shift) : shift
      return { low: low - from * BEHIND.low, deep: deep - from * BEHIND.deep, out: index === 0 && this.expected === 0 ? out : 1 }
    })
    const strings = this.expected > 0 ? [newest, ...shown] : shown
    const key = JSON.stringify(strings)
    if (key === this.strung) return
    this.strung = key
    this.twine.geometry.dispose()
    this.twine.geometry = buildStrings(labelPaper().width, strings)
  }

  touch(strength = 1) {
    this.swing.push(strength * 1.2)
    this.motor.start(this.step, true)
  }

  /** The hand pulls the newest label. @param point on the plane of the bookcase front */
  drag(point: GrabPoint) {
    this.hand = point
    this.build()
  }

  /** The label goes back to the ring. */
  release() {
    this.hand = null
    this.motor.start(this.step)
  }

  /** The place of a label on the ring. */
  placeOf(id: string): Vector3 {
    const { low, deep } = hangOf(Math.max(0, this.labels.findIndex((label) => label.id === id)))
    return this.place.clone().add(new Vector3(0, -low, -deep))
  }

  /** A label starts its way to a shelf. @param place where it is now */
  leave(id: string, place: Vector3) {
    const label = this.labels.find((each) => each.id === id)
    if (!label) return
    if (this.frontId === id && this.shown.length > 1) {
      // The next label has its strings already, and it comes to the front.
      this.tied.jump(1)
      this.shift.jump(-1)
      this.shift.aim(0)
    }
    this.leaving = { ...label, place }
    this.takenId = id
    this.build()
  }

  /** The label of `leave` is here now. @param place `null` when the shelf shows it from now on */
  moveLeaving(id: string, place: Vector3 | null) {
    if (this.leaving?.id !== id) return
    if (place) this.leaving.place = place
    else this.leaving = null
    this.showLeaving()
    this.onMove()
  }

  private showLeaving() {
    const { leaving, leavingPaper } = this
    leavingPaper.visible = leaving !== null
    if (!leaving) return
    leavingPaper.position.copy(leaving.place)
    const rect = this.spare?.rectOf(leaving.name) ?? [0, 0, 0, 0]
    const key = [leaving.id, ...rect].join()
    if (leavingPaper.name === key) return
    leavingPaper.name = key
    const { width, height } = labelPaper()
    leavingPaper.geometry.dispose()
    leavingPaper.geometry = createPaper(width, height, rect, { thickness: PAPER_MM.card, corner: 1.2 }).translate(0, height / 2, 0)
  }

  /** Gives the newest label to a shelf. @returns its place in the room */
  take(): Vector3 {
    const place = this.place.clone().add(this.front.position)
    this.hand = null
    for (const spring of [this.x, this.y, this.z]) spring.jump(0)
    this.front.position.set(0, 0, 0)
    return place
  }

  private readonly step = (seconds: number): boolean => {
    const { hand, place } = this
    if (hand) {
      this.x.aim(hand.x - place.x)
      this.y.aim(hand.y - place.y)
    } else {
      this.x.aim(0)
      this.y.aim(0)
    }
    const isAside = Math.hypot(this.x.value, this.y.value) > NEAR_MM
    this.z.aim(hand || isAside ? HAND_Z - place.z : 0)
    const isFree = this.z.value > FREE_Z - place.z
    const isOnPin = this.there.value > 0.99
    this.tied.aim(isOnPin && !hand && !isAside && (this.expected > 0 || this.shown.length > 0) ? 1 : 0)
    const springs = [this.swing, this.there, this.tied, this.shift, this.z, ...(isFree || !hand ? [this.x, this.y] : [])]
    const isMoving = springs.reduce((isMoving, spring) => spring.step(seconds) || isMoving, false)
    this.swinging.rotation.z = this.swing.value * 0.4
    this.placeRing()
    if (this.isApart !== this.mustPart) this.build()
    this.onMove()
    return isMoving || [this.x, this.y, this.z].some(({ isAtRest }) => !isAtRest)
  }

  dispose() {
    this.motor.stop(this.step)
    for (const geometry of Object.values(this.rings)) geometry.dispose()
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
    })
  }
}

const keyOf = (labels: readonly OldLabel[]) => JSON.stringify(labels.map(({ id, name }) => [id, name]))

export const oldLabels = defineObject({
  isMover: true,
  create: (parts) => new LabelRing(parts),
  update: (body, { engine, oldLabels }) => {
    if (engine) body.setLabels([...oldLabels.view.things].reverse(), engine.objects.spareLabel, oldLabels.isInFront)
  },
  describe: (body, { engine, oldLabels, isReady }) => {
    const { things } = oldLabels.view
    if (!isReady || things.length === 0) return []
    return [
      {
        role: 'button',
        name: 'old-labels',
        label: t('ring.spoken', { count: things.length }),
        hotspot: () => body?.hotspot ?? null,
        use: () => {
          playSound('label')
          body?.touch()
          oldLabels.open()
        },
        needsLongPress: true,
        grab: (start) => {
          const id = body?.frontId ?? null
          let isMoving = false
          return {
            move: (point) => {
              isMoving ||= Math.hypot(point.x - start.x, point.y - start.y) > DRAG_MM
              if (!isMoving) return
              body?.drag(point)
              engine?.markLanding(engine.shelfIndexAt(point.x, point.y))
            },
            end: ({ x, y }) => {
              engine?.markLanding(null)
              if (!isMoving) {
                oldLabels.open()
                return
              }
              const index = engine?.shelfIndexAt(x, y) ?? null
              if (body && id !== null && index !== null) {
                engine?.bringLabel(id, body.take())
                oldLabels.hangUp(id, index)
              } else body?.release()
            },
            cancel: () => {
              engine?.markLanding(null)
              body?.release()
            },
          }
        },
      },
    ]
  },
})
