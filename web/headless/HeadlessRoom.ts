import { advance, createRenderer, settle } from './fakeBrowser.ts'
import type { BookView } from 'art-library-client'
import type { GivenBook, RoomState } from '../src/world/objects/RoomObject.ts'

// The fake browser must be there before the code of the room loads.
const { createBookcaseViewModel, createInMemoryGateway, createSettingsViewModel, createShelvesViewModel, createUndoViewModel, failNextChange } = await import('art-library-client')
const { BoxGeometry, Group, Mesh } = await import('three')
const { tokens } = await import('../src/design/design.ts')
const { CollisionCheck } = await import('../src/world/collisions.ts')
const { Engine } = await import('../src/world/Engine.ts')
const { frameRoom } = await import('../src/world/framing.ts')
const { describeItems, updateBodies } = await import('../src/world/objects/index.ts')
const { SLIP_Z } = await import('../src/world/papers/slipRect.ts')
const { PointerControl } = await import('../src/world/PointerControl.ts')
const { createRoom } = await import('../src/world/room.ts')

const FRAME = 1 / 60
const [WIDTH, HEIGHT] = [1150, 650]
type Listener = (event: object) => void

/**
 * The room of the app without a browser: the real view models, engine, and pointer, and the same connections as in
 * `World.tsx`. It draws nothing, and its time goes on only with `run`.
 */
export async function createHeadlessRoom(books: number) {
  const gateway = createInMemoryGateway(120, true, books)
  const model = createBookcaseViewModel(gateway)
  const undoModel = createUndoViewModel(gateway)
  const shelvesModel = createShelvesViewModel(gateway)
  const settingsModel = createSettingsViewModel()
  let hasNews = true
  const news = () => { hasNews = true }
  for (const each of [model, undoModel, shelvesModel, settingsModel]) each.subscribe(news)
  while (!model.getSnapshot().isLoaded) await advance(20)
  const room = createRoom(model.getSnapshot().shape, tokens)
  const engine = new Engine(createRenderer() as never, room)
  engine.frame(frameRoom(WIDTH, HEIGHT, room, tokens))
  engine.setPixelRatio(1)
  // The slip can be anywhere on the window, so this one is everywhere at its depth.
  const slip = new Mesh(new BoxGeometry(6000, 6000, 0.5))
  slip.castShadow = true
  slip.position.z = SLIP_Z
  const paper = new Group().add(slip)
  engine.field.group.parent?.add(paper)
  Object.defineProperty(engine.papers, 'all', { value: [{ element: { className: 'slip' }, group: paper }] })

  let reading: BookView | null = null
  let given: GivenBook | null = null
  let state: RoomState
  const none = () => undefined
  const render = () => {
    const view = model.getSnapshot()
    const undo = undoModel.getSnapshot()
    state = {
      engine, view, model, settings: settingsModel.getSnapshot(), settingsModel, shelves: shelvesModel.getSnapshot(), labelActions: {} as RoomState['labelActions'], undo, undoModel,
      given: undo.slip?.removed === 'BOOK' ? given : null, isReady: true, announce: none, refresh: none, focusItem: none, lastFocusedId: () => null,
    }
    engine.arrange(view)
    engine.setItems(describeItems(state))
    updateBodies(engine.objects, state)
    if (!pointer.isDragging) engine.holdInFront(view.heldItemId ?? null)
  }
  engine.listen({ onRead: none, onReturned: () => { reading = null }, onLanded: none, onShown: none })
  const pointer = new PointerControl(engine, {
    isReading: () => reading !== null,
    isDusterInHand: () => state.view.isDusterInHand,
    isHeld: () => !!state.view.heldItemId,
    open: (itemId) => { const book = engine.field.bookOf(itemId); if (book) { reading = book; engine.open(book) } },
    closeBook: () => { engine.close() },
    pickUp: (itemId) => { model.pickUp(itemId) },
    carryOver: (rowId, board, offset) => { model.carryOver(rowId, board, offset) },
    carryAway: () => { model.carryAway() },
    drop: () => { model.drop() },
    give: (itemId) => {
      given = { title: '', place: engine.field.lastPlaceOf(itemId) ?? null }
      engine.give(itemId)
      undoModel.removeBook(itemId)
    },
    putBack: () => { model.putBack() },
    putDuster: ({ x, y }) => { const hit = engine.locate(x, y); if (hit) model.aimDuster(hit.rowId); else model.hangDuster() },
  })
  const listeners = new Map<string, Listener[]>()
  const target = { addEventListener: (name: string, listener: Listener) => { listeners.set(name, [...(listeners.get(name) ?? []), listener]) }, removeEventListener: none }
  Object.assign(globalThis, target)
  pointer.attach(target as unknown as HTMLElement)
  const send = (type: string, x: number, y: number, more: object = {}) => {
    const event = { type, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, target: null, ctrlKey: false, preventDefault: none, ...more }
    for (const listener of listeners.get(type) ?? []) listener(event)
  }

  const run = async (seconds: number) => {
    for (let time = 0; time < seconds; time += FRAME) {
      await advance(FRAME * 1000)
      if (hasNews) {
        hasNews = false
        render()
      }
      if (engine.motor.isMoving) engine.tick(FRAME)
    }
  }
  render()


  return {
    engine,
    model,
    run,
    send,
    failNextChange: () => { failNextChange(gateway) },
    get isReading() { return reading !== null },
    /** Escape: it ends the action of the hand, or closes the book. */
    escape: () => {
      if (reading) engine.close()
      else if (state.view.heldItemId) { pointer.cancel(); model.putBack() } else if (state.view.isDusterInHand) model.hangDuster()
    },
    /** @returns the seconds until nothing moves, or `Infinity` when something still moves after `most` seconds */
    rest: async (most = 60) => {
      let still = 0
      for (let time = 0; time < most; time += 0.1) {
        await run(0.1)
        still = engine.motor.isMoving || hasNews ? 0 : still + 1
        if (still === 3) return time
      }
      return Infinity
    },
    watch: () => new CollisionCheck(engine),
    /** The middle of an object or of a book on the window. */
    screen: (x: number, y: number, z: number) => engine.project(x, y, z),
    close: async () => {
      for (const each of [model, undoModel, shelvesModel, settingsModel]) each.close()
      await settle()
    },
  }
}

export type HeadlessRoom = Awaited<ReturnType<typeof createHeadlessRoom>>
