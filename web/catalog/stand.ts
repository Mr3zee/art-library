import {
  Box3, BoxGeometry, CanvasTexture, Color, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry, ShaderMaterial, Vector3, Vector4,
  type BufferGeometry, type InstancedBufferAttribute, type Material, type Scene,
} from 'three'
import { tokens } from '../src/design/design.ts'
import type { Engine } from '../src/world/Engine.ts'
import { DRAW_ORDER } from '../src/world/drawOrder.ts'
import { rangesOf, shadesOf } from '../src/world/joinPieces.ts'
import type { ShadedThing } from '../src/world/rooms/RoomDescription.ts'
import { BeamLight } from '../src/world/objects/beams.ts'
import type { SolidPart } from '../src/world/objects/SolidBuilder.ts'
import { COLUMN_DEPTH } from '../src/world/objects/column.ts'
import { WALL_Z } from '../src/world/objects/parts.ts'
import { Picture } from '../src/world/picture/Picture.ts'
import { reachOf } from '../src/world/picture/reach.ts'
import { boxFrom } from '../src/world/testBoxes.ts'
import type { Area } from '../src/world/books/Actor.ts'
import type { ShownItem } from './pick.ts'
import { maskOf } from './mask.ts'
import { forgetWords, wordsInRoom } from './words.ts'

/** A layer with buttons over the whole window, for example over the open travel case. It is no paper, and the room has the words below it. */
const isLayer = (paper: HTMLElement) => {
  const { left, top, right, bottom } = paper.getBoundingClientRect()
  return left <= 0 && top <= 0 && right >= window.innerWidth && bottom >= window.innerHeight
}

/** A rectangle of the window in CSS pixels. */
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Bounds {
  min: readonly [x: number, y: number, z: number]
  max: readonly [x: number, y: number, z: number]
}

/** What stays in the picture. */
export interface Selection {
  /**
   * The 3D parts, each one as the path from the engine: `objects.lever`, or `objects.desk.parts.cap`. `piece:bookcase` is a piece of the furniture
   * with this name, `walls` the walls and the floor of the room with all their boards, and `paper:.slip` the sheet of a paper by its CSS selector. `objects.drawers[2]` is only the third one of the things that the graphics card draws together.
   * `objects.trolley!delivery card` is the trolley without the part of this owner, see `SolidPart`. Only a frame can leave a part out.
   */
  parts: readonly string[]
  /** The items that stay, by their IDs. */
  items: readonly string[]
  /** All items on this furniture stay too, also the ones that come into the view later. `deck` is the one of the porter's trolley. */
  itemsOf?: readonly (Area | 'deck')[] | undefined
  /** The picture is as large as the items need, or as these parts need. The other parts are around them and go over its edge.
   * With these parts, the papers don't count either. */
  fit?: 'items' | readonly string[] | undefined
  /** The papers and pages that stay, as CSS selectors. */
  papers: readonly string[]
  /** The parts that are the element itself, and if the items are. The other ones carry it or are around it. Without it, everything is the element. */
  own?: Own | undefined
}

export interface Own { parts: readonly string[]; hasItems: boolean }

/** What the element stands on. `floor` is a ground below it, and the wall of the room is behind a thing on the floor of the room. `board` is a shelf board with its front edge, for a thing that hangs over the edge. `wall` is the wall of the room, and `column` the front of the column between two rooms, both at their
 * place in the room. `air` has only a wall far behind it. `none` is for the walls and the floors themselves. */
export type Ground = 'floor' | 'board' | 'wall' | 'column' | 'air' | 'none'

interface Part {
  object: Object3D
  /** Only this instance of the thing. */
  index: number | null
  /** Only the piece with this name. The room draws some pieces together, see `joinPieces`. */
  piece?: string
  /** Without the part of this owner in a geometry of parts that move. */
  without?: string | undefined
}

/** Only the things on this layer are in the picture and give a shadow. */
const LAYER = 11
/** The gray of a photo studio. A pale paper and a black can both have an edge on it. */
const GRAY = 0x8d8b88
const WIDE_MM = 60_000

/** The thickness of the shelf board below an element. */
const BOARD_MM = tokens['size.plank']
/** A deep element has its wall not farther behind it, because the camera sees only the depth of the room. */
const FAR_WALL_MM = 200
/** The light from the camera in a picture from the side. The lamps of the rooms leave the sides black that the reader never sees. */
const SIDE_LIGHT = 1.2
/** By night, a dark thing and the dark floor behind it have the same color. With so much more light, they don't. */
const STRONG_LIGHT = 30
/** The names that the shades of the furniture have, see `ShadedThing`. An object has its shade under its own name. */
const SHADED_PIECES: Readonly<Record<string, ShadedThing>> = {
  'piece:bookcase': 'cabinet', 'piece:chair': 'chair', 'piece:projector': 'projector',
}
/** So many points of a thing show its motion. */
const MOST_POINTS = 24
const NOTHING = new Matrix4().makeScale(0, 0, 0)

/**
 * Shows one element of the room alone. The engine of the product draws it at its place, with its own materials and with the lights of its room.
 * The stand only leaves out everything else and puts a plain ground there. It loads through the test hook, so the product doesn't have it.
 */
export class Stand {
  private readonly engine: Engine
  private readonly picture: Picture
  private readonly floor: Mesh
  private readonly board: Mesh
  private readonly wall: Mesh
  private readonly contact: Mesh<PlaneGeometry, MeshBasicMaterial>
  private readonly sideLight = new HemisphereLight(0xffffff, 0x000000, SIDE_LIGHT)
  private readonly canvas = document.createElement('canvas')
  private selection: Selection = { parts: [], items: [], papers: [] }
  /** The items of the selection. An item that leaves its furniture stays in the picture. */
  private readonly ids = new Set<string>()
  /** The styles of the page before the stand hid its other parts. */
  private readonly restyled: { element: HTMLElement; name: string; value: string; order: string }[] = []

  /** The size of the element before the pointer came, see `State.pointer`. */
  private frame: { fitted: Vector3[][]; bounds: Bounds | null } | null = null

  /** The camera of a picture that doesn't follow the reader, see `Motion.keepsView`. */
  private view: PerspectiveCamera | null = null

  /** The view of the last picture and the lights that only it had, for its mask. */
  private last: { camera: PerspectiveCamera; width: number; height: number; lights: readonly Object3D[] } | null = null
  /** The words of the graphics card about a shader that it doesn't take. three.js draws nothing with such a shader, and goes on. */
  private shaderError: string | null = null
  /** The soft shades that the room paints on the wall or on the floor for the element, for example behind a bell. */
  private roomShades: Mesh[] = []
  /** Only the element itself is in the picture, see `Selection.own`. */
  private isAlone = false

  constructor(engine: Engine) {
    this.engine = engine
    this.picture = new Picture(engine.renderer, true)
    engine.renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      this.shaderError ??= [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean).join(' ').trim() || 'The graphics card gives no reason.'
    }
    const matte = new MeshStandardMaterial({ color: GRAY, roughness: 1, metalness: 0, envMapIntensity: 0.6 })
    this.wall = new Mesh(new PlaneGeometry(WIDE_MM, WIDE_MM), matte.clone())
    this.floor = new Mesh(new PlaneGeometry(WIDE_MM, WIDE_MM).rotateX(-Math.PI / 2), matte)
    this.board = new Mesh(new BoxGeometry(WIDE_MM, BOARD_MM, WIDE_MM).translate(0, -BOARD_MM / 2, -WIDE_MM / 2), matte)
    this.contact = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: softSpot(), color: 0x000000, transparent: true, depthWrite: false, toneMapped: false }))
    this.floor.receiveShadow = true
    this.board.receiveShadow = true
    for (const mesh of [this.wall, this.floor, this.board, this.contact]) {
      mesh.visible = false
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
    this.frame = null
    this.ids.clear()
    for (const id of selection.items) this.ids.add(id)
  }

  private get itemIds(): ReadonlySet<string> {
    const { ids, isAlone, selection: { itemsOf, own }, engine: { field } } = this
    if (isAlone && own?.hasItems === false) return new Set()
    if (itemsOf) for (const { place: { area, book }, mode } of field.visible) if (mode !== 'crate' && itemsOf.includes(mode === 'deck' ? 'deck' : area)) ids.add(book.itemId)
    return ids
  }

  /** The objects of the selection. A path that leads to nothing is a mistake in the list of the elements. */
  private get parts(): Part[] {
    const { isAlone, selection: { parts, own } } = this
    return (isAlone && own ? own.parts : parts).flatMap((path) => this.find(path))
  }

  private find(path: string): Part[] {
    const [, name = '', number, without] = /^(.*?)(?:\[(\d+)\])?(?:!(.+))?$/.exec(path) ?? []
    const index = number === undefined ? null : Number(number)
    if (name === 'walls' || name.startsWith('piece:')) {
      const found: Part[] = []
      const wanted = name.slice('piece:'.length)
      // Not each board of a wall has a name, but the product draws all of them together, after the furniture.
      const isWanted = (mesh: Mesh) => (name === 'walls' ? mesh.renderOrder === DRAW_ORDER.wall : mesh.name === wanted || rangesOf(mesh.geometry, wanted).length > 0)
      const { group } = this.engine.objects.lever
      const search = (from: Object3D) => { from.traverse((object) => { if (object instanceof Mesh && isWanted(object as Mesh)) found.push({ object, index, piece: wanted }) }) }
      search(topBelow(group, this.engine.root))
      // The things of the keeper's side aren't in the room of the lever.
      if (found.length === 0 && name !== 'walls') search(this.engine.root)
      if (found.length === 0) throw new Error(`The room has no "${name}".`)
      return found
    }
    if (name.startsWith('paper:')) {
      const selector = name.slice('paper:'.length)
      const found = this.engine.papers.all.filter(({ element }) => element.matches(selector) || element.querySelector(selector) !== null)
      return found.map(({ group }) => ({ object: group, index }))
    }
    let value: unknown = this.engine
    for (const key of name.split('.')) {
      // An extra, such as the door of a visit, is there only at its time.
      if (value instanceof Map && !value.has(key)) return []
      value = value instanceof Map ? value.get(key) : typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined
    }
    const objects = (Array.isArray(value) ? (value as unknown[]) : [value]).map((each) => (each instanceof Object3D ? each : typeof each === 'object' && each !== null ? (Reflect.get(each, 'group') ?? Reflect.get(each, 'mesh')) as unknown : null))
    return objects.map((object) => {
      if (!(object instanceof Object3D)) throw new Error(`The engine has no 3D part "${path}".`)
      return { object, index, without }
    })
  }

  /** The meshes that the picture shows, each one with the instances that stay. */
  private get meshes() {
    return this.meshesOf(this.parts)
  }

  private meshesOf(parts: readonly Part[]): { mesh: Mesh; index: number | null; piece: string; without: string | undefined }[] {
    const found: { mesh: Mesh; index: number | null; piece: string; without: string | undefined }[] = []
    const add = (object: Object3D, index: number | null, piece: string, without: string | undefined) => {
      if (!object.visible) return
      if (object instanceof Mesh) found.push({ mesh: object as Mesh, index, piece, without })
      for (const child of object.children) add(child, index, piece, without)
    }
    for (const { object, index, piece = '', without } of parts) if (isShown(object)) add(object, index, piece, without)
    return found
  }

  private get itemPlaces() {
    const { itemIds } = this
    return itemIds.size === 0 ? [] : this.engine.field.visible.filter(({ place, isAway }) => itemIds.has(place.book.itemId) && !isAway)
  }

  /** The items that the reader sees now, on the boards and in the crate. The item in the hand counts too, at its place on the board. They come board by board, from the left. */
  get shownItems(): ShownItem[] {
    const { engine: { field, room, cart } } = this
    const openings = { bookcase: room.opening, cart }
    // A board of the bookcase has a side in its middle, and an item on one half never touches an item on the other one.
    const halfOf = (x: number) => room.bays.findIndex(({ left, right }) => x >= left - 1 && x <= right) + 1
    const orderOf = ({ mode, place: { area, board } }: (typeof field.visible)[number]) => (mode === 'crate' ? 2e6 : area === 'cart' ? 1e6 : 0) + board
    return field.visible
      .filter(({ isAway, mode, place: { area }, front }) => isAway || mode === 'crate' || mode === 'deck' || (front.top > openings[area].bottom && front.bottom < openings[area].top))
      .sort((a, b) => orderOf(a) - orderOf(b) || a.front.left - b.front.left)
      .map(({ place: { book, area, board, x }, mode, position, front, marks }) => ({
        id: book.itemId, title: book.title, kind: book.kind as ShownItem['kind'], binding: book.binding, board: mode === 'crate' || mode === 'deck' ? mode : `${area} ${String(board + 1)}${area === 'cart' ? '' : `, part ${String(halfOf(x))}`}`, position,
        left: front.left, right: front.right, bottom: front.bottom, top: front.top, thickness: field.sizeOf(book).thickness,
        hasRating: marks.rating !== null, hasRibbon: marks.status !== null, seasons: book.case?.seasons ?? 0, isFolded: book.case?.isFolded === true,
      }))
  }

  /** The items of the element, as they stand now. */
  get chosenItems(): ShownItem[] {
    const { itemIds } = this
    return this.shownItems.filter(({ id }) => itemIds.has(id))
  }

  private get corners(): Vector3[] {
    return this.boxes.flat()
  }

  /** The eight corners of each box around a part of the element, in millimeters of the room. For parts that move in one geometry, all their points. */
  private get boxes(): Vector3[][] {
    return [...this.boxesOf(this.parts), ...this.itemBoxes]
  }

  /** The boxes that the picture must have in it. */
  private get fittedBoxes(): Vector3[][] {
    const { frame, selection: { fit } } = this
    if (frame) return frame.fitted.map((corners) => corners.map((corner) => corner.clone()))
    return fit === undefined ? this.boxes : fit === 'items' ? this.itemBoxes : this.boxesOf(fit.flatMap((path) => this.find(path)))
  }

  private boxesOf(parts: readonly Part[]): Vector3[][] {
    this.scene.updateMatrixWorld()
    const boxes: Vector3[][] = []
    const box = new Box3()
    const matrix = new Matrix4()
    const add = (own: Box3, world: Matrix4, range?: readonly [bottom: number, top: number] | null) => {
      if (own.isEmpty()) return
      const corners: Vector3[] = []
      for (const x of [own.min.x, own.max.x]) for (const y of [own.min.y, own.max.y]) for (const z of [own.min.z, own.max.z]) {
        corners.push(new Vector3(x, y, z).applyMatrix4(world))
      }
      if (range) {
        // The furniture cuts the things that are out of its opening.
        const [bottom, top] = range
        if (corners.every(({ y }) => y <= bottom) || corners.every(({ y }) => y >= top)) return
        for (const corner of corners) corner.y = Math.min(top, Math.max(bottom, corner.y))
      }
      boxes.push(corners)
    }
    const books = this.engine.pulled.group
    const hasBook = parts.some(({ object }) => object === books)
    for (const { mesh, index, piece, without } of this.meshesOf(parts)) {
      // A shade and a halo of light are no edge of the element.
      if (mesh.material instanceof ShaderMaterial || (hasBook && isBelow(mesh, books))) continue
      const reach = reachOf(mesh) ?? reachOf(mesh.material as Material)
      if (hasMovingParts(mesh.geometry)) {
        boxes.push(pointsOfParts(mesh, without))
        continue
      }
      if (!(mesh instanceof InstancedMesh)) {
        add(boxOfPiece(mesh.geometry, piece), mesh.matrixWorld, reach?.range?.value)
        continue
      }
      const many = mesh as InstancedMesh
      for (let at = 0; at < many.count; at++) {
        if (index !== null && index !== at) continue
        const range = reach?.rangeOf ? reach.rangeOf(many, at) : reach?.range?.value
        if (reach?.boxOf) reach.boxOf(many, at, box)
        else {
          if (!many.geometry.boundingBox) many.geometry.computeBoundingBox()
          box.copy(many.geometry.boundingBox ?? new Box3())
        }
        many.getMatrixAt(at, matrix)
        if (matrix.determinant() !== 0) add(box, matrix.premultiply(many.matrixWorld), range)
      }
    }
    if (hasBook) {
      for (const { object, low, high } of this.engine.pulled.solids.parts) add(new Box3(new Vector3(...low), new Vector3(...high)), object.matrixWorld)
    }
    return boxes
  }

  /** The corners of the items. The furniture cuts the ones that are partly out of its opening. */
  private get itemBoxes(): Vector3[][] {
    const { cart, room, field } = this.engine
    return this.itemPlaces.flatMap(({ matrix, size, mode, position, place: { area, book } }) => {
      const { corners } = boxFrom(matrix, size)
      // The feet of a stand below the item are on the board.
      const { rise = 0 } = field.kind.positionsOf(field.sizeOf(book))[position] ?? {}
      const lowest = corners.reduce((low, corner) => (corner.y < low.y ? corner : low), new Vector3(0, Infinity, 0))
      if (mode === 'shelf' && rise > 0) corners.push(new Vector3(lowest.x, lowest.y - rise, lowest.z))
      if (mode !== 'shelf') return [corners]
      const { bottom, top } = area === 'cart' ? cart : room.opening
      if (corners.every(({ y }) => y <= bottom) || corners.every(({ y }) => y >= top)) return []
      for (const corner of corners) corner.y = Math.min(top, Math.max(bottom, corner.y))
      return [corners]
    })
  }

  /** The papers of the selection that are on the window. */
  private get papers(): HTMLElement[] {
    return this.selection.papers.flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)]).filter((element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
  }

  /** The part of the window that each part of the element covers now. */
  private get rects(): Rect[] {
    const camera = this.view ?? this.engine.rig.camera
    camera.updateMatrixWorld()
    const rects = this.fittedBoxes.map((corners) => corners.map((corner) => corner.project(camera)).filter(({ z }) => z < 1)).filter((corners) => corners.length > 0).map((corners) => {
      const [xs, ys] = [corners.map(({ x }) => ((x + 1) / 2) * window.innerWidth), corners.map(({ y }) => ((1 - y) / 2) * window.innerHeight)]
      return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
    })
    const { fit } = this.selection
    for (const element of fit === undefined || fit === 'items' ? this.papers : []) {
      const { left, top, right, bottom } = element.getBoundingClientRect()
      if (right > left && bottom > top) rects.push({ left, top, right, bottom })
    }
    return rects
  }

  /** The part of the window that the element covers now, or `null` when it isn't there. */
  get rect(): Rect | null {
    const { rects } = this
    if (rects.length === 0) return null
    return { left: Math.min(...rects.map(({ left }) => left)), top: Math.min(...rects.map(({ top }) => top)), right: Math.max(...rects.map(({ right }) => right)), bottom: Math.max(...rects.map(({ bottom }) => bottom)) }
  }

  /**
   * Some points of each thing of the element on the window, in CSS pixels, under a name that stays for the whole motion. A thing is a mesh, an item, or a paper.
   * Points beside the window are missing, because nobody sees them.
   */
  get trail(): Record<string, (readonly [x: number, y: number] | null)[]> {
    const { engine: { rig: { camera }, pulled }, parts } = this
    const { innerWidth, innerHeight } = window
    camera.updateMatrixWorld()
    const things: Record<string, (readonly [number, number] | null)[]> = {}
    const add = (name: string, corners: readonly Vector3[]) => {
      const every = Math.max(1, Math.floor(corners.length / MOST_POINTS))
      things[name] = corners.filter((_, at) => at % every === 0).map((corner) => {
        const { x, y, z } = corner.clone().project(camera)
        return z < 1 && Math.abs(x) <= 1 && Math.abs(y) <= 1 ? [((x + 1) / 2) * innerWidth, ((1 - y) / 2) * innerHeight] : null
      })
    }
    const book = parts.filter(({ object }) => object === pulled.group)
    if (book.length > 0) for (const [at, corners] of this.boxesOf(book).entries()) add(`book ${String(at)}`, corners)
    for (const { mesh, index, piece, without } of this.meshesOf(parts.filter((part) => !book.includes(part)))) {
      const corners = this.boxesOf([{ object: mesh, index, piece, without }]).flat()
      if (corners.length > 0) add(`${mesh.name} ${mesh.uuid} ${String(index)} ${piece}`, corners)
    }
    for (const place of this.itemPlaces) add(`item ${place.place.book.itemId}`, boxFrom(place.matrix, place.size).corners)
    for (const [at, element] of this.papers.entries()) {
      const { left, top, right, bottom } = element.getBoundingClientRect()
      things[`paper ${String(at)}`] = [[left, top], [right, top], [left, bottom], [right, bottom]]
    }
    return things
  }

  /** How much of a part of the window the boxes around the parts of the element cover, from 0 to 1. The empty space between two parts doesn't count. */
  fillOf({ left, top, right, bottom }: Rect): number {
    const { rects } = this
    const steps = Array.from({ length: 40 }, (_, index) => (index + 0.5) / 40)
    const covered = steps.flatMap((across) => steps.map((down) => ({ x: left + (right - left) * across, y: top + (bottom - top) * down })))
      .filter(({ x, y }) => rects.some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom))
    return covered.length / steps.length ** 2
  }

  /** Where the reader stands and looks, in words that are the same only for the same view. */
  get viewOfReader(): string {
    const { camera } = this.engine.rig
    camera.updateWorldMatrix(true, false)
    return [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements].map((value) => value.toFixed(3)).join(' ')
  }

  /** From now on, the picture has the size of this moment, also when a part of the element moves. The next selection ends it. */
  keepFrame() {
    this.frame = { fitted: this.fittedBoxes, bounds: this.bounds }
  }

  /** From now on, the picture has the view of this moment, also when the reader walks away. */
  keepView() {
    const { camera } = this.engine.rig
    camera.updateWorldMatrix(true, false)
    this.view = camera.clone()
    camera.matrixWorld.decompose(this.view.position, this.view.quaternion, this.view.scale)
  }

  /** The box around the element in millimeters of the room, or `null` when it isn't there. */
  get bounds(): Bounds | null {
    if (this.frame) return this.frame.bounds
    const { min, max } = new Box3().setFromPoints(this.corners)
    return min.x > max.x ? null : { min: [min.x, min.y, min.z], max: [max.x, max.y, max.z] }
  }

  /** The soft shades that the room paints for the element. The room draws all shades together. The ones on the wall are flat in their depth. */
  private findShades(surface: 'wall' | 'floor'): Mesh[] {
    const things = new Set(this.selection.parts.flatMap((path) => SHADED_PIECES[path] ?? /^objects\.(\w+)/.exec(path)?.[1] ?? []))
    const found: Mesh[] = []
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh) || !isShown(object)) return
      const { geometry, material, matrixWorld, renderOrder } = object as Mesh
      for (const own of [...things].flatMap((thing) => shadesOf(geometry, thing))) {
        const points = new Set(own.index?.array)
        const depths = [...points].map((point) => own.getAttribute('position').getZ(point))
        const isOnWall = Math.max(...depths) - Math.min(...depths) <= 1
        if (isOnWall !== (surface === 'wall')) {
          own.dispose()
          continue
        }
        const shade = new Mesh(own, material)
        shade.applyMatrix4(matrixWorld)
        shade.renderOrder = renderOrder
        found.push(shade)
      }
    })
    return found
  }

  /** An object that moves on the floor brings its own shade with it. */
  private get hasOwnShade(): boolean {
    const { shade, footShade } = this.engine.materials
    let has = false
    for (const { object } of this.parts) object.traverse((each) => { has ||= each instanceof Mesh && [shade, footShade].includes((each as Mesh).material as never) })
    return has
  }

  /** The number of the shades that the room paints for the element on the ground of the stand. */
  get shadeCount(): number {
    return this.roomShades.length
  }

  /** The stand has its own soft shade below the element, because the room has none for it. */
  get hasContact(): boolean {
    return this.contact.visible
  }

  /** The wall is at the place of the one in the room, and the shadows of the element fall on it. */
  get hasRoomWall(): boolean {
    return this.wall.position.z === WALL_Z && this.wall.receiveShadow
  }

  /** How far the wall of the stand is behind the back of the element, in millimeters. The end of a nail in the wall gives a number below 0. */
  get wallDistance(): number {
    const { bounds } = this
    if (!bounds) throw new Error('The element is not there.')
    return bounds.min[2] - this.wall.position.z
  }

  /**
   * Puts the ground to the element. It stays there while the element moves. The distance to a wall is the one of the room, because the size and the softness of
   * the shadow come from it.
   *
   * @param bounds the element that has the ground, because it can come later than its ground
   */
  setGround(ground: Ground, bounds: Bounds) {
    const [min, max] = [new Vector3(...bounds.min), new Vector3(...bounds.max)]
    const [width, depth] = [max.x - min.x, max.z - min.z]
    const middle = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }
    this.floor.visible = ground === 'floor'
    this.board.visible = ground === 'board'
    this.wall.visible = ground !== 'none'
    // The posts of the crate go through the floor of the room, and nobody sees their ends.
    const base = Math.max(min.y, this.engine.room.floor)
    for (const { geometry } of this.roomShades) geometry.dispose()
    const isOnFloor = ground === 'floor' && base - this.engine.room.floor < 1
    const hasRoomWall = ground === 'wall' || isOnFloor
    // A lamp near a thing throws a large hard shadow on a wall far behind it. In the room, the furniture is there.
    this.wall.receiveShadow = hasRoomWall || ground === 'column'
    this.roomShades = ground === 'wall' ? this.findShades('wall') : isOnFloor ? this.findShades('floor') : []
    // Only a thing without a shade in the room gets the one of the stand.
    this.contact.visible = (ground === 'floor' || ground === 'board') && this.roomShades.length === 0 && !this.hasOwnShade
    this.floor.position.set(middle.x, base - 0.4, middle.z)
    this.board.position.set(middle.x, base - 0.4, this.engine.field.ledgeOf({ area: 'bookcase', board: 0 }).z)
    const far = Math.min(WALL_Z, min.z - Math.min(depth, FAR_WALL_MM))
    this.wall.position.set(middle.x, middle.y, hasRoomWall ? WALL_Z : ground === 'column' ? WALL_Z + COLUMN_DEPTH : far)
    this.contact.rotation.set(-Math.PI / 2, 0, 0)
    this.contact.position.set(middle.x, base - 0.2, middle.z)
    this.contact.scale.set(width * 1.16 + 6, depth * 1.3 + 6, 1)
    this.contact.material.opacity = 0.6
  }

  /**
   * Shows a part of the window as the reader sees it, but larger, and with nothing in it but the element. The papers of the page are over it.
   *
   * @param zoom CSS pixels of the picture for one CSS pixel of the product
   */
  crop({ left, top }: Pick<Rect, 'left' | 'top'>, width: number, height: number, zoom: number, density: number) {
    const camera = (this.view ?? this.engine.rig.camera).clone()
    // The product moves the picture of its camera at the desk, so the crop is a step after that.
    const [across, down] = [(window.innerWidth * zoom) / width, (window.innerHeight * zoom) / height]
    const middle = { x: ((left + width / zoom / 2) / window.innerWidth) * 2 - 1, y: 1 - ((top + height / zoom / 2) / window.innerHeight) * 2 }
    camera.projectionMatrix.premultiply(new Matrix4().set(across, 0, 0, -middle.x * across, 0, down, 0, -middle.y * down, 0, 0, 1, 0, 0, 0, 0, 1))
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    const restore = this.placeInk(({ x, y, z, w }, ratio) => {
      const scale = (zoom * density) / ratio
      return [(x - left * ratio) * scale, (y - (window.innerHeight - top - height / zoom) * ratio) * scale, z * scale, w * scale]
    })
    try {
      this.draw(camera, width, height, density)
    } finally {
      restore()
    }
    this.showPapers(left, top, zoom)
  }

  /**
   * Shows the 3D parts from another side. The words that the page writes over a paper are only right from the front, so here they are a part of the room.
   *
   * @param around the angle to the side, and `above` the one from above, in degrees
   * @param isWide only the part in the window of the reader fills the picture
   * @param isLit with a light from the camera, because the lamps of the room don't reach the sides
   * @param isPlain only what the room has: without the words of the page and without that light. The builds compare these pictures.
   */
  turn(around: number, above: number, width: number, height: number, density: number, isWide: boolean, isLit: boolean, isPlain = false) {
    const { camera: own } = this.engine.rig
    const inside = (value: number) => Math.min(1.1, Math.max(-1.1, value))
    const fitted = this.fittedBoxes.flat()
    const corners = isWide ? fitted.map((corner) => corner.project(own)).map(({ x, y, z }) => new Vector3(inside(x), inside(y), z).unproject(own)) : fitted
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
    // Without a place on the window, the words lie on the paper itself.
    const restore = [this.placeInk(() => [0, 0, 0, 0]), ...(isPlain ? [] : [this.showInk()])]
    own.updateMatrixWorld()
    const things = this.meshes.map(({ mesh }) => mesh)
    // The papers of an open item have the picture of their words in the room.
    const words = isPlain ? [] : this.papers.filter((paper) => !isLayer(paper) && !paper.closest('[data-picture]') && !paper.querySelector('[data-picture]')).map((paper) => wordsInRoom(paper, own, things, density * 2))
    this.sideLight.position.copy(camera.position).sub(middle).normalize()
    try {
      this.draw(camera, width, height, density, isLit && !isPlain ? [...words, this.sideLight] : words)
    } finally {
      for (const undo of restore) undo()
      for (const sheet of words) forgetWords(sheet)
    }
    this.showPapers(0, 0, 0)
  }

  /**
   * The pixels of the last picture that show the element itself. They are the same with a white and with a black ground, and also without the things that
   * carry the element. An edge and a clear glass mix with the ground, so they aren't in it.
   *
   * @param density the pixels of the mask for one CSS pixel of the picture
   * @returns the bits and then the others of `Mask` as Base64, or `null` when the element has only words of the page
   */
  mask(density: number): { width: number; height: number; planes: string } | null {
    const { last, picture, scene, engine: { renderer }, wall, floor, contact, selection: { parts, items, itemsOf, own } } = this
    if (!last) throw new Error('There is no picture yet.')
    if (parts.length + items.length === 0 && !itemsOf) return null
    const before = { background: scene.background, wall: wall.material, floor: floor.material, hasContact: contact.visible, exposure: renderer.toneMappingExposure }
    const pictures: Uint8Array[] = []
    const strong: Uint8Array[] = []
    try {
      contact.visible = false
      for (const isAlone of own ? [false, true] : [false]) {
        this.isAlone = isAlone
        // The shadows of the things that are gone stay on the element.
        picture.keepsShadows = isAlone
        for (const [color, light] of [[0xffffff, 1], [0x000000, 1], ...(own ? [[0x000000, STRONG_LIGHT]] : [])] as const) {
          scene.background = new Color(color)
          wall.material = floor.material = new MeshBasicMaterial({ color, toneMapped: false })
          renderer.toneMappingExposure = before.exposure * light
          this.draw(last.camera, last.width, last.height, density, last.lights)
          // With the strong light, only the pictures with and without the other things are the same.
          if (light === 1) pictures.push(picture.read())
          else strong.push(picture.read())
          wall.material.dispose()
        }
      }
    } finally {
      this.isAlone = false
      picture.keepsShadows = false
      scene.background = before.background
      renderer.toneMappingExposure = before.exposure
      Object.assign(wall, { material: before.wall })
      Object.assign(floor, { material: before.floor })
      contact.visible = before.hasContact
    }
    const [width, height] = [Math.floor(last.width * density), Math.floor(last.height * density)]
    const { bits, others } = maskOf(pictures.slice(0, 2), [pictures, strong], width, height)
    const planes = new Uint8Array(bits.length * 2)
    planes.set(bits)
    planes.set(others, bits.length)
    let text = ''
    for (let at = 0; at < planes.length; at += 0x8000) text += String.fromCharCode(...planes.subarray(at, at + 0x8000))
    return { width, height, planes: btoa(text) }
  }

  /** The picture without the words of the page, as a file. @param quality the quality of a WebP, or `null` for a PNG, which loses nothing */
  async toFile(quality: number | null): Promise<string> {
    const blob = await new Promise<Blob | null>((resolve) => { this.canvas.toBlob(resolve, quality === null ? 'image/png' : 'image/webp', quality ?? undefined) })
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

  /** At rest, the words on a 3D paper have a place on the window and not on the paper, so another view needs another place. @returns puts it back */
  private placeInk(move: (place: Vector4, ratio: number) => [number, number, number, number]): () => void {
    const { materials: { ink, noteInk, plateInks }, renderer } = this.engine
    const places = [ink, noteInk, ...plateInks].map(({ uInkPlace }) => uInkPlace.value).filter(({ z }) => z > 0)
    const before = places.map((place) => place.clone())
    for (const place of places) place.set(...move(place, renderer.getPixelRatio()))
    return () => { for (const [index, place] of places.entries()) place.copy(before[index] ?? place) }
  }

  /** At rest, the page has the words of an open item and not the room. The room keeps their last picture. @returns puts it back */
  private showInk(): () => void {
    const { materials: { ink, noteInk, plateInks } } = this.engine
    const shares = [ink, noteInk, plateInks[0]].filter(({ uInk }) => uInk.value !== null).map(({ uInkShare }) => uInkShare)
    const before = shares.map(({ value }) => value)
    for (const share of shares) share.value = 1
    return () => { for (const [index, share] of shares.entries()) share.value = before[index] ?? share.value }
  }

  /** @param more things that are only in this picture */
  private draw(camera: PerspectiveCamera, width: number, height: number, density: number, more: readonly Object3D[] = []) {
    const { engine: { renderer }, scene, canvas } = this
    this.last = { camera, width, height, lights: more.filter((each) => 'isLight' in each) }
    const before = { ratio: renderer.getPixelRatio(), width: renderer.domElement.width, height: renderer.domElement.height }
    const restore = this.isolate()
    // They are in the room only for this picture, so the product never draws them. Its watcher also gives each mesh the usual layer again.
    const grounds = [this.wall, this.floor, this.board, this.contact, ...this.roomShades, ...more]
    for (const mesh of grounds) mesh.layers.set(LAYER)
    scene.add(...grounds)
    camera.layers.set(LAYER)
    try {
      renderer.setPixelRatio(density)
      renderer.setSize(width, height, false)
      this.picture.watch.forget()
      this.picture.draw(scene, camera, true)
      // Without this error, the picture has a hole where the thing is, and nobody notices it.
      if (this.shaderError !== null) throw new Error(`A shader doesn't compile, so a part of the element is missing: ${this.shaderError}`)
      Object.assign(canvas, { width: renderer.domElement.width, height: renderer.domElement.height })
      canvas.getContext('2d')?.drawImage(renderer.domElement, 0, 0)
      Object.assign(canvas.style, { width: `${String(width)}px`, height: `${String(height)}px` })
    } finally {
      scene.remove(...grounds)
      restore()
      renderer.setPixelRatio(before.ratio)
      renderer.setSize(before.width / before.ratio, before.height / before.ratio, false)
    }
  }

  /** Puts the element and the lights on the layer of the stand. @returns puts everything back */
  private isolate(): () => void {
    const { engine: { field }, scene, itemIds } = this
    const changed: (() => void)[] = []
    const lift = (object: Object3D) => {
      object.layers.mask = before.get(object) ?? object.layers.mask
      object.layers.enable(LAYER)
    }
    // The shadows have a layer of their own, so the other things leave all layers.
    const before = new Map<Object3D, number>()
    scene.traverse((object) => {
      before.set(object, object.layers.mask)
      if ('isLight' in object) lift(object)
      else object.layers.mask = 0
    })
    changed.push(() => { for (const [object, mask] of before) object.layers.mask = mask })
    const { meshes } = this
    const seen = new Set<Mesh>()
    for (const { mesh, index } of meshes) {
      if (seen.has(mesh)) continue
      seen.add(mesh)
      lift(mesh)
      changed.push(drawOnly(mesh, meshes.flatMap((each) => (each.mesh === mesh ? each.piece : []))))
      if (index !== null && mesh instanceof InstancedMesh) changed.push(keepOnly(mesh as InstancedMesh, index))
    }
    if (itemIds.size > 0) {
      const others = field.visible.map(({ place }) => place.book.itemId).filter((id) => !itemIds.has(id))
      field.hide(others, true)
      changed.push(() => { field.hide(others, false) })
      field.group.traverse(lift)
    }
    if (!this.hasWheel) changed.push(this.lightWithoutTrays())
    return () => { for (const undo of changed.reverse()) undo() }
  }

  /** The lamp of the room and the moon. */
  get beams(): BeamLight[] {
    const beams: BeamLight[] = []
    this.scene.traverse((object) => { if (object instanceof BeamLight) beams.push(object) })
    return beams
  }

  /** The reading wheel or an item on its trays is in the picture. */
  private get hasWheel(): boolean {
    const { engine: { objects: { wheel }, field }, itemIds } = this
    if (field.visible.some(({ place: { area, book } }) => area === 'cart' && itemIds.has(book.itemId))) return true
    const { group } = wheel
    return this.parts.some(({ object }) => {
      for (let each: Object3D | null = object; each; each = each.parent) if (each === group) return true
      return false
    })
  }

  /**
   * The lights of a room are weaker in the directions of the trays, see `lightOnTrays`. In the room, the wheel and its shadow are there. Without the wheel, the
   * outline of the weaker light is on the wall of the stand. @returns puts it back
   */
  private lightWithoutTrays(): () => void {
    const lights = this.beams
    for (const light of lights) light['picture'].lightTrays(1)
    return () => { for (const light of lights) light.comeNear(light.position.z - light['depths'].light) }
  }

  /** Hides the page except the papers of the element, and moves it so that it fits the picture. A `zoom` of 0 shows no paper. */
  private showPapers(left: number, top: number, zoom: number) {
    this.showPage()
    this.canvas.style.display = 'block'
    const kept = zoom === 0 ? [] : this.papers
    const set = (element: HTMLElement, styles: Record<string, string>) => {
      for (const [name, value] of Object.entries(styles)) {
        this.restyled.push({ element, name, value: element.style.getPropertyValue(name), order: element.style.getPropertyPriority(name) })
        element.style.setProperty(name, value, 'important')
      }
    }
    const visit = (element: HTMLElement) => {
      if (element === this.canvas || kept.includes(element)) return
      if (!kept.some((paper) => element.contains(paper))) {
        // The canvas of the product fades between two values, also when a style is important.
        set(element, { transition: 'none', opacity: '0' })
        return
      }
      // Only the paper is in front of the picture, and not the wall of the page or the focus line around the window.
      set(element, { background: 'none', outline: 'none' })
      for (const child of element.children) if (child instanceof HTMLElement || child instanceof SVGElement) visit(child as HTMLElement)
    }
    for (const child of document.body.children) if (child instanceof HTMLElement) visit(child)
    const root = document.getElementById('root')
    if (root && zoom > 0) Object.assign(root.style, { position: 'fixed', inset: '0', zIndex: '1', transformOrigin: '0 0', transform: `scale(${String(zoom)}) translate(${String(-left)}px, ${String(-top)}px)` })
  }

  /** The page is as before, so the next action of the reader finds everything at its place. */
  showPage() {
    for (const { element, name, value, order } of this.restyled.splice(0).reverse()) {
      if (value) element.style.setProperty(name, value, order)
      else element.style.removeProperty(name)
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

/** Where a piece is in a geometry of several joined pieces, or `null` when the geometry has only one piece. */
function rangeOfPiece(geometry: BufferGeometry, name: string): { start: number; end: number } | null {
  const ranges = name === '' ? [] : rangesOf(geometry, name)
  if (ranges.length === 0) return null
  return { start: Math.min(...ranges.map(({ start }) => start)), end: Math.max(...ranges.map(({ start, count }) => start + count)) }
}

/** The parts of the geometry move by themselves, see `PartsMesh`. One box around all of them would have much empty space in it. */
const hasMovingParts = ({ userData }: BufferGeometry): boolean =>
  ((userData['parts'] as readonly SolidPart[] | undefined) ?? []).some(({ moving }) => moving !== undefined)

/** The points of the parts that are there, in millimeters of the room. All points of a part that isn't there are at the origin of the mesh. */
function pointsOfParts({ geometry, matrixWorld }: Mesh, without?: string): Vector3[] {
  const points = geometry.getAttribute('position')
  const left = without === undefined ? [] : (geometry.userData['parts'] as readonly SolidPart[]).filter(({ owner }) => owner === without)
  const isLeft = (at: number) => left.some(({ start, end }) => at >= start && at < end)
  return Array.from({ length: points.count }, (_, at) => new Vector3().fromBufferAttribute(points, at)).filter((point, at) => point.lengthSq() > 0 && !isLeft(at)).map((point) => point.applyMatrix4(matrixWorld))
}

function boxOfPiece(geometry: BufferGeometry, name: string): Box3 {
  const range = rangeOfPiece(geometry, name)
  const box = new Box3()
  if (!range) {
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    return box.copy(geometry.boundingBox ?? box)
  }
  const { index } = geometry
  const points = geometry.getAttribute('position')
  for (let at = range.start; at < range.end; at++) box.expandByPoint(new Vector3().fromBufferAttribute(points, index ? index.getX(at) : at))
  return box
}

/**
 * Leaves out the other pieces of a joined geometry, and their shadows.
 *
 * @param names the pieces that stay. An empty name is the complete mesh.
 * @returns puts them back
 */
function drawOnly(mesh: Mesh, names: readonly string[]): () => void {
  const { geometry } = mesh
  const hooks = { onBeforeShadow: mesh.onBeforeShadow.bind(mesh), onAfterShadow: mesh.onAfterShadow.bind(mesh) }
  const ranges = names.map((name) => rangeOfPiece(geometry, name))
  const all = ranges.flatMap((range) => range ?? [])
  if (all.length === 0 || all.length < ranges.length) return () => undefined
  const { start, count } = geometry.drawRange
  const first = Math.min(...all.map((range) => range.start))
  geometry.setDrawRange(first, Math.max(...all.map(({ end }) => end)) - first)
  // A plain shadow is of all pieces together, and it would bring them back after its turn. So this one piece throws the shadow of its own form.
  mesh.onBeforeShadow = mesh.onAfterShadow = () => undefined
  return () => {
    geometry.setDrawRange(start, count)
    Object.assign(mesh, hooks)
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

