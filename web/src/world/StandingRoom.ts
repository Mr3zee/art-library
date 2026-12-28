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
import type { Bodies, Role } from './objects/roles.ts'
import type { DeskObject } from './objects/DeskObject.ts'
import { coarsenShadow, shareShadow } from './objects/plainShadow.ts'
import type { Body, BodyParts } from './objects/RoomObject.ts'
import { VisibleRows } from './objects/VisibleRows.ts'
import type { Piece, RoomDescription, ShadedThing } from './rooms/RoomDescription.ts'
import type { Room, Shape } from './room.ts'
import type { Shelving } from './sections.ts'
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
  /** What scrolls. */
  readonly contents: Record<Area, Group> = { bookcase: new Group(), cart: new Group() }
  /** Empty boards above the first shelf. They are in the view while nobody is signed in. */
  readonly spares: { mesh: Mesh; rows: number }[] = []
  cart: CartPlan
  plan: Shelving = { sections: [], ends: [], rows: 0 }
  /** The number of the geometries that the room made, for the tests. */
  builds = 0
  /** Which boards of the wishlist lie on which tray of the wheel, or `null` for a cart. */
  readonly way: WheelWay | null
  private readonly cartParts: Mesh[] = []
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
  private readonly sets: { finish?: () => void; dispose: () => void }[]
  private boards: { mesh: Mesh; rows: number } | null = null
  private cartBoards: { mesh: Mesh; rows: number } | null = null
  private cartCarrier: Mesh | null = null
  private readonly rows: Record<Area, VisibleRows | null> = { bookcase: null, cart: null }
  private carrierRows: VisibleRows | null = null

  constructor(description: RoomDescription, shape: Shape, { renderer, shared, motor, rig, compiler, desk, createTravel, before }: Parts) {
    this.description = description
    this.shape = shape
    const room = description.layout(shape, tokens)
    this.room = room
    const furniture = createFurnitureMaterials(renderer, tokens, description.look, shared, compiler)
    const items = description.items.createMaterials(shared, tokens)
    this.sets = [furniture, items]
    const materials: Materials = { ...shared, ...furniture.materials, ...items.materials }
    this.materials = materials
    this.items = description.items.create({ renderer, materials, motor, rig, room })
    this.cart = planCart(1, room, tokens)
    this.way = room.wheel && new WheelWay(room.wheel)
    this.travels = { bookcase: createTravel('bookcase', null), cart: createTravel('cart', this.way) }
    const parts: BodyParts = { materials, room, crateWords: description.crateWords, look: description.look, sizeOf: description.items.sizeOf, cart: this.cart, motor, travels: this.travels, lampBefore: before?.objects.lamp ?? null }
    const own = Object.entries(roomObjectsOf(description)).map(([name, object]) => [name, object.create(parts)] as const)
    this.objects = { ...(Object.fromEntries(own) as unknown as Omit<Bodies, 'desk'>), desk }
    this.friends = description.friends.formOf(this.objects)
    for (const [name, body] of own as unknown as [string, Body][]) {
      body.group.name = name
      ;(body.area ? this.contents[body.area] : this.group).add(body.group)
    }
    for (const { uRow } of Object.values(materials.shelves)) uRow.value = [room.row, room.plank]
    materials.shelves.bookcase.uRange.value = [room.opening.bottom, room.opening.top]
    // The board above the first visible one would show its cut.
    materials.shelves.cart.uRange.value = [this.cart.bottom - 1, this.cart.top - 0.6]
    this.cabinet = description.furniture.cabinet(room, materials, tokens)
    this.buildFurniture()
    this.group.add(this.contents.bookcase, this.contents.cart, this.items.field.group, this.items.pulled.group)
  }

  /** The objects without the desk. */
  get bodies(): Body[] {
    return this.roles.flatMap((name) => this.objects[name] ?? [])
  }

  private get roles(): Role[] {
    return Object.keys(roomObjectsOf(this.description)) as Role[]
  }

  private add({ geometry, material, name = '', order = 0, onlyFor, castsShadow = true, shadowCell, receivesShadow = true }: Piece, parent: Object3D = this.group): Mesh {
    this.geometries.add(geometry)
    this.builds++
    const mesh = new Mesh(geometry, material)
    mesh.name = name
    mesh.renderOrder = order
    mesh.castShadow = castsShadow
    if (castsShadow && shadowCell !== undefined) coarsenShadow(mesh, shadowCell)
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
    const cells = new Map<Mesh, number>()
    const things = new Map<string, Mesh[]>()
    const meshes = pieces.map((piece) => {
      const { name, castsShadow = true, onlyFor, shadowCell = SHADOW_CELL, geometry } = piece
      // A piece that is joined from several things throws its own shadow. The catalog shows each of these things alone.
      const isShared = castsShadow && !!name && !onlyFor && !geometry.userData['pieces'] && pieces.filter((other) => other.name === name).length > 1
      if (!isShared) return this.add({ ...piece, shadowCell }, parent)
      const mesh = this.add({ ...piece, castsShadow: false }, parent)
      cells.set(mesh, shadowCell)
      things.set(name, [...(things.get(name) ?? []), mesh])
      return mesh
    })
    for (const parts of things.values()) {
      const [first] = parts
      if (!first) continue
      const { geometry } = first
      shareShadow(parts, parts.map((mesh) => cells.get(mesh) ?? SHADOW_CELL))
      geometry.dispose()
      this.geometries.delete(geometry)
      this.geometries.add(first.geometry)
    }
    return meshes
  }

  private buildFurniture() {
    const { room, materials, cart, description: { furniture } } = this
    for (const meshes of this.surround(room, NO_WAYS, this.group)) this.surroundings.push(...meshes)
    this.drawShades()
    if (furniture.cart) this.cartParts.push(...this.addAll(furniture.cart(room, cart, materials, tokens)))
    this.addSpares('bookcase', furniture.boards(room, room.visibleRows, tokens), room.visibleRows)
    if (furniture.cartBoards) this.addCarrier(cart.rows, this.addSpares('cart', furniture.cartBoards(room, cart.rows, tokens), cart.rows))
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
    const { contents, objects, surroundings } = this
    const isThere = (thing: ShadedThing) => thing === 'cabinet' || thing === 'chair' || thing === 'projector' || (thing === 'cart' ? contents.cart.visible : !!objects[thing]?.group.parent)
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

  private addBoards(area: Area, geometry: BufferGeometry, name = '', order = 0): Mesh {
    const mesh = this.add({ geometry, material: this.materials.shelfWood[area], name, order }, this.contents[area])
    mesh.customDepthMaterial = this.materials.shelfShadow[area]
    return mesh
  }

  /** @param geometry the boards from the top of the first shelf down */
  private addSpares(area: Area, geometry: BufferGeometry, rows: number): Mesh {
    const mesh = this.addBoards(area, geometry)
    // The board between the spare ones and the first shelf is there two times. The one of the shelf is in front.
    mesh.position.set(0, rows * this.room.row - 0.3, -0.4)
    mesh.visible = false
    this.spares.push({ mesh, rows })
    return mesh
  }

  /** Its parts lie close to the posts, so nobody sees a shadow of it. */
  private addCarrier(rows: number, parent: Object3D): Mesh | null {
    const geometry = this.description.furniture.cartCarrier?.(this.room, rows, tokens)
    return geometry ? this.add({ geometry, material: this.materials.cartCarrier, name: 'cart carrier', castsShadow: false }, parent) : null
  }

  /** The boards depend only on their number. */
  buildBoards() {
    const { room, plan, cart, description: { furniture } } = this
    const rows = Math.ceil(plan.rows / BOARDS_STEP) * BOARDS_STEP
    if (rows > (this.boards?.rows ?? 0)) {
      this.remove(this.boards?.mesh)
      this.boards = { rows, mesh: this.addBoards('bookcase', furniture.boards(room, rows, tokens), 'bookcase boards', DRAW_ORDER.bookcase) }
      this.rows.bookcase = new VisibleRows(this.boards.mesh.geometry, room.row)
      this.showRows('bookcase')
    }
    if (furniture.cartBoards && cart.boards > (this.cartBoards?.rows ?? 0)) {
      this.remove(this.cartBoards?.mesh)
      this.cartBoards = { rows: cart.boards, mesh: this.addBoards('cart', furniture.cartBoards(room, cart.boards, tokens), 'cart boards') }
      this.rows.cart = new VisibleRows(this.cartBoards.mesh.geometry, room.row)
      this.remove(this.cartCarrier ?? undefined)
      this.cartCarrier = this.addCarrier(cart.boards, this.contents.cart)
      this.carrierRows = this.cartCarrier && new VisibleRows(this.cartCarrier.geometry, room.row)
      this.showRows('cart')
    }
  }

  /** Moves the shelves. @param y the height of the top of the first shelf @param position their way, in millimeters */
  scroll(area: Area, y: number, position: number) {
    if (area === 'cart' && this.objects.wheel) {
      this.objects.wheel.show(position / this.room.row)
      return
    }
    this.contents[area].position.y = y
    this.showRows(area)
  }

  private showRows(area: Area) {
    const { value: [bottom, top] } = this.materials.shelves[area].uRange
    const { y } = this.contents[area].position
    this.rows[area]?.show(bottom - y, top - y)
    if (area === 'cart') this.carrierRows?.show(bottom - y, top - y)
  }

  private remove(mesh: Mesh | undefined) {
    if (!mesh) return
    mesh.removeFromParent()
    mesh.geometry.dispose()
    this.geometries.delete(mesh.geometry)
  }

  /** @returns `false` when the cart was like this before */
  showCart(isThere: boolean): boolean {
    const { contents, objects, cartParts } = this
    if (contents.cart.visible === isThere) return false
    for (const part of [contents.cart, objects.sign.group, ...[objects.cartLever, objects.wheel].flatMap((body) => body?.group ?? []), ...cartParts]) part.visible = isThere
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
