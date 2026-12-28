import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, LatheGeometry, Mesh, Vector2, Vector3, type Material, type Matrix4, type TypedArray } from 'three'
import { joinGeometries } from './joinGeometries.ts'
import type { SolidPart } from './SolidBuilder.ts'
import { SOLID } from '../solidMarks.ts'

/** A box that throws the shadow of a piece. */
export function shadowBox({ min, max }: Box3): BufferGeometry {
  return new BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z).translate((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2)
}

const TURNED = { rings: 14, facets: 28, inside: 0.5 }

/** A closed round form for the shadow of a piece from the lathe, whose axis is Y. It is a little smaller than the outline of the piece. */
export function turnedShadow(piece: BufferGeometry): BufferGeometry {
  const points = piece.getAttribute('position')
  const { min, max } = new Box3().setFromBufferAttribute(points as BufferAttribute)
  const { rings, facets, inside } = TURNED
  const step = (max.y - min.y) / rings
  const widest = Array.from({ length: rings }, () => 0)
  for (let index = 0; index < points.count; index++) {
    const ring = Math.min(rings - 1, Math.floor((points.getY(index) - min.y) / step))
    widest[ring] = Math.max(widest[ring] ?? 0, Math.hypot(points.getX(index), points.getZ(index)))
  }
  const outline = widest.flatMap((radius, ring) => (radius > inside ? [new Vector2(radius - inside, min.y + (ring + 0.5) * step)] : []))
  const [low, high] = [outline[0]?.y ?? min.y, outline.at(-1)?.y ?? max.y]
  return new LatheGeometry([new Vector2(0, low), ...outline, new Vector2(0, high)], facets)
}

/** The boxes of the pieces of a geometry. Each piece must be parallel to the axes. */
export function boxesOf(geometry: BufferGeometry): Box3[] {
  const points = geometry.getAttribute('position') as BufferAttribute
  const point = new Vector3()
  return ((geometry.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: points.count }]).map(({ start, end }) => {
    const box = new Box3()
    for (let index = start; index < end; index++) box.expandByPoint(point.fromBufferAttribute(points, index))
    return box
  })
}

/** The reader sees the first `count` corners of the triangles, and the lights see all others. It costs no other drawing. */
function splitShadow(mesh: Mesh, count: number) {
  const { geometry } = mesh
  geometry.setDrawRange(0, count)
  mesh.onBeforeShadow = () => { geometry.setDrawRange(count, Infinity) }
  mesh.onAfterShadow = () => { geometry.setDrawRange(0, count) }
}

/**
 * Only a part of the mesh throws a shadow: the triangles from this corner on.
 *
 * @param seen the reader sees the triangles before this corner. The ones after it are plain forms for the shadow.
 */
export function castFrom(mesh: Mesh, corner: number, seen = Infinity) {
  const { geometry } = mesh
  geometry.setDrawRange(0, seen)
  mesh.onBeforeShadow = () => { geometry.setDrawRange(corner, Infinity) }
  mesh.onAfterShadow = () => { geometry.setDrawRange(0, seen) }
}

/**
 * Lets the shadow of a mesh come from a few plain forms. The lamp draws all shadows again when it goes on or off, and a shadow doesn't show screws and bevels.
 *
 * @param casters must be inside the pieces of the mesh, so they throw no shadow on them
 */
export function setPlainShadow(mesh: Mesh, casters: readonly BufferGeometry[]) {
  const own = mesh.geometry
  const geometry = joinGeometries([own, ...casters])
  const count = (own.getIndex() ?? own.getAttribute('position')).count
  // The collision check looks at the pieces that the reader sees, and the catalog finds joined pieces by their names.
  geometry.userData = { parts: [{ start: 0, end: own.getAttribute('position').count }], ...own.userData }
  mesh.geometry = geometry
  mesh.castShadow = true
  splitShadow(mesh, count)
}

/** A new mesh with a plain shadow, see `setPlainShadow`. */
export function withPlainShadow(own: BufferGeometry, casters: readonly BufferGeometry[], material: Material): Mesh {
  const mesh = new Mesh(own, material)
  setPlainShadow(mesh, casters)
  return mesh
}

/** The plain boxes for the shadow of the bars of a frame. A box is a little smaller than its bar. */
export const barShadows = (bars: BufferGeometry) => boxesOf(bars).map((box) => shadowBox(box.expandByScalar(-0.2)))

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

/**
 * A geometry with only these corners of another one, for a shadow. It keeps the types of the lists, because joined geometries need the same ones.
 *
 * @param keyOf points with the same key become one
 */
function withCorners(geometry: BufferGeometry, corners: readonly number[], keyOf: (point: number) => number | string): BufferGeometry {
  const numbers = new Map<number | string, number>()
  const points: number[] = []
  const index = corners.map((point) => {
    const key = keyOf(point)
    const number = numbers.get(key) ?? points.push(point) - 1
    numbers.set(key, number)
    return number
  })
  const listOf = ({ array, itemSize, normalized }: BufferAttribute) => {
    const own = array.constructor as new (count: number) => TypedArray
    const list = new own(points.length * itemSize)
    points.forEach((point, at) => { list.set(array.subarray(point * itemSize, (point + 1) * itemSize), at * itemSize) })
    return new BufferAttribute(list, itemSize, normalized)
  }
  const [places, normals] = [geometry.getAttribute('position'), geometry.getAttribute('normal')]
  return new BufferGeometry().setAttribute('position', listOf(places as BufferAttribute)).setAttribute('normal', listOf(normals as BufferAttribute)).setIndex(index)
}

/** A geometry with only the corners of the coarser form, see `coarseTriangles`. */
export const coarseForm = (geometry: BufferGeometry, cell: number) => withCorners(geometry, coarseTriangles(geometry, cell), (point) => point)

/**
 * The same triangles with each point only once. A picture needs a corner once for each face, because each face has its own direction. A shadow needs
 * only the place, so most of its points and their bytes go away.
 */
export function onePointEach(geometry: BufferGeometry): BufferGeometry {
  const places = geometry.getAttribute('position')
  return withCorners(geometry, [...(geometry.index?.array ?? Array(places.count).keys())], (point) => [places.getX(point), places.getY(point), places.getZ(point)].join())
}

/** The place of a mesh in the group of another one. */
function placeIn(top: Mesh['parent'], mesh: Mesh): Matrix4 {
  mesh.updateMatrix()
  const place = mesh.matrix.clone()
  for (let { parent } = mesh; parent && parent !== top; { parent } = parent) {
    parent.updateMatrix()
    place.premultiply(parent.matrix)
  }
  return place
}

/**
 * Lets the first mesh throw the shadow of all of them, in one drawing. The shadow has their coarser forms, see `coarseTriangles`.
 *
 * @param meshes parts of one thing, in the group of the first one or in groups below it. They never move against each other, but a round part can
 *   turn around its own axis.
 * @param forms the side of a cube in millimeters, for all parts or for each one. With 0, the shadow has the form of the part itself, for a part
 * that is as thin as a cube. A part can also have a plain form of its own, see `setPlainShadow`.
 * @throws Error if a part has a plain shadow already. The reader would see its plain form.
 */
export function shareShadow(meshes: readonly Mesh[], forms: number | readonly (number | BufferGeometry)[]) {
  const [first, ...others] = meshes
  if (!first) return
  if (meshes.some(({ geometry }) => geometry.drawRange.count !== Infinity)) throw new Error('A part has a plain shadow of its own already.')
  setPlainShadow(first, meshes.map((mesh, part) => {
    const form = typeof forms === 'number' ? forms : (forms[part] ?? 0)
    const shadow = typeof form !== 'number' ? form : form === 0 ? mesh.geometry : coarseForm(mesh.geometry, form)
    return onePointEach(shadow).applyMatrix4(placeIn(first.parent, mesh))
  }))
  for (const mesh of others) {
    mesh.castShadow = false
    // The collision check still finds it.
    mesh.userData[SOLID] = true
  }
}

/** Lets a mesh throw the shadow of its own coarser form, for a piece that has no plain form. Its picture stays as it is. See `coarseTriangles`. */
export function coarsenShadow(mesh: Mesh, cell: number) {
  const { geometry } = mesh
  const own = geometry.index ? [...geometry.index.array] : Array.from({ length: geometry.getAttribute('position').count }, (_, point) => point)
  geometry.setIndex([...own, ...coarseTriangles(geometry, cell)])
  splitShadow(mesh, own.length)
}
