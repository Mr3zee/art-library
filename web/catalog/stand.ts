import {
  Box3, CanvasTexture, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry, ShaderMaterial, Vector3,
  type InstancedBufferAttribute, type Material, type Scene,
} from 'three'
import type { Engine } from '../src/world/Engine.ts'
import { Picture } from '../src/world/picture/Picture.ts'
import { reachOf } from '../src/world/picture/reach.ts'
import { boxFrom } from '../src/world/testBoxes.ts'

/** A rectangle of the window in CSS pixels. */
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** What stays in the picture. */
export interface Selection {
  /**
   * The 3D parts, each one as the path from the engine: `objects.lever`, or `objects.desk.parts.cap`. `piece:cart` is a piece of the furniture
   * with this name, and `paper:.slip` the sheet of a paper by its CSS selector. `objects.drawers[2]` is only the third one of the things that the graphics card draws together.
   */
  parts: readonly string[]
  /** The items that stay, by their IDs. */
  items: readonly string[]
  /** The papers and pages that stay, as CSS selectors. */
  papers: readonly string[]
}

/** What the element stands on. `floor` is a ground below it, `wall` is a wall behind it, and `air` has only the wall of the room far behind it.
 * `none` is for the walls and the floors themselves. */
export type Ground = 'floor' | 'wall' | 'air' | 'none'

interface Part {
  object: Object3D
  /** Only this instance of the thing. */
  index: number | null
}

/** Only the things on this layer are in the picture and give a shadow. */
const LAYER = 11
/** The gray of a photo studio. A pale paper and a black can both have an edge on it. */
const GRAY = 0x8d8b88
const WIDE_MM = 14_000
/** The depth of the wall in the rooms. */
const WALL_Z = -262
const NOTHING = new Matrix4().makeScale(0, 0, 0)

/**
 * Shows one element of the room alone. The engine of the product draws it at its place, with its own materials and with the lights of its room.
 * The stand only leaves out everything else and puts a plain ground there. It loads through the test hook, so the product doesn't have it.
 */
export class Stand {
  private readonly engine: Engine
  private readonly picture: Picture
  private readonly floor: Mesh
  private readonly wall: Mesh
  private readonly contact: Mesh<PlaneGeometry, MeshBasicMaterial>
  private readonly canvas = document.createElement('canvas')
  private selection: Selection = { parts: [], items: [], papers: [] }
  /** The styles of the page before the stand hid its other parts. */
  private readonly hidden: { element: HTMLElement; opacity: string; order: string }[] = []

  constructor(engine: Engine) {
    this.engine = engine
    this.picture = new Picture(engine.renderer, true)
    const matte = new MeshStandardMaterial({ color: GRAY, roughness: 1, metalness: 0, envMapIntensity: 0.6 })
    this.wall = new Mesh(new PlaneGeometry(WIDE_MM, WIDE_MM), matte)
    this.floor = new Mesh(new PlaneGeometry(WIDE_MM, WIDE_MM).rotateX(-Math.PI / 2), matte)
    this.contact = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: softSpot(), color: 0x000000, transparent: true, depthWrite: false, toneMapped: false }))
    for (const mesh of [this.wall, this.floor]) mesh.receiveShadow = true
    for (const mesh of [this.wall, this.floor, this.contact]) {
      mesh.layers.set(LAYER)
      mesh.visible = false
      this.scene.add(mesh)
    }
    Object.assign(this.canvas.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', pointerEvents: 'none', display: 'none' })
    this.canvas.id = 'stand'
    // After the page: other code looks for the first canvas.
    document.body.append(this.canvas)
  }

  private get scene(): Scene {
    const { stage } = this.engine
    if (!stage) throw new Error('The room is not on the screen.')
    return stage
  }

  /** Chooses the element. The next pictures show only it. */
  select(selection: Selection) {
    this.selection = selection
  }

  /** The objects of the selection. A path that leads to nothing is a mistake in the list of the elements. */
  private get parts(): Part[] {
    return this.selection.parts.flatMap((path) => this.find(path))
  }

  private find(path: string): Part[] {
    const [, name = '', number] = /^(.*?)(?:\[(\d+)\])?$/.exec(path) ?? []
    const index = number === undefined ? null : Number(number)
    if (name.startsWith('piece:')) {
      const found: Part[] = []
      const wanted = name.slice('piece:'.length)
      const { group } = this.engine.objects.lever
      const room = topBelow(group, this.engine.root)
      room.traverse((object) => { if (object instanceof Mesh && object.name === wanted) found.push({ object, index }) })
      if (found.length === 0) throw new Error(`The room has no piece "${wanted}".`)
      return found
    }
    if (name.startsWith('paper:')) {
      const selector = name.slice('paper:'.length)
      const found = this.engine.papers.all.filter(({ element }) => element.matches(selector) || element.querySelector(selector) !== null)
      return found.map(({ group }) => ({ object: group, index }))
    }
    let value: unknown = this.engine
    for (const key of name.split('.')) value = value instanceof Map ? value.get(key) : typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
    const objects = (Array.isArray(value) ? (value as unknown[]) : [value]).map((each) => (each instanceof Object3D ? each : typeof each === 'object' && each !== null ? (Reflect.get(each, 'group') ?? Reflect.get(each, 'mesh')) as unknown : null))
    return objects.map((object) => {
      if (!(object instanceof Object3D)) throw new Error(`The engine has no 3D part "${path}".`)
      return { object, index }
    })
  }

  /** The meshes that the picture shows, each one with the instances that stay. */
  private get meshes(): { mesh: Mesh; index: number | null }[] {
    const found: { mesh: Mesh; index: number | null }[] = []
    const add = (object: Object3D, index: number | null) => {
      if (!object.visible) return
      if (object instanceof Mesh) found.push({ mesh: object as Mesh, index })
      for (const child of object.children) add(child, index)
    }
    for (const { object, index } of this.parts) if (isShown(object)) add(object, index)
    return found
  }

  private get itemPlaces() {
    const { items } = this.selection
    return items.length === 0 ? [] : this.engine.field.visible.filter(({ place, isAway }) => items.includes(place.book.itemId) && !isAway)
  }

  /** The corners of the boxes around the parts of the element, in millimeters of the room. */
  private get corners(): Vector3[] {
    this.scene.updateMatrixWorld()
    const corners: Vector3[] = []
    const box = new Box3()
    const matrix = new Matrix4()
    const add = (own: Box3, world: Matrix4, range?: readonly [bottom: number, top: number]) => {
      if (own.isEmpty()) return
      for (const x of [own.min.x, own.max.x]) for (const y of [own.min.y, own.max.y]) for (const z of [own.min.z, own.max.z]) {
        const corner = new Vector3(x, y, z).applyMatrix4(world)
        // The furniture cuts the boards that are out of its opening.
        if (range) corner.y = Math.min(range[1], Math.max(range[0], corner.y))
        corners.push(corner)
      }
    }
    const books = this.engine.pulled.group
    for (const { mesh, index } of this.meshes) {
      // A shade and a halo of light are no edge of the element.
      if (mesh.material instanceof ShaderMaterial || isBelow(mesh, books)) continue
      const reach = reachOf(mesh) ?? reachOf(mesh.material as Material)
      if (!(mesh instanceof InstancedMesh)) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
        if (mesh.geometry.boundingBox) add(mesh.geometry.boundingBox, mesh.matrixWorld, reach?.range?.value)
        continue
      }
      const many = mesh as InstancedMesh
      for (let at = 0; at < many.count; at++) {
        if (index !== null && index !== at) continue
        if (reach?.boxOf) reach.boxOf(many, at, box)
        else {
          if (!many.geometry.boundingBox) many.geometry.computeBoundingBox()
          box.copy(many.geometry.boundingBox ?? new Box3())
        }
        many.getMatrixAt(at, matrix)
        if (matrix.determinant() !== 0) add(box, matrix.premultiply(many.matrixWorld), reach?.range?.value)
      }
    }
    for (const { matrix: own, size } of this.itemPlaces) corners.push(...boxFrom(own, size).corners)
    if (this.parts.some(({ object }) => object === books)) {
      for (const { object, low, high } of this.engine.pulled.solids.parts) add(new Box3(new Vector3(...low), new Vector3(...high)), object.matrixWorld)
    }
    return corners
  }

  /** The papers of the selection that are on the window. */
  private get papers(): HTMLElement[] {
    return this.selection.papers.flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)]).filter((element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
  }

  /** The part of the window that the element covers now, or `null` when it isn't there. */
  get rect(): Rect | null {
    const { camera } = this.engine.rig
    camera.updateMatrixWorld()
    const points = this.corners.map((corner) => corner.project(camera)).filter(({ z }) => z < 1).map(({ x, y }) => ({ x: ((x + 1) / 2) * window.innerWidth, y: ((1 - y) / 2) * window.innerHeight }))
    for (const element of this.papers) {
      const { left, top, right, bottom } = element.getBoundingClientRect()
      if (right > left && bottom > top) points.push({ x: left, y: top }, { x: right, y: bottom })
    }
    if (points.length === 0) return null
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)]
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
  }

  /** Puts the ground to the element as it stands now. It stays there while the element moves. */
  setGround(ground: Ground) {
    const box = new Box3().setFromPoints(this.corners)
    if (box.isEmpty()) box.set(new Vector3(0, 0, 0), new Vector3(1, 1, 1))
    const { min, max } = box
    const [width, height, depth] = [max.x - min.x, max.y - min.y, max.z - min.z]
    const middle = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }
    this.floor.visible = ground === 'floor'
    this.wall.visible = ground !== 'none'
    this.contact.visible = ground === 'floor' || ground === 'wall'
    this.floor.position.set(middle.x, min.y - 0.4, middle.z)
    this.wall.position.set(middle.x, middle.y, ground === 'wall' ? min.z - 0.4 : Math.min(WALL_Z, min.z - depth))
    if (ground === 'floor') {
      this.contact.rotation.set(-Math.PI / 2, 0, 0)
      this.contact.position.set(middle.x, min.y - 0.2, middle.z)
      this.contact.scale.set(width * 1.16 + 6, depth * 1.3 + 6, 1)
      this.contact.material.opacity = 0.6
    } else {
      this.contact.rotation.set(0, 0, 0)
      this.contact.position.set(middle.x, middle.y - 1.5, min.z - 0.2)
      this.contact.scale.set(width * 1.12 + 4, height * 1.12 + 4, 1)
      this.contact.material.opacity = 0.35
    }
  }

  /**
   * Shows a part of the window as the reader sees it, but larger, and with nothing in it but the element. The papers of the page are over it.
   *
   * @param zoom CSS pixels of the picture for one CSS pixel of the product
   */
  crop({ left, top }: Pick<Rect, 'left' | 'top'>, width: number, height: number, zoom: number, density: number) {
    const camera = this.engine.rig.camera.clone()
    camera.setViewOffset(window.innerWidth, window.innerHeight, left, top, width / zoom, height / zoom)
    camera.updateProjectionMatrix()
    this.draw(camera, width, height, density)
    this.showPapers(left, top, zoom)
  }

  /**
   * Shows the 3D parts from another side. The words that the page writes over a paper are only right from the front, so they aren't there.
   *
   * @param around the angle to the side, and `above` the one from above, in degrees
   */
  turn(around: number, above: number, width: number, height: number, density: number) {
    const { corners } = this
    if (corners.length === 0) throw new Error('The element has no 3D part, so it has no other side.')
    const middle = new Box3().setFromPoints(corners).getCenter(new Vector3())
    const distance = Math.max(700, this.engine.rig.camera.getWorldPosition(new Vector3()).distanceTo(middle))
    const [yaw, pitch] = [(around * Math.PI) / 180, (above * Math.PI) / 180]
    const camera = new PerspectiveCamera(30, width / height, 20, 20_000)
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).add(middle)
    camera.lookAt(middle)
    camera.updateMatrixWorld()
    // The smallest picture that has all corners, with the middle of the element in its middle.
    const seen = corners.map((corner) => corner.clone().applyMatrix4(camera.matrixWorldInverse)).map(({ x, y, z }) => ({ x: x / -z, y: y / -z }))
    const [xs, ys] = [seen.map(({ x }) => x), seen.map(({ y }) => y)]
    const [low, high] = [{ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }]
    const half = Math.max((high.y - low.y) / 2, ((high.x - low.x) / 2) * (height / width)) / FILL
    camera.fov = (Math.atan(half) * 360) / Math.PI
    camera.updateProjectionMatrix()
    const [aside, up] = [(low.x + high.x) / 2 / half, (low.y + high.y) / 2 / half]
    camera.setViewOffset(width, height, (aside * height) / 2, (-up * height) / 2, width, height)
    this.draw(camera, width, height, density)
    this.showPapers(0, 0, 0)
  }

  /** The picture without the words of the page, as a file. */
  async toFile(quality: number): Promise<string> {
    const blob = await new Promise<Blob | null>((resolve) => { this.canvas.toBlob(resolve, 'image/webp', quality) })
    if (!blob) throw new Error('The browser makes no picture.')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let text = ''
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
    return btoa(text)
  }

  /** The bytes of the picture, for a comparison. */
  get pixels(): Uint8Array {
    return this.picture.read()
  }

  private draw(camera: PerspectiveCamera, width: number, height: number, density: number) {
    const { engine: { renderer }, scene, canvas } = this
    const before = { ratio: renderer.getPixelRatio(), width: renderer.domElement.width, height: renderer.domElement.height }
    const restore = this.isolate()
    camera.layers.set(LAYER)
    try {
      renderer.setPixelRatio(density)
      renderer.setSize(width, height, false)
      this.picture.watch.forget()
      this.picture.draw(scene, camera, true)
      Object.assign(canvas, { width: renderer.domElement.width, height: renderer.domElement.height })
      canvas.getContext('2d')?.drawImage(renderer.domElement, 0, 0)
      Object.assign(canvas.style, { display: 'block', width: `${String(width)}px`, height: `${String(height)}px` })
    } finally {
      restore()
      renderer.setPixelRatio(before.ratio)
      renderer.setSize(before.width / before.ratio, before.height / before.ratio, false)
    }
  }

  /** Puts the element and the lights on the layer of the stand. @returns puts everything back */
  private isolate(): () => void {
    const { engine: { field }, scene, selection: { items } } = this
    const changed: (() => void)[] = []
    const lift = (object: Object3D) => {
      const { mask } = object.layers
      object.layers.enable(LAYER)
      changed.push(() => { object.layers.mask = mask })
    }
    scene.traverse((object) => { if ('isLight' in object) lift(object) })
    const seen = new Set<Mesh>()
    for (const { mesh, index } of this.meshes) {
      if (seen.has(mesh)) continue
      seen.add(mesh)
      lift(mesh)
      if (index !== null && mesh instanceof InstancedMesh) changed.push(keepOnly(mesh as InstancedMesh, index))
    }
    if (items.length > 0) {
      const others = field.visible.map(({ place }) => place.book.itemId).filter((id) => !items.includes(id))
      field.hide(others, true)
      changed.push(() => { field.hide(others, false) })
      field.group.traverse(lift)
    }
    return () => { for (const undo of changed.reverse()) undo() }
  }

  /** Hides the page except the papers of the element, and moves it so that it fits the picture. A `zoom` of 0 shows no paper. */
  private showPapers(left: number, top: number, zoom: number) {
    this.showPage()
    const kept = zoom === 0 ? [] : this.papers
    const hide = (element: HTMLElement) => {
      this.hidden.push({ element, opacity: element.style.getPropertyValue('opacity'), order: element.style.getPropertyPriority('opacity') })
      element.style.setProperty('opacity', '0', 'important')
    }
    const visit = (element: HTMLElement) => {
      if (element === this.canvas || kept.includes(element)) return
      if (!kept.some((paper) => element.contains(paper))) {
        hide(element)
        return
      }
      for (const child of element.children) if (child instanceof HTMLElement || child instanceof SVGElement) visit(child as HTMLElement)
    }
    for (const child of document.body.children) if (child instanceof HTMLElement) visit(child)
    const root = document.getElementById('root')
    if (root && zoom > 0) Object.assign(root.style, { position: 'fixed', inset: '0', zIndex: '1', transformOrigin: '0 0', transform: `scale(${String(zoom)}) translate(${String(-left)}px, ${String(-top)}px)` })
  }

  /** The page is as before, so the next action of the reader finds everything at its place. */
  showPage() {
    for (const { element, opacity, order } of this.hidden.splice(0)) {
      if (opacity) element.style.setProperty('opacity', opacity, order)
      else element.style.removeProperty('opacity')
    }
    const root = document.getElementById('root')
    if (root) Object.assign(root.style, { position: '', inset: '', zIndex: '', transformOrigin: '', transform: '' })
    this.canvas.style.display = 'none'
  }
}

/** The part of the picture that the element fills. */
export const FILL = 0.8

const isBelow = (object: Object3D, top: Object3D): boolean => object === top || (object.parent !== null && isBelow(object.parent, top))

const isShown = (object: Object3D): boolean => object.visible && (object.parent === null || isShown(object.parent))

function topBelow(object: Object3D, top: Object3D): Object3D {
  let own = object
  while (own.parent && own.parent !== top) own = own.parent
  return own
}

/** Gives all other instances no size. @returns puts them back */
function keepOnly(mesh: InstancedMesh, index: number): () => void {
  const matrices: InstancedBufferAttribute = mesh.instanceMatrix
  const before = matrices.array.slice()
  for (let at = 0; at < mesh.count; at++) if (at !== index) mesh.setMatrixAt(at, NOTHING)
  matrices.needsUpdate = true
  return () => {
    matrices.array.set(before)
    matrices.needsUpdate = true
  }
}

/** Dark in the middle and nothing at the edge. */
function softSpot(): CanvasTexture {
  const size = 256
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The browser has no canvas.')
  const image = context.createImageData(size, size)
  for (let at = 0; at < size * size; at++) {
    const [x, y] = [((at % size) / (size - 1)) * 2 - 1, (Math.floor(at / size) / (size - 1)) * 2 - 1]
    // A box with soft edges: the ground below a thing is dark up to its edge.
    const edge = (value: number) => Math.min(1, Math.max(0, (1 - Math.abs(value)) / 0.3))
    const share = edge(x) * edge(y)
    image.data[at * 4 + 3] = 255 * share * share * (3 - 2 * share)
  }
  context.putImageData(image, 0, 0)
  return new CanvasTexture(canvas)
}

export const createStand = (engine: Engine) => new Stand(engine)

