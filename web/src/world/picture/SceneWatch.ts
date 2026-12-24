import { Box3, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, SpotLight, Texture, Vector3, type BufferGeometry, type Camera, type Light, type Material, type Scene } from 'three'
import { WALL_Z } from '../objects/furniture.ts'
import { Areas, isTouching, type PixelArea } from './areas.ts'
import { drawingsOf, reachOf, uniformsOf } from './reach.ts'

/** Behind this depth, nothing has a shadow on it. */
const BACK_Z = WALL_Z - 12
/** The soft edge of a shadow, and the shift of `normalBias`, in millimeters. */
const SOFT_MM = 16
/** The ends of the boards outside of the opening still cast a shadow, see `createShelfShadow`. */
const HIDDEN_MM = 28
/** The smooth edge of a thing, in pixels. */
const EDGE_PX = 2
/** More instances than this change as one group. */
const SINGLE = 24
const BOX = 6
const NOWHERE: PixelArea = { left: 0, bottom: 0, right: 0, top: 0 }
/**
 * Below this strength of the veil, a light around a bulb counts as a thing behind it. It gets too dark by 2 of 255 steps at most. After the veil,
 * its sum with a bright edge would differ much more: the graphics card cuts the sum at white, and the kept room has the edge as one color.
 */
const WEAK_VEIL = 0.022
/** The veil lies this high above the floor. */
const ABOVE_FLOOR_MM = 1
/** The meshes outside of an area are only on the hidden layer: the shadows still have them. The ones that are gone have no shadow. */
const LAYERS = { shown: 1, hidden: 2, shadows: 3, gone: 4 }

/** The dark air between an open book and the room. The things behind `z` and on the floor get dark. */
export interface Veil {
  mesh: Mesh
  z: number
  floor: number
}

type Shape = Pick<BufferGeometry, 'attributes' | 'index' | 'drawRange'>

/** What the last picture has of a mesh. */
interface Known {
  frame: number
  geometry: BufferGeometry
  shape: number
  material: Material
  look: number
  order: number
  casts: boolean
  receives: boolean
  matrix: Matrix4
  /** The place in the room. For instances, the box around all of them. */
  box: Box3
  instances: Instances | null
  /** The room behind the veil doesn't have this thing: it reaches past the veil, or the graphics card draws it after the veil. */
  isInFront: boolean
  /** The place where `isOnFloorOrBehind` looked at the corners, and what it found. */
  corners: { at: Matrix4; shape: number; isBehind: boolean } | null
}

interface Instances {
  count: number
  versions: number[]
  /** The values of each attribute in the last picture. */
  values: Float32Array[]
  boxes: Float32Array
}

interface Look {
  frame: number
  version: number
  values: number[]
}

/** A list of numbers that says whether one of them is another one than in the last frame. */
class Values {
  private values: number[] = []
  private next: number[] = []

  put(...values: number[]) {
    this.next.push(...values)
  }

  /** @returns `true` when a value changed since the last call */
  end(): boolean {
    const { values, next } = this
    const isSame = values.length === next.length && values.every((value, index) => value === next[index])
    this.values = next
    this.next = values
    this.next.length = 0
    return !isSame
  }
}

const isInstanced = (mesh: Mesh): mesh is InstancedMesh => mesh instanceof InstancedMesh
const isNumbers = (value: unknown): value is ArrayLike<number> => Array.isArray(value) || ArrayBuffer.isView(value)

/** Adds all numbers of a value of a shader. */
function flatten(value: unknown, into: number[]) {
  if (typeof value === 'number') into.push(value)
  else if (typeof value === 'boolean') into.push(Number(value))
  else if (value === null || value === undefined) into.push(-1)
  else if (value instanceof Texture) into.push(value.id, value.version, drawingsOf(value))
  else if (isNumbers(value)) for (let index = 0; index < value.length; index++) flatten(value[index], into)
  else if (typeof value === 'object') {
    // Colors and vectors. Their own fields are numbers.
    for (const key in value) {
      const part = (value as Record<string, unknown>)[key]
      if (typeof part === 'number') into.push(part)
    }
  }
}

function writeBox({ min, max }: Box3, array: Float32Array, index: number) {
  array.set([min.x, min.y, min.z, max.x, max.y, max.z], index * BOX)
}

function readBox(box: Box3, array: Float32Array, index: number): Box3 {
  const at = index * BOX
  box.min.set(array[at] ?? 0, array[at + 1] ?? 0, array[at + 2] ?? 0)
  box.max.set(array[at + 3] ?? 0, array[at + 4] ?? 0, array[at + 5] ?? 0)
  return box
}

const shapeOf = ({ attributes, index, drawRange }: Shape) => {
  let version = (index?.version ?? 0) + drawRange.start * 7 + (Number.isFinite(drawRange.count) ? drawRange.count : 0)
  for (const name in attributes) {
    const attribute = attributes[name]
    if (attribute && 'version' in attribute && !(attribute instanceof InstancedBufferAttribute)) version += attribute.version
  }
  return version
}

/**
 * Finds the parts of the picture that differ from the last one. It compares each thing of the room with what the last picture has of it: its
 * place, its form, its material, and the values of its shader. So an object doesn't tell anybody that it changed, and a new object needs no code
 * for it. A thing that moves changes the picture at its old place, at its new one, and where its shadow was and is.
 *
 * Some changes need the complete picture: another place of the camera, another light, or another size.
 */
export class SceneWatch {
  readonly areas = new Areas()
  /** The same without the veil and the things in front of it. Their shadows are in it, except with `isMixed`. */
  readonly room = new Areas()
  /** The shadows of the things in front of the veil come from `RoomMix`, so they don't change the room. */
  isMixed = false
  veil: Veil | null = null
  private isVeilWeak = true
  /** A thing that casts a shadow changed, or a light did. */
  hasNewShadows = false
  /** The drawings of the complete picture, with the reason, for the tests. */
  readonly reasons: Record<string, number> = {}
  private readonly known = new Map<Mesh, Known>()
  private readonly looks = new Map<Material, Look>()
  /** The visible lights with shadows. */
  readonly lights: SpotLight[] = []
  private readonly view = new Matrix4()
  private readonly camera = new Values()
  private readonly light = new Values()
  private readonly air = new Values()
  private readonly size = { width: 0, height: 0 }
  private frame = 0
  private isStale = true
  private readonly box = new Box3()
  private readonly oldBox = new Box3()
  private readonly both = new Box3()
  private readonly matrix = new Matrix4()
  private readonly point = new Vector3()

  /** The next picture is complete. */
  forget() {
    this.isStale = true
  }

  /** @param exposure the state of the eye, see `eye.ts` */
  compare(scene: Scene, camera: Camera, width: number, height: number, exposure: number) {
    this.frame++
    this.areas.start(width, height)
    this.room.start(width, height)
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.camera.put(...this.view.elements)
    this.air.put(exposure, scene.environmentIntensity, scene.environment ? scene.environment.id : -1, scene.environment ? drawingsOf(scene.environment) : 0)
    this.lights.length = 0
    const meshes: Mesh[] = []
    scene.traverseVisible((object) => {
      if (object instanceof Mesh) meshes.push(object as Mesh)
      else if ('isLight' in object) this.lookAtLight(object as Light)
    })
    this.hasNewShadows = this.isStale
    if (this.isStale || width !== this.size.width || height !== this.size.height) this.redraw('size')
    Object.assign(this.size, { width, height })
    this.isStale = false
    if (this.camera.end()) this.redraw('camera')
    if (this.air.end()) this.redraw('air')
    if (this.light.end()) {
      this.hasNewShadows = true
      this.redraw('light')
    }
    this.lookAtVeil()
    for (const mesh of meshes) this.lookAt(mesh)
    for (const [mesh, known] of this.known) {
      if (known.frame === this.frame) continue
      this.known.delete(mesh)
      this.change(known.box, known.casts, known.isInFront)
    }
    if (this.frame % 600 === 0) this.dropLooks()
  }

  private redraw(reason: string, isRoom = true) {
    if (isRoom) this.room.addAll()
    if (!this.areas.isWhole) this.reasons[reason] = (this.reasons[reason] ?? 0) + 1
    this.areas.addAll()
  }

  private lookAtLight(light: Light) {
    const { color, intensity } = light
    this.light.put(light.id, color.r * intensity, color.g * intensity, color.b * intensity, ...light.matrixWorld.elements)
    if (!(light instanceof SpotLight)) return
    this.light.put(light.angle, light.penumbra, light.distance, light.decay, ...light.target.matrixWorld.elements.slice(12, 15), Number(light.castShadow), light.shadow.mapSize.x, light.map?.id ?? -1)
    if (!light.castShadow) return
    light.shadow.camera.layers.mask = LAYERS.shadows
    if (intensity > 0) this.lights.push(light)
  }

  private lookOf(material: Material): number {
    let look = this.looks.get(material)
    if (!look) this.looks.set(material, (look = { frame: 0, version: 0, values: [] }))
    if (look.frame === this.frame) return look.version
    look.frame = this.frame
    const values: number[] = []
    const all = material as unknown as Record<string, unknown>
    values.push(material.version, material.opacity, Number(material.transparent), Number(material.visible), material.side)
    for (const name of ['color', 'emissive', 'emissiveIntensity', 'roughness', 'metalness', 'normalScale', 'map', 'normalMap', 'envMapIntensity', 'clearcoat', 'sheen', 'sheenColor']) if (name in all) flatten(all[name], values)
    for (const own of [all['uniforms'] as Record<string, { value: unknown }> | undefined, uniformsOf(material)]) if (own) for (const name in own) flatten(own[name]?.value, values)
    const { values: before } = look
    if (before.length !== values.length || values.some((value, index) => value !== before[index])) {
      look.version++
      look.values = values
    }
    return look.version
  }

  private dropLooks() {
    for (const [material, look] of this.looks) if (look.frame < this.frame - 600) this.looks.delete(material)
  }

  private lookAt(mesh: Mesh) {
    const material = mesh.material as Material
    const { geometry, matrixWorld, renderOrder: order, castShadow: casts, receiveShadow: receives } = mesh
    const known = this.known.get(mesh)
    const look = this.lookOf(material)
    const shape = shapeOf(geometry)
    if (!known) {
      const box = new Box3()
      const added: Known = { frame: this.frame, geometry, shape, material, look, order, casts, receives, matrix: matrixWorld.clone(), box, instances: null, corners: null, isInFront: false }
      this.known.set(mesh, added)
      if (isInstanced(mesh)) this.measureInstances(mesh, added)
      else this.measure(mesh, box, true)
      added.isInFront = this.isInFront(mesh, added)
      this.change(box, casts, added.isInFront)
      return
    }
    known.frame = this.frame
    const hasNewLook = known.look !== look || known.material !== material
    const hasNewForm = known.geometry !== geometry || known.shape !== shape || known.order !== order || known.casts !== casts || known.receives !== receives || !known.matrix.equals(matrixWorld) || (hasNewLook && reachOf(material)?.isForm === true)
    if (!hasNewLook && !hasNewForm) {
      if (isInstanced(mesh)) this.compareInstances(mesh, known)
      return
    }
    const isCaster = hasNewForm && (casts || known.casts)
    this.change(known.box, isCaster, known.isInFront)
    const hasNewShape = known.geometry !== geometry || known.shape !== shape
    Object.assign(known, { geometry, shape, material, look, order, casts, receives })
    known.matrix.copy(matrixWorld)
    if (isInstanced(mesh)) this.measureInstances(mesh, known)
    else if (hasNewForm) this.measure(mesh, known.box, hasNewShape)
    known.isInFront = this.isInFront(mesh, known)
    this.change(known.box, isCaster, known.isInFront)
  }

  private measure(mesh: Mesh, box: Box3, hasNewShape: boolean) {
    const { geometry, matrixWorld } = mesh
    if (hasNewShape || !geometry.boundingBox) geometry.computeBoundingBox()
    if (geometry.boundingBox) box.copy(geometry.boundingBox)
    const reach = reachOf(mesh.material as Material)
    const spare = reach?.spare?.() ?? 0
    if (spare > 0) box.expandByScalar(spare)
    box.applyMatrix4(matrixWorld)
    if (reach?.range) this.cut(box, reach.range.value)
  }

  private cut(box: Box3, [bottom, top]: readonly [number, number]) {
    box.min.y = Math.max(box.min.y, bottom - HIDDEN_MM)
    box.max.y = Math.min(box.max.y, top + HIDDEN_MM)
    if (box.max.y <= box.min.y) box.makeEmpty()
  }

  private attributesOf(mesh: InstancedMesh): InstancedBufferAttribute[] {
    const { attributes } = mesh.geometry
    const own = Object.values(attributes).filter((each) => each instanceof InstancedBufferAttribute)
    return [mesh.instanceMatrix, ...(mesh.instanceColor ? [mesh.instanceColor] : []), ...own]
  }

  /** Remembers all instances, and finds the box around them. */
  private measureInstances(mesh: InstancedMesh, known: Known) {
    const attributes = this.attributesOf(mesh)
    const capacity = mesh.instanceMatrix.count
    let { instances } = known
    if (!instances || instances.boxes.length !== capacity * BOX || instances.values.length !== attributes.length) {
      known.instances = instances = { count: 0, versions: [], values: attributes.map(({ array }) => new Float32Array(array.length)), boxes: new Float32Array(capacity * BOX) }
    }
    instances.versions = attributes.map(({ version }) => version)
    instances.count = mesh.count
    attributes.forEach(({ array, itemSize }, index) => instances.values[index]?.set((array as Float32Array).subarray(0, mesh.count * itemSize)))
    for (let index = 0; index < mesh.count; index++) writeBox(this.measureInstance(mesh, index), instances.boxes, index)
    this.joinInstances(known)
  }

  private joinInstances(known: Known) {
    known.box.makeEmpty()
    if (!known.instances) return
    for (let index = 0; index < known.instances.count; index++) known.box.union(readBox(this.both, known.instances.boxes, index))
  }

  private readonly instanceBox = new Box3()

  private measureInstance(mesh: InstancedMesh, index: number) {
    const { instanceBox: box } = this
    const { geometry } = mesh
    const reach = reachOf(mesh) ?? reachOf(mesh.material as Material)
    if (reach?.boxOf) reach.boxOf(mesh, index, box)
    else {
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      if (geometry.boundingBox) box.copy(geometry.boundingBox)
    }
    const at = index * 16
    const matrix = this.matrix.fromArray(mesh.instanceMatrix.array, at)
    if (matrix.elements[0] === 0 && matrix.elements[1] === 0 && matrix.elements[2] === 0) return box.makeEmpty()
    box.applyMatrix4(matrix.premultiply(mesh.matrixWorld))
    const range = reach?.range ? reach.range.value : (reach?.rangeOf?.(mesh, index) ?? null)
    if (range) this.cut(box, range)
    return box
  }

  private compareInstances(mesh: InstancedMesh, known: Known) {
    const attributes = this.attributesOf(mesh)
    const { instances } = known
    if (!instances) return
    if (instances.count === mesh.count && attributes.length === instances.values.length && attributes.every(({ version }, index) => version === instances.versions[index])) return
    if (attributes.length !== instances.values.length) {
      this.change(known.box, known.casts, known.isInFront)
      this.measureInstances(mesh, known)
      known.isInFront = this.isInFront(mesh, known)
      this.change(known.box, known.casts, known.isInFront)
      return
    }
    const names = Object.entries(mesh.geometry.attributes)
    const looks = reachOf(mesh)?.looks ?? []
    const isLook = attributes.map((attribute) => attribute === mesh.instanceColor || names.some(([name, each]) => each === attribute && looks.includes(name)))
    const most = Math.max(instances.count, mesh.count)
    const { oldBox } = this
    const [group, shadows] = [new Box3(), new Box3()]
    let changes = 0
    for (let index = 0; index < most; index++) {
      const [isOld, isNew] = [index < instances.count, index < mesh.count]
      let isForm = isOld !== isNew
      let isChanged = isForm
      attributes.forEach(({ array, itemSize, version }, at) => {
        if (!isNew || (version === instances.versions[at] && isOld)) return
        const values = instances.values[at]
        if (!values) return
        for (let place = index * itemSize; place < (index + 1) * itemSize; place++) {
          const value = array[place] ?? 0
          if (values[place] === value) continue
          values[place] = value
          isChanged = true
          if (isLook[at] !== true) isForm = true
        }
      })
      if (!isChanged) continue
      if (isOld) readBox(oldBox, instances.boxes, index)
      else oldBox.makeEmpty()
      if (isNew && (isForm || !isOld)) writeBox(this.measureInstance(mesh, index), instances.boxes, index)
      const newBox = isNew ? readBox(this.box, instances.boxes, index) : this.box.makeEmpty()
      if (++changes <= SINGLE) {
        this.change(oldBox, isForm && known.casts, known.isInFront)
        if (isForm) this.change(newBox, known.casts, known.isInFront)
        continue
      }
      for (const each of [oldBox, newBox]) {
        if (each.isEmpty()) continue
        group.union(each)
        if (isForm && known.casts) shadows.union(each)
      }
    }
    instances.count = mesh.count
    instances.versions = attributes.map(({ version }) => version)
    this.joinInstances(known)
    const { isInFront } = known
    known.isInFront = this.isInFront(mesh, known)
    // The whole mesh is in one of the two layers.
    if (known.isInFront !== isInFront) this.change(known.box, known.casts)
    this.change(group, false, isInFront)
    if (!shadows.isEmpty()) this.change(shadows, true, isInFront)
  }

  private lookAtVeil() {
    const { veil } = this
    const isWeak = !veil || (veil.mesh.material as Material).opacity < WEAK_VEIL
    if (isWeak === this.isVeilWeak) return
    this.isVeilWeak = isWeak
    for (const [mesh, known] of this.known) {
      const { box } = known
      if (box.isEmpty() || !this.isAfterVeil(mesh)) continue
      known.isInFront = this.isInFront(mesh, known)
      const area = this.project(box, null)
      if (area) this.room.add(area)
      else this.room.addAll()
    }
  }

  /** three.js draws a transparent thing with a higher order after the veil, such as the light around the bulb. */
  private isAfterVeil(mesh: Mesh): boolean {
    return (mesh.material as Material).transparent && mesh.renderOrder > (this.veil?.mesh.renderOrder ?? 0)
  }

  /** The room behind the veil doesn't have this thing. The depths of the room say which parts of it are visible. */
  private isInFront(mesh: Mesh, known: Known): boolean {
    const { veil } = this
    if (!veil) return false
    if (mesh === veil.mesh || (!this.isVeilWeak && this.isAfterVeil(mesh))) return true
    const { min, max } = known.box
    if (known.box.isEmpty() || max.z <= veil.z || max.y <= veil.floor + ABOVE_FLOOR_MM) return false
    // A mesh with many things, such as the books, can have a few of them in front. Then nobody can take them out of the room.
    return min.z >= veil.z || (!isInstanced(mesh) && !this.isOnFloorOrBehind(mesh, known, veil))
  }

  /** The veil is there, and each thing is in the room behind it or in front of it. */
  get hasTwoLayers(): boolean {
    const { veil } = this
    if (!veil || !this.known.has(veil.mesh)) return false
    for (const [mesh, { box, isInFront }] of this.known) if (isInstanced(mesh) && !isInFront && !box.isEmpty() && box.max.z > veil.z && box.max.y > veil.floor + ABOVE_FLOOR_MM) return false
    return true
  }

  /** One mesh can have parts on the wall and parts on the floor. Then its box goes through the veil, and its corners don't. */
  private isOnFloorOrBehind({ geometry, matrixWorld }: Mesh, known: Known, { z, floor }: Veil): boolean {
    const { corners, shape } = known
    if (corners?.shape === shape && corners.at.equals(matrixWorld)) return corners.isBehind
    const places = geometry.getAttribute('position')
    let isBehind = true
    for (let index = 0; index < places.count && isBehind; index++) {
      const { y, z: depth } = this.point.fromBufferAttribute(places, index).applyMatrix4(matrixWorld)
      isBehind = depth <= z || y <= floor + ABOVE_FLOOR_MM
    }
    known.corners = { at: matrixWorld.clone(), shape, isBehind }
    return isBehind
  }

  /**
   * The things in this box changed.
   *
   * @param isInFront the room behind the veil gets only the shadow of the things
   */
  private change(box: Box3, isCaster: boolean, isInFront = false) {
    if (box.isEmpty()) return
    if (isCaster) this.hasNewShadows = true
    if (this.room.isWhole) return
    const area = this.project(box, null)
    if (area) {
      this.areas.add(area)
      if (!isInFront) this.room.add(area)
    } else this.redraw('near', !isInFront)
    if (!isCaster) return
    const wide = this.both.copy(box).expandByScalar(SOFT_MM)
    for (const light of this.lights) {
      // A thing behind the light or beside its beam has no shadow.
      if (!light.shadow.getFrustum().intersectsBox(wide)) continue
      const shadow = this.project(wide, light)
      if (shadow) {
        this.areas.add(shadow)
        if (!isInFront || !this.isMixed) this.room.add(shadow)
      } else this.redraw('near', !isInFront || !this.isMixed)
    }
  }

  /**
   * The rectangle around a box in the picture, or `null` when a part of the box is beside or behind the camera.
   *
   * @param light the rectangle also has the way of the shadow from the box to the wall
   */
  private project({ min, max }: Box3, light: SpotLight | null): PixelArea | null {
    const { point, size, corners } = this
    corners.forEach((corner, index) => corner.set(index & 1 ? max.x : min.x, index & 2 ? max.y : min.y, index & 4 ? max.z : min.z))
    const area: PixelArea = { left: Infinity, bottom: Infinity, right: -Infinity, top: -Infinity }
    if (!light) return corners.every((corner) => this.widen(area, corner, size)) ? area : null
    const from = this.lightAt.setFromMatrixPosition(light.matrixWorld)
    for (const corner of this.lit(light, from)) {
      if (!this.widen(area, corner, size)) return null
      if (corner.z <= BACK_Z) continue
      const way = from.z - corner.z
      // The thing is beside the light, so its shadow can be everywhere.
      if (way <= 1) return null
      if (!this.widen(area, point.copy(corner).sub(from).multiplyScalar((from.z - BACK_Z) / way).add(from), size)) return null
    }
    return area.right < area.left ? NOWHERE : area
  }

  /** The corners of the part of the box in `corners` that the light sees. Nothing right in front of the light has a shadow. */
  private lit(light: SpotLight, from: Vector3): Vector3[] {
    const { corners } = this
    const { near } = light.shadow.camera
    const forward = this.forward.setFromMatrixPosition(light.target.matrixWorld).sub(from).normalize()
    const start = forward.dot(from) + near
    const depths = corners.map((corner) => corner.dot(forward) - start)
    if (depths.every((depth) => depth >= 0)) return corners
    return corners.flatMap((corner, index) => {
      const depth = depths[index] ?? 0
      if (depth >= 0) return [corner]
      // The edges of the box from this corner go through the near side of the beam.
      return [1, 2, 4].flatMap((side) => {
        const [other, far] = [corners[index ^ side], depths[index ^ side] ?? 0]
        return other && far > 0 ? [corner.clone().lerp(other, depth / (depth - far))] : []
      })
    })
  }

  private readonly lightAt = new Vector3()
  private readonly forward = new Vector3()
  private readonly corners = Array.from({ length: 8 }, () => new Vector3())

  private widen(area: PixelArea, { x, y, z }: Vector3, { width, height }: { width: number; height: number }): boolean {
    const e = this.view.elements
    const w = e[3] * x + e[7] * y + e[11] * z + e[15]
    if (w <= 1) return false
    const left = (((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) / 2) * width
    const bottom = (((e[1] * x + e[5] * y + e[9] * z + e[13]) / w + 1) / 2) * height
    area.left = Math.min(area.left, left - EDGE_PX)
    area.right = Math.max(area.right, left + EDGE_PX)
    area.bottom = Math.min(area.bottom, bottom - EDGE_PX)
    area.top = Math.max(area.top, bottom + EDGE_PX)
    return true
  }

  /**
   * Leaves out the veil and the things in front of it, or all things behind it. Call `showAll` after it.
   *
   * @param hasShadows the things that are left out still have their shadows
   */
  showLayer(isFront: boolean, hasShadows: boolean, area?: PixelArea) {
    if (area) this.showOnly(area)
    for (const [mesh, { isInFront }] of this.known) if (isInFront !== isFront) mesh.layers.mask = hasShadows ? LAYERS.hidden : LAYERS.gone
  }

  /** Leaves out the things that `showLayer` shows, but not their shadows. */
  showShadows() {
    for (const mesh of this.known.keys()) if (mesh.layers.mask === LAYERS.shown) mesh.layers.mask = LAYERS.hidden
  }

  /** The light that the graphics card draws after the veil, but that hangs behind it: the one around the bulb. */
  get lightInFront(): { front: number; area: PixelArea } | null {
    const { veil } = this
    for (const [mesh, { box, isInFront }] of this.known) {
      if (!isInFront || !veil || mesh === veil.mesh || box.isEmpty() || !this.isAfterVeil(mesh) || box.min.z >= veil.z) continue
      const area = this.project(box, null)
      if (area) return { front: box.min.z, area }
    }
    return null
  }

  /** Leaves out all things except the ones in the room that can hide a part of the light. Call `showAll` after it. */
  showCovers({ front, area: light }: { front: number; area: PixelArea }) {
    for (const [mesh, { box, isInFront }] of this.known) {
      const area = isInFront || box.isEmpty() || box.max.z <= front ? null : this.project(box, null)
      mesh.layers.mask = area && isTouching(area, light) ? LAYERS.shown : LAYERS.hidden
    }
  }

  /** Leaves the meshes outside of an area out of the next picture. Their shadows stay. Call `showAll` after it. */
  showOnly(area: PixelArea) {
    for (const [mesh, { box }] of this.known) {
      const place = box.isEmpty() ? undefined : this.project(box, null)
      mesh.layers.mask = place === null || (place && isTouching(place, area)) ? LAYERS.shown : LAYERS.hidden
    }
  }

  showAll() {
    for (const mesh of this.known.keys()) mesh.layers.mask = LAYERS.shown
  }
}
