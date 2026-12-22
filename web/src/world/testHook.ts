import { Vector3 } from 'three'
import { tokens } from '../design/design.ts'
import type { Area } from './books/BookField.ts'
import { placeLines } from './books/paintSpine.ts'
import { layOutSpine } from './books/spineLayout.ts'
import type { Engine } from './Engine.ts'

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
  hasText: boolean
  hasCover: boolean
  hasRibbon: boolean
  isAway: boolean
  /** The book flies to a hidden board, and the furniture doesn't cut it. */
  isLoose: boolean
}

/** The measured values of the scene, for the tests with demo data. */
export function exposeForTests(engine: Engine) {
  if (import.meta.env['VITE_GATEWAY'] !== 'demo' && !import.meta.env.DEV) return
  Object.assign(window, { room: createProbe(engine) })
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
  return {
    engine,
    /** The number of the frames since the start. */
    get frames() {
      return engine.frames
    },
    get isMoving() {
      return engine.motor.isMoving
    },
    get stats() {
      return {
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        textures: info.memory.textures,
        geometries: info.memory.geometries,
        textBytes: textureBytes(engine),
        texts: engine.atlas.painted,
        builds: engine.builds,
      }
    },
    get books(): BookProbe[] {
      return engine.field.visible.map(({ place, pose, ...rest }) => ({
        itemId: place.book.itemId,
        title: place.book.title,
        row: place.row,
        area: place.area,
        board: place.board,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        lean: pose.lean,
        thickness: place.book.thicknessMm,
        height: place.book.heightMm,
        ...rest,
        ...boxOf(pose.x, pose.y, pose.z, place.book.thicknessMm, place.book.heightMm, pose.lean),
      }))
    },
    /** The books at rest that are inside of a board, of a side, of the back, or of another book. In millimeters. */
    findCollisions(): string[] {
      const { room, cart, travels } = engine
      const depth = tokens['size.board-depth']
      const problems: string[] = []
      const standing = engine.field.visible.filter(({ mode, isAway, isOut }) => mode === 'shelf' && !isAway && !isOut).map(({ place, pose }) => {
        const { book, area, board, x } = place
        const inner = area === 'cart' ? { left: room.cart.boardLeft, right: room.cart.boardLeft + room.cart.boardWidth } : room.bays.find(({ left, right }) => x >= left - 1 && x <= right)
        const top = area === 'cart' ? cart.top : room.opening.top
        const floor = top - (board + 1) * room.row + room.plank + travels[area].position
        const [c, s] = [Math.cos(pose.lean), Math.sin(pose.lean)]
        const corners = [[0, 0], [book.thicknessMm, 0], [book.thicknessMm, book.heightMm], [0, book.heightMm]].map(
          ([a = 0, b = 0]) => [pose.x + a * c - b * s, pose.y + a * s + b * c] as const,
        )
        const width = Math.min(book.widthMm, depth - tokens['size.setback'] - 8)
        return { id: `${area} ${String(board)} ${book.title.slice(0, 30)}`, area, board, inner, floor, corners, pose, width }
      })
      for (const { id, inner, floor, corners, pose, width } of standing) {
        const xs = corners.map(([x]) => x)
        const ys = corners.map(([, y]) => y)
        if (!inner || Math.min(...xs) < inner.left - CONTACT || Math.max(...xs) > inner.right + CONTACT) problems.push(`${id} is inside of a side.`)
        if (Math.min(...ys) < floor - CONTACT) problems.push(`${id} is inside of its board.`)
        if (Math.min(...ys) > floor + CONTACT) problems.push(`${id} floats.`)
        if (Math.max(...ys) > floor + room.space) problems.push(`${id} is inside of the board above.`)
        if (pose.z - width < -depth || pose.z > 0) problems.push(`${id} is inside of the back, or out of its shelf.`)
        if (pose.tip !== 0 || pose.yaw !== 0) problems.push(`${id} isn't at rest.`)
      }
      standing.forEach((first, index) => {
        for (const second of standing.slice(index + 1)) {
          if (first.area === second.area && first.board === second.board && overlap(first.corners, second.corners) > CONTACT) problems.push(`${first.id} is inside of ${second.id}.`)
        }
      })
      return problems
    },
    /** The texts that don't fit on their spines. */
    findWideTexts(): string[] {
      const context = document.createElement('canvas').getContext('2d')
      if (!context) return []
      return engine.field.visible.flatMap(({ place: { book } }) => {
        const layout = layOutSpine(book, tokens)
        const [length, breadth] = layout.isHorizontal ? [book.thicknessMm, book.heightMm] : [book.heightMm, book.thicknessMm]
        return placeLines(context, book, layout)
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
      return engine.labels.visible.map(({ key, x, y, width, height }) => ({ key, ...boxOf(x - width / 2, top + y - height / 2, 2, width, height) }))
    },
    get openings(): Record<Area, ScreenBox> {
      const { opening, cart } = engine.room
      return {
        bookcase: boxOf(opening.left, opening.bottom, 0, opening.right - opening.left, opening.top - opening.bottom),
        cart: boxOf(cart.left, engine.cart.bottom, 0, cart.right - cart.left, engine.cart.top - engine.cart.bottom),
      }
    },
    /** The fold and the upper edge of the open book on the screen, or `null`. */
    get openBook() {
      const place = engine.pulled.readingPlace
      if (!place) return null
      const { x, y } = toScreen(place.x, place.y, place.z)
      return { fold: x, top: y }
    },
    /** The middle of an object on the screen. */
    object(name: string) {
      const hotspot = engine.hotspots.find((each) => each.name === name)
      if (!hotspot) return null
      const { min, max } = hotspot.box
      return { ...toScreen((min.x + max.x) / 2, (min.y + max.y) / 2, max.z), ...boxOf(min.x, min.y, max.z, max.x - min.x, max.y - min.y) }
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
    get isLampOn() {
      return engine.lamp.isLampOn
    },
    get focus() {
      return engine.field.focused
    },
  }
}

/** Two things that touch have this distance at most, because the layout has whole numbers. */
const CONTACT = 0.3

type Corners = readonly (readonly [number, number])[]

/** The depth of the overlap of two rectangles with any angle, or a negative number for the gap between them. */
function overlap(first: Corners, second: Corners): number {
  let least = Infinity
  for (const shape of [first, second]) {
    for (const index of [0, 1]) {
      const [ax, ay] = shape[index] ?? [0, 0]
      const [bx, by] = shape[index + 1] ?? [0, 0]
      const length = Math.hypot(bx - ax, by - ay) || 1
      const [nx, ny] = [-(by - ay) / length, (bx - ax) / length]
      const range = (corners: Corners) => {
        const values = corners.map(([x, y]) => x * nx + y * ny)
        return [Math.min(...values), Math.max(...values)] as const
      }
      const [a, b] = [range(first), range(second)]
      least = Math.min(least, Math.min(a[1], b[1]) - Math.max(a[0], b[0]))
    }
  }
  return least
}

/** Half a millimeter isn't visible. */
const TOLERANCE = 0.5
const BYTES = 4
const MIPS = 4 / 3

/** The memory of the pictures that depend on the library. The materials have a fixed size. */
function textureBytes(engine: Engine): number {
  const { width, height } = engine.atlas.size
  return width * height * BYTES * MIPS + 2048 * 2048 * BYTES * MIPS
}
