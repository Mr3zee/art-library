import { createCardCatalogViewModel, createRecordCatalogViewModel, createSettingsViewModel, type BookView, type CratedSeasonView } from 'art-library-client'
import { use, useCallback, useEffect, useDeferredValue, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { loadFonts, tokens } from '../design/design.ts'
import { gateway, shelfGatewayOf } from '../gateway.ts'
import { chooseReducedMotion, prefersReducedMotion } from '../design/reducedMotion.ts'
import { playSound, prepareAudio, setSoundOn, startAudio } from '../sound/player.ts'
import { chooseRegion } from '../texts/region.ts'
import { formats, say, t, writeDate } from '../texts/texts.ts'
import { useLatest } from '../useLatest.ts'
import { useView, useViewModel } from '../useViewModel.ts'
import { loadBookLetters } from './books/bookLetters.ts'
import { pagesOf, spreadOf } from './books/spread.ts'
import { forgetOldCarets } from './caret.ts'
import type { Engine } from './Engine.ts'
import type { PlacedInCrate } from './objects/crateForm.ts'
import { createLateScript, useLateScript } from './lateScript.ts'
import { firstRoom } from './rooms/firstRoom.ts'
import { ROOMS } from './rooms/rooms.ts'
import { frameRoom } from './framing.ts'
import { findWebGl } from './findWebGl.ts'
import { useShutter } from './first/useShutter.ts'
import { findBook, findNeighbor } from './library.ts'
import { Mirror } from './Mirror.tsx'
import { crateFront, raiseOf } from './objects/crateForm.ts'
import { planDesk } from './deskPlan.ts'
import { isDeskItem } from './objects/DeskObject.ts'
import { hangDuster, putDuster } from './objects/dusterActions.ts'
import { keeperScript, useKeeper } from './keeper/index.ts'
import { describeItems, updateBodies } from './objects/index.ts'
import type { LabelActions, RoomState } from './objects/RoomObject.ts'
import { ReadOnlyPage } from './ReadOnlyPage.tsx'
import { Page } from './Page.tsx'
import type { PageHandle } from './usePages.ts'
import { filmScript } from './films/filmScript.ts'
import { hasListWork } from './papers/listWork.ts'
import { CatalogCard } from './papers/CatalogCard.tsx'
import { catalogOfBooks, catalogOfRecords, modelOfBooks, modelOfRecords } from './papers/catalogKind.ts'
import { placeCard } from './papers/catalogRect.ts'
import { CrateStrip } from './papers/CrateStrip.tsx'
import { stripDepth, stripRect } from './papers/stripRect.ts'
import { DrawerList } from './papers/DrawerList.tsx'
import { LabelEditor } from './papers/LabelEditor.tsx'
import { OldLabels } from './papers/OldLabels.tsx'
import { NewPasswordCard } from './papers/NewPasswordCard.tsx'
import { ReaderCard } from './papers/ReaderCard.tsx'
import { placeOnWindow, slipRect } from './papers/slipRect.ts'
import { ProblemSlip } from './papers/ProblemSlip.tsx'
import { hasDeliveries } from './objects/deliveryCardPlan.ts'
import { trolleyScript } from './objects/trolleyScript.ts'
import { useDelivery } from './useDelivery.ts'
import { useProblem } from './useProblem.ts'
import { MAX_PIXEL_RATIO } from './quality.ts'
import { Stage } from './Stage.tsx'
import { turnedText, useAnnouncements } from './useAnnouncements.ts'
import { useItemNews } from './useItemNews.ts'
import { BOOK_WORDS, FILM_WORDS, SERIES_WORDS } from './papers/cardKind.ts'
import { useArrivedFonts } from './useArrivedFonts.ts'
import { useCatalog } from './useCatalog.ts'
import { useCrate } from './useCrate.ts'
import { useDesk } from './useDesk.ts'
import { roomName } from './objects/WaySigns.ts'
import { figuresScript } from './figures/figuresScript.ts'
import { useFigures } from './figures/useFigures.ts'
import { useFocus } from './useFocus.ts'
import { useKeys } from './useKeys.ts'
import { useLabels } from './useLabels.ts'
import { useLateScripts } from './useLateScripts.ts'
import { useNotices } from './useNotices.ts'
import { useCratedBook } from './useCratedBook.ts'
import { useOldLabels } from './useOldLabels.ts'
import { useOpenItem } from './useOpenItem.ts'
import { usePointer } from './usePointer.ts'
import { modelsOf } from './roomModels.ts'
import { useFirstArrival, useFirstRoom } from './useFirstRoom.ts'
import { loadLibrary, useOwnRooms, useRooms } from './useRooms.ts'
import { withWays } from './ways.ts'
import { useSameLibrary } from './useSameLibrary.ts'
import { useSecondFrame } from './useSecondFrame.ts'
import { useSession } from './useSession.ts'
import { useScreen, useSettledRatio } from './useScreen.ts'
import type { FriendsHandle } from './friends/FriendsDescription.ts'
import type { LetterHandle } from './friends/LetterPaper.tsx'
import { ClaspSlip } from './friends/ClaspSlip.tsx'
import { plainFriends } from './friends/book.ts'
import { useFriends } from './friends/useFriends.ts'
import { OpenLetter } from './friends/OpenLetter.tsx'
import { useLetters } from './friends/useLetters.ts'
import { useEntrance } from './visit/entrance.ts'
import { DoorPapers } from './visit/DoorPapers.tsx'
import { loadedText, nameOf, readOnly } from './visit/friendRoom.ts'
import { describeDoor, useSlidingDoor } from './visit/useSlidingDoor.ts'
import { useNameCard } from './visit/useNameCard.ts'
import { useVisit } from './visit/useVisit.ts'
import { useVisitManners } from './visit/useVisitManners.ts'
import './world.css'

const NO_SEASONS: readonly CratedSeasonView[] = []

/** The room of a friend has no crate. */
const NO_BOOKS: readonly PlacedInCrate[] = []

/** The fonts load at the same time as the first picture of the room. */
const fonts = loadFonts(loadBookLetters())

chooseRegion()

/** The scripts that load after the shutter is gone. */
const ROOM_SCRIPTS = new Map(ROOMS.map(({ id, wing, load }) => [id, createLateScript(async () => {
  // The library of the room comes with its script. The script ends with it, so nothing of the start is open after the last one.
  const [module] = await Promise.all([load(), loadLibrary(wing)])
  return module
})]))

const createCatalog = () => createCardCatalogViewModel(gateway, formats().dateOrder, writeDate)
const createRecords = (wing: string) => createRecordCatalogViewModel(shelfGatewayOf(wing), wing)

/**
 * The room. It gives the state of the view models to the engine, and the inputs of the user to the view models. An object
 * of the room is in `objects`, and it connects itself.
 */
export default function World() {
  // The hooks with a state come after it: React forgets them while the script of the room loads.
  const [description, setDescription] = useState(use(firstRoom))
  const screen = useScreen()
  const { wing } = description
  const { bookcase: model, crate: crateModel, shelves: shelvesModel, oldShelves: oldShelvesModel, delivery: deliveryModel } = modelsOf(wing)
  const deliveryView = useView(deliveryModel)
  const { view: ownView, crateView } = useSameLibrary(description.id, useView(model), useView(crateModel))
  const shelves = useView(shelvesModel)
  // Both models are always there. The one whose drawers aren't in this room asks the server for nothing.
  const [bookCatalog, bookCatalogModel] = useViewModel(createCatalog)
  const [recordCatalog, recordCatalogModel] = useViewModel(createRecords, description.catalog.records ?? 'VIDEO')
  const hasRecords = description.catalog.records !== null
  const catalogState = useMemo(() => (hasRecords ? catalogOfRecords(recordCatalog) : catalogOfBooks(bookCatalog)), [hasRecords, recordCatalog, bookCatalog])
  const catalogModel = useMemo(() => (hasRecords ? modelOfRecords(recordCatalogModel) : modelOfBooks(bookCatalogModel)), [hasRecords, recordCatalogModel, bookCatalogModel])
  const [settings, settingsModel] = useViewModel(createSettingsViewModel)
  const [engine, setEngine] = useState<Engine | null>(null)
  const onEngine = useCallback((next: Engine | null) => {
    setEngine(next)
    if (!next) return
    next.libraryOf = ({ wing }) => {
      const library = modelsOf(wing).bookcase.getSnapshot()
      return library.isLoaded ? library : null
    }
    next.onRoom = () => {
      // Each effect connects itself with the things of the new room.
      flushSync(() => { setEngine(null) })
      // The engine gets the library of the room at once, so the boards can go back to the place where the reader left them.
      flushSync(() => {
        setDescription(next.description)
        setEngine(next)
      })
    }
  }, [])
  const [webGl] = useState(findWebGl)
  const canDraw = webGl !== 'none'
  const [isLost, setIsLost] = useState(false)
  const settledRatio = useSettledRatio(Math.min(MAX_PIXEL_RATIO, screen.ratio))
  const hasScene = canDraw && !isLost
  /** Nothing is in front of the own room, so a visit can begin. */
  const [isRoomFree, setIsRoomFree] = useState(true)
  const [isSignedOut, setIsSignedOut] = useState(false)
  /** The card of a password link is on the desk. */
  const [hasPasswordLink, setHasPasswordLink] = useState(false)
  const visit = useVisit({ engine, hasScene, isOwnRoomFree: isRoomFree, isOut: isSignedOut })
  const { isFriendRoom, isActive: isVisiting, isBlocked } = visit
  /** The library in the room: the own one, or the one of a friend. */
  const library = visit.view ?? ownView
  /** The part of it that stands in this room. */
  const view = useMemo(() => description.library(library), [description, library])
  const roomModel = isFriendRoom ? readOnly(visit) : model
  const { announcement, announce, explainReturn } = useAnnouncements(view, isFriendRoom ? 'friend' : description.id)
  const world = useRef<HTMLElement>(null)
  const focus = useFocus(engine, view, world, isFriendRoom)
  const isFilm = description.items.opensAs === 'film'
  const openBook = useOpenItem(engine, wing, description.items.opensAs)
  const cratedBook = useCratedBook(engine, wing)
  /** The own book in front of the reader, from a shelf or from the crate. */
  const shown = openBook.shown?.card.item ?? cratedBook.shown
  const filmPapers = useLateScript(filmScript)
  const isAfterStart = useSecondFrame(shown?.itemId ?? null)
  // The browser computes the style of each book in the lists when they stop being active, so it waits until the book is open.
  const [isRoomInert, setIsRoomInert] = useState(false)
  if (isRoomInert !== (shown !== null && (isRoomInert || openBook.isReading || cratedBook.shown !== null))) setIsRoomInert(!isRoomInert)
  // The measures are the same for all friends, so a visit never builds another one.
  const { bays, boardMm, visibleBoards, spaceMm, canSpaceMm, cartBoardMm } = ownView.shape
  const shape = useMemo(() => ({ bays, boardMm, visibleBoards, spaceMm, canSpaceMm, cartBoardMm }), [bays, boardMm, visibleBoards, spaceMm, canSpaceMm, cartBoardMm])
  const room = useMemo(() => description.layout(shape, tokens), [description, shape])

  const isCrated = (itemId: string) => crateView.books.some(({ book }) => book.itemId === itemId)
  /** Brings an item of the own room into the view, and gives it the focus. */
  const showItem = (itemId: string) => {
    if (isCrated(itemId)) {
      engine?.revealCrate()
      crate.raise(itemId)
      focus.giveBack(`crate-book ${itemId}`)
      return
    }
    engine?.reveal(itemId)
    focus.focusBook(itemId)
  }
  const drawerCount = room.drawers.length
  const catalog = useCatalog(
    { engine, view: ownView, catalog: catalogState, model: catalogModel, description: description.catalog, count: drawerCount, hasCards: !hasRecords || filmPapers.phase === 'ready', hasListWork: !hasRecords && hasListWork(deliveryView), announce },
    { ...focus, showItem },
  )
  /** The item whose card comes out of its drawer as soon as the item is back on its board. */
  const [correctedId, setCorrectedId] = useState<string | null>(null)
  const oldLabels = useOldLabels(oldShelvesModel, description.shelfWords, announce, focus.giveBack)
  /** The labels that the user types on, also on their way back. */
  const [labelCount, setLabelCount] = useState(0)
  /** The shelves leave after the open book, the labels, and the card of the catalog are back at their places. */
  const { Papers: FriendsPapers, papers: friendsScript } = hasScene ? description.friends : plainFriends
  // The model has the item before the item moves, and until it is back at its place.
  const isItemOut = shown !== null || !openBook.isClosing
  const friends = useFriends({
    isItemOut,
    papers: friendsScript,
    hasScene,
    isAway: isSignedOut || (visit.isActive && !visit.sign),
    clearRoom: () => {
      catalog.close()
      oldLabels.close()
      if (shelves.draft) shelvesModel.cancelLabel()
    },
    giveBack: () => {
      focus.giveBack('friends')
    },
    visit,
  })
  const friendsPapers = useRef<FriendsHandle>(null)
  const letterPaper = useRef<LetterHandle>(null)
  const letters = useLetters({
    isItemOut,
    engine: hasScene ? engine : null,
    book: friends,
    isAway: isSignedOut || visit.isActive,
    clearRoom: () => {
      catalog.close()
      oldLabels.close()
      if (shelves.draft) shelvesModel.cancelLabel()
    },
    giveBack: focus.giveBack,
    announce,
  })
  const isRoomBusy = shown !== null || labelCount > 0 || oldLabels.isInFront || catalog.isCardThere || friends.isThere || letters.isThere
  const ownRooms = useOwnRooms()
  const first = useFirstRoom(ownRooms, isVisiting, hasPasswordLink)
  const isFirst = first.phase !== null
  const { card, cardModel, desk, newPassword } = useDesk({
    isFirst,
    isAsking: first.isAsking,
    areRoomsKnown: ownRooms.opened !== null || ownView.failure !== null,
    isRoomBusy: isRoomBusy || isVisiting,
    isThingLeaving: friends.isThere || letters.isThere || oldLabels.isInFront,
    onPush: () => {
      engine?.objects.desk.pushCard()
    },
    onHome: focus.giveBack,
    toggleSound: () => {
      settingsModel.toggleSound()
      if (!settings.isSoundOn) void setSoundOn(true).then(() => {
        playSound('bell')
      })
    },
  })
  const { isOut } = desk
  const isAtDesk = desk.view !== 'library'
  // The card of the catalog goes back into its drawer. The text on it stays in its view model.
  if (catalog.isOpen && (isOut || isVisiting || desk.view !== 'library')) catalog.close()
  if (oldLabels.isOpen && (isOut || isVisiting || desk.isCalled)) oldLabels.close()
  if (isSignedOut !== isOut) setIsSignedOut(isOut)
  const isFree = !isRoomBusy && !openBook.card && !cratedBook.shown && !shelves.draft && desk.view === 'library' && !ownView.isDusterInHand && !engine?.papers.all.length
  if (isRoomFree !== isFree) setIsRoomFree(isFree)
  const page = useRef<PageHandle>(null)
  const arrivedFonts = useArrivedFonts()
  // The picture of an open page in the 3D scene gets the letters that its elements have now. The papers measure their lines and
  // places first.
  useEffect(() => {
    const request = requestAnimationFrame(() => { page.current?.paint() })
    return () => { cancelAnimationFrame(request) }
  }, [arrivedFonts])
  const labelActions = useLabels(shelves, shelvesModel, announce, hasScene ? engine : null)
  const { problem, ...answers } = useProblem({ sharing: friends.sharing, sharingModel: friends.sharingModel, bookcase: ownView, bookcaseModel: model, shelves, shelvesModel, oldLabels, item: openBook.problem, catalog: catalog.problem, delivery: deliveryView, deliveryModel }, announce)
  useItemNews(openBook.card, openBook.isSeries ? SERIES_WORDS : isFilm ? FILM_WORDS : BOOK_WORDS, announce)
  /** The open item goes back at once. Its private note folds first, as a part of the same motion. */
  const putItemBack = () => {
    page.current?.paint()
    openBook.close()
    cratedBook.close()
  }
  /** Closes the innermost thing in the item, or the item. @param isKey the Escape key closes one thing after the other */
  const closeBook = (isKey = false) => {
    if (!page.current?.dismiss(isKey)) putItemBack()
  }
  /** The open item goes back, and then its filled index card comes out of the drawer. */
  const correct = (itemId: string) => {
    putItemBack()
    if (engine && hasScene) setCorrectedId(itemId)
    else catalog.correct(itemId)
  }

  if (hasPasswordLink !== newPassword.isHere) setHasPasswordLink(newPassword.isHere)
  useFirstArrival({
    first, room: ownRooms.opened?.[0] ?? null, engine: canDraw ? engine : null, hasScene, description, setDescription, isLampOn: settings.isLampOn,
    onArrived: () => {
      announce(t('way.arrived.spoken', { room: roomName(ownRooms.opened?.[0] ?? '') }))
      focus.focusRoom()
    },
  })
  const { way, wallWays, isGoing, isMisplaced, neighbors } = useRooms({
    answer: ownRooms.row, isFirst,
    engine, description, hasScene: canDraw, setDescription, isSignedOut: isOut, isAtDesk, announce, giveBack: focus.giveBack,
    stayReason: () => {
      if (isVisiting) return 'guest'
      if (isAtDesk || isOut) return 'desk'
      if (view.heldItemId || ownView.isDusterInHand) return 'hand'
      return isRoomBusy || !!shelves.draft ? 'paper' : null
    },
    remember: (id) => { settingsModel.setRoom(id) },
  })
  /** The room with the columns of the rooms beside it. */
  const roomInRow = useMemo(() => withWays(room, wallWays), [room, wallWays])
  const { isKeeper } = desk
  const isForBooks = hasDeliveries(description)
  /** The figures of the rooms are in front of the reader, so a slip of paper about them comes there. */
  const isAtRooms = desk.isAtRooms || first.phase === 'asks'
  const hasRoomChoice = ownRooms.order.length > 1
  /** The edge of the card has no place for the reason why a sign-out failed. */
  const failedLeave = first.phase === 'asks' && !ownRooms.problem && card.problem ? { text: say(card.problem.message), canTryAgain: true } : null
  const roomsProblem = isAtRooms ? (ownRooms.problem ?? failedLeave) : null
  const late = useMemo(() => [friendsScript, ...(isForBooks ? [trolleyScript] : []), ...(isKeeper ? [keeperScript] : []), ...(hasRoomChoice ? [figuresScript] : []), ...(isFilm ? [filmScript] : []), ...neighbors.split(' ').flatMap((id) => ROOM_SCRIPTS.get(id) ?? [])], [friendsScript, isForBooks, neighbors, isFilm, isKeeper, hasRoomChoice])

  // The books go to their places as soon as they are there. The shaders of the room can still need seconds, and the shutter hides both.
  const [hasFonts, setHasFonts] = useState(false)
  useEffect(() => {
    void fonts.then(() => {
      setHasFonts(true)
    })
  }, [])
  const [isShown, setIsShown] = useState(false)
  const [isSwitching, setIsSwitching] = useState(false)
  // The room begins with the delivery card, so the shutter waits for its script. A failure doesn't hold the room.
  const { phase: trolleyPhase } = useLateScript(trolleyScript)
  const isCardOnItsWay = isForBooks && canDraw && !!deliveryView.card && trolleyPhase !== 'ready' && trolleyPhase !== 'failed'
  const isReady = hasFonts && (engine !== null || !canDraw) && view.isLoaded && first.hasRoom
  const { isOpen, isLifted } = useShutter({
    engine, hasScene: canDraw && !isLost, isShown, hasFonts,
    isSessionKnown: card.phase !== 'UNKNOWN', hasLibrary: ownView.isLoaded && !isMisplaced && !isCardOnItsWay, isWithoutBooks: isOut || isFirst || (!!ownView.failure && !isMisplaced),
  })

  const crated = crateView.books
  // The state goes to the engine before the browser draws. The order matters: the pictures need the density.
  useLayoutEffect(() => {
    if (hasFonts) engine?.setPixelRatio(settledRatio)
  }, [engine, hasFonts, settledRatio])
  // The same change again does nothing.
  useLayoutEffect(() => {
    visit.changeLibrary()
  })
  useLayoutEffect(() => {
    if (!isReady) return
    engine?.arrange(library, isFriendRoom ? NO_BOOKS : crated)
    if (!isFriendRoom) engine?.returnHome()
  }, [engine, isReady, library, crated, isFriendRoom])
  useLayoutEffect(() => {
    if (isVisiting) return
    if (isOut && !isRoomBusy) engine?.setAway(true)
    else if (!isOut && isReady) engine?.setAway(false)
  }, [engine, isOut, isRoomBusy, isReady, isVisiting])
  useLayoutEffect(() => {
    engine?.look(desk.view)
  }, [engine, desk.view])
  useSession({ card, cardModel, failure: say(ownView.failure), announce, onSignedIn: focus.focusRoom, isArriving: desk.isArriving, isFirst })
  const { setIsReading } = openBook
  const isClosing = openBook.shown ? openBook.isClosing : cratedBook.isClosing
  /** The element that had the focus when the book started to return. */
  const focusAtClose = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (isClosing) focusAtClose.current = document.activeElement
  }, [isClosing])
  const { onRead, onReturned, onLanded, onLabelClosed } = useLatest({
    onRead: (isReading: boolean) => {
      ;(isFriendRoom ? visit.setIsReading : setIsReading)(isReading)
    },
    onLabelClosed: focus.giveBack,
    onReturned: (itemId: string) => {
      if (isFriendRoom) visit.forgetBook()
      else {
        openBook.forget()
        cratedBook.forget()
        if (cratedBook.shown) {
          focus.giveBack(`crate-book ${itemId}`)
          return
        }
      }
      if (correctedId !== null) setCorrectedId(null)
      if (correctedId === itemId && !isFriendRoom && !isOut) {
        catalog.correct(itemId)
        return
      }
      // The mirror is active again after the next render. The user can already be in a label then.
      focus.giveBackToBook(itemId, focusAtClose.current)
    },
    onLanded: (itemId: string) => {
      focus.offerFocus(itemId)
    },
  })
  useEffect(() => {
    engine?.listen({
      onRead,
      onReturned,
      onLanded,
      onSwitch: setIsSwitching,
      onShown: () => {
        setIsShown(true)
      },
    })
  }, [engine, onReturned, onLanded, onRead])

  useEffect(startAudio, [])
  useLayoutEffect(() => chooseReducedMotion({ REDUCED: true, FULL: false }[settings.motion] ?? null), [settings.motion])
  useEffect(() => {
    void setSoundOn(settings.isSoundOn)
  }, [settings.isSoundOn])
  useEffect(() => forgetOldCarets(), [])
  useEffect(() => (isOpen ? prepareAudio() : undefined), [isOpen, settings.isSoundOn])
  useNotices(engine, ownView, model)
  useLateScripts(engine, isLifted, late)

  // The objects of the room. The shelves move without React, and only a new stop renders their values.
  const [, refresh] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    engine?.listenToShelves(refresh)
  }, [engine])
  const canOpen = (itemId: string) => {
    const item = engine?.field.bookOf(itemId) ?? findBook(view, itemId)?.placed.book
    return !item || description.items.canOpen(item)
  }
  // One paper at a time is in front of the reader.
  const openOnly = (itemId: string) => {
    if (!canOpen(itemId) || friends.isThere || letters.isThere) return
    if (isFriendRoom) {
      visit.openBook(itemId)
      return
    }
    catalog.close()
    oldLabels.close()
    setCorrectedId(null)
    openBook.open(itemId, (engine?.field.bookOf(itemId) ?? findBook(view, itemId)?.placed.book)?.kind === 'SERIES')
  }
  const { isDusterInHand } = ownView
  const delivery = useDelivery({
    engine: hasScene ? engine : null, hasScene, isForBooks, isCovered: !isOpen, view: deliveryView, model: deliveryModel, isElsewhere: isOut || isVisiting || isGoing || desk.isCalled,
    clearRoom: () => { closeOwn() },
    giveBack: focus.giveBack, announce, listDrawer: catalog.drawer,
    onSearched: () => { if (catalog.isCardOut && catalog.kind === 'list') catalog.close() },
  })
  const crate = useCrate({
    words: description.crateWords, engine, view: crateView, model: crateModel, announce, focusItem: focus.focusItem,
    isElsewhere: isRoomBusy || catalog.isCardOut || isDusterInHand || !!view.heldItemId || isAtDesk || isOut || isVisiting,
    lift: (itemId) => {
      model.pickUp(itemId)
      focus.focusRoom()
    },
    canRead: description.items.canOpen,
    read: (itemId) => {
      catalog.close()
      cratedBook.open(itemId)
    },
  })
  const catalogLabelActions: LabelActions = {
    ...labelActions,
    edit: (shelfId) => {
      catalog.close()
      oldLabels.close()
      labelActions.edit(shelfId)
    },
    add: () => {
      catalog.close()
      oldLabels.close()
      labelActions.add()
    },
  }
  const state: RoomState = {
    engine, hasScene, view, model, reload: () => { roomModel.reload() }, settings, settingsModel, shelves, labelActions: catalogLabelActions,
    oldLabels: {
      ...oldLabels,
      open: () => {
        catalog.close()
        oldLabels.open()
      },
    },
    catalog: {
      ...catalog.drawerState,
      openDrawers: delivery.cardDrawer === null ? catalog.drawerState.openDrawers : [...catalog.drawerState.openDrawers, delivery.cardDrawer],
      toggle: (index) => {
        oldLabels.close()
        if (hasRecords) filmScript.load()
        // The trolley stands in front of the drawers.
        if (delivery.isUnpacking) delivery.stepAside()
        catalog.drawerState.toggle(index)
      },
    },
    friends,
    letters: { waiting: letters.waiting, isOpen: letters.isOpen, open: letters.open },
    way, crate, delivery, desk, isReady, announce, refresh, focusItem: focus.focusItem, lastFocusedId: focus.lastFocusedId,
  }
  const framing = frameRoom(screen.width, screen.height, roomInRow, tokens)
  const door = useSlidingDoor(engine, framing, visit)
  const keeper = useKeeper({ engine, hasScene, desk, framing, screen, giveBack: focus.giveBack, announce })
  const figures = useFigures({
    engine, hasScene, desk, framing, rooms: ownRooms, first,
    onAsk: () => { announce(`${t('rooms.first.question')} ${t('rooms.first.later')}`) },
  })
  const items = [
    ...describeItems(description, state).filter((item) => !isBlocked && !isFirst && (isFriendRoom ? description.visit.usable.includes(item.name) : !isAtDesk || isDeskItem(item.name))),
    ...(isBlocked || isFirst || isFriendRoom || isAtDesk ? [] : delivery.describe(state)),
    ...describeDoor(door, visit),
    ...(isBlocked || isFriendRoom ? [] : [...keeper.items, ...figures.items]),
  ]
  const mirrorItems = items.filter((item) => !('isPointerOnly' in item && item.isPointerOnly))
  useLayoutEffect(() => {
    engine?.setItems(items)
  })
  // The papers close in this render, and the elements of the room are active again.
  useLayoutEffect(() => {
    // The session ended, and the pen goes to the card.
    if (isOut) focus.forgetOwed()
    else focus.settle()
  })
  useEffect(() => {
    if (!engine) return
    updateBodies(engine, state)
    delivery.update(state)
  })

  /** The hand gives a book back to the place where it took it. */
  const putBack = () => {
    if (isFriendRoom) {
      roomModel.putBack()
      return
    }
    const { heldItemId: itemId } = view
    model.putBack()
    if (itemId && isCrated(itemId)) {
      announce(t('crate.kept.spoken', { title: crateView.books.find(({ book }) => book.itemId === itemId)?.book.title ?? '' }))
      focus.giveBack(`crate-book ${itemId}`)
    }
  }
  const drop = () => {
    // The pointer can have carried the book to a place after the last render. The cart says why it refuses a book.
    const { hasTarget, isRefused } = model.getSnapshot()
    if (!isFriendRoom && (hasTarget || isRefused)) model.drop()
    else putBack()
  }
  /** An item of the shelves gets its next position: it stands, lies, or shows its front. */
  const turn = (itemId: string) => {
    if (isFriendRoom || isCrated(itemId)) return
    const before = model.getSnapshot().refusedTurn?.number
    model.turn(itemId)
    const next = model.getSnapshot()
    const { refusedTurn } = next
    const placed = findBook(next, itemId)?.placed
    if (!placed) return
    const { title } = placed.book
    if (refusedTurn && refusedTurn.number !== before) {
      engine?.refuseTurn(refusedTurn)
      announce(t('room.turn.too-deep.spoken', { title }))
    } else announce(turnedText(title, placed))
  }
  /** The book goes from the hand into the crate. It stays there until the reader takes it out or lets it fall. */
  const giveAway = (itemId: string) => {
    const next = findNeighbor(view, itemId, 'right') ?? findNeighbor(view, itemId, 'left')
    if (isCrated(itemId)) {
      putBack()
      return
    }
    const book = findBook(view, itemId)?.placed.book ?? engine?.field.bookOf(itemId)
    crateModel.put(itemId)
    const { notice } = crateModel.getSnapshot()
    if (notice?.kind === 'NO_SPACE') {
      crateModel.dismissNotice()
      if (book) engine?.objects.crate.shake(book)
      explainReturn(say(notice.message))
      model.putBack()
      return
    }
    announce(t('crate.in.spoken', { title: book?.title ?? '' }))
    if (next !== null) focus.focusBook(next)
    else focus.giveBack(`crate-book ${itemId}`)
  }
  /** A card that is out of its slits goes back first. */
  const leaveFriends = () => {
    if (!friendsPapers.current?.dismiss()) friends.close()
  }
  /** Steps back from a question first. A card on its way into the address book has no way back. */
  const leaveLetter = () => {
    if (!letterPaper.current?.dismiss()) letters.leave()
  }
  /** The letter goes back by itself. The desk comes when nothing is in front of the reader any more. */
  const showCabinet = () => {
    friends.close()
    keeper.showCabinet()
  }
  const friendsBook = { ...friends, showCabinet }
  const { onDuster } = useLatest({
    // The duster goes over the front of the shelves, where the card stands.
    onDuster: () => {
      catalog.close()
      oldLabels.close()
    },
  })
  useEffect(() => {
    if (isDusterInHand) onDuster()
  }, [isDusterInHand, onDuster])
  // The duster doesn't go with a reader who leaves.
  useEffect(() => {
    if ((isOut || isVisiting) && isDusterInHand) hangDuster({ model, focusItem: () => undefined })
  }, [isOut, isVisiting, isDusterInHand, model])
  const isHeld = !!view.heldItemId
  const isReadingBook = shown !== null || visit.book !== null || friends.isThere || letters.isThere
  const isBusy = isReadingBook || isDusterInHand || isHeld || isBlocked || isGoing
  const pointer = usePointer(engine, world, { isReading: isReadingBook, isDusterInHand, isHeld: isHeld && !isBlocked, hasTarget: view.hasTarget, isAtDesk: isAtDesk || oldLabels.isInFront || isBlocked || isGoing }, {
    go: way.go,
    prepare: way.prepare,
    leaveDesk: () => {
      if (keeper.close()) return
      if (isAtDesk) desk.leave()
      else oldLabels.close()
    },
    open: (itemId) => {
      if (!isFriendRoom && engine?.field.isOnDeck(itemId)) delivery.askFor(itemId)
      else if (!isFriendRoom && isCrated(itemId)) {
        oldLabels.close()
        crate.raise(itemId)
      }
      else openOnly(itemId)
    },
    closeBook: () => {
      if (isFriendRoom) visit.closeBook()
      else if (letters.isThere) leaveLetter()
      else if (friends.isThere) leaveFriends()
      else closeBook()
    },
    leave: () => {
      crate.close()
      catalog.close()
      oldLabels.close()
    },
    pickUp: (itemId) => {
      if (!isFriendRoom && isCrated(itemId)) crate.lift(itemId)
      else roomModel.pickUp(itemId)
    },
    carryOver: (rowId, board, offsetMm) => {
      roomModel.carryOver(rowId, board, offsetMm)
    },
    carryAway: () => {
      roomModel.carryAway()
    },
    drop,
    turn,
    fits: (itemId) => isCrated(itemId) || crateModel.fits(itemId),
    give: giveAway,
    putBack,
    putDuster: (point) => {
      putDuster(state, point)
    },
  })

  /** The things in front of the own room go back before a visit. */
  const closeOwn = () => {
    openBook.close()
    oldLabels.close()
    friends.close()
    letters.leave()
    if (shelves.draft) shelvesModel.cancelLabel()
    if (isAtDesk && !isOut) desk.leave()
    cratedBook.close()
    crate.close()
    catalog.close()
    if (isHeld) {
      pointer?.cancel()
      putBack()
    }
  }

  // A book in the hand of the keyboard waits in front of its place.
  useEffect(() => {
    if (!pointer?.isDragging) engine?.holdInFront(view.heldItemId ?? null)
  }, [engine, pointer, view])

  const closeCrate = (): boolean => {
    const name = crate.raisedId === null ? 'crate-ring' : `crate-book ${crate.raisedId}`
    if (!crate.close()) return false
    focus.giveBack(name)
    return true
  }
  // While the television set has the wait, it stays in front of the reader.
  useVisitManners({ isVisiting: isVisiting && !visit.sign, isFriendRoom, pointer, focus, closeOwn })

  const escape = (): boolean => {
    if (isVisiting && isBlocked) visit.goHome()
    else if (isFriendRoom && visit.isBookOpen) visit.closeBook()
    else if (isFriendRoom && visit.book) return true
    else if (isFriendRoom && !isHeld) visit.goHome()
    else if (isAtDesk) {
      if (keeper.close()) return true
      if (!desk.isDrawerOpen && !desk.isAtKeeper && card.form && !isOut) cardModel.closeForm()
      else desk.leave()
    } else if (letters.isThere) leaveLetter()
    else if (letters.hasSlip) letters.leaveSlip()
    else if (friends.isThere || friends.hasSlip) leaveFriends()
    else if (shelves.draft && !shown) shelvesModel.cancelLabel()
    else if (shown) closeBook(true)
    else if (isHeld) {
      pointer?.cancel()
      putBack()
    } else if (isDusterInHand) hangDuster({ model, focusItem: focus.focusItem })
    else if (closeCrate()) return true
    else if (oldLabels.isOpen) oldLabels.close()
    else if (catalog.isCardOut) catalog.back(true)
    // Without the 3D scene, the slip is a page and has no slot.
    else if (delivery.page && hasScene) delivery.closeSlip()
    else if (delivery.isUnpacking) delivery.later()
    else return false
    return true
  }
  const carries: Record<string, () => void> = {
    ArrowLeft: () => { roomModel.carryLeft() },
    ArrowRight: () => { roomModel.carryRight() },
    ArrowUp: () => { roomModel.carryUp() },
    ArrowDown: () => { roomModel.carryDown() },
    Enter: drop,
    ' ': drop,
    Delete: () => { if (view.heldItemId && !isFriendRoom) giveAway(view.heldItemId) },
    Backspace: () => { if (view.heldItemId && !isFriendRoom) giveAway(view.heldItemId) },
    r: () => { if (view.heldItemId) turn(view.heldItemId) },
    // The focus and the boards stay until the book has a place.
    Tab: () => undefined,
    PageUp: () => undefined,
    PageDown: () => undefined,
  }
  /** Page Up and Page Down pull the lever, wherever the focus is. */
  const turnPage = (step: number) => {
    engine?.travels.bookcase.stepBy(step * room.visibleRows)
    focus.keepInView()
  }
  useNameCard(engine, visit)
  useEntrance(isOpen, friends.friends, visit.start)
  useKeys((key, isShifted) => {
    if (!isOpen || isGoing) return false
    if (isShifted && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      const side = key === 'ArrowLeft' ? 'left' : 'right'
      if (way.ways[side] === null) return false
      way.go(side)
      return true
    }
    if (key === 'Escape') return escape()
    if (desk.isAtKeeper) return keeper.press(key)
    if (desk.isAtRooms || isFirst) return figures.press(key)
    // Some browsers go to the last page with this key. A visit has no text field, so the key does nothing, also in front of the shut door.
    if (key === 'Backspace' && isVisiting) return true
    if (letters.isThere) return false
    if (friends.isThere) return friendsPapers.current?.press(key) ?? false
    if (isReadingBook || isAtDesk || isBlocked) return false
    // The pointer carries its book itself. The page keys then move the boards under it.
    if (isHeld && !pointer?.isDragging) {
      const name = key === 'R' ? 'r' : key
      carries[name]?.()
      return name in carries
    }
    if (key !== 'PageDown' && key !== 'PageUp') return false
    turnPage(key === 'PageDown' ? 1 : -1)
    return true
  })

  const front = crateFront(room)
  const slipPlace = {
    bookRight: null as number | null,
    crate: hasScene ? placeOnWindow(framing, front.box, front.z) : null,
    canPan: framing.stops.length > 1,
  }
  const raised = crate.books.find(({ book }) => book.itemId === crate.raisedId)
  const highest = Math.max(0, ...crate.books.map(({ book }) => book.heightMm), raised ? raised.book.heightMm + raiseOf(room, raised.book.heightMm) : 0)
  const fullCrate = hasScene ? placeOnWindow(framing, { ...front.box, top: Math.max(front.box.top, front.box.bottom + highest) }, front.z, engine?.rig.targetX) : null
  const strip = stripRect(screen.width, screen.height, fullCrate)
  const deskPlan = planDesk(framing, tokens)
  // The page is the most work of React in the room. The book starts to move without it, and React builds the page in parts between the frames. It
  // is there before the cover opens.
  const pageId = shown && (isAfterStart || !hasScene || prefersReducedMotion()) ? shown.itemId : null
  const isPageThere = useDeferredValue(pageId) === pageId && pageId !== null
  const spreadFor = (book: BookView | null) => (book && hasScene && !isFilm ? spreadOf(book, screen.width, screen.height) : null)
  const spread = spreadFor(shown)
  const owner = isFriendRoom ? { name: nameOf(visit.visit), address: visit.visit.address ?? '', status: loadedText(visit.visit) } : null
  if (spread && shown) slipPlace.bookRight = spread.x + pagesOf(shown).width * spread.scale
  const slipArea = (shown && hasScene && description.items.slipArea?.(screen.width, screen.height)) || null
  const cratedRecord = crateView.books.find(({ book }) => book.itemId === cratedBook.shown?.itemId)
  const catalogCards = {
    engine: hasScene ? engine : null, catalog, state: catalogState, shelves, count: drawerCount, place: placeCard(framing, room, catalog.drawer),
    onShow: (itemId: string) => {
      catalog.close()
      showItem(itemId)
      // A film or a series comes to the reader, and Escape brings it back to its place.
      if (hasRecords && !isCrated(itemId)) openOnly(itemId)
    },
  }
  /** All that the papers of an open film get, from a shelf or from the crate. */
  const filmProps = { ref: page, engine: hasScene ? engine : null, hasScene, screen, pixelRatio: settledRatio, isReading: openBook.isReading, isClosing, onClose: putItemBack }
  return (
    <main className="world" ref={world} tabIndex={-1} inert={!isOpen}>
      <h1 className="visually-hidden">Art Library</h1>
      <p className="visually-hidden" aria-live="polite">
        <span key={announcement.number}>{isLifted ? announcement.text : ''}</span>
      </p>
      {canDraw && (
        <Stage
          engine={engine}
          description={description}
          shape={shape}
          room={roomInRow}
          isSlow={webGl === 'tests'}
          maxPixelRatio={Math.min(MAX_PIXEL_RATIO, screen.ratio)}
          isShown={isShown}
          onEngine={onEngine}
          onLost={setIsLost}
        />
      )}
      {/* Each library has its own mirror. Otherwise React keeps the last one of a friend for the next time. */}
      <Mirror
        key={visit.libraryNumber}
        isCovered={isVisiting}
        onFill={visit.onMirror}
        view={view}
        items={mirrorItems}
        owner={owner}
        describe={description.items.describe}
        describeRow={description.items.describeRow}
        tabStops={focus.tabStops}
        // The rack gets the focus while the address book is still on its way back.
        isInert={visit.book !== null || keeper.isReading || friends.isOpen || letters.isOpen || (shown !== null && (isRoomInert || !hasScene))}
        isVisible={!hasScene}
        isAtDesk={isAtDesk || isBlocked}
        isClosed={(isOut || isSwitching || !first.hasRoom) && !isFriendRoom}
        awayId={(visit.book ?? shown)?.itemId ?? null}
        onOpen={(itemId) => {
          if (!isBusy) openOnly(itemId)
        }}
        onTurn={turn}
        onLift={(itemId) => {
          if (isBusy) return
          roomModel.pickUp(itemId)
          focus.focusRoom()
        }}
        onStep={(itemId, step) => {
          const next = findNeighbor(view, itemId, step)
          if (!isBusy && next !== null) focus.focusBook(next)
        }}
        onFocusBook={focus.onFocusBook}
        onFocusItem={(name) => {
          engine?.focusItem(name)
        }}
      />
      {newPassword.isHere ? (
        <NewPasswordCard isRoomOpen={isOpen} engine={hasScene ? engine : null} plan={deskPlan} card={newPassword} library={card.instance?.name ?? null} desk={desk} announce={announce} />
      ) : <ReaderCard isRoomOpen={isOpen} engine={hasScene ? engine : null} plan={deskPlan} card={card} model={cardModel} desk={desk} announce={announce} />}
      <DrawerList engine={hasScene ? engine : null} plan={deskPlan} desk={desk} settings={settings} onMotion={(motion) => { settingsModel.setMotion(motion) }} />
      {isFilm && filmPapers.phase === 'ready' && isPageThere && openBook.shown?.isSeries && (
        <filmPapers.module.SeriesPage
          key={openBook.shown.card.item.itemId}
          {...filmProps}
          view={openBook.shown.seriesView}
          card={openBook.shown.card}
          model={openBook.seriesModel}
          papers={openBook.seriesPapers}
          onCorrect={correct}
          lightTable={description.lightTable}
        />
      )}
      {isFilm && filmPapers.phase === 'ready' && isPageThere && openBook.shown && !openBook.shown.isSeries && (
        <filmPapers.module.FilmPage
          key={openBook.shown.card.item.itemId}
          {...filmProps}
          view={openBook.shown.filmView}
          card={openBook.shown.card}
          model={openBook.filmModel}
          papers={openBook.filmPapers}
          onCorrect={correct}
          lightTable={description.lightTable}
        />
      )}
      {isFilm && filmPapers.phase === 'ready' && cratedBook.shown?.kind === 'SERIES' && !openBook.shown && (
        <filmPapers.module.StillSeriesPage
          key={cratedBook.shown.itemId}
          {...filmProps}
          series={cratedBook.shown}
          seasons={cratedRecord?.seasons ?? NO_SEASONS}
          privateNotes={cratedRecord?.privateNotes ?? null}
          crossedOutNotes={cratedRecord?.crossedOutNotes ?? []}
        />
      )}
      {isFilm && filmPapers.phase === 'ready' && cratedBook.shown && cratedBook.shown.kind !== 'SERIES' && !openBook.shown && (
        <filmPapers.module.StillFilmPage
          key={cratedBook.shown.itemId}
          {...filmProps}
          film={cratedBook.shown}
          privateNotes={cratedRecord?.privateNotes ?? null}
          crossedOutNotes={cratedRecord?.crossedOutNotes ?? []}
        />
      )}
      {!isFilm && openBook.shown && isPageThere && (
        <Page
          key={openBook.shown.card.item.itemId}
          ref={page}
          engine={engine}
          card={openBook.shown.card}
          isClosing={isClosing}
          model={openBook.bookModel}
          spread={spread}
          pixelRatio={settledRatio}
          isReading={openBook.isReading}
          onCorrect={correct}
          onClose={putItemBack}
        />
      )}
      {!isFilm && cratedBook.shown && !openBook.shown && (
        <ReadOnlyPage
          key={cratedBook.shown.itemId}
          ref={page}
          engine={engine}
          book={cratedBook.shown}
          privateNotes={cratedRecord?.privateNotes ?? null}
          crossedOutNotes={cratedRecord?.crossedOutNotes ?? []}
          sign={t('crate.sign')}
          hasPlate
          label={t('crate.open.spoken', { title: cratedBook.shown.title })}
          cardLabel={t('page.card.spoken')}
          isClosing={isClosing}
          spread={spread}
          pixelRatio={settledRatio}
          isReading={openBook.isReading}
          onClose={putItemBack}
        />
      )}
      {visit.book && (
        <ReadOnlyPage
          key={visit.book.itemId}
          engine={hasScene ? engine : null}
          book={visit.book}
          spread={spreadFor(visit.book)}
          pixelRatio={settledRatio}
          isReading={visit.isReading}
          isClosing={!visit.isBookOpen}
          label={t('page.friend.spoken', { title: visit.book.title, owner: nameOf(visit.visit) })}
          cardLabel={t('page.card.of.spoken', { owner: nameOf(visit.visit) })}
          onClose={visit.closeBook}
        />
      )}
      {friends.isThere && <FriendsPapers ref={friendsPapers} engine={hasScene ? engine : null} book={friendsBook} letters={letters} signature={card.account?.displayName ?? ''} screen={screen} announce={announce} onSlot={letters.setSlot} />}
      {keeper.pages}
      <OpenLetter ref={letterPaper} engine={hasScene ? engine : null} letters={letters} book={friendsBook} screen={screen} signature={card.account?.displayName ?? ''} announce={announce} />
      <ClaspSlip
        isAtSet={engine?.objects.friendsSet !== undefined}
        engine={hasScene ? engine : null}
        isOpen={friends.hasSlip || letters.hasSlip}
        screen={screen}
        onAgain={letters.hasSlip ? letters.open : friends.tryAgain}
        onLeave={letters.hasSlip ? letters.leaveSlip : friends.close}
      />
      <DoorPapers engine={hasScene ? engine : null} door={door} visit={visit} framing={framing} />
      <LabelEditor
        engine={hasScene ? engine : null}
        words={description.shelfWords}
        shelves={shelves}
        model={shelvesModel}
        screen={screen}
        isAway={isOut || isAtDesk || !isReady || isVisiting}
        onClosed={onLabelClosed}
        onCount={setLabelCount}
        announce={announce}
      />
      <OldLabels
        engine={hasScene ? engine : null}
        words={description.shelfWords}
        isOpen={oldLabels.isOpen}
        view={oldLabels.view}
        model={oldLabels.model}
        screen={screen}
        onHangUp={(id) => {
          if (engine) engine.bringLabel(id, engine.objects.oldLabels.place)
          oldLabels.hangUp(id, null)
        }}
        onClose={oldLabels.close}
        onGone={oldLabels.onGone}
        announce={announce}
      />
      {!hasRecords && <CatalogCard {...catalogCards} delivery={{ view: deliveryView, model: deliveryModel }} view={bookCatalog} model={bookCatalogModel} />}
      {hasRecords && filmPapers.phase === 'ready' && <filmPapers.module.FilmCatalog {...catalogCards} view={recordCatalog} model={recordCatalogModel} />}
      {delivery.Slip && <delivery.Slip
        engine={hasScene ? engine : null}
        slip={delivery.slip}
        isUnpacking={delivery.isUnpacking}
        page={delivery.page}
        shelves={ownView.shelves}
        room={room}
        screen={screen}
        framing={framing}
        model={deliveryModel}
        hasScene={hasScene}
        announce={announce}
        onWrite={(line) => {
          bookCatalogModel.writeLineByHand(line.lineId, line.text)
          delivery.stepAside()
          catalog.writeLine()
        }}
        onPage={delivery.turnTo}
        onClose={delivery.closeSlip}
        onLater={delivery.later}
      />}
      <CrateStrip engine={hasScene ? engine : null} crate={crate} rect={strip} depth={stripDepth(framing)} booksTop={fullCrate?.top ?? 0} onClose={closeCrate} onStill={refresh} />
      <ProblemSlip
        engine={hasScene ? engine : null}
        // At the desk and with the letters, the slip waits below the window. A letter itself can only fail with its boxes.
        problem={roomsProblem ? { ...roomsProblem, isForLetters: false, isAtDesk: true } : isAtDesk || isOut || isVisiting || (friends.isThere && engine?.objects.friendsSet !== undefined) || (letters.isThere && !problem?.isForLetters) ? null : problem}
        rect={slipArea ? slipRect(slipArea.width, slipArea.height, { bookRight: null, crate: null, canPan: false }) : slipRect(screen.width, screen.height, slipPlace)}
        onAgain={failedLeave ? desk.takeCard : isAtRooms ? ownRooms.tryAgain : answers.tryAgain}
        onLeave={failedLeave ? () => { cardModel.dismissProblem() } : isAtRooms ? ownRooms.dismissProblem : answers.leave}
      />
    </main>
  )
}
