import { InstancedMesh, Matrix4, Mesh, Vector3, type BufferAttribute, type BufferGeometry, type Material, type Object3D } from 'three'
import type { Engine } from './Engine.ts'
import { CRATE_BOTTOM_MM } from './objects/crateForm.ts'
import { objectsOf } from './objects/index.ts'
import type { Body } from './objects/RoomObject.ts'
import { ShelfInstances } from './objects/ShelfInstances.ts'
import type { Picture } from './picture/Picture.ts'
import { SOLID } from './solidMarks.ts'
import { bendBetween, between, box, depthBetween, pairParts, passage, piecesOf, thicknessOf, turnBetween, wayBetween, type Bounds, type Piece, type Solid, type Triple } from './solids.ts'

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
  /** One of them goes through the other one between two samples. The depth is then the one in the middle of it, and it is small for a thin thing. */
  isThrough: boolean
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
/** The time between two samples. A fast thing moves 40 mm in it, so the check also looks between the samples, see `placesOf`. */
const STEP = 1 / 120
/** A thing that turns more than this between two samples gets more samples: the check knows only its places in the samples, and not how it turns between them. */
const MOST_TURN = (12 * Math.PI) / 180
const MOST_PARTS = 8
/** A paper that goes farther than this between two samples gets more samples too: on a fast way, it can turn from 0 to 40 degrees at once, so its last angle tells nothing. */
const PAPER_WAY_MM = 8
/** The way of two things to each other between two looks. */
const LOOK_MM = 4
/** A longer way in one step is a jump and not a motion. */
const JUMP_MM = 160
/** Two sheets of paper in one plane are only as deep in each other as the thinner one is thick. This part of it counts, but nothing below the least contact. */
const THIN = { share: 0.5, least: 0.1 }
/** A slow machine shows a slower motion and not larger steps. */
const MAX_STEPS = 24
const PICTURE = { width: 820, height: 464 }
const FREE = 2
const DRAWER = 3

type Kind = 'fixed' | 'thing' | 'mover' | 'book' | 'paper' | 'stamp'

type Upright = Pick<Solid, 'min' | 'max'>

interface Volume extends Solid {
  name: string
  kind: Kind
  /** Parts of one owner never collide. */
  owner: string
  /** Which one of the equal things of a mesh it is. */
  instance: string
  /** What a book does now. */
  phase: string
  /** The shader cuts the thing outside of this range of heights. */
  clip: Bounds | null
  /** The number of the sample in which the volume moved last. */
  moved: number
  isFlying: boolean
  /** The place in the sample before, if the volume moved from there. */
  before: Solid | null
  /** The upright box around the way from there. */
  way: Upright
}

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

/** The upright boxes meet. */
const isNear = ({ min, max }: Upright, other: Upright, tolerance: number) =>
  min[1] < other.max[1] - tolerance && other.min[1] < max[1] - tolerance &&
  min[0] < other.max[0] - tolerance && other.min[0] < max[0] - tolerance &&
  min[2] < other.max[2] - tolerance && other.min[2] < max[2] - tolerance

/** The upright box around a way. */
const sweep = (from: Upright, to: Upright): Upright => ({
  min: from.min.map((value, axis) => Math.min(value, to.min[axis as 0])) as Triple,
  max: from.max.map((value, axis) => Math.max(value, to.max[axis as 0])) as Triple,
})

/** Gives each volume of a thing its place in the sample before. */
function follow(old: readonly Volume[], volumes: readonly Volume[]) {
  for (const [{ center, axes, half, min, max, sides }, volume] of pairParts(old, volumes)) {
    const before = { center, axes, half, min, max, sides }
    if (wayBetween(before, volume) > JUMP_MM) continue
    volume.before = before
    volume.way = sweep(sweep(before, volume), between(before, volume, 0.5))
  }
}

export class CollisionCheck {
  private readonly engine: Engine
  private readonly found = new Map<string, Collision>()
  /** All volumes of a thing, also the ones that the shader cuts away. A piece keeps its way when it comes into the opening of the case. */
  private readonly cache = new Map<string, Volume[]>()
  /** The volumes of a mesh without the ones that the shader cuts away. */
  private readonly uncut = new Map<string, Volume[]>()
  private readonly marks = new Map<string, string>()
  private readonly parts = new WeakMap<BufferGeometry, { version: number; boxes: Piece[] }>()
  /** The number of the last sample that had the thing. A thing that was away has no way from its old place. */
  private readonly seen = new Map<string, number>()
  private samples = 0
  private time = 0
  /** The next step has so many samples, see `needed`. */
  private perStep = 1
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
        const { perStep } = this
        let needed = 1
        for (let done = 0; done < perStep; done++) {
          step(part / perStep)
          this.time += part / perStep
          needed = Math.max(needed, this.sample() * perStep)
        }
        this.perStep = Math.min(MOST_PARTS, Math.ceil(needed))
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

  /** @returns how many samples the check needs in the time since the last one: a turn becomes faster from step to step, so the next one can be two times as large. */
  private sample(): number {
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
    movers.sort((a, b) => a.way.min[0] - b.way.min[0])
    // Most things rest in most samples, and two things that rest need no look.
    const hasMoved = ({ moved }: Volume) => moved === this.samples
    const movedFixed = fixed.filter(hasMoved)
    const lastMoved = movers.findLastIndex(hasMoved)
    movers.forEach((first, index) => {
      const isMoved = hasMoved(first)
      for (const second of isMoved ? fixed : movedFixed) check(first, second)
      const end = isMoved ? movers.length - 1 : lastMoved
      for (let next = index + 1; next <= end; next++) {
        const second = movers[next]
        if (!second || second.way.min[0] >= first.way.max[0]) break
        if (isMoved || hasMoved(second)) check(first, second)
      }
    })
    this.cost += performance.now() - start
    const { depth } = (deepest as Collision | null) ?? { depth: 0 }
    // A picture takes longer than a frame, so only a much deeper sample gets a new one.
    if (depth > this.worst * 1.3) {
      this.worst = depth
      this.picture = this.draw()
    }
    let needed = 0
    for (const volume of [...fixed, ...movers]) {
      const { kind, before } = volume
      if (!hasMoved(volume) || !before) continue
      needed = Math.max(needed, (2 * turnBetween(before, volume)) / MOST_TURN, kind === 'paper' ? wayBetween(before, volume) / PAPER_WAY_MM : 0)
    }
    return needed
  }

  private compare(a: Volume, b: Volume): Collision | null {
    if (a.owner === b.owner || !isNear(a.way, b.way, THIN.least)) return null
    // The floor ends where the desk begins.
    if ([a.name, b.name].includes('desk') && [a.name, b.name].includes('floor')) return null
    const thin = Math.min(thicknessOf(a), thicknessOf(b))
    // The wall is a face without a thickness, and nobody sees what is a hair behind it.
    const tolerance = thin === 0 ? TOLERANCE_MM : Math.max(THIN.least, Math.min(TOLERANCE_MM, THIN.share * thin))
    let [depth, place, isThrough] = [tolerance, null as Triple | null, false]
    for (const { solids: [first, second], bend, isPassage } of this.placesOf(a, b)) {
      const least = isPassage ? 0 : tolerance
      if (!isNear(first, second, least)) continue
      const low = Math.max(first.min[1], second.min[1])
      const high = Math.min(first.max[1], second.max[1])
      // At the edge of a cut, a thing can be a hair on the visible side. A sheet that lies flat is less high than that.
      const edge = Math.max(least, Math.min(TOLERANCE_MM, ...[first, second].map(({ min, max }) => (max[1] - min[1]) / 2)))
      if ([a, b].some(({ clip }) => clip && Math.min(high, clip[1]) - Math.max(low, clip[0]) <= edge)) continue
      const deep = depthBetween(first, second) - bend
      if ((deep <= depth && !isPassage) || !this.isInWindow(first, second)) continue
      depth = Math.max(isPassage && !place ? 0 : depth, deep)
      isThrough ||= isPassage
      place = [0, 1, 2].map((axis) => Math.round((Math.max(first.min[axis as 0], second.min[axis as 0]) + Math.min(first.max[axis as 0], second.max[axis as 0])) / 2)) as Triple
    }
    if (!place) return null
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
      place,
      isThrough: isThrough || old?.isThrough === true,
    }
    if (old && old.depth >= depth) {
      old.samples++
      old.isThrough ||= isThrough
    } else this.found.set(key, collision)
    return collision
  }

  /** The two things now, and at places between the sample before and this one when they moved far to each other. */
  private *placesOf(a: Volume, b: Volume): Generator<{ solids: readonly [Solid, Solid]; bend: number; isPassage: boolean }> {
    yield { solids: [a, b], bend: 0, isPassage: false }
    // A thing that comes, or that jumps to another place, has no way.
    if ([a, b].some(({ moved, before }) => moved === this.samples && !before)) return
    const [fromA, fromB] = [a, b].map((each) => (each.moved === this.samples ? each.before : null) ?? each) as [Solid, Solid]
    if (fromA === a && fromB === b) return
    const ways = [wayBetween(fromA, a), wayBetween(fromB, b)] as const
    const looks = Math.ceil((ways[0] + ways[1]) / LOOK_MM)
    const bend = Math.max(bendBetween(fromA, a), bendBetween(fromB, b))
    for (let look = 1; look < looks; look++) yield { solids: [between(fromA, a, look / looks), between(fromB, b, look / looks)], bend, isPassage: false }
    const level = passage(fromA, a, fromB, b)
    if (level) yield { solids: level, bend: 0, isPassage: true }
  }

  /** A part of the place where two things meet is in the window. The papers come from outside of it. */
  private isInWindow(a: Solid, b: Solid): boolean {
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
    const inOpening = (): Bounds => [opening.bottom, opening.top]
    const none = () => null
    for (const child of engine.field.group.parent?.children ?? []) {
      if (child instanceof Mesh && child.name && child.visible) yield { mesh: child as Mesh, kind: 'fixed', name: child.name, owner: child.name, clip: none }
    }
    for (const child of engine.shelves.children) {
      if (child instanceof Mesh && child.name && child.visible) yield { mesh: child as Mesh, kind: 'fixed', name: child.name, owner: 'bookcase', clip: inOpening }
    }
    for (const [name, { isMover = false }] of objectsOf(engine.description)) {
      const body = engine.objects[name] as Body
      if (!body.group.parent) continue
      const range = body.isOnBoards ? inOpening : none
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
    const instances: { matrix: Matrix4; key: string }[] = []
    if (mesh instanceof InstancedMesh) {
      for (let index = 0; index < mesh.count; index++) {
        const matrix = new Matrix4()
        ;(mesh as InstancedMesh).getMatrixAt(index, matrix)
        const key = mesh instanceof ShelfInstances ? mesh.keyAt(index) : String(index)
        mark += `${key} ${matrix.elements.join()}`
        if (matrix.elements[0] !== 0 || matrix.elements[1] !== 0) instances.push({ matrix: matrix.premultiply(mesh.matrixWorld), key })
      }
    } else instances.push({ matrix: mesh.matrixWorld, key: '' })
    const old = this.cache.get(mesh.uuid)
    const wasThere = this.wasThere(mesh.uuid)
    const uncut = this.uncut.get(mesh.uuid)
    if (uncut && this.marks.get(mesh.uuid) === mark) return uncut
    const parts = this.partsOf(mesh.geometry)
    const volumes = instances.flatMap(({ matrix, key }) =>
      parts.map(({ low, high, sides, owner: other, place }): Volume => {
        const solid = box((place ? matrix.clone().multiply(place) : matrix).elements, low, high, sides)
        return { ...solid, name: other ?? name, kind, owner: other ?? owner, instance: key, clip: range, moved: this.samples, isFlying: false, phase: '', before: null, way: solid }
      }),
    )
    if (wasThere) follow(old ?? [], volumes)
    const shown = range ? volumes.filter(({ min, max }) => max[1] >= range[0] && min[1] <= range[1]) : volumes
    this.cache.set(mesh.uuid, volumes)
    this.uncut.set(mesh.uuid, shown)
    this.marks.set(mesh.uuid, mark)
    return shown
  }

  /** The thing was also in the sample before. */
  private wasThere(key: string): boolean {
    const last = this.seen.get(key)
    this.seen.set(key, this.samples)
    return last === this.samples - 1
  }

  /** The boxes of the pieces in a geometry. A thing that bends gets new ones with each new form. */
  private partsOf(geometry: BufferGeometry): Piece[] {
    const known = this.parts.get(geometry)
    const version = versionOf(geometry)
    if (known && known.version === version) return known.boxes
    // A part that isn't there has no size.
    const boxes = piecesOf(geometry).filter(({ low, high }) => high.some((value, axis) => value > (low[axis] ?? 0)))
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
      const wasThere = this.wasThere(key)
      const old = this.cache.get(key)
      let volumes = old
      if (!volumes || this.marks.get(key) !== mark) {
        const name = `book ${place.book.title.slice(0, 28)} (${id.slice(-4)})`
        const solids = boxes.map(([low, high]) => box(matrix, low, high))
        if (stand) solids.push(box(stand.matrix, ...stand.box))
        volumes = solids.map((solid): Volume => ({ ...solid, way: solid, name, kind: 'book', owner: id, instance: '', clip, moved: this.samples, isFlying: mode !== 'shelf', phase, before: null }))
        if (wasThere && old) follow(old, volumes)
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
    const key = `pulled ${book.itemId}`
    const volumes = parts.map(({ object, low, high }) => box(object.matrixWorld.elements, low, high)).map((solid): Volume => ({ ...solid, way: solid, name: `pulled ${book.title.slice(0, 28)}`, kind: 'book', owner: book.itemId, instance: '', clip: null, moved: this.samples, isFlying: true, phase: 'pulled', before: null }))
    if (this.wasThere(key)) follow(this.cache.get(key) ?? [], volumes)
    this.cache.set(key, volumes)
    target.push(...volumes)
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

