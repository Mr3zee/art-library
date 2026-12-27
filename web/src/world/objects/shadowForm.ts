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
  const cubes = new Map<string, number[]>()
  const cubeOf: number[][] = []
  for (let point = 0; point < position.count; point++) {
    const key = [position.getX(point), position.getY(point), position.getZ(point)].map((value) => Math.round(value / cell)).join()
    let cube = cubes.get(key)
    if (!cube) cubes.set(key, (cube = []))
    cube.push(point)
    cubeOf.push(cube)
  }
  const middles = new Map<number[], number>()
  for (const cube of cubes.values()) {
    const middle = [0, 1, 2].map((axis) => cube.reduce((sum, point) => sum + position.getComponent(point, axis), 0) / cube.length)
    const wayOf = (point: number) => Math.hypot(...middle.map((value, axis) => position.getComponent(point, axis) - value))
    middles.set(cube, cube.reduce((nearest, point) => (wayOf(point) < wayOf(nearest) ? point : nearest)))
  }
  const coarse = new Map<string, [number, number, number]>()
  for (let at = 0; at < (index?.count ?? position.count); at += 3) {
    const corners = [0, 1, 2].map((corner) => middles.get(cubeOf[index ? index.getX(at + corner) : at + corner] ?? []) ?? 0) as [number, number, number]
    const [a, b, c] = corners
    if (a === b || b === c || c === a) continue
    // The same three points in the same direction are one triangle.
    const least = corners.indexOf(Math.min(a, b, c))
    coarse.set([0, 1, 2].map((step) => corners[(least + step) % 3]).join(), corners)
  }
  return [...coarse.values()].flat()
}

/** Lets a mesh throw the shadow of its own coarser form. Its picture stays as it is. See `coarseTriangles`. */
export function coarsenShadow(mesh: Mesh, cell: number) {
  const { geometry } = mesh
  const own = geometry.index ? [...geometry.index.array] : Array.from({ length: geometry.getAttribute('position').count }, (_, point) => point)
  geometry.setIndex([...own, ...coarseTriangles(geometry, cell)])
  splitShadow(mesh, own.length)
}
