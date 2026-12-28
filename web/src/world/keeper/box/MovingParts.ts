import { BufferAttribute, Matrix4, Sphere, Vector3, type BufferGeometry } from 'three'
import { joinGeometries } from '../../objects/joinGeometries.ts'

/**
 * Several parts of one material that move, each one in its own way, in one mesh. So a box with a lever, a guard, a crank, and a wheel is one draw call.
 * A small part costs less in this way than a call of its own.
 */
export class MovingParts {
  readonly geometry: BufferGeometry
  private readonly parts: readonly { start: number; count: number; position: Float32Array; normal: Float32Array }[]
  private readonly poses: (Matrix4 | null)[]

  /** @param bounds a ball around all places of all parts */
  constructor(forms: readonly BufferGeometry[], bounds: Sphere) {
    this.geometry = joinGeometries(forms)
    let start = 0
    this.parts = forms.map((form) => {
      const { count } = form.getAttribute('position')
      const part = { start, count, position: Float32Array.from(form.getAttribute('position').array), normal: Float32Array.from(form.getAttribute('normal').array) }
      start += count
      return part
    })
    this.poses = forms.map(() => null)
    // The attributes of a joined form can be of one array with others, so this mesh gets its own ones.
    for (const name of ['position', 'normal']) this.geometry.setAttribute(name, new BufferAttribute(new Float32Array(start * 3), 3))
    this.geometry.boundingSphere = bounds
    for (const form of forms) form.dispose()
  }

  /** @param pose the place of the part. The same place again costs nothing */
  move(index: number, pose: Matrix4) {
    if (this.poses[index]?.equals(pose)) return
    this.poses[index] = pose
    this.bend(index, (point, normal) => {
      point.applyMatrix4(pose)
      normal.transformDirection(pose)
    })
  }

  /** For a part that bends. @param place puts a point of the flat part, and the direction of its surface, to their new place */
  bend(index: number, place: (point: Vector3, normal: Vector3) => void) {
    const part = this.parts[index]
    if (!part) return
    const [position, normal, point, out] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('normal'), new Vector3(), new Vector3()]
    for (let at = 0; at < part.count; at++) {
      place(point.fromArray(part.position, at * 3), out.fromArray(part.normal, at * 3))
      position.setXYZ(part.start + at, point.x, point.y, point.z)
      normal.setXYZ(part.start + at, out.x, out.y, out.z)
    }
    position.needsUpdate = normal.needsUpdate = true
  }

  dispose() {
    this.geometry.dispose()
  }
}
