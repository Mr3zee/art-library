import { BufferAttribute, BufferGeometry } from 'three'

/**
 * Cuts the large triangles of a flat paper into small ones, so the paper can bend. The picture stays the same. Two triangles with the same edge cut it at
 * the same point, so they still fit.
 *
 * @param most the longest edge
 */
export function finePaper(geometry: BufferGeometry, most: number): BufferGeometry {
  const names = Object.keys(geometry.attributes)
  const sizes = names.map((name) => geometry.getAttribute(name).itemSize)
  const { count } = geometry.getAttribute('position')
  // All values of a point in one list, with the place first.
  const points = Array.from({ length: count }, (_, point) => names.map((name, index) => Array.from({ length: sizes[index] ?? 0 }, (_, axis) => geometry.getAttribute(name).getComponent(point, axis))))
  const place = names.indexOf('position')
  const long = (a: number, b: number) => Math.hypot(...[0, 1, 2].map((axis) => (points[a]?.[place]?.[axis] ?? 0) - (points[b]?.[place]?.[axis] ?? 0)))
  const cuts = new Map<string, number>()
  const middle = (a: number, b: number): number => {
    const key = a < b ? `${String(a)} ${String(b)}` : `${String(b)} ${String(a)}`
    const known = cuts.get(key)
    if (known !== undefined) return known
    points.push((points[a] ?? []).map((values, index) => values.map((value, axis) => (value + (points[b]?.[index]?.[axis] ?? 0)) / 2)))
    cuts.set(key, points.length - 1)
    return points.length - 1
  }
  const waiting = trianglesOf(geometry)
  const done: number[] = []
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const [a, b, c] = next
    // Always the longest edge first: a cut through another one can leave the long ones as they are, again and again.
    const [[first, second, third]] = ([[a, b, c], [b, c, a], [c, a, b]] as [number, number, number][]).sort((one, other) => long(other[0], other[1]) - long(one[0], one[1])) as [[number, number, number]]
    if (long(first, second) <= most) {
      done.push(a, b, c)
      continue
    }
    const at = middle(first, second)
    waiting.push([first, at, third], [at, second, third])
  }
  const fine = new BufferGeometry()
  for (const [index, name] of names.entries()) fine.setAttribute(name, new BufferAttribute(new Float32Array(points.flatMap((point) => point[index] ?? [])), sizes[index] ?? 1))
  fine.setIndex(done)
  return fine
}

function trianglesOf(geometry: BufferGeometry): [number, number, number][] {
  const { index } = geometry
  const count = (index ?? geometry.getAttribute('position')).count
  const at = (corner: number) => (index ? index.getX(corner) : corner)
  return Array.from({ length: count / 3 }, (_, triangle) => [at(triangle * 3), at(triangle * 3 + 1), at(triangle * 3 + 2)])
}

/** A paper that bends. It keeps the flat form, and each new form comes from it. */
export class BentPaper {
  private readonly geometry: BufferGeometry
  private readonly flat: Float32Array

  constructor(geometry: BufferGeometry) {
    this.geometry = geometry
    this.flat = Float32Array.from(geometry.getAttribute('position').array)
  }

  /**
   * @param bend where a point of the flat paper goes. The depth of the point in the paper comes on top of it
   * @param spread the layers of the paper are so many times farther from each other. The triangles of two layers follow a bend in different ways, and otherwise the
   * lower layer would come through the upper one
   */
  update(bend: (x: number, y: number) => { x: number; y: number; z: number }, spread = 1) {
    const { flat } = this
    const [position, normal] = [this.geometry.getAttribute('position'), this.geometry.getAttribute('normal')]
    for (let point = 0; point < position.count; point++) {
      const [x = 0, y = 0, z = 0] = [flat[point * 3], flat[point * 3 + 1], flat[point * 3 + 2]]
      const place = bend(x, y)
      position.setXYZ(point, place.x, place.y, place.z + z * spread)
      // Only the faces take the light of the bend. An edge is too thin for it.
      const side = Math.sign(normal.getZ(point))
      if (Math.abs(normal.getZ(point)) < 0.5) continue
      const [right, up] = [bend(x + STEP, y), bend(x, y + STEP)]
      const [slopeX, slopeY] = [(right.z - place.z) / STEP, (up.z - place.z) / STEP]
      const long = Math.hypot(slopeX, slopeY, 1) * side
      normal.setXYZ(point, -slopeX / long, -slopeY / long, 1 / long)
    }
    position.needsUpdate = true
    normal.needsUpdate = true
  }
}

const STEP = 0.5
