import { addElsewhere, changeAccountElsewhere, changeLibraryElsewhere, createFriendsViewModel, failContact, failFriends, failNextChange, failNextLookup, failReaders, failRoom, friendsOnServer, knownBySender, openInvitesOnServer, openRoomElsewhere, requestFromMany, requestsOnServer, seeAsFriend, shareWingElsewhere, sharingOnServer, simulateFriend, useInvitesElsewhere, type BookView, type RatingView } from 'art-library-client'
import { Box3, Group, InstancedMesh, Light, type Material, Mesh, Raycaster, Scene, Vector3, type Object3D } from 'three'
import { tokens } from '../design/design.ts'
import { gateway, shelfGatewayOf } from '../gateway.ts'
import { Formats } from '../texts/Formats.ts'
import type { Area } from './books/Actor.ts'
import { BELOW_HEAD_MM } from './books/bookGeometry.ts'
import type { Position } from './books/itemKind.ts'
import { paintSticker, placeLines } from './books/paintSpine.ts'
import { layOutSpine } from './books/spineLayout.ts'
import { CollisionCheck, type CollisionReport } from './collisions.ts'
import { createDeskProbe } from './deskHook.ts'
import type { Engine } from './Engine.ts'
import { ROOMS } from './rooms/rooms.ts'
import { progressSums } from './first/shutter.ts'
import { createExactFeathers } from './materials/featherMaterial.ts'
import { readLetters } from './spineProbe.ts'
import { SOLID } from './solidMarks.ts'
import { boxFrom, depthOfOverlap } from './testBoxes.ts'

/** A rectangle on the screen in CSS pixels. */
export interface ScreenBox {
  left: number
  right: number
  top: number
  bottom: number
}

export interface BookProbe extends ScreenBox {
  itemId: string
  title: string
  row: string
  area: Area
  /** The number of the board from the top of the furniture, and the position in the row. */
  board: number
  mode: string
  /** The place and the size in millimeters. */
  x: number
  y: number
  z: number
  lean: number
  thickness: number
  height: number
  position: Position
  hasText: boolean
  /** The sides show a cover: the picture or a drawn title. */
  hasCover: boolean
  /** The sides show the picture. */
  hasPicture: boolean
  /** The picture is in the memory of the covers, whether the book shows it or not. */
  isPictureReady: boolean
  hasRibbon: boolean
  isAway: boolean
  /** A book under the pointer or with the focus is a little out of its row. */
  isOut: boolean
}

/** The second kind of items, only for the tests. */
const loadCans = () => import('../../scale/cans/canRoom.ts')
/** The stand of the catalog shows one element alone, see `catalog/stand.ts`. */
const loadStand = () => import('../../catalog/stand.ts')
/** The red cabinet of the games room, alone in its light, only for the tests. */
const loadCabinet = () => import('../../scale/cabinet/cabinetRoom.ts')

/** The measured values of the scene, for the tests with demo data. Only `testScript.ts` loads this file, so the build of the product has none of it. */
export function exposeForTests(engine: Engine) {
  Object.assign(window, { room: createProbe(engine), desk: createDeskProbe(engine), formatsOf: (region: string) => new Formats('en-US', region) })
}

export type RoomProbe = ReturnType<typeof createProbe>

function createProbe(engine: Engine) {
  const point = new Vector3()
  const toScreen = (x: number, y: number, z: number) => {
    point.set(x, y, z).project(engine.rig.camera)
    return { x: ((point.x + 1) / 2) * window.innerWidth, y: ((1 - point.y) / 2) * window.innerHeight }
  }
  const boxOf = (x: number, y: number, z: number, width: number, height: number, lean = 0): ScreenBox => {
    const corners = [[0, 0], [width, 0], [width, height], [0, height]].map(([a = 0, b = 0]) =>
      toScreen(x + a * Math.cos(lean) - b * Math.sin(lean), y + a * Math.sin(lean) + b * Math.cos(lean), z),
    )
    const xs = corners.map((corner) => corner.x)
    const ys = corners.map((corner) => corner.y)
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
  }
  const { info } = engine.renderer
  let collisions: CollisionCheck | null = null
  return {
    loadCans,
    loadStand,
    loadCabinet,
    /** Looks for things that pass through each other in each frame until `stopCollisions`. */
    watchCollisions() {
      collisions?.stop()
      collisions = new CollisionCheck(engine, !engine.materials.isSlow)
    },
    stopCollisions(): CollisionReport | null {
      const report = collisions?.stop() ?? null
      collisions = null
      return report
    },
    engine,
    /** Goes to a room, also to a closed one. No user can do it yet. */
    enterRoom: async (id: string) => {
      const { room } = (await ROOMS.find((each) => each.id === id)?.load()) ?? {}
      if (!room) throw new Error(`There is no room "${id}".`)
      await engine.enterRoom(room)
    },
    /** Each sum of the progress of the first load, from 0 to 1. */
    progressSums,
    /** The number of the frames since the start. */
    get frames() {
      return engine.frames
    },
    get isMoving() {
      return engine.motor.isMoving || engine.hasWaitingChange
    },
    /** Nothing moves, no sharper picture follows, and no lamp of a sign goes on later. */
    get isSettled() {
      return engine.isSettled && !engine.isLampOfSignDue
    },
    get isStartComplete() {
      return engine.isStartComplete
    },
    get stats() {
      return {
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        textures: info.memory.textures,
        geometries: info.memory.geometries,
        /** All of them cost time in each pixel, also the ones without shadows. */
        lights: countLights(engine),
        textBytes: textureBytes(engine),
        texts: engine.atlas.painted,
        builds: engine.builds,
      }
    },
    get books(): BookProbe[] {
      const { kind } = engine.field
      return engine.field.visible.map(({ place, pose, front, ...rest }) => ({
        itemId: place.book.itemId,
        title: place.book.title,
        row: place.row,
        area: place.area,
        board: place.board,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        lean: pose.lean,
        thickness: kind.sizeOf(place.book).thickness,
        height: kind.sizeOf(place.book).height,
        ...rest,
        ...(rest.position === 'standing' ? boxOf(pose.x, pose.y, pose.z, kind.sizeOf(place.book).thickness, kind.sizeOf(place.book).height, pose.lean) : boxOf(front.left, front.bottom, pose.z, front.right - front.left, front.top - front.bottom)),
      }))
    },
    /**
     * The books on the boards that are inside of a board, of a side, of the back, or of another book. It measures the boxes
     * that the graphics card draws, also of the book under the pointer.
     */
    findCollisions(): string[] {
      const { room } = engine
      const problems: string[] = []
      const standing = engine.field.visible.filter(({ mode, isAway }) => mode === 'shelf' && !isAway).map(({ place, matrix, size, isOut, foot }) => {
        const { book, area, board, x } = place
        const inner = area === 'cart' ? { left: room.cart.boardLeft, right: room.cart.boardLeft + room.cart.boardWidth } : room.bays.find(({ left, right }) => x >= left - 1 && x <= right)
        const { y, z: edge } = engine.field.ledgeOf(place)
        const floor = y + foot
        const own = engine.field.sizeOf(book)
        return { id: `${area} ${String(board)} ${book.title.slice(0, 30)}`, isOut, inner, floor, edge, size, isTall: size[1] !== own.height || size[0] !== own.thickness, box: boxFrom(matrix, size) }
      })
      for (const { id, isOut, inner, floor, edge, isTall, box: { min, max } } of standing) {
        if (isTall) problems.push(`${id} doesn't have its own size.`)
        if (!inner || min.x < inner.left - CONTACT || max.x > inner.right + CONTACT) problems.push(`${id} is inside of a side.`)
        if (min.y < floor - CONTACT) problems.push(`${id} is inside of its board.`)
        if (min.y > floor + CONTACT) problems.push(`${id} floats.`)
        if (max.y > floor + room.space) problems.push(`${id} is inside of the board above.`)
        if (min.z < edge - tokens['size.board-depth']) problems.push(`${id} is inside of the back.`)
        if (max.z > edge && !isOut) problems.push(`${id} is out of its shelf.`)
      }
      standing.forEach((first, index) => {
        for (const second of standing.slice(index + 1)) {
          if (depthOfOverlap(first.box, second.box) > CONTACT) problems.push(`${first.id} is inside of ${second.id}.`)
        }
      })
      return problems
    },
    /** The number of the board of each book in the library, for a comparison after a motion. */
    get boards(): Map<string, number> {
      return new Map(engine.field.places.map(({ book, board }) => [book.itemId, board]))
    },
    /**
     * Draws the frame with and without the books that fly to or from a hidden board, and compares the pixels above and
     * below the opening of the bookcase.
     *
     * @param before the boards before the motion
     * @returns the number of the flying books of hidden boards, and the number of their pixels in front of the furniture
     */
    comparePixels(before: Map<string, number>): { books: number; pixels: number } {
      const { renderer, room, travels, field } = engine
      const isHidden = (board: number | undefined) => {
        const first = travels.bookcase.position / room.row
        return board !== undefined && (board <= first - 1 || board >= first + room.visibleRows)
      }
      const ids = field.visible
        .filter(({ mode, place }) => mode === 'flight' && place.area === 'bookcase' && (isHidden(place.board) || isHidden(before.get(place.book.itemId))))
        .map(({ place }) => place.book.itemId)
      const scene = engine.stage
      if (ids.length === 0 || !scene) return { books: 0, pixels: 0 }
      const { left, right, top, bottom } = boxOf(room.bookcase.left, room.opening.bottom, 0, room.bookcase.right - room.bookcase.left, room.opening.top - room.opening.bottom)
      const context = renderer.getContext()
      const ratio = renderer.getPixelRatio()
      const height = context.drawingBufferHeight
      const read = () => {
        // The shadow of a hidden book isn't a book.
        const picture = engine.takePicture(true)
        // The front edges of the boards are a little in front of the opening.
        return [[height - (top - EDGE_PX) * ratio, height], [0, height - (bottom + EDGE_PX) * ratio]].map(([low = 0, high = 0]) => {
          const [x, y, width, tall] = [left * ratio, low, (right - left) * ratio, high - low].map(Math.floor)
          return picture.read(x, y, width, tall)
        })
      }
      field.hide(ids, true)
      const without = read()
      field.hide(ids, false)
      const pixels = read().reduce((sum, band, index) => sum + band.filter((value, at) => Math.abs(value - (without[index]?.[at] ?? 0)) > VISIBLE).length, 0)
      return { books: ids.length, pixels }
    },
    /** Compares the feathers with ones that have all lights in each pixel. The numbers are the color values that are off by more than 2, and the most. */
    compareFeathers(): { drawn: number; count: number; most: number } {
      const { materials } = engine
      const { feather, featherBend } = materials
      const meshes: Mesh[] = []
      engine.root.traverse((thing) => { if (thing instanceof Mesh && thing.material === feather) meshes.push(thing as Mesh) })
      const exact = createExactFeathers(feather, featherBend)
      const show = (material: Material, isVisible = true) => {
        for (const mesh of meshes) Object.assign(mesh, { material, visible: isVisible })
        return engine.takePicture(true).read()
      }
      const [real, reference, without] = [show(feather), show(exact), show(feather, false)]
      show(feather)
      exact.dispose()
      const off = real.map((value, index) => Math.abs(value - (reference[index] ?? 0)))
      return { drawn: real.filter((value, index) => value !== without[index]).length, count: off.filter((value) => value > 2).length, most: off.reduce((most, value) => Math.max(most, value), 0) }
    },
    /** How whole the letters of each spine are on the screen, see `spineProbe.ts`. */
    readLetters: (least: number) => readLetters(engine, least),
    /**
     * The sticker of a rating as the spine texture has it, without its ring. The middle of the ring is the middle of the picture.
     *
     * @param scale pixels for one pixel of the spine texture
     * @param hasRing draws the ring too, for a picture to look at
     */
    paintStickerInk(quarters: number, thicknessMm: number, scale = 1, hasRing = false) {
      const density = (Reflect.get(engine.atlas, 'density') as number) * scale
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      if (!context) return ''
      canvas.width = canvas.height = 2 * Math.ceil(8 * density)
      const heightMm = 200
      const stickerMm = Math.min(13, Math.min(13, thicknessMm - 0.9) * 1.3)
      context.setTransform(density, 0, 0, density, canvas.width / 2 - (density * thicknessMm) / 2, canvas.height / 2 - density * (heightMm - 5.5 - stickerMm / 2))
      if (!hasRing) context.stroke = () => undefined
      // The title of the spine comes before the sticker, and its wide letters must not move the number.
      context.letterSpacing = '3px'
      // A variation in the middle of its range turns the sticker the least.
      paintSticker(context, { thicknessMm, heightMm, variation: 0 } as unknown as BookView, { quarters } as unknown as RatingView)
      return canvas.toDataURL()
    },
    /** The texts that don't fit on their spines. */
    findWideTexts(): string[] {
      return engine.field.visible.flatMap(({ place: { book } }) => {
        const layout = layOutSpine(book, tokens)
        const [length, breadth] = layout.isHorizontal ? [book.thicknessMm, book.heightMm] : [book.heightMm, book.thicknessMm]
        return placeLines(book, layout)
          .filter(({ align, x, y, width, size }) => {
            const start = align === 'left' ? x : align === 'right' ? x - width : x - width / 2
            const middle = layout.isHorizontal ? y : y + breadth / 2
            return start < -TOLERANCE || start + width > length + TOLERANCE || middle - size * 0.4 < -TOLERANCE || middle + size * 0.4 > breadth + TOLERANCE
          })
          .map(({ text }) => `${book.title.slice(0, 40)}: ${text}`)
      })
    },
    get labels() {
      const top = engine.room.opening.top + engine.travels.bookcase.position
      return engine.objects.labels.visible.map(({ key, x, y, width, height }) => ({ key, ...boxOf(x - width / 2, top + y - height / 2, 2, width, height) }))
    },
    get openings(): Record<Area, ScreenBox> {
      const { opening, cart } = engine.room
      return {
        bookcase: boxOf(opening.left, opening.bottom, 0, opening.right - opening.left, opening.top - opening.bottom),
        cart: boxOf(cart.boardLeft, engine.cart.bottom, engine.field.racks.cart.depth, cart.boardWidth, engine.cart.top - engine.cart.bottom),
      }
    },
    /** The fold and the upper edge of the open book on the screen, or `null`. */
    get openBook() {
      const place = engine.pulled.readingPlace
      if (!place) return null
      const { x, y } = toScreen(place.x, place.y, place.z)
      return { fold: x, top: y }
    },
    /** The memory has a picture of the text of a page. It can have a private note. */
    get hasPagePicture() {
      return engine.pulled.hasInk
    },
    /**
     * Draws the frame with and without the ribbon of the open book, and compares the pixels along the middle of the ribbon.
     *
     * @returns the head of the pages and the lower end of the ribbon on the screen, and the places where something covers it, from 0 (head) to 1 (free end)
     */
    findRibbonGaps(): { top: number; bottom: number; gaps: number[] } | null {
      const { renderer, pulled, materials } = engine
      const scene = engine.stage
      const ribbons = pulled.group.children.filter((each): each is InstancedMesh => each instanceof InstancedMesh && each.material === materials.ribbon && each.visible)
      // The first ribbon hangs from the foot of the shut book, and the last one lies on the page.
      const ribbon = ribbons.at(-1)
      if (!(scene instanceof Scene) || !ribbon) return null
      const size = ribbon.geometry.getAttribute('bookSize')
      const traits = ribbon.geometry.getAttribute('traits')
      const page = size.getZ(0)
      const slant = 0.3 * (((traits.getX(0) * 17.3) % 1) - 0.5)
      const places = Array.from({ length: RIBBON_STEPS }, (_, step) => (step + 0.5) / RIBBON_STEPS).map((share) => {
        point.set(size.getX(0) / 2 + Math.max(0, share - page) * size.getY(0) * slant, -BELOW_HEAD_MM - share * size.getY(0), 0).applyMatrix4(ribbon.matrixWorld)
        return { share, ...toScreen(point.x, point.y, point.z) }
      })
      const context = renderer.getContext()
      const ratio = renderer.getPixelRatio()
      const read = () => {
        // The shadow of a covered ribbon must not count as the ribbon.
        const picture = engine.takePicture(true)
        return places.map(({ x, y }) => picture.read(Math.floor(x * ratio), Math.floor(context.drawingBufferHeight - y * ratio), 1, 1))
      }
      const shown = read()
      ribbon.visible = false
      const without = read()
      ribbon.visible = true
      engine.takePicture()
      const differ = (one: ArrayLike<number> | undefined, other: ArrayLike<number> | undefined) => Array.from(one ?? []).some((value, channel) => Math.abs(value - (other?.[channel] ?? 0)) > VISIBLE)
      const seen = places.flatMap((_, at) => (differ(shown[at], without[at]) ? [at] : []))
      // A pale label behind the ribbon can have its color by night. Then this place looks like the nearest one where the ribbon is certain.
      const nearest = (at: number) => seen.reduce((best, each) => (Math.abs(each - at) < Math.abs(best - at) ? each : best), seen[0] ?? -1)
      const gaps = places.filter((_, at) => !seen.includes(at) && (seen.length === 0 || differ(shown[at], shown[nearest(at)]))).map(({ share }) => share)
      point.set(size.getX(0) / 2, 0, 0).applyMatrix4(ribbon.matrixWorld)
      return { top: toScreen(point.x, point.y, point.z).y, bottom: places.at(-1)?.y ?? 0, gaps }
    },
    /** The solid things between the reader and an object of the room. It looks only at places where the reader would see the object, not at the free corners around it. */
    coversOf(name: keyof Engine['objects']): string[] {
      const { group = new Group() } = engine.objects[name] ?? {}
      const { min, max } = solidBox(group)
      const casters: Object3D[] = []
      topOf(group).traverseVisible((object) => {
        if (object instanceof Mesh && object.castShadow) casters.push(object)
      })
      const own = new Set<Object3D>()
      group.traverse((object) => own.add(object))
      const parts: Mesh[] = []
      group.traverseVisible((object) => {
        if (!(object instanceof Mesh)) return
        // Some objects change their points in place, and a ray uses the sphere around them.
        const mesh = object as Mesh
        mesh.geometry.computeBoundingSphere()
        parts.push(mesh)
      })
      const { position } = engine.rig.camera
      const covers = new Set<string>()
      let seen = 0
      for (const x of COVER_STEPS.across) {
        for (const y of COVER_STEPS.up) {
          const place = new Vector3(min.x + (max.x - min.x) * x, min.y + (max.y - min.y) * y, max.z)
          const ray = new Raycaster(position, place.clone().sub(position).normalize())
          const [front] = ray.intersectObjects(parts, false)
          if (!front) continue
          seen++
          ray.far = front.distance
          for (const { object } of ray.intersectObjects(casters, false)) if (!own.has(object)) covers.add(`${object.name || object.parent?.name || 'a thing'} at ${String(x)}, ${String(y)}`)
        }
      }
      return seen === 0 ? [`${name} isn't there`] : [...covers]
    },
    /** The papers in front of the reader: the place of the 3D parts and of the text on them. */
    get papers() {
      return engine.papers.all.map((paper) => {
        const { min, max } = solidBox(paper.group)
        const { left, right, top, bottom } = paper.element.getBoundingClientRect()
        return { name: paper.element.className, sheet: boxOf(min.x, min.y, (min.z + max.z) / 2, max.x - min.x, max.y - min.y), text: { left, right, top, bottom } }
      })
    },
    /** The empty place of the open book has a line of light around it. */
    get isGapMarked() {
      return engine.hasGapMark
    },
    /** The line of light around the object with the focus of the keyboard, on the screen, or `null`. */
    get focusMark() {
      return engine.focusMark && boxOf(engine.focusMark.left, engine.focusMark.bottom, engine.focusMark.z, engine.focusMark.width, engine.focusMark.height)
    },
    /** The middle of an object on the screen. */
    object(name: string) {
      const hotspot = name === 'crate' ? engine.objects.crate.hotspot : engine.itemOf(name)?.hotspot()
      if (!hotspot) return null
      const { min, max } = hotspot.box
      return { ...toScreen((min.x + max.x) / 2, (min.y + max.y) / 2, max.z), ...boxOf(min.x, min.y, max.z, max.x - min.x, max.y - min.y) }
    },
    /** The crate: the words on its tag, the boards of its bottom, and whether everything in it is at rest. */
    get crate() {
      const { tagWords, trap, ringDown } = engine.objects.crate
      return { tag: tagWords, ring: ringDown, isShut: trap.isShut, depth: Math.max(...trap.boards.map(({ depth }) => depth)), angle: Math.max(...trap.boards.map(({ angle }) => angle)), isAtRest: engine.field.isCrateAtRest, isGapOpen: engine.field.isGapOpen }
    },
    /** The parts of the bookcase between the uprights. */
    get bays() {
      const { bays, opening } = engine.room
      return bays.map(({ left, right }) => boxOf(left, opening.bottom, 0, right - left, opening.top - opening.bottom))
    },
    scrollTo(area: Area, position: number) {
      engine.travels[area].jumpTo(position)
    },
    get scroll() {
      const { bookcase, cart } = engine.travels
      return { bookcase: bookcase.position, bookcaseLimit: bookcase.limit, cart: cart.position, cartLimit: cart.limit, row: engine.room.row }
    },
    /** The pixels for one CSS pixel, and the size of the picture of the shadows. */
    get sharpness() {
      return { ratio: engine.renderer.getPixelRatio(), shadow: engine.objects.lamp.shadowSize }
    },
    /** The next change of the library fails as if the server had a problem. */
    failNextChange() {
      failNextChange(gateway)
    },
    /** The user changes the library on another device, and then looks at this page again. See `changeLibraryElsewhere`. */
    async changeElsewhere(event: 'PUT' | 'TAKE_BACK' | 'EMPTY' | 'DELETE_SHELF' | 'TURN', itemId: string | null = null, isSeen = true) {
      await changeLibraryElsewhere(shelfGatewayOf(engine.description.wing), event, itemId)
      if (isSeen) document.dispatchEvent(new Event('visibilitychange'))
    },
    /** The reader opens a room on another device, and then looks at this page again. See `openRoomElsewhere`. */
    async openRoomElsewhere(wing: string) {
      await openRoomElsewhere(gateway, wing)
      document.dispatchEvent(new Event('visibilitychange'))
    },
    /** The user puts a new thing on the wishlist on another device, and then looks at this page again. See `addElsewhere`. */
    async addElsewhere(name: string) {
      await addElsewhere(shelfGatewayOf(engine.description.wing), name)
      document.dispatchEvent(new Event('visibilitychange'))
    },
    /** A friend of the demo ends the friendship. The next request says so. */
    endFriendship(address: string) {
      simulateFriend(gateway, 'END', address)
    },
    /** The address book: its way from the rack (0) to the reader (1), its cover, and if it lies still. */
    get addressBook() {
      const { addressBook } = engine.objects
      if (!addressBook) throw new Error('This room has no address book.')
      const { progress, openness, isStill, isHome } = addressBook
      return { way: progress, openness, isStill, isHome, isThere: addressBook.group.parent !== null }
    },
    /** The envelopes in the rack, the front one first. */
    get letters() {
      const { letters } = engine.objects
      return { standing: letters?.standing ?? [], nearness: letters?.nearness ?? 0 }
    },
    /** Something happens at a friend or at another person, see `simulateFriend` in `shared/client`. The room learns it with the next request. */
    simulateFriend(event: string, address: string) {
      simulateFriend(gateway, event, address)
    },
    /** The people from `asker-1@many.example` to this number ask for a friendship. */
    requestFromMany(count: number) {
      requestFromMany(gateway, count)
    },
    /** Asks the server for the friends and the letters now. The room itself asks each 5 minutes. */
    askForLetters() {
      createFriendsViewModel(gateway).refresh()
    },
    /** What a reader of the own instance knows about the demo account. */
    knownBySender: (userName: string) => [...knownBySender(gateway, userName)],
    /** The addresses of the friends on the server of the demo. */
    get friendsOnServer() {
      return [...friendsOnServer(gateway)]
    },
    /** The addresses of the sent requests, and the number of the open invite links. Never a link: it is a secret. */
    get requestsOnServer() {
      return [...requestsOnServer(gateway)]
    },
    get openInvitesOnServer() {
      return openInvitesOnServer(gateway)
    },
    /** A reader of the own instance declines the request of the demo account. */
    declineRequest(address: string) {
      simulateFriend(gateway, 'DECLINE', address)
    },
    /** What each friend sees of the own library, from the server of the demo. */
    get seenByFriends() {
      const seen = seeAsFriend(gateway)
      return seen && { titles: [...seen.titles], hasRatings: seen.hasRatings, hasDates: seen.hasDates, hasReviews: seen.hasReviews, hasWishlist: seen.hasWishlist }
    },
    /** The titles that each friend sees in an own room, from the server of the demo. */
    titlesForFriends: (wing: string) => [...(seeAsFriend(shelfGatewayOf(wing))?.titles ?? [])],
    /** The library of a room doesn't load, or it loads again. */
    failRoom(wing: string, isFailing: boolean) {
      failRoom(shelfGatewayOf(wing), isFailing)
    },
    /** The card "What friends see", from the server of the demo. */
    async readSharing() {
      const { isConfirmed, hasProgress, openRooms } = await sharingOnServer(gateway)
      return { isConfirmed, hasProgress, openRooms: [...openRooms] }
    },
    /** The reader opens or closes a room for friends on another device. */
    shareRoomElsewhere: (wing: string, isShared: boolean) => shareWingElsewhere(gateway, wing, isShared),
    /** The calls for the friends fail, or they work again. */
    failFriends(isFailing: boolean) {
      failFriends(gateway, isFailing)
    },
    /** The list of all readers doesn't load for the administrator, or it loads again. */
    failReaders(isFailing: boolean) {
      failReaders(gateway, isFailing)
    },
    /** The contact service doesn't answer the administrator, or it answers again. */
    failContact(isFailing: boolean) {
      failContact(gateway, isFailing)
    },
    /** Somebody uses each open invite. The page doesn't know it yet. */
    useInvitesElsewhere() {
      useInvitesElsewhere(gateway)
    },
    /** Another administrator changes an account, or deletes it with `null`. The page doesn't know it yet. */
    changeAccountElsewhere(userName: string, state: 'ACTIVE' | 'OFF' | null) {
      changeAccountElsewhere(gateway, userName, state)
    },
    /** The next lookup or search fails as if the book sources didn't answer. */
    failNextLookup() {
      failNextLookup(gateway)
    },
    /** Who shows the text of the open book: the picture on its pages, or the elements over them. */
    get pageText() {
      const layer = document.querySelector('.page-text')
      return { picture: engine.materials.ink.uInkShare.value, elements: layer ? Number(getComputedStyle(layer).opacity) : 0 }
    },
    /** The private note: its way from the pocket (0) to the page (1), and who shows its text. */
    get note() {
      const { note } = engine.pulled
      const layer = document.querySelector('.note-layer')
      return { way: note.progress, picture: engine.materials.noteInk.uInkShare.value, elements: layer ? Number(getComputedStyle(layer).opacity) : 0 }
    },
    /** The bookplate or the label of a film: its side from 0 for friends to 1 for a hidden item, and who shows its print. */
    get plate() {
      const { plate } = engine.pulled
      return { side: plate?.progress ?? 0, isMoving: plate?.isMoving ?? false, picture: engine.materials.plateInks[0].uInkShare.value }
    },
    get isLampOn() {
      return engine.objects.lamp.isLampOn
    },
    get focus() {
      return engine.field.focused
    },
    /** The book that is out of its row for the pointer, and the one that is really under a point of the window. */
    get hovered() {
      return engine.field.hovered
    },
    bookAt(x: number, y: number) {
      const target = engine.pick(x / window.innerWidth, y / window.innerHeight)
      return target?.kind === 'book' ? target.place.book.itemId : null
    },
    /** The board under a point of the window, from the top of the furniture. */
    boardAt(x: number, y: number) {
      const { room, field: { racks }, travels } = engine
      const area = engine.pointAt(x / window.innerWidth, y / window.innerHeight, 0).x > (room.bookcase.right + room.cart.left) / 2 ? 'cart' : 'bookcase'
      const point = engine.pointAt(x / window.innerWidth, y / window.innerHeight, racks[area].depth)
      return racks[area].boardAt({ y: point.y - room.row / 2 + room.plank, z: racks[area].depth }, travels[area].position)
    },
  }
}

/** Two things that touch have this distance at most, because the layout has whole numbers. */
const CONTACT = 0.3

/** The shadows of the boards at the edge of the opening are softer than this. */
const EDGE_PX = 3
/** The number of the points along the ribbon. */
const RIBBON_STEPS = 60
/** A difference of a color that an eye can see, from 0 to 255. */
const VISIBLE = 12

/** Half a millimeter isn't visible. */
const TOLERANCE = 0.5
const BYTES = 4
const MIPS = 4 / 3

function countLights(engine: Engine): number {
  let count = 0
  // The lights and the room have the same scene.
  topOf(engine.papers.group).traverse((object) => { if (object instanceof Light) count++ })
  return count
}

/** The places where `coversOf` looks, in parts of the box around an object. */
const COVER_STEPS = {
  across: [0.01, 0.03, 0.06, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.94, 0.97, 0.99],
  up: [0.02, 0.06, 0.15, 0.3, 0.4, 0.5, 0.6, 0.7, 0.85, 0.94, 0.98],
} as const

/** The box around the things of a group. Their soft shadows are larger. */
function solidBox(group: Object3D): Box3 {
  const box = new Box3()
  group.traverse((object) => {
    if (object.castShadow || object.userData[SOLID] === true) box.expandByObject(object)
  })
  return box
}

function topOf(object: Object3D): Object3D {
  let top = object
  while (top.parent) top = top.parent
  return top
}

/** The memory of the pictures that depend on the library. The materials have a fixed size. */
function textureBytes(engine: Engine): number {
  const { width, height } = engine.atlas.size
  return width * height * BYTES * MIPS + 2048 * 2048 * BYTES * MIPS
}
