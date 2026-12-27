import { BufferAttribute, BufferGeometry, CanvasTexture, LinearFilter, Mesh, MeshBasicMaterial, Plane, Raycaster, SRGBColorSpace, Vector2, Vector3, type Object3D, type PerspectiveCamera } from 'three'
import { paintInk } from '../src/world/books/inkPainter.ts'

/** The places in each direction where the search looks for the paper below the words. */
const LOOKS = 7
/** A bend of the paper, and the tilt of a tool on it, in millimeters. */
const FLAT_MM = 0.6
/** The words are so far in front of their paper. */
const ABOVE_MM = 0.3
/** The parts of the sheet in each direction, because the view of the reader has a perspective. */
const PARTS = 24

/**
 * The words of a paper of the page as a sheet of the room, so a view from the side has them too. The product writes them flat over the window, at the
 * place where the reader sees the paper.
 *
 * @param camera the view of the reader
 * @param things what can be the paper below the words
 * @param scale pixels of the words for one CSS pixel
 */
export function wordsInRoom(paper: HTMLElement, camera: PerspectiveCamera, things: readonly Object3D[], scale: number): Mesh<BufferGeometry, MeshBasicMaterial> {
  const canvas = document.createElement('canvas')
  const { left, top, width, height } = paintInk(paper, canvas, scale)
  const caster = new Raycaster()
  caster.layers.enableAll()
  const aim = (across: number, down: number) => {
    const point = new Vector2(((left + width * across) / window.innerWidth) * 2 - 1, 1 - ((top + height * down) / window.innerHeight) * 2)
    caster.setFromCamera(point, camera)
    return caster.ray
  }
  const steps = Array.from({ length: LOOKS }, (_, step) => (step + 0.5) / LOOKS)
  const hits = steps.flatMap((down) => steps.flatMap((across) => {
    aim(across, down)
    return caster.intersectObjects([...things], false).slice(0, 1).map(({ point }) => point)
  }))
  const plane = paperOf(hits)
  if (!plane) throw new Error(`The words of "${paper.className}" have no paper in the picture.`)
  if (plane.distanceToPoint(camera.getWorldPosition(new Vector3())) < 0) plane.negate()
  plane.constant -= ABOVE_MM
  const geometry = new BufferGeometry()
  const places: number[] = []
  const parts: number[] = []
  const faces: number[] = []
  for (let row = 0; row <= PARTS; row++) for (let column = 0; column <= PARTS; column++) {
    const [across, down] = [column / PARTS, row / PARTS]
    const point = aim(across, down).intersectPlane(plane, new Vector3())
    if (!point) throw new Error(`The paper of "${paper.className}" isn't in front of the reader.`)
    places.push(...point.toArray())
    parts.push(across, 1 - down)
    if (row === PARTS || column === PARTS) continue
    const [here, below] = [row * (PARTS + 1) + column, (row + 1) * (PARTS + 1) + column]
    faces.push(here, below, here + 1, here + 1, below, below + 1)
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(places), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(parts), 2))
  geometry.setIndex(faces)
  const map = new CanvasTexture(canvas)
  Object.assign(map, { colorSpace: SRGBColorSpace, premultiplyAlpha: true, generateMipmaps: false, minFilter: LinearFilter, anisotropy: 4 })
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ map, transparent: true, premultipliedAlpha: true, depthWrite: false, toneMapped: false }))
  mesh.frustumCulled = false
  mesh.renderOrder = 1000
  return mesh
}

/** The plane with the most points on it. A tool on the paper gives points beside it. */
export function paperOf(points: readonly Vector3[]): Plane | null {
  let best: { plane: Plane; count: number } | null = null
  for (const [index, a] of points.entries()) for (const [next, b] of points.slice(index + 1).entries()) for (const c of points.slice(index + next + 2)) {
    // Three points of one row make no plane.
    if (b.clone().sub(a).cross(c.clone().sub(a)).length() < 1) continue
    const plane = new Plane().setFromCoplanarPoints(a, b, c)
    const count = points.filter((point) => Math.abs(plane.distanceToPoint(point)) < FLAT_MM).length
    if (!best || count > best.count) best = { plane, count }
  }
  return best && best.count >= points.length / 3 ? best.plane : null
}

export function forgetWords({ geometry, material }: Mesh<BufferGeometry, MeshBasicMaterial>) {
  geometry.dispose()
  material.map?.dispose()
  material.dispose()
}
