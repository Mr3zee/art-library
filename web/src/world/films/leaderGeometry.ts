import { BufferAttribute, DynamicDrawUsage, BufferGeometry, Vector3 } from 'three'
import type { CanPlan } from './canPlan.ts'
import { leaderLength, leaderPoints, PIECES } from './leaderPath.ts'

/** Gives a point of the room for a place on the window. @param height from 0 on the level of the paper to 1 over the lip */
export type ToRoom = (x: number, y: number, height: number, target: Vector3) => Vector3

/** The strip of the leader in the room. Its points change on each frame of its way, and its memory stays the same. */
export class LeaderGeometry extends BufferGeometry {
  private readonly along = new Vector3()
  private readonly wide = new Vector3()

  constructor() {
    super()
    const count = (PIECES + 1) * 2
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
      this.setAttribute(name, new BufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage))
    }
    this.setIndex(Array.from({ length: PIECES }, (_, index) => {
      const at = index * 2
      return [at, at + 1, at + 3, at, at + 3, at + 2]
    }).flat())
  }

  /** @param unit the size of one CSS pixel in the room, for a film that stands on its edge */
  lay(plan: CanPlan, out: number, unit: number, toRoom: ToRoom) {
    const { position, normal, uv } = this.attributes as Record<'position' | 'normal' | 'uv', BufferAttribute>
    const half = plan.leader.height / 2
    const length = leaderLength(plan)
    const points = leaderPoints(plan, out)
    const middles = points.map(({ x, y, z }) => toRoom(x, y, z, new Vector3()))
    points.forEach(({ across, fromHead }, index) => {
      const middle = middles[index] ?? this.along
      // Y goes down on the window and up in the room.
      const wide = this.wide.set(across.x, -across.y, across.z)
      for (const side of [0, 1]) {
        const way = (side ? 1 : -1) * half * unit
        position.setXYZ(index * 2 + side, middle.x + wide.x * way, middle.y + wide.y * way, middle.z + wide.z * way)
        // The head of the print is at the left end, and its upper edge is the upper one there.
        uv.setXY(index * 2 + side, fromHead / length, 1 - side)
      }
      const along = this.along.copy(middles[Math.min(points.length - 1, index + 1)] ?? middle).sub(middles[Math.max(0, index - 1)] ?? middle)
      const { x, y, z } = along.cross(wide).normalize()
      const sign = z < 0 ? -1 : 1
      for (const side of [0, 1]) normal.setXYZ(index * 2 + side, x * sign, y * sign, z * sign)
    })
    for (const each of [position, normal, uv]) each.needsUpdate = true
  }
}
