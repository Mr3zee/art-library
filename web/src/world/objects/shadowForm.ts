import { Mesh, type BufferGeometry, type Material } from 'three'
import { joinGeometries } from './joinGeometries.ts'
import type { SolidPart } from './SolidBuilder.ts'

/** The reader sees the first `count` corners of the geometry, and the lights see all others. It costs no other drawing. */
function splitShadow(mesh: Mesh, count: number) {
  const { geometry } = mesh
  geometry.setDrawRange(0, count)
  mesh.onBeforeShadow = () => { geometry.setDrawRange(count, Infinity) }
  mesh.onAfterShadow = () => { geometry.setDrawRange(0, count) }
}

/**
 * A mesh that throws the shadow of a simple form. A shadow is soft, so nobody sees the small parts in it, and each light draws it again. For a piece without a
 * simple form of its own, see `coarsenShadow`.
 *
 * @param rough lies inside of `fine`, so it throws no shadow on it
 */
export function withRoughShadow(fine: BufferGeometry, rough: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(joinGeometries([fine, rough]), material)
  // The reader never sees the simple form, so the collision check doesn't look at it.
  mesh.geometry.userData['parts'] = fine.userData['parts'] as SolidPart[] | undefined
  mesh.castShadow = true
  splitShadow(mesh, (fine.index ?? fine.getAttribute('position')).count)
  fine.dispose()
  rough.dispose()
  return mesh
}

/** More cubes than a room has in one direction. Three of these numbers fit into one exact number. */
const CUBES = 2 ** 16

/**
 * The triangles of a coarser form of a geometry, for its shadow. The room is a grid of cubes, and all points in one cube become one of them: the one nearest
 * to their middle. A detail that is smaller than a cube goes away. A larger form keeps its outline, because each point that stays is a point of the
 * real form. On a round form, the outline moves only by the height of a longer facet. A small detail can move the outline by up to `cell`.
 *
 * @param cell the side of a cube in millimeters
 * @returns the corners of the triangles, as points of the same geometry
 */
export function coarseTriangles(geometry: BufferGeometry, cell: number): number[] {
  const position = geometry.getAttribute('position')
  const { index } = geometry
  const { count } = position
  // This runs while a room is built, so it makes no object for a point.
  const places = new Float64Array(count * 3)
  for (let point = 0; point < count; point++) for (let axis = 0; axis < 3; axis++) places[point * 3 + axis] = position.getComponent(point, axis)
  const at = (point: number, axis: number) => places[point * 3 + axis] ?? 0
  const cubes = new Map<number, number>()
  const cubeOf = new Uint32Array(count)
  const sums = new Float64Array(count * 4)
  for (let point = 0; point < count; point++) {
    let key = 0
    for (let axis = 0; axis < 3; axis++) key = key * CUBES + Math.round(at(point, axis) / cell) + CUBES / 2
    const cube = cubes.get(key) ?? cubes.size
    cubes.set(key, cube)
    cubeOf[point] = cube
    for (let axis = 0; axis < 3; axis++) sums[cube * 4 + axis] = (sums[cube * 4 + axis] ?? 0) + at(point, axis)
    sums[cube * 4 + 3] = (sums[cube * 4 + 3] ?? 0) + 1
  }
  const nearest = new Uint32Array(cubes.size)
  const ways = new Float64Array(cubes.size).fill(Infinity)
  for (let point = 0; point < count; point++) {
    const cube = cubeOf[point] ?? 0
    const points = sums[cube * 4 + 3] ?? 1
    let way = 0
    for (let axis = 0; axis < 3; axis++) way += (at(point, axis) - (sums[cube * 4 + axis] ?? 0) / points) ** 2
    if (way >= (ways[cube] ?? 0)) continue
    ways[cube] = way
    nearest[cube] = point
  }
  const cornerAt = (corner: number) => nearest[cubeOf[index ? index.getX(corner) : corner] ?? 0] ?? 0
  const coarse: number[] = []
  const known = new Set<number>()
  for (let first = 0; first < (index?.count ?? count); first += 3) {
    const [a, b, c] = [cornerAt(first), cornerAt(first + 1), cornerAt(first + 2)]
    if (a === b || b === c || c === a) continue
    // The same three points in the same direction are one triangle.
    const [one, two, three] = a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b]
    const key = (one * count + two) * count + three
    if (known.has(key)) continue
    known.add(key)
    coarse.push(a, b, c)
  }
  return coarse
}

/** Lets a mesh throw the shadow of its own coarser form. Its picture stays as it is. See `coarseTriangles`. */
export function coarsenShadow(mesh: Mesh, cell: number) {
  const { geometry } = mesh
  const own = geometry.index ? [...geometry.index.array] : Array.from({ length: geometry.getAttribute('position').count }, (_, point) => point)
  geometry.setIndex([...own, ...coarseTriangles(geometry, cell)])
  splitShadow(mesh, own.length)
}
