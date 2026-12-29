import type { BookcaseView } from 'art-library-client'
import { Group, Mesh, type BufferGeometry, type Object3D, type WebGLRenderer } from 'three'
import { tokens } from '../design/design.ts'
import type { Area } from './books/Actor.ts'
import type { ItemsOnBoards } from './books/itemKind.ts'
import type { CameraRig } from './CameraRig.ts'
import { DRAW_ORDER } from './drawOrder.ts'
import { createFurnitureMaterials } from './materials/furnitureMaterials.ts'
import type { Materials, SharedMaterials } from './materials/materials.ts'
import type { PatientCompiler } from './materials/patience.ts'
import { drawShades, joinPieces } from './joinPieces.ts'
import { buildHalfColumn } from './objects/column.ts'
import type { FriendsForm } from './objects/FriendsForm.ts'
import { roomObjectsOf } from './objects/index.ts'
import { planCart, type CartPlan } from './objects/plans.ts'
import { WheelWay } from './objects/wheelPlan.ts'
import type { Bodies, LateRole, Role } from './objects/roles.ts'
import type { DeskObject } from './objects/DeskObject.ts'
import { coarsenShadow, setPlainShadow, shareShadow } from './objects/plainShadow.ts'
import type { Body, BodyParts, RoomObject } from './objects/RoomObject.ts'
import { VisibleRows } from './objects/VisibleRows.ts'
import type { Piece, RoomDescription, ShadedThing } from './rooms/RoomDescription.ts'
import type { Room, Shape } from './room.ts'
import { planShelving, type Shelving } from './sections.ts'
import type { Motor } from './springs.ts'
import type { Travel } from './Travel.ts'
import { hasSameWays, middleOf, NO_WAYS, SIDES, withWays, type Ways } from './ways.ts'

/** The boards of the bookcase are built in groups, so a new board doesn't build them all again each time. */
const BOARDS_STEP = 8
/** The shadow of a standing thing leaves out details that are smaller than this, in millimeters. Its soft edge on the wall is at least 8 mm wide. A piece can have its own `shadowCell`. */
const SHADOW_CELL = 4

interface Parts {
  renderer: WebGLRenderer
  shared: SharedMaterials
  motor: Motor
  rig: CameraRig
  compiler: PatientCompiler
  desk: DeskObject
  createTravel: (area: Area, way: WheelWay | null) => Travel
  /** The room that leaves. The light goes on as it was there. */
  before: StandingRoom | null
  /** The rooms beside this one, as far as the engine knows them. */
  ways: Ways
}

/** What the parts of the work before the constructor made. */
interface Made {
  description: RoomDescription
  shape: Shape
  room: Room
  materials: Materials
  items: ItemsOnBoards
  way: WheelWay
  travels: Record<Area, Travel>
  parts: BodyParts
  own: readonly (readonly [name: string, body: Body])[]
  desk: DeskObject
  cabinet: readonly Piece[]
  sets: readonly MaterialSet[]
}

interface MaterialSet {
  finish?: () => void
  dispose: () => void
}

/**
 * One room, built from its description: the furniture, the objects, the items on the boards, and all pictures and materials that only this room
 * has. `dispose` releases them all. The engine connects the room with the reader, the papers, and the library.
 */
export class StandingRoom {
  readonly group = new Group()
  readonly description: RoomDescription
  readonly shape: Shape
  room: Room
  readonly materials: Materials
  readonly items: ItemsOnBoards
  /** The objects of the room and the desk, which goes from room to room. */
  readonly objects: Bodies
  /** The object for friends, whatever it looks like. */
  readonly friends: FriendsForm
  readonly travels: Record<Area, Travel>
  /** The boards of the bookcase, with the things on them that move with them. */
  readonly shelves = new Group()
  /** Empty boards above the first shelf. They are in the view while nobody is signed in. */
  readonly spares: { mesh: Mesh; rows: number }[] = []
  cart: CartPlan
  plan: Shelving = { sections: [], ends: [], rows: 0 }
  /** The number of the geometries that the room made, for the tests. */
  builds = 0
  /** Which boards of the wishlist lie on which tray of the wheel. */
  readonly way: WheelWay
  /** The pieces that only one of the two kinds of readers sees. */
  private guarded: { mesh: Mesh; onlyFor: 'reader' | 'guest' }[] = []
  /** The rooms beside this one. */
  ways: Ways = NO_WAYS
  /** The pieces of the cabinet. They stay the same, and `surround` joins them with the things beside the room. */
  private readonly cabinet: readonly Piece[]
  /** The walls, the cabinet, and the things beside the room. Another neighbor changes them. */
  private readonly surroundings: Mesh[] = []
  /** The walls for the next ways. They are complete before the room shows them. */
  private next: { ways: Ways; group: Group; work: Generator<Mesh[], void>; meshes: Mesh[] } | null = null
  private isGuest = false
  private readonly geometries = new Set<BufferGeometry>()
  /** What each object of the room is built from. */
  private readonly parts: BodyParts
  /** The objects whose scripts came after the room. */
  readonly late = new Map<LateRole, RoomObject>()
  private readonly sets: readonly MaterialSet[]
  /** The density of the texts that an object got before the reader came into the room. */
  private readonly printed = new Map<Body, number>()
  private boards: { mesh: Mesh; rows: number } | null = null
  private visible: VisibleRows | null = null

  /**
   * Builds a room and stops after each part of the work, so the page can answer an input between them. `return` of the generator releases what is there.
   *
   * @returns the work in parts, with the room at its end
   */
  static *inParts(description: RoomDescription, shape: Shape, { renderer, shared, motor, rig, compiler, desk, createTravel, before, ways }: Parts): Generator<undefined, StandingRoom> {
    const made: { dispose: () => void }[] = []
    let standing: StandingRoom | null = null
    let isComplete = false
    try {
      const room = description.layout(shape, tokens)
      const furniture = createFurnitureMaterials(renderer, tokens, description.look, shared, compiler)
      made.push(furniture)
      yield
      const itemMaterials = description.items.createMaterials(shared, tokens)
      made.push(itemMaterials)
      const materials: Materials = { ...shared, ...furniture.materials, ...itemMaterials.materials }
      yield
      const items = description.items.create({ renderer, materials, motor, rig, room })
      made.push(items.covers, items.atlas, items.field, items.pulled)
      yield
      const way = new WheelWay(room.wheel)
      const travels = { bookcase: createTravel('bookcase', null), cart: createTravel('cart', way) }
      made.push(...Object.values(travels))
      const parts: BodyParts = { materials, room, crateWords: description.crateWords, look: description.look, sizeOf: description.items.sizeOf, cart: planCart(1, room), motor, travels, lampBefore: before?.objects.lamp ?? null }
      const own: [string, Body][] = []
      for (const [name, object] of Object.entries<RoomObject>(roomObjectsOf(description))) {
        const body = object.create(parts)
        made.push(body)
        own.push([name, body])
        yield
      }
      const cabinet = description.furniture.cabinet(room, materials, tokens)
      yield
      standing = new StandingRoom({ description, shape, room, materials, items, way, travels, parts, own, desk, cabinet, sets: [furniture, itemMaterials] })
      yield* standing.furnish(ways)
      isComplete = true
      return standing
    } finally {
      if (!isComplete) for (const each of standing ? [standing] : made.reverse()) each.dispose()
    }
  }

  private constructor({ description, shape, room, materials, items, way, travels, parts, own, desk, cabinet, sets }: Made) {
    this.description = description
    this.shape = shape
    this.room = room
    this.sets = sets
    this.materials = materials
    this.items = items
    this.cart = parts.cart
    this.way = way
    this.travels = travels
    this.parts = parts
    this.objects = { ...(Object.fromEntries(own) as unknown as Omit<Bodies, 'desk'>), desk }
    this.friends = description.friends.formOf(this.objects)
    // The object for friends can carry the words of the bell, so both need each other before their first print.
    this.objects.deskBell.neighbor = this.friends.neighbor
    this.objects.deskBell.host = this.friends.host
    for (const [name, body] of own) {
      body.group.name = name
      ;(body.isOnBoards ? this.shelves : this.group).add(body.group)
    }
    materials.shelves.uRow.value = [room.row, room.plank]
    materials.shelves.uRange.value = [room.opening.bottom, room.opening.top]
    this.cabinet = cabinet
  }

  /** The objects without the desk. */
  get bodies(): Body[] {
    return this.roles.flatMap((name) => this.objects[name] ?? [])
  }

  private get roles(): Role[] {
    return [...(Object.keys(roomObjectsOf(this.description)) as Role[]), ...this.late.keys()]
  }

  /** Puts an object into the room whose script came later. */
  addLate<Name extends LateRole>(name: Name, object: RoomObject<NonNullable<Bodies[Name]>>) {
    if (this.late.has(name)) return
    const body = object.create(this.parts)
    this.late.set(name, object)
    this.objects[name] = body
    body.group.name = name
    if (!this.isGuest || !this.description.visit.hidden.includes(name)) this.group.add(body.group)
  }

  private add({ geometry, material, name = '', order = 0, onlyFor, castsShadow = true, shadowCell, shadow, receivesShadow = true }: Piece, parent: Object3D = this.group): Mesh {
    this.builds++
    const mesh = new Mesh(geometry, material)
    mesh.name = name
    mesh.renderOrder = order
    mesh.castShadow = castsShadow
    if (castsShadow && shadow) setPlainShadow(mesh, [shadow])
    else if (castsShadow && shadowCell) coarsenShadow(mesh, shadowCell)
    this.geometries.add(mesh.geometry)
    mesh.receiveShadow = receivesShadow
    if (onlyFor) {
      mesh.visible = (onlyFor === 'guest') === this.isGuest
      this.guarded.push({ mesh, onlyFor })
    }
    parent.add(mesh)
    return mesh
  }

  /** Adds the parts of standing things. The parts of one thing throw one shadow together, so each light draws them in one call. */
  private addAll(pieces: readonly Piece[], parent?: Object3D): Mesh[] {
    const forms = new Map<Mesh, number | BufferGeometry>()
    const things = new Map<string, Mesh[]>()
    const meshes = pieces.map((piece) => {
      const { name, castsShadow = true, onlyFor, shadowCell = SHADOW_CELL, geometry } = piece
      // A piece that is joined from several things throws its own shadow. The catalog shows each of these things alone.
      const isShared = castsShadow && !!name && !onlyFor && !geometry.userData['pieces'] && pieces.filter((other) => other.name === name).length > 1
      if (!isShared) return this.add({ ...piece, shadowCell }, parent)
      const mesh = this.add({ ...piece, castsShadow: false }, parent)
      forms.set(mesh, piece.shadow ?? shadowCell)
      things.set(name, [...(things.get(name) ?? []), mesh])
      return mesh
    })
    for (const parts of things.values()) {
      const [first] = parts
      if (!first) continue
      const { geometry } = first
      shareShadow(parts, parts.map((mesh) => forms.get(mesh) ?? SHADOW_CELL))
      geometry.dispose()
      this.geometries.delete(geometry)
      this.geometries.add(first.geometry)
    }
    return meshes
  }

  private *furnish(ways: Ways): Generator<undefined, void> {
    const { room, description: { furniture } } = this
    if (hasSameWays(ways, NO_WAYS)) {
      for (const meshes of this.surround(room, NO_WAYS, this.group)) {
        this.surroundings.push(...meshes)
        yield
      }
      this.drawShades()
    }
    this.addSpares(furniture.boards(room, room.visibleRows, tokens), room.visibleRows)
    this.group.add(this.shelves, this.items.field.group, this.items.pulled.group)
    yield
    if (hasSameWays(ways, NO_WAYS)) return
    for (const work = this.prepareWays(ways); !work.next().done; ) yield
    this.setWays(ways)
  }

  /**
   * Builds what depends on the ways: the walls, the things in front of the longer walls, the columns, and the shades of all things on the floor.
   * The cabinet is in one piece with the wood and the brass of the things beside it, so the graphics card draws them in one call.
   *
   * It stops after each part of the work, so a room in the view can go on between them.
   */
  private *surround(room: Room, ways: Ways, parent: Object3D): Generator<Mesh[], void> {
    const { materials, description: { furniture, extensions } } = this
    yield this.addAll(furniture.walls(room, materials), parent)
    const beside: Piece[] = []
    for (const side of SIDES) {
      if (ways[side] === null) continue
      beside.push(
        { geometry: buildHalfColumn(room, side), material: materials.wood, name: 'column', order: DRAW_ORDER.bookcase },
        ...extensions[side].build(middleOf(room, side), room, materials),
      )
      yield []
    }
    // A mesh changes its geometry for a coarser shadow, and the next ways need the cabinet as it was.
    const cabinet = this.cabinet.map((piece): Piece => ({ ...piece, geometry: piece.geometry.clone() }))
    const joined = joinPieces([...cabinet, ...furniture.shades(room, materials, tokens), ...beside])
    yield []
    // The parts of one thing throw one shadow, so they come together.
    for (const name of new Set(joined.map((piece) => piece.name))) yield this.addAll(joined.filter((piece) => piece.name === name), parent)
  }

  /**
   * Builds the walls for other ways, and the room keeps its own ones. `setWays` shows them.
   *
   * @returns the work in parts, with the new meshes of each part
   */
  prepareWays(ways: Ways): Generator<readonly Mesh[], void> {
    this.forgetWays()
    const group = new Group()
    group.visible = false
    this.group.add(group)
    const meshes: Mesh[] = []
    const work = this.collect(this.surround(withWays(this.description.layout(this.shape, tokens), ways), ways, group), meshes)
    this.next = { ways, group, meshes, work }
    return work
  }

  private *collect(work: Generator<Mesh[], void>, meshes: Mesh[]): Generator<Mesh[], void> {
    for (const part of work) {
      meshes.push(...part)
      yield part
    }
  }

  /** The room keeps its walls. */
  forgetWays() {
    const { next } = this
    if (!next) return
    this.next = null
    for (const mesh of next.meshes) this.remove(mesh)
    next.group.removeFromParent()
    this.guarded = this.guarded.filter(({ mesh }) => mesh.parent !== null)
  }

  /** A painted shade is there exactly when its thing is. The cabinet and the things beside the room are always there with their shades. */
  private drawShades() {
    const { objects, surroundings } = this
    const isThere = (thing: ShadedThing) => thing === 'cabinet' || thing === 'chair' || thing === 'projector' || (thing === 'wheel' ? objects.wheel.group.visible : !!objects[thing]?.group.parent)
    for (const mesh of surroundings) drawShades(mesh, isThere)
  }

  /**
   * Opens or closes the ways to other rooms. On the side of a way, the wall ends at the column, and the thing of the extension stands in front of it.
   *
   * @param viewTop the height of the upper edge of the view at the wall, or `null` when nobody sees the room. The signs come from there.
   * @returns `false` when the room was like this before
   */
  setWays(ways: Ways, viewTop: (() => number) | null = null): boolean {
    if (hasSameWays(this.ways, ways)) return false
    const { description: { layout }, objects, shape } = this
    this.ways = ways
    const room = withWays(layout(shape, tokens), ways)
    this.room = room
    if (!this.next || !hasSameWays(this.next.ways, ways)) this.prepareWays(ways)
    for (const mesh of this.surroundings.splice(0)) this.remove(mesh)
    this.guarded = this.guarded.filter(({ mesh }) => mesh.parent !== null)
    this.showNext()
    objects.waySign.setWays(room, ways, viewTop)
    // Its signs are new.
    this.printed.delete(objects.waySign)
    objects.lamp.reachTo(room)
    return true
  }

  private showNext() {
    const { next } = this
    if (!next) return
    this.next = null
    while (!next.work.next().done);
    this.surroundings.push(...next.meshes)
    if (next.meshes.length > 0) this.group.add(...next.meshes)
    next.group.removeFromParent()
    this.drawShades()
  }

  private addBoards(geometry: BufferGeometry, name = '', order = 0): Mesh {
    const mesh = this.add({ geometry, material: this.materials.shelfWood, name, order }, this.shelves)
    mesh.customDepthMaterial = this.materials.shelfShadow
    return mesh
  }

  /** @param geometry the boards from the top of the first shelf down */
  private addSpares(geometry: BufferGeometry, rows: number) {
    // The collision check finds the boards by this name.
    const mesh = this.addBoards(geometry, 'bookcase boards')
    // The board between the spare ones and the first shelf is there two times. The one of the shelf is in front.
    mesh.position.set(0, rows * this.room.row - 0.3, -0.4)
    mesh.visible = false
    this.spares.push({ mesh, rows })
  }

  /** The boards depend only on their number. */
  buildBoards(shelves = this.plan.rows) {
    const { room, description: { furniture } } = this
    const rows = Math.ceil(shelves / BOARDS_STEP) * BOARDS_STEP
    if (rows > (this.boards?.rows ?? 0)) {
      this.remove(this.boards?.mesh)
      this.boards = { rows, mesh: this.addBoards(furniture.boards(room, rows, tokens), 'bookcase boards', DRAW_ORDER.bookcase) }
      this.visible = new VisibleRows(this.boards.mesh.geometry, room.row)
      this.showRows()
    }
  }

  /** The travels end at the last board of the library. */
  limitTravels(plan: Shelving, cart: CartPlan) {
    const { travels, room } = this
    travels.bookcase.setLimit(room.row, plan.rows - room.visibleRows)
    travels.cart.setLimit(room.row, cart.boards - this.cart.rows)
  }

  /**
   * Builds the boards for a library that comes later, while nobody sees the room. The numbers of the lever and of the wheel depend on the boards too, so
   * `printAhead` comes after it. When the library changes until then, the room gets what is missing with the library.
   */
  fitAhead(library: BookcaseView) {
    const { room, description } = this
    const view = description.library(library)
    const plan = planShelving(view, room)
    this.limitTravels(plan, planCart(view.cart.boards, room))
    this.buildBoards(plan.rows)
  }

  /** Moves the shelves, or turns the wheel. @param position their way, in millimeters */
  scroll(area: Area, position: number) {
    if (area === 'cart') {
      this.objects.wheel.show(position / this.room.row)
      return
    }
    this.shelves.position.y = this.room.opening.top + position
    this.showRows()
  }

  private showRows() {
    const { value: [bottom, top] } = this.materials.shelves.uRange
    const { y } = this.shelves.position
    this.visible?.show(bottom - y, top - y)
  }

  private remove(mesh: Mesh | undefined) {
    if (!mesh) return
    mesh.removeFromParent()
    mesh.geometry.dispose()
    this.geometries.delete(mesh.geometry)
  }

  /** @returns `false` when the wheel was like this before */
  showCart(isThere: boolean): boolean {
    const { sign, wheel } = this.objects
    if (wheel.group.visible === isThere) return false
    for (const { group } of [sign, wheel]) group.visible = isThere
    this.drawShades()
    return true
  }

  /** The room is the one of a friend now, or the own one again. */
  receiveGuest(isFriend: boolean) {
    const { description: { look, visit }, objects, materials } = this
    this.isGuest = isFriend
    materials.paintWalls(isFriend ? visit.colors : { wall: look.wall.color, lowerWall: look.lowerWall.color })
    objects.drawers.setBlank(isFriend)
    for (const { mesh, onlyFor } of this.guarded) mesh.visible = (onlyFor === 'guest') === isFriend
    for (const { group } of visit.hidden.flatMap((name) => objects[name] ?? [])) {
      if (isFriend) group.removeFromParent()
      else this.group.add(group)
    }
    this.drawShades()
  }

  /**
   * Draws the texts of the objects while nobody sees the room. It stops after each object. An object whose script comes later prints when the room has its reader.
   *
   * @param density pixels for one millimeter
   */
  *printAhead(density: number): Generator<undefined, void> {
    for (const name of Object.keys(roomObjectsOf(this.description)) as Role[]) {
      const body: Body | undefined = this.objects[name]
      if (!body?.print || this.isPrinted(body, density)) continue
      body.print(density)
      this.printed.set(body, density)
      yield
    }
  }

  /** The object got its texts from `printAhead`, and they are still right for this density. */
  isPrinted(body: Body, density: number): boolean {
    return this.printed.get(body) === density
  }

  /** Draws the pictures of the materials. The shaders must be ready. */
  finish() {
    for (const set of this.sets) set.finish?.()
  }

  dispose() {
    const { travels, items: { pulled, field, atlas, covers } } = this
    this.group.removeFromParent()
    for (const each of [...Object.values(travels), ...this.bodies, pulled, field, atlas, covers]) each.dispose()
    for (const geometry of this.geometries) geometry.dispose()
    for (const set of this.sets) set.dispose()
  }
}
