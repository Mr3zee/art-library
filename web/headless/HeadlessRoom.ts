import { advance, createRenderer, settle } from './fakeBrowser.ts'
import type { BookView } from 'art-library-client'
import type { RoomState } from '../src/world/objects/RoomObject.ts'
import type { RoomDescription } from '../src/world/rooms/RoomDescription.ts'
import type { CrateControls } from '../src/world/useCrate.ts'
import { thingsOf } from '../src/world/objects/crateWords.ts'

// The fake browser must be there before the code of the room loads.
const { createBookcaseViewModel, createCardCatalogViewModel, createCrateViewModel, createDeliveryViewModel, createInMemoryGateway, createOldShelvesViewModel, createRecordCatalogViewModel, createSettingsViewModel, createShelvesViewModel, failNextChange, getRoomGateway } = await import('art-library-client')
const { BoxGeometry, Group, Mesh } = await import('three')
const { tokens } = await import('../src/design/design.ts')
const { CollisionCheck } = await import('../src/world/collisions.ts')
const { Engine } = await import('../src/world/Engine.ts')
const { cardOf, isUnpacked, orderOf, waitingBooks } = await import('../src/world/deliveryOrder.ts')
const { deliveryCard } = await import('../src/world/objects/DeliveryCard.ts')
const { trolley } = await import('../src/world/objects/TrolleyObject.ts')
const { Porter } = await import('../src/world/objects/Porter.ts')
const { frameRoom } = await import('../src/world/framing.ts')
const { describeItems, updateBodies } = await import('../src/world/objects/index.ts')
const { CARD_Z, placeCard } = await import('../src/world/papers/catalogRect.ts')
const { standIn, UNIT } = await import('../src/world/papers/standIn.ts')
const { SLIP_Z } = await import('../src/world/papers/slipRect.ts')
const { PointerControl } = await import('../src/world/PointerControl.ts')
const { ROOMS } = await import('../src/world/rooms/rooms.ts')
const { room: first } = await ROOMS[0].load()
const loadFilms = ROOMS.find(({ id }) => id === 'films')?.load

const FRAME = 1 / 60
const [WIDTH, HEIGHT] = [1150, 650]
/** The drawer of all new books, and the one of the films. */
const DRAWERS = { books: 2, films: 7 }
type Listener = (event: object) => void

/** A reader without friends, for the objects that show them. */
const NO_FRIENDS = {
  friends: { cards: [], isLoaded: true }, invites: { links: [] }, sharing: { mustReview: false }, visit: { sign: null, isActive: false, isInside: false },
  isOpen: false, isThere: false, isClasped: false, open: () => undefined,
} as unknown as RoomState['friends']

/**
 * The room of the app without a browser: the real view models, engine, and pointer, and the same connections as in
 * `World.tsx`. It draws nothing, and its time goes on only with `run`.
 */
/**
 * @param crated the number of books in the crate at the start
 * @param change makes another room from the first one
 */
/** No list of new books waits. */
const NO_DELIVERY: RoomState['delivery'] = { card: null, cardDrawer: null, isUnpacking: false, slip: null, page: null, openSlip: () => undefined, askFor: () => undefined, turnTo: () => undefined, closeSlip: () => undefined, open: () => undefined, later: () => undefined, stepAside: () => undefined }

export async function createHeadlessRoom(books: number, crated = 0, change: (first: RoomDescription) => RoomDescription = (room) => room) {
  const description = change(first)
  const { wing } = description
  const isOfBooks = wing === 'BOOKS'
  const DRAWER = isOfBooks ? DRAWERS.books : DRAWERS.films
  const library = createInMemoryGateway(120, true, books, 'OPEN', false, null, 'NONE', 0, crated, ['BOOKS', 'VIDEO'])
  const gateway = isOfBooks ? library : getRoomGateway(library, wing)
  const model = createBookcaseViewModel(gateway)
  const crateModel = createCrateViewModel(gateway)
  const shelvesModel = createShelvesViewModel(gateway)
  const oldLabelsModel = createOldShelvesViewModel(gateway)
  const settingsModel = createSettingsViewModel()
  const catalogModel = createCardCatalogViewModel(library, 'DAY_FIRST')
  const recordModel = createRecordCatalogViewModel(gateway, isOfBooks ? 'VIDEO' : wing)
  const deliveryModel = createDeliveryViewModel(library)
  const viewModels = [deliveryModel, model, crateModel, shelvesModel, oldLabelsModel, settingsModel, catalogModel, ...(isOfBooks ? [] : [recordModel])]
  let hasNews = true
  const news = () => { hasNews = true }
  for (const each of viewModels) each.subscribe(news)
  while (!model.getSnapshot().isLoaded) await advance(20)
  const engine = new Engine(createRenderer() as never, description, model.getSnapshot().shape, false)
  const { room } = engine
  const framing = frameRoom(WIDTH, HEIGHT, room, tokens)
  engine.frame(framing)
  engine.setPixelRatio(1)
  // The slip can be anywhere on the window, so this one is everywhere at its depth.
  const slip = new Mesh(new BoxGeometry(6000, 6000, 0.5))
  slip.castShadow = true
  slip.position.z = SLIP_Z
  const paper = new Group().add(slip)
  let hasSlip = true
  engine.root.add(paper)
  const { papers } = engine
  const added = () => Reflect.get(Object.getPrototypeOf(papers) as object, 'all', papers) as typeof papers.all
  Object.defineProperty(papers, 'all', { get: () => [...(hasSlip ? [{ element: { className: 'slip' }, group: paper }] : []), ...added()] })
  /** The index card. It has no text here. */
  let card: ReturnType<typeof papers.add> | null = null
  let isCardOpen = false
  /** @returns `null` when something put the card away */
  const isCardOut = () => (isCardOpen && card ? card.isOut : null)
  const openCard = async () => {
    // A press on the room leaves the desk first.
    if (isAtDesk) ring()
    if (!card) {
      const place = placeCard(framing, room, DRAWER)
      const sheet = new Mesh(new BoxGeometry(place.rect.width / UNIT, place.rect.height / UNIT, 0.5))
      sheet.castShadow = true
      const element = document.createElement('div')
      element.className = 'catalog-card'
      card = papers.add({ element, rect: place.rect, unit: UNIT, z: CARD_Z, tilt: place.tilt, parts: [sheet], dispose: none, ...standIn(engine, DRAWER, place), home: () => standIn(engine, DRAWER, place).home(engine) })
    }
    isCardOpen = true
    hasNews = true
    engine.field.block(true)
    card.open()
    for (let count = 0; count < 100 && isCardOut() === false; count++) await run(0.05)
  }
  const closeCard = () => {
    if (!isCardOpen || !card) return
    isCardOpen = false
    const closed = card
    closed.close(() => {
      papers.remove(closed)
      card = null
      engine.field.block(false)
      hasNews = true
    })
  }

  let reading: BookView | null = null
  /** The book of the crate that stands higher. */
  let raisedId: string | null = null
  let state: RoomState
  let placing: BookView | null = null
  const none = () => undefined
  /** The reader is at the front desk. */
  let isAtDesk = false
  /** Another device changes the library, and this room doesn't know it yet. */
  let isElsewhere = false
  /** The reader signed out. */
  let isOut = false
  /** The new books and their drawer, as in `useCatalog`. The card itself isn't there. */
  const followCatalog = () => {
    const { inHand: newBook } = catalogModel.getSnapshot()
    const inHand = isOfBooks ? newBook : recordModel.getSnapshot().inHand
    const next = inHand?.isPlacing ? (inHand.book ?? null) : null
    if (next === placing) return
    placing = next
    engine.expectBook(placing)
  }
  /** As behind the shutter. */
  let isCovered = true
  let lastCard = cardOf(deliveryModel.getSnapshot(), null)
  let porter: InstanceType<typeof Porter> | null = null
  /** The number of books when the trolley came. */
  let total = 0
  /** The shelves or the cart for the lists that the reader unpacks in one go. */
  const goals: string[] = []
  /** The trolley, as in `useDelivery`. */
  const followDelivery = () => {
    const view = deliveryModel.getSnapshot()
    if (view.card || view.isUnpacking) porter ??= engine.addTrolley({ deliveryCard, trolley, Porter }, isCovered)
    if (!porter) return
    porter.onChange = news
    total = view.isUnpacking ? Math.max(total, waitingBooks(view)) : 0
    porter.update(orderOf(view, total))
    if (view.isUnpacking && (isAtDesk || isUnpacked(view, porter))) deliveryModel.stepAside()
    const [goal] = goals
    if (goal === undefined || view.isChanging) return
    if (!view.isUnpacking) {
      if (view.card && !reading && !card && !isAtDesk && !state.view.heldItemId && !state.view.isDusterInHand) deliveryModel.open()
    } else if (waitingBooks(view) > 0) {
      if (goal === model.getSnapshot().cart.id) deliveryModel.takeAllToWishlist()
      else deliveryModel.takeAllToShelf(goal)
    } else if (porter.isEmpty) {
      goals.shift()
      deliveryModel.later()
    }
  }
  /** The things in front of the reader need the fonts and the pictures of a browser in the room of the films, so nothing opens there. */
  const openBook = (itemId: string) => {
    const book = isOfBooks ? engine.field.bookOf(itemId) : null
    if (!book) return
    closeCard()
    reading = book
    engine.open(book)
  }
  const isCrated = (itemId: string) => crateModel.getSnapshot().books.some(({ book }) => book.itemId === itemId)
  /** The crate with its two steps, as in `useCrate`. */
  const crateOf = (): CrateControls => {
    const { books, isFull, floor, floorItemIds } = crateModel.getSnapshot()
    if (raisedId !== null && !isCrated(raisedId)) raisedId = null
    const isFinal = floor === 'FALLING'
    const gap = floor === 'CLOSED' ? null : { itemIds: floorItemIds, isAll: raisedId === null, isFinal }
    const act = (action: () => void) => {
      if (isFinal) return
      action()
      hasNews = true
    }
    const raise = (itemId: string | null) => { act(() => { crateModel.closeFloor(); raisedId = itemId }) }
    return {
      words: description.crateWords, nameThings: (itemIds) => thingsOf(description.crateWords, itemIds, books), books, isFull, raisedId, gap, news: null, problem: null, raise, letFall: none,
      read: (itemId) => { act(() => { raise(null); openBook(itemId) }) },
      close: () => { raise(null); return true },
      pull: () => { act(() => { if (gap?.isAll) { if (engine.objects.crate.isGapOpen) crateModel.empty() } else { raisedId = null; crateModel.openFloor() } }) },
      takeBack: (itemId) => { act(() => { crateModel.takeBack(itemId) }) },
      canRead: () => true,
      lift: (itemId) => { act(() => { raise(null); model.pickUp(itemId) }) },
    }
  }
  const render = () => {
    // Nothing of the library changes for a reader who is away.
    if (isOut || isElsewhere) return
    const view = model.getSnapshot()
    const delivery = deliveryModel.getSnapshot()
    lastCard = cardOf(delivery, lastCard)
    state = {
      engine, hasScene: true, view, model, reload: () => { model.reload() }, settings: settingsModel.getSnapshot(), settingsModel, shelves: shelvesModel.getSnapshot(), labelActions: { edit: none, move: none } as unknown as RoomState['labelActions'],
      oldLabels: { view: oldLabelsModel.getSnapshot(), isInFront: false, open: none, hangUp: (id, index) => { oldLabelsModel.bringBack(id, index ?? undefined) } },
      catalog: { openDrawers: card ? [DRAWER] : [], cardDrawer: null, toggle: none }, crate: crateOf(), delivery: { ...NO_DELIVERY, card: lastCard, isUnpacking: delivery.isUnpacking, slip: delivery.slip ?? null, open: () => { deliveryModel.open() } },
      desk: {
        view: isAtDesk ? 'desk' : 'library', isCalled: isAtDesk, isOut, isCardUp: isAtDesk, isCardEdge: false, isSending: false, isDrawerOpen: false, isKeeper: false, isAtKeeper: false, isAtRooms: false, hasForm: false, hasLostName: false, isPasswordSet: false, isArriving: false,
        cards: { front: 'reader', hasOther: false, isTaken: false }, ring: none, leave: none, handIn: none, takeCard: none, setDrawer: none, setAtKeeper: none, callAtKeeper: none, setAtRooms: none, toggleSound: none,
      },
      isReady: true, announce: none, refresh: none, focusItem: none, letters: { waiting: [], isOpen: false, open: () => undefined }, friends: NO_FRIENDS,
      lastFocusedId: () => null,
      way: { ways: { left: null, right: null }, isReady: () => false, prepare: none, go: none },
    }
    followDelivery()
    engine.arrange(view, crateModel.getSnapshot().books)
    followCatalog()
    engine.setItems([...describeItems(description, state), ...(deliveryCard.describe?.(engine.objects.delivery ?? null, state) ?? []), ...(trolley.describe?.(engine.objects.trolley ?? null, state) ?? [])])
    updateBodies(engine, state)
    if (engine.objects.delivery) deliveryCard.update?.(engine.objects.delivery, state)
    isCovered = false
    if (view.isDusterInHand) closeCard()
    if (!pointer.isDragging) engine.holdInFront(view.heldItemId ?? null)
  }
  engine.listen({ onRead: none, onReturned: () => { reading = null }, onLanded: none, onShown: none, onSwitch: none })
  const pointer = new PointerControl(engine, {
    go: none,
    prepare: none,
    isReading: () => reading !== null,
    isDusterInHand: () => state.view.isDusterInHand,
    isHeld: () => !!state.view.heldItemId,
    hasTarget: () => state.view.hasTarget,
    open: (itemId) => { if (isCrated(itemId)) { state.crate.raise(itemId); return } openBook(itemId) },
    closeBook: () => { engine.close() },
    leave: () => { state.crate.close() },
    isAtDesk: () => isAtDesk,
    leaveDesk: () => { ring() },
    pickUp: (itemId) => { if (isCrated(itemId)) state.crate.lift(itemId); else model.pickUp(itemId) },
    fits: (itemId) => isCrated(itemId) || crateModel.fits(itemId),
    carryOver: (rowId, board, offset) => { model.carryOver(rowId, board, offset) },
    carryAway: () => { model.carryAway() },
    drop: () => { const { hasTarget, isRefused } = model.getSnapshot(); if (hasTarget || isRefused) model.drop(); else model.putBack() },
    turn: (itemId) => {
      if (!isCrated(itemId)) model.turn(itemId)
    },
    give: (itemId) => {
      if (!isCrated(itemId)) crateModel.put(itemId)
      if (state.view.heldItemId) model.putBack()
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

  const ring = () => {
    if (reading) return
    isAtDesk = !isAtDesk
    if (isAtDesk) closeCard()
    slip.visible = !isAtDesk
    engine.look(isAtDesk ? 'desk' : 'library')
    hasNews = true
  }

  /** @param frame the time of one frame, in seconds. A slow computer needs more time for it. */
  const run = async (seconds: number, frame = FRAME) => {
    for (let time = 0; time < seconds; time += frame) {
      await advance(frame * 1000)
      // The page draws a frame after each render.
      const isNew = hasNews
      if (hasNews) {
        hasNews = false
        render()
      }
      if (isNew || engine.motor.isMoving) engine.tick(frame)
    }
  }
  render()


  return {
    engine,
    model,
    crateModel,
    /** The words on the strip of the raised book. */
    strip: (word: 'take back' | 'open') => {
      if (raisedId === null || reading || state.view.heldItemId) return
      if (word === 'open') state.crate.read(raisedId)
      else state.crate.takeBack(raisedId)
    },
    run,
    send,
    /** The slip goes. A reader can't leave the room while a paper is in front of it. */
    takeSlip: () => {
      hasSlip = false
      paper.removeFromParent()
    },
    failNextChange: () => { failNextChange(library) },
    /** Another hand in the same library, for a change that comes from outside of this room. The caller closes it. */
    otherHand: async () => {
      const other = createBookcaseViewModel(library)
      other.subscribe(none)
      while (!other.getSnapshot().isLoaded) await run(0.05)
      return other
    },
    get isReading() { return reading !== null },
    openBook,
    closeBook: () => { engine.close() },
    /** Puts a new book into the hand of the reader of the card. It goes nowhere when the library doesn't find it. @param rowId a shelf, or `null` for the cart */
    addBook: async (isbn: string, rowId: string | null) => {
      if (engine.isSwitching) return false
      await openCard()
      catalogModel.type(isbn)
      for (let count = 0; count < 60 && !catalogModel.getSnapshot().inHand; count++) await run(0.05)
      const { inHand } = catalogModel.getSnapshot()
      closeCard()
      if (!inHand || inHand.isPlacing) return false
      if (rowId === null) catalogModel.placeOnCart()
      else catalogModel.placeOnShelf(rowId)
      return true
    },
    /** Another device puts new books into the library, and this room gets them in one change. @param rowId a shelf, or `null` for the wheel */
    addElsewhere: async (isbns: readonly string[], rowId: string | null) => {
      const other = createDeliveryViewModel(library)
      other.subscribe(none)
      other.order(isbns.join('\n'))
      isElsewhere = true
      while (!other.getSnapshot().card) await advance(20)
      other.open()
      if (rowId === null) other.takeAllToWishlist()
      else other.takeAllToShelf(rowId)
      while (other.getSnapshot().isChanging) await advance(20)
      other.leave()
      while (other.getSnapshot().isChanging) await advance(20)
      other.close()
      isElsewhere = false
      hasNews = true
    },
    /** Another device puts a new film into the library, and this room gets it. @param rowId a shelf, or `null` for the wheel */
    addFilmElsewhere: async (title: string, rowId: string | null) => {
      const other = createRecordCatalogViewModel(gateway, wing)
      other.subscribe(none)
      other.writeByHand()
      other.typeField('TITLE', title)
      isElsewhere = true
      other.saveManual()
      while (!other.getSnapshot().inHand) await advance(20)
      if (rowId === null) other.placeOnCart()
      else other.placeOnShelf(rowId)
      while (other.getSnapshot().inHand) await advance(20)
      isElsewhere = false
      hasNews = true
      other.close()
    },
    /** Puts a new film, or a series with this number of seasons, into the hand of the reader of a card by hand. @param rowId a shelf, or `null` for the wheel */
    addFilm: async (title: string, seasons: number, rowId: string | null) => {
      if (engine.isSwitching || recordModel.getSnapshot().inHand?.isPlacing) return false
      await openCard()
      recordModel.writeByHand()
      recordModel.chooseCardKind(seasons > 0 ? 'SERIES' : 'FILM')
      recordModel.typeField('TITLE', title)
      if (seasons > 0) recordModel.fillSeasons(seasons, 8)
      recordModel.saveManual()
      for (let count = 0; count < 60 && !recordModel.getSnapshot().inHand; count++) await run(0.05)
      const { inHand } = recordModel.getSnapshot()
      closeCard()
      if (!inHand || inHand.isPlacing) return false
      if (rowId === null) recordModel.placeOnCart()
      else recordModel.placeOnShelf(rowId)
      return true
    },
    deliveryModel,
    get porter() { return porter },
    /** The reader orders a list, calls the trolley, and sends all books to one place. @param rowId a shelf or the cart */
    addList: (isbns: readonly string[], rowId: string) => {
      if (engine.isSwitching) return
      goals.push(rowId)
      deliveryModel.order(isbns.join('\n'))
    },
    openCard,
    ring,
    /** The reader leaves with the shelves of the library, and comes again. @param isFast before the shelves are gone */
    changeReader: async (isFast: boolean) => {
      if (reading) return
      closeCard()
      if (isAtDesk) ring()
      if (state.view.heldItemId) { pointer.cancel(); model.putBack() } else if (state.view.isDusterInHand) model.hangDuster()
      await run(0.2)
      crateModel.closeFloor()
      isOut = true
      engine.setAway(true)
      if (isFast) await run(0.3)
      else for (let time = 0; time < 60 && (engine.motor.isMoving || engine.hasWaitingChange); time += 0.1) await run(0.1)
      isOut = false
      hasNews = false
      render()
      engine.setAway(false)
      await run(0.1)
    },
    /** Escape: it ends the action of the hand, or closes the book. */
    escape: () => {
      if (isAtDesk) ring()
      else if (reading) engine.close()
      else if (state.view.heldItemId) { pointer.cancel(); model.putBack() } else if (state.view.isDusterInHand) model.hangDuster()
      else if (crateModel.getSnapshot().floor !== 'CLOSED' || raisedId !== null) state.crate.close()
      else closeCard()
    },
    /** @returns the seconds until nothing moves, or `Infinity` when something still moves after `most` seconds */
    rest: async (most = 60) => {
      let still = 0
      for (let time = 0; time < most; time += 0.1) {
        await run(0.1)
        still = engine.motor.isMoving || engine.hasWaitingChange || engine.objects.delivery?.isAtRest === false || hasNews ? 0 : still + 1
        if (still === 3) return time
      }
      return Infinity
    },
    /** The last shelf goes away. Its items go to the first one, and its label hangs on the ring. */
    removeLastShelf: () => {
      const { shelves } = model.getSnapshot()
      shelvesModel.removeShelf(shelves.at(-1)?.id ?? '', shelves[0]?.id ?? null)
    },
    moveShelf: (shelfId: string, index: number) => { shelvesModel.moveShelf(shelfId, index) },
    watch: () => new CollisionCheck(engine),
    /** The middle of an object or of a book on the window. */
    screen: (x: number, y: number, z: number) => engine.project(x, y, z),
    close: async () => {
      for (const each of viewModels) each.close()
      await settle()
    },
  }
}

export type HeadlessRoom = Awaited<ReturnType<typeof createHeadlessRoom>>

/** The room of the films with this number of films. */
export async function createFilmRoom(films: number, crated = 0, change: (first: RoomDescription) => RoomDescription = (room) => room) {
  if (!loadFilms) throw new Error('The house has no room for the films.')
  const { room } = await loadFilms()
  return createHeadlessRoom(films, crated, () => change(room))
}
