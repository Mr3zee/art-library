import { Box3, BufferGeometry, CylinderGeometry, Group, Mesh, SphereGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tokens } from '../../design/design.ts'
import { playSound } from '../../sound/player.ts'
import { t } from '../../texts/texts.ts'
import { smooth } from '../books/pose.ts'
import { behind } from '../room.ts'
import { SoftSpring, Spring, type Motor } from '../springs.ts'
import { at, facing, WALL_Z } from './parts.ts'
import { createPaper, PAPER_MM } from './paperSheet.ts'
import { RING_HANG_MM, ringPlace } from './ringPlace.ts'
import { defineObject, type Body, type BodyParts, type GrabPoint, type Hotspot } from './RoomObject.ts'
import { labelPaper } from './labelForm.ts'
import { buildLoop, hangOf, PIN_MM, RING } from './ringForm.ts'
import { SolidBuilder } from './SolidBuilder.ts'
import type { SpareLabel } from './SpareLabel.ts'

const FRONT_Z = 5.2
/** A label in the hand is in front of the books and of the crate. */
const HAND_Z = 82
/** The label goes to the side when it is this far in front of the furniture, and back only this near to its place. */
const FREE_Z = 60
const NEAR_MM = 1
/** The part of the way of the ring after which it is in front of its pin. */
const LOWERED = 0.6
/** A shorter way of the hand is a click. */
const DRAG_MM = 9

export interface OldLabel {
  id: string
  name: string
}

/**
 * The labels of the removed shelves on a brass ring. The ring hangs on a hook on the wall, and it is there only while it has a label. A label
 * comes from its shelf, and the user can pull the newest one back to a shelf.
 */
/** The spare label prints the names of the old ones. */
type SpareText = Pick<SpareLabel, 'onPrint' | 'setNames' | 'rectOf'>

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
  /** From 0 without labels to 1. */
  private readonly there = new SoftSpring(0, 0.002, tokens['motion.paper'], tokens['motion.take'])
  /** A hand brings the ring from above the window, and takes the empty one away there. The furniture is below it. */
  private readonly above: number
  private readonly x = new Spring(0, 0.1, tokens['motion.follow'])
  private readonly y = new Spring(0, 0.1, tokens['motion.follow'])
  private readonly z = new Spring(0, 0.1, { ...tokens['motion.settle'], bounce: 0 })
  /** The bare pin, while the reader has the ring. */
  private readonly pin: Mesh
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
    const pin = new SolidBuilder()
    pin.add(new CylinderGeometry(PIN_MM, PIN_MM, 8, 24), facing(0, 0, 0))
    // The head is flat, so the ring lies behind it, and the ring in the hand passes in front of it.
    pin.add(new SphereGeometry(2.2, 32, 20).scale(1, 1, 0.7), at(0, 0, 4.5))
    const loop = buildLoop(width, FRONT_Z + 0.3)
    this.above = room.height - y + 2 * RING_HANG_MM
    this.front = new Mesh(new BufferGeometry(), materials.spareLabel)
    this.older = new Mesh(new BufferGeometry(), materials.spareLabel)
    this.leavingPaper = new Mesh(new BufferGeometry(), materials.spareLabel)
    // The pin is round, so it can swing with the ring, and both are one drawing. The pin of its own is there while the ring is away or on its way.
    const head = pin.build()
    this.pin = new Mesh(head, materials.brass)
    const twine = new Mesh(loop.twine, materials.twine)
    this.swinging.add(new Mesh(mergeGeometries([loop.brass, head]), materials.brass), twine, this.older, this.front)
    loop.brass.dispose()
    this.onHook.add(this.pin, this.swinging)
    this.onHook.position.copy(this.hook)
    this.group.add(this.onHook, this.leavingPaper)
    this.group.traverse((object) => {
      object.castShadow = true
      object.receiveShadow = true
    })
    // The shadow of a thread is thinner than a point of the shadow picture.
    twine.castShadow = false
    this.onHook.visible = false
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
    this.build()
    return () => {
      this.expected--
      this.build()
      this.touch()
    }
  }

  private build() {
    this.there.aim(this.labels.length > 0 || this.isAway ? 1 : 0)
    // The ring that was there before the reader came doesn't come while the reader looks.
    if (this.isFirst && this.there.target === 1) this.there.jump(1)
    if (this.spare) this.isFirst = false
    const key = JSON.stringify([this.shown.map(({ id, name }) => [id, name]), this.isAway, this.isPulled])
    if (key !== this.printed) {
      this.printed = key
      this.swinging.visible = !this.isAway
      const { width, height } = labelPaper()
      const papers = this.shown.map(({ name }, index) => {
        const { low, deep } = hangOf(index)
        return createPaper(width, height, this.spare?.rectOf(name) ?? [0, 0, 0, 0], { thickness: PAPER_MM.card, corner: 1.2, seed: index }).translate(0, RING.label + height / 2 - low, FRONT_Z - deep)
      })
      this.isApart = this.isPulled
      const newest = this.isApart ? 1 : papers.length
      for (const [mesh, parts] of [[this.front, papers.slice(0, newest)], [this.older, papers.slice(newest)]] as const) {
        mesh.geometry.dispose()
        mesh.visible = parts.length > 0
        mesh.geometry = parts.length > 0 ? mergeGeometries(parts) : new BufferGeometry()
      }
      for (const paper of papers) paper.dispose()
    }
    this.showLeaving()
    this.motor.start(this.step)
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
    const springs = [this.swing, this.there, this.z, ...(isFree || !hand ? [this.x, this.y] : [])]
    const isMoving = springs.reduce((isMoving, spring) => spring.step(seconds) || isMoving, false)
    this.swinging.rotation.z = this.swing.value * 0.4
    this.front.position.set(this.x.value, this.y.value, this.z.value)
    this.placeRing()
    if (this.isApart && !this.isPulled) this.build()
    this.onMove()
    return isMoving || [this.x, this.y, this.z].some(({ isAtRest }) => !isAtRest)
  }

  /** The hand brings the ring down in front of the wall, and then hangs it on its pin. */
  private placeRing() {
    const { value } = this.there
    const [down, back] = [smooth(0, LOWERED, value), smooth(LOWERED, 1, value)]
    this.swinging.position.set(0, (1 - down) * this.above, (1 - back) * (HAND_Z - this.hook.z))
    this.onHook.visible = value > 0.001
    this.pin.visible = this.isAway || value < 1
  }

  dispose() {
    this.motor.stop(this.step)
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
