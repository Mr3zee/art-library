import { InstancedMesh, Matrix4, Mesh, Vector3, type BufferAttribute, type BufferGeometry, type Material, type Object3D } from 'three'
import type { Engine } from './Engine.ts'
import { CRATE_BOTTOM_MM } from './objects/crateForm.ts'
import { objectsOf } from './objects/index.ts'
import type { Body } from './objects/RoomObject.ts'
import type { SolidPart } from './objects/SolidBuilder.ts'
import type { Picture } from './picture/Picture.ts'
import { SOLID, box, depthBetween, type Bounds, type Solid } from './solids.ts'

/** Two solid things that are deeper in each other than the tolerance. */
export interface Collision {
  first: string
  second: string
  /** The way that separates them, in millimeters. */
  depth: number
  /** The time of the deepest sample since the start of the check, in seconds. */
  at: number
  samples: number
  /** `neighbor`: a moving book is where the book beside its place is drawn. */
  kind: 'solid' | 'neighbor'
  /** What the two things do in the deepest sample. */
  phases: string
  /** The place of the deepest sample in the room. */
  place: [number, number, number]
}

export interface CollisionReport {
  collisions: Collision[]
  samples: number
  /** The time of the check itself for one sample, in milliseconds. */
  meanMs: number
  /** The deepest sample as a small picture. */
  picture: string | null
}

/** A resting contact is not deeper than this: the layout has whole numbers, and the corners of the books are round. */
export const TOLERANCE_MM = 0.5
/** A fast book moves about 20 mm in this time, and that is less than each board. */
const STEP = 1 / 120
/** A slow machine shows a slower motion and not larger steps. */
const MAX_STEPS = 24
const PICTURE = { width: 820, height: 464 }
const FREE = 2
const DRAWER = 3

type Kind = 'fixed' | 'thing' | 'mover' | 'book' | 'paper' | 'stamp'

interface Volume extends Solid {
  name: string
  kind: Kind
  /** Parts of one owner never collide. */
  owner: string
  /** What a book does now. */
  phase: string
  /** The shader cuts the thing outside of this range of heights. */
  clip: Bounds | null
  /** The number of the sample in which the volume moved last. */
  moved: number
  isFlying: boolean
}

/** The two corners of a piece, and its owner if another object draws it. */
type Piece = readonly [low: Vector3, high: Vector3, owner: string | undefined]

interface Source {
  mesh: Mesh
  kind: Kind
  name: string
  owner: string
  clip: () => Bounds | null
}

/**
 * Looks for things that pass through each other while a test runs. The volumes come from the geometry and the matrices
 * that the graphics card draws. Nothing of it runs without a test.
 */
const versionOf = (geometry: BufferGeometry) => (geometry.getAttribute('position') as BufferAttribute).version

export class CollisionCheck {
  private readonly engine: Engine
  private readonly found = new Map<string, Collision>()
  private readonly cache = new Map<string, Volume[]>()
  private readonly marks = new Map<string, string>()
  private readonly parts = new WeakMap<BufferGeometry, { version: number; boxes: Piece[] }>()
  private samples = 0
  private time = 0
  private cost = 0
  private picture: string | null = null
  private worst = 0

  /** Draws the room as always, also while the check replaces it. */
  private readonly drawRoom: Picture['draw']
  private readonly giveBack: () => void

  /** @param isDrawing with `false`, the frames have all motions and no pixels, for a computer without a graphics card */
  constructor(engine: Engine, isDrawing = true) {
    this.engine = engine
    const { picture } = engine
    const draw = picture.draw.bind(picture)
    this.drawRoom = draw
    this.giveBack = () => {
      if (isDrawing) return
      picture.draw = draw
      picture.watch.forget()
      engine.motor.redraw()
    }
    if (!isDrawing) {
      // The places of the pointer and of the books come from the matrices, and a drawn frame updates them.
      picture.draw = (scene, camera) => {
        scene.updateMatrixWorld()
        camera.updateMatrixWorld()
      }
    }
    engine.inspect = (seconds, step) => {
      const count = Math.min(MAX_STEPS, Math.max(1, Math.ceil(seconds / STEP - 0.01)))
      const part = Math.min(STEP, seconds / count)
      for (let index = 0; index < count; index++) {
        step(part)
        this.time += part
        this.sample()
      }
    }
    this.sample()
  }

  stop(): CollisionReport {
    this.engine.inspect = null
    this.giveBack()
    return {
      collisions: [...this.found.values()].sort((a, b) => b.depth - a.depth),
      samples: this.samples,
      meanMs: this.cost / Math.max(1, this.samples),
      picture: this.picture,
    }
  }

  private sample() {
    const start = performance.now()
    this.samples++
    const { engine } = this
    engine.root.updateMatrixWorld()
    const fixed: Volume[] = []
    const movers: Volume[] = []
    for (const source of this.sources()) (source.kind === 'fixed' || source.kind === 'thing' ? fixed : movers).push(...this.volumesOf(source))
    this.addBooks(movers)
    this.addPulled(movers)
    let deepest: Collision | null = null
    const check = (a: Volume, b: Volume) => {
      const collision = this.compare(a, b)
      if (collision && collision.depth > (deepest?.depth ?? 0)) deepest = collision
    }
    movers.sort((a, b) => a.min[0] - b.min[0])
    movers.forEach((first, index) => {
      for (const second of fixed) check(first, second)
      for (let next = index + 1; next < movers.length; next++) {
        const second = movers[next]
        if (!second || second.min[0] >= first.max[0]) break
        check(first, second)
      }
    })
    this.cost += performance.now() - start
    const { depth } = (deepest as Collision | null) ?? { depth: 0 }
    // A picture takes longer than a frame, so only a much deeper sample gets a new one.
    if (depth > this.worst * 1.3) {
      this.worst = depth
      this.picture = this.draw()
    }
  }

  private compare(a: Volume, b: Volume): Collision | null {
    if (a.owner === b.owner || (a.moved !== this.samples && b.moved !== this.samples)) return null
    for (const axis of [1, 0, 2] as const) if (a.min[axis] >= b.max[axis] - TOLERANCE_MM || b.min[axis] >= a.max[axis] - TOLERANCE_MM) return null
    // The floor ends where the desk begins.
    if ([a.name, b.name].includes('desk') && [a.name, b.name].includes('floor')) return null
    const low = Math.max(a.min[1], b.min[1])
    const high = Math.min(a.max[1], b.max[1])
    for (const { clip } of [a, b]) if (clip && Math.min(high, clip[1]) - Math.max(low, clip[0]) <= TOLERANCE_MM) return null
    const depth = depthBetween(a, b)
    if (depth <= TOLERANCE_MM || !this.isInWindow(a, b)) return null
    const [first, second] = [a.name, b.name].sort() as [string, string]
    const key = `${first} | ${second}`
    const old = this.found.get(key)
    const isNeighbor = a.kind === 'book' && b.kind === 'book' && a.isFlying !== b.isFlying
    const collision: Collision = {
      first,
      second,
      depth,
      at: this.time,
      samples: (old?.samples ?? 0) + 1,
      phases: [a, b].map((each) => each.phase).filter(Boolean).join(', '),
      kind: isNeighbor ? 'neighbor' : 'solid',
      place: [0, 1, 2].map((axis) => Math.round((Math.max(a.min[axis as 0], b.min[axis as 0]) + Math.min(a.max[axis as 0], b.max[axis as 0])) / 2)) as [number, number, number],
    }
    if (old && old.depth >= depth) old.samples++
    else this.found.set(key, collision)
    return collision
  }

  /** A part of the place where two things meet is in the window. The papers come from outside of it. */
  private isInWindow(a: Volume, b: Volume): boolean {
    const { camera } = this.engine.rig
    const point = new Vector3()
    const inside = [false, false, false, false]
    for (let corner = 0; corner < 8; corner++) {
      const [x, y, z] = ([0, 1, 2] as const).map((axis) => ((corner >> axis) & 1 ? Math.min(a.max[axis], b.max[axis]) : Math.max(a.min[axis], b.min[axis])))
      point.set(x ?? 0, y ?? 0, z ?? 0).project(camera)
      if (point.x > -1) inside[0] = true
      if (point.x < 1) inside[1] = true
      if (point.y > -1) inside[2] = true
      if (point.y < 1) inside[3] = true
    }
    return inside.every(Boolean)
  }

  private *sources(): Generator<Source> {
    const { engine } = this
    const { opening } = engine.room
    const ranges = { bookcase: (): Bounds => [opening.bottom, opening.top], cart: (): Bounds => [engine.cart.bottom, engine.cart.top] }
    const none = () => null
    for (const child of engine.field.group.parent?.children ?? []) {
      if (child instanceof Mesh && child.name && child.visible) yield { mesh: child as Mesh, kind: 'fixed', name: child.name, owner: child.name, clip: none }
    }
    for (const [area, group] of Object.entries({ bookcase: engine.contents.bookcase, cart: engine.contents.cart })) {
      for (const child of group.children) {
        if (child instanceof Mesh && child.name && group.visible) yield { mesh: child as Mesh, kind: 'fixed', name: child.name, owner: area, clip: ranges[area as 'cart'] }
      }
    }
    for (const [name, { isMover = false }] of objectsOf(engine.description)) {
      const body = engine.objects[name] as Body
      if (!body.group.parent) continue
      const range = body.area ? ranges[body.area] : none
      for (const mesh of this.solidMeshes(body.group)) yield { mesh, kind: isMover ? 'mover' : 'thing', name, owner: name, clip: range }
    }
    for (const [name, extra] of engine.extras) {
      for (const mesh of this.solidMeshes(extra.group)) yield { mesh, kind: extra.kind, name, owner: name, clip: none }
    }
    for (const paper of engine.papers.all) {
      const name = `paper ${paper.element.className.replace(/^paper /, '')}`
      for (const mesh of this.solidMeshes(paper.group)) yield { mesh, kind: 'paper', name, owner: name, clip: none }
    }
    if (engine.pulled.note.isAway) for (const mesh of this.solidMeshes(engine.pulled.note.group)) yield { mesh, kind: 'paper', name: 'private note', owner: 'private note', clip: none }
    const { plate } = engine.pulled
    if (plate?.isMoving) for (const mesh of this.solidMeshes(plate.card)) yield { mesh, kind: 'paper', name: 'bookplate', owner: 'bookplate', clip: none }
    for (const mesh of this.solidMeshes(engine.stamp.group)) yield { mesh, kind: 'stamp', name: 'stamp', owner: 'stamp', clip: none }
    for (const mesh of this.solidMeshes(engine.wordStamp.group)) yield { mesh, kind: 'stamp', name: 'word stamp', owner: 'word stamp', clip: none }
    for (const mesh of this.solidMeshes(engine.rubber.group)) yield { mesh, kind: 'stamp', name: 'rubber', owner: 'rubber', clip: none }
  }

  /** The visible meshes that throw a shadow, and the ones with the mark `SOLID`. Feathers, strings, and ribbons bend, so they aren't solid without the mark. */
  private *solidMeshes(object: Object3D): Generator<Mesh> {
    if (!object.visible || !(object.parent?.visible ?? true)) return
    if (object instanceof Mesh && (object.userData[SOLID] === true || (object.castShadow && !this.soft.has(object.material as Material)))) yield object as Mesh
    for (const child of object.children) yield* this.solidMeshes(child)
  }

  private get soft(): ReadonlySet<Material> {
    const { feather, cord, twine, ribbon, roll } = this.engine.materials
    return new Set<Material>([feather, cord, twine, ribbon, roll])
  }

  /** The volumes of a mesh. A mesh that stays at its place keeps them. */
  private volumesOf({ mesh, kind, name, owner, clip }: Source): Volume[] {
    const range = clip()
    let mark = `${mesh.geometry.uuid} ${String(versionOf(mesh.geometry))} ${mesh.matrixWorld.elements.join()} ${range?.join() ?? ''}`
    const instances: Matrix4[] = []
    if (mesh instanceof InstancedMesh) {
      for (let index = 0; index < mesh.count; index++) {
        const matrix = new Matrix4()
        ;(mesh as InstancedMesh).getMatrixAt(index, matrix)
        mark += matrix.elements.join()
        if (matrix.elements[0] !== 0 || matrix.elements[1] !== 0) instances.push(matrix.premultiply(mesh.matrixWorld))
      }
    } else instances.push(mesh.matrixWorld)
    const old = this.cache.get(mesh.uuid)
    if (old && this.marks.get(mesh.uuid) === mark) return old
    const parts = this.partsOf(mesh.geometry)
    const volumes = instances.flatMap((matrix) =>
      parts.flatMap(([low, high, other]): Volume[] => {
        const solid = box(matrix.elements, [low.x, low.y, low.z], [high.x, high.y, high.z])
        if (range && (solid.max[1] < range[0] || solid.min[1] > range[1])) return []
        return [{ ...solid, name: other ?? name, kind, owner: other ?? owner, clip: range, moved: this.samples, isFlying: false, phase: '' }]
      }),
    )
    this.cache.set(mesh.uuid, volumes)
    this.marks.set(mesh.uuid, mark)
    return volumes
  }

  /** The boxes of the pieces in a geometry. A geometry of another source is one piece. A thing that bends gets new ones with each new form. */
  private partsOf(geometry: BufferGeometry): Piece[] {
    const known = this.parts.get(geometry)
    const version = versionOf(geometry)
    if (known && known.version === version) return known.boxes
    const position = geometry.getAttribute('position')
    const ranges = (geometry.userData['parts'] as SolidPart[] | undefined) ?? [{ start: 0, end: position.count }]
    const boxes = ranges.map(({ start, end, back, owner }): Piece => {
      const low = new Vector3(Infinity, Infinity, Infinity)
      const high = new Vector3(-Infinity, -Infinity, -Infinity)
      const point = new Vector3()
      for (let index = start; index < end; index++) {
        point.fromBufferAttribute(position, index)
        low.min(point)
        high.max(point)
      }
      if (back !== undefined) low.z = Math.min(low.z, back)
      return [low, high, owner]
    })
    this.parts.set(geometry, { version, boxes })
    return boxes
  }

  private addBooks(target: Volume[]) {
    const { field, room, cart } = this.engine
    const drawerBottom = this.engine.materials.book.uDrawer.value
    for (const { place, mode, isAway, matrix, boxes, stand, cut, isSinking, phase } of field.visible) {
      const id = place.book.itemId
      const key = `book ${id}`
      if (isAway) {
        this.marks.delete(key)
        continue
      }
      // A book that goes into the crate or out of it is out of sight below the bottom of the crate.
      const clip: Bounds | null = isSinking ? [room.floor + CRATE_BOTTOM_MM, Infinity] : cut === FREE ? null : cut === DRAWER ? [drawerBottom, Infinity] : cut === 0 ? [room.opening.bottom, room.opening.top] : [cart.bottom, cart.top]
      const mark = `${matrix.join()} ${String(cut)} ${mode}`
      let volumes = this.cache.get(key)
      if (!volumes || this.marks.get(key) !== mark) {
        const name = `book ${place.book.title.slice(0, 28)} (${id.slice(-4)})`
        const solids = boxes.map(([low, high]) => box(matrix, low, high))
        if (stand) solids.push(box(stand.matrix, ...stand.box))
        volumes = solids.map((solid): Volume => ({ ...solid, name, kind: 'book', owner: id, clip, moved: this.samples, isFlying: mode !== 'shelf', phase }))
        this.cache.set(key, volumes)
        this.marks.set(key, mark)
      }
      for (const volume of volumes) {
        volume.phase = phase
        if (!clip || (volume.max[1] > clip[0] && volume.min[1] < clip[1])) target.push(volume)
      }
    }
  }

  /** The book of the reader: one box while it is closed, and the block with its loose cover while it is open. */
  private addPulled(target: Volume[]) {
    const { pulled } = this.engine
    const { parts, book } = pulled.solids
    if (!book) return
    for (const { object, low, high } of parts) {
      target.push({ ...box(object.matrixWorld.elements, low, high), name: `pulled ${book.title.slice(0, 28)}`, kind: 'book', owner: book.itemId, clip: null, moved: this.samples, isFlying: true, phase: 'pulled' })
    }
  }

  private draw(): string | null {
    const { picture, renderer, rig, stage } = this.engine
    const scene = stage
    if (!scene) return null
    picture.watch.forget()
    this.drawRoom(scene, rig.camera, true)
    const canvas = Object.assign(document.createElement('canvas'), PICTURE)
    canvas.getContext('2d')?.drawImage(renderer.domElement, 0, 0, PICTURE.width, PICTURE.height)
    return canvas.toDataURL('image/jpeg', 0.8)
  }
}

