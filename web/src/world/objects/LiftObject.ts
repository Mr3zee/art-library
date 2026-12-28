import { Group, InstancedMesh, Matrix4, Mesh, type BufferGeometry } from 'three'
import { prefersReducedMotion } from '../../design/reducedMotion.ts'
import { playSound } from '../../sound/player.ts'
import { SOLID } from '../solidMarks.ts'
import type { Motor } from '../springs.ts'
import { buildCords, buildCrank, buildFlap, buildPlatform, cordTop } from './liftForm.ts'
import type { DrawerSpace, Platform, Region } from '../books/Actor.ts'
import { flapAngle, liftRegion, LiftRun, pinOf, platformShare, type LiftGoal, type LiftNeeds, type LiftPlace } from './liftPlan.ts'
import { restFront } from './liftPlan.ts'
import { joinGeometries } from './joinGeometries.ts'
import { withPlainShadow } from './plainShadow.ts'
import { defineObject, type Body, type BodyParts } from './RoomObject.ts'

/** The time for the flaps and for the way of the platform together. */
const WAY_SECONDS = 1.1
/** The clicks of the winch in one turn of the crank. */
const TEETH = 6

/** The moving parts of the lift for new things. Its counter is a part of the furniture. */
export class LiftObject implements Body, Platform {
  readonly group = new Group()
  readonly place: LiftPlace
  readonly run = new LiftRun(WAY_SECONDS)
  readonly region: Region
  /** Where a new thing starts its way, as an open drawer is for the things of a list. */
  readonly space: DrawerSpace
  /** The field of the things sets it. */
  needs: () => LiftNeeds = () => ({ isCrossed: false, hasNext: false })
  onMove: () => void = () => undefined
  private readonly motor: Motor
  private readonly flaps: InstancedMesh[]
  private readonly crank = new Group()
  /** The flaps and the crank of the shut lift in one piece for each material. They are the same as the moving ones, with fewer draw calls. */
  private readonly shut = new Group()
  private readonly platform = new Group()
  private readonly cords: Mesh
  private tooth = 0

  constructor({ materials, motor }: Pick<BodyParts, 'materials' | 'motor'>, place: LiftPlace) {
    this.place = place
    this.motor = motor
    const { hole, crank, counter } = place
    this.region = liftRegion(place)
    this.space = { x: (hole.left + hole.right) / 2, back: restFront(place), front: hole.front, width: hole.right - hole.left, bottom: counter.top, top: counter.top, platform: this }
    const [flap, handle, board] = [buildFlap(place), buildCrank(place), buildPlatform(place)]
    this.flaps = [new InstancedMesh(flap.wood, materials.wood, 2), new InstancedMesh(flap.brass, materials.brass, 2)]
    const pose = new Matrix4().makeTranslation(crank.x, crank.y, counter.front)
    const both = (geometry: BufferGeometry) => [0, 1].map((index) => geometry.clone().applyMatrix4(this.poseOf(index, 0)))
    const placed = <Piece extends BufferGeometry>(geometry: Piece) => geometry.clone().applyMatrix4(pose)
    this.shut.add(
      new Mesh(joinGeometries([...both(flap.wood), placed(handle.grip)]), materials.wood),
      withPlainShadow(joinGeometries([...both(flap.brass), placed(handle.brass)]), handle.casters.map(placed), materials.brass),
    )
    const grip = new Mesh(handle.grip, materials.wood)
    const brass = withPlainShadow(handle.brass, handle.casters, materials.brass)
    this.crank.add(brass, grip)
    this.crank.position.setFromMatrixPosition(pose)
    this.cords = new Mesh(buildCords(place), materials.cord)
    this.platform.add(new Mesh(board.wood, materials.wood), new Mesh(board.felt, materials.darkFelt), new Mesh(board.brass, materials.brass), this.cords)
    this.platform.position.set((hole.left + hole.right) / 2, 0, (hole.back + hole.front) / 2)
    this.group.add(this.shut, ...this.flaps, this.crank, this.platform)
    this.group.traverse((object) => {
      object.receiveShadow = true
      object.userData[SOLID] = true
    })
    // The two flaps move apart, so the box of the first moment is wrong later.
    for (const mesh of this.flaps) mesh.frustumCulled = false
    motor.lead(this.step)
    this.update()
  }

  /** The height of the platform. A thing on it has its foot there. */
  get level(): number {
    const { counter, way } = this.place
    return counter.top - way * (1 - platformShare(this.run.winch.turns))
  }

  get isRising(): boolean {
    return this.run.load !== null && !this.run.winch.isDown
  }

  get isUp(): boolean {
    return this.run.winch.isUp
  }

  /** Something changed that the lift waits for. */
  readonly wake = () => {
    this.motor.start(this.step)
  }

  /** Shows the end of a motion at once. */
  jump(goal: LiftGoal) {
    this.run.winch.jump(goal)
    this.update()
    this.onMove()
  }

  private readonly step = (seconds: number): boolean => {
    const { winch } = this.run
    if (prefersReducedMotion()) {
      // A new thing is at its place at once, so the lift has no work.
      this.run.load = null
      if (!winch.isShut) this.jump('shut')
      return false
    }
    const wasAtRest = winch.isAtRest
    const isMoving = this.run.step(seconds, this.needs())
    if (wasAtRest && !isMoving) return false
    this.update()
    this.onMove()
    const tooth = Math.floor(winch.turns * TEETH)
    if (tooth !== this.tooth) playSound('ratchet')
    this.tooth = tooth
    if (isMoving && winch.isAtRest) playSound('stop')
    return isMoving
  }

  /** The place of the left flap (0) or of the right one (1) at this angle. */
  private poseOf(index: number, angle: number): Matrix4 {
    const { place } = this
    const pin = pinOf(place, index === 0 ? 'left' : 'right')
    return new Matrix4().makeRotationY(index * Math.PI).multiply(new Matrix4().makeRotationZ(angle)).setPosition(pin.x, pin.y, (place.hole.back + place.hole.front) / 2)
  }

  private update() {
    const { place, run: { winch } } = this
    const { turns } = winch
    const angle = flapAngle(turns)
    this.shut.visible = winch.isShut
    this.crank.visible = !winch.isShut
    for (const mesh of this.flaps) {
      for (const index of [0, 1]) mesh.setMatrixAt(index, this.poseOf(index, angle))
      mesh.instanceMatrix.needsUpdate = true
      mesh.visible = !winch.isShut
      // The shut flaps lie in the counter, and nobody sees their shadow.
      mesh.castShadow = true
    }
    // The reader sees the crank turn to the right while the platform goes up.
    this.crank.rotation.z = -turns * Math.PI * 2
    this.platform.visible = turns > 0
    this.platform.position.y = this.level
    const long = cordTop(place) - this.level
    this.cords.visible = long > 0
    this.cords.scale.y = Math.max(long, 1e-3)
  }

  dispose() {
    this.motor.stop(this.step)
    this.group.traverse((object) => {
      if (object instanceof Mesh) (object as Mesh).geometry.dispose()
      if (object instanceof InstancedMesh) object.dispose()
    })
  }
}

/** The lift of a room whose plan has a place for it. The reader can't use it: it moves when a new thing comes. */
export const lift = defineObject({
  create: (parts) => {
    if (!parts.room.lift) throw new Error('The plan of the room has no place for the lift.')
    return new LiftObject(parts, parts.room.lift)
  },
  isMover: true,
})
