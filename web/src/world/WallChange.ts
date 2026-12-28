import type { Mesh } from 'three'
import { packParcels, type Parcel } from './picture/parcels.ts'
import type { Motor } from './springs.ts'
import type { StandingRoom } from './StandingRoom.ts'
import { hasSameWays, type Ways } from './ways.ts'

interface Parts {
  motor: Motor
  room: StandingRoom
  ways: Ways
  /** Gives the points of the new wall to the graphics card. */
  send: (parcel: Parcel) => void
  /** Runs when everything is there. The new wall comes in this step. */
  onReady: () => void
}

/**
 * Makes the walls for other ways in many short frames. A wall is large: in one frame, the room would stand still. Each frame builds one part or sends one part,
 * and the room keeps its old wall. Then the new one comes in one step.
 */
export class WallChange {
  readonly ways: Ways
  readonly whenDone: Promise<void>
  private end: () => void = () => undefined
  private readonly parts: Parts
  private readonly work: Generator<readonly Mesh[], void>
  private parcels: Parcel[] | null = null
  private readonly meshes: Mesh[] = []

  constructor(parts: Parts) {
    this.parts = parts
    this.ways = parts.ways
    this.whenDone = new Promise((resolve) => { this.end = resolve })
    this.work = parts.room.prepareWays(parts.ways)
    parts.motor.start(this.step)
  }

  isFor(room: StandingRoom, ways: Ways): boolean {
    return this.parts.room === room && hasSameWays(this.ways, ways)
  }

  private readonly step = (): boolean => {
    const { motor, send, onReady } = this.parts
    // A slow frame has several steps of the motor. It still does only one part.
    motor.endFrame()
    if (!this.parcels) {
      const part = this.work.next()
      if (part.done) this.parcels = packParcels(this.meshes)
      else this.meshes.push(...part.value)
      return true
    }
    const parcel = this.parcels.shift()
    if (parcel) {
      send(parcel)
      return true
    }
    onReady()
    this.end()
    return false
  }

  /** Another change comes in its place, or the room goes away. */
  cancel() {
    this.parts.motor.stop(this.step)
    this.parts.room.forgetWays()
    this.end()
  }
}
