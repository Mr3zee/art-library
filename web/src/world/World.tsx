import { createBookcaseViewModel, createCardCatalogViewModel, createCrateViewModel, createSettingsViewModel, createShelvesViewModel, createUndoViewModel } from 'art-library-client'
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { loadFonts, tokens } from '../design/design.ts'
import { gateway } from '../gateway.ts'
import { chooseReducedMotion } from '../design/reducedMotion.ts'
import { playSound, prepareAudio, setSoundOn, startAudio } from '../sound/player.ts'
import { useLatest } from '../useLatest.ts'
import { useViewModel } from '../useViewModel.ts'
import { pagesOf, spreadOf } from './books/spread.ts'
import { forgetOldCarets } from './caret.ts'
import type { Engine } from './Engine.ts'
import { dateOrderOf } from './dates.ts'
import { frameRoom } from './framing.ts'
import { findWebGl } from './findWebGl.ts'
import { useShutter } from './first/useShutter.ts'
import { findBook, findNeighbor } from './library.ts'
import { Mirror } from './Mirror.tsx'
import { crateFront } from './objects/CrateObject.ts'
import { planDesk } from './deskPlan.ts'
import { isDeskItem } from './objects/DeskObject.ts'
import { hangDuster, putDuster } from './objects/DusterObject.ts'
import { describeItems, updateBodies } from './objects/index.ts'
import type { LabelActions, RoomState } from './objects/RoomObject.ts'
import { ReadOnlyPage } from './ReadOnlyPage.tsx'
import { Page, type PageHandle } from './Page.tsx'
import { CatalogCard } from './papers/CatalogCard.tsx'
import { placeCard } from './papers/catalogRect.ts'
import { CrateStrip } from './papers/CrateStrip.tsx'
import { stripRect } from './papers/stripRect.ts'
import { DrawerList } from './papers/DrawerList.tsx'
import { LabelEditor } from './papers/LabelEditor.tsx'
import { ReaderCard } from './papers/ReaderCard.tsx'
import { placeOnWindow, slipRect } from './papers/slipRect.ts'
import { UndoSlip } from './papers/UndoSlip.tsx'
import { useSlip } from './useSlip.ts'
import { MAX_PIXEL_RATIO } from './quality.ts'
import { createRoom } from './room.ts'
import { Stage } from './Stage.tsx'
import { useAnnouncements } from './useAnnouncements.ts'
import { useBookNews } from './useBookNews.ts'
import { useCatalog } from './useCatalog.ts'
import { useCrate } from './useCrate.ts'
import { useDesk } from './useDesk.ts'
import { useFocus } from './useFocus.ts'
import { useKeys } from './useKeys.ts'
import { useLabels } from './useLabels.ts'
import { useNotices } from './useNotices.ts'
import { useCratedBook } from './useCratedBook.ts'
import { useOpenBook } from './useOpenBook.ts'
import { usePointer } from './usePointer.ts'
import { useSameLibrary } from './useSameLibrary.ts'
import { useSession } from './useSession.ts'
import { useScreen, useSettledRatio } from './useScreen.ts'
import './world.css'

/** The fonts load at the same time as the first picture of the room. */
const fonts = loadFonts()

const createBookcase = () => createBookcaseViewModel(gateway)
const createCrate = () => createCrateViewModel(gateway)
const createShelves = () => createShelvesViewModel(gateway)
const createCatalog = () => createCardCatalogViewModel(gateway, dateOrderOf(navigator.language))
const createUndo = () => createUndoViewModel(gateway)

/**
 * The room. It gives the state of the view models to the engine, and the inputs of the user to the view models. An object
 * of the room is in `objects`, and it connects itself.
 */
export default function World() {
  const screen = useScreen()
  const [lastView, model] = useViewModel(createBookcase)
  const [lastCrate, crateModel] = useViewModel(createCrate)
  const { view, crateView } = useSameLibrary(lastView, lastCrate)
  const { bays, boardMm, visibleBoards, spaceMm, cartBoardMm } = view.shape
  const room = useMemo(
    () => createRoom({ bays, boardMm, visibleBoards, spaceMm, cartBoardMm }, tokens),
    [bays, boardMm, visibleBoards, spaceMm, cartBoardMm],
  )
  const [shelves, shelvesModel] = useViewModel(createShelves)
  const [undo, undoModel] = useViewModel(createUndo)
  const [catalogView, catalogModel] = useViewModel(createCatalog)
  const [settings, settingsModel] = useViewModel(createSettingsViewModel)
  const [engine, setEngine] = useState<Engine | null>(null)
  const [webGl] = useState(findWebGl)
  const canDraw = webGl !== 'none'
  const [isLost, setIsLost] = useState(false)
  const settledRatio = useSettledRatio(Math.min(MAX_PIXEL_RATIO, screen.ratio))
  const { announcement, announce, explainReturn } = useAnnouncements(view)
  const world = useRef<HTMLElement>(null)
  const focus = useFocus(engine, view, world)
  const openBook = useOpenBook(engine)
  const cratedBook = useCratedBook(engine)
  const shownView = openBook.shown
  /** The book in front of the reader, from a shelf or from the crate. */
  const shown = shownView?.book ?? cratedBook.shown
  const catalog = useCatalog({ engine, view, catalog: catalogView, model: catalogModel, undo, undoModel }, focus)
  /** The labels that the user types on, also on their way back. */
  const [labelCount, setLabelCount] = useState(0)
  /** The shelves leave after the open book, the labels, and the card of the catalog are back at their places. */
  const isRoomBusy = shown !== null || labelCount > 0 || catalog.isCardThere
  const { card, cardModel, desk } = useDesk({
    isRoomBusy,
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
  // The card of the catalog goes back into its drawer. The text on it stays in its view model.
  if (catalog.isOpen && (isOut || desk.view !== 'library')) catalog.close()
  const page = useRef<PageHandle>(null)
  const { actions: labelActions, ...labels } = useLabels(shelves, shelvesModel)
  const slip = useSlip({ catalog, undo, undoModel, shelves, shelvesModel, book: openBook.view, bookModel: openBook.model, labels }, isOut, desk.view !== 'library', announce)
  useBookNews(openBook.view, announce)
  /** @param isKey the Escape key closes one thing after the other */
  const closeBook = (isKey = false) => {
    if (page.current?.dismiss(isKey)) return
    page.current?.paint()
    openBook.close()
    cratedBook.close()
  }

  // The empty room is there before the fonts and the library.
  const [hasFonts, setHasFonts] = useState(false)
  useEffect(() => {
    void fonts.then(() => {
      setHasFonts(true)
    })
  }, [])
  const [isShown, setIsShown] = useState(false)
  const [isSwitching, setIsSwitching] = useState(false)
  const isReady = hasFonts && (isShown || !canDraw) && view.isLoaded
  const { isOpen, isLifted } = useShutter({
    engine, hasScene: canDraw && !isLost, isShown, hasFonts,
    isSessionKnown: card.phase !== 'UNKNOWN', hasLibrary: view.isLoaded, isWithoutBooks: isOut || !!view.failure,
  })

  const crated = crateView.books
  // The state goes to the engine before the browser draws. The order matters: the pictures need the density.
  useLayoutEffect(() => {
    if (hasFonts) engine?.setPixelRatio(settledRatio)
  }, [engine, hasFonts, settledRatio])
  useLayoutEffect(() => {
    if (isReady) engine?.arrange(view, crated)
  }, [engine, isReady, view, crated])
  useLayoutEffect(() => {
    if (isOut && !isRoomBusy) engine?.setAway(true)
    else if (!isOut && isReady) engine?.setAway(false)
  }, [engine, isOut, isRoomBusy, isReady])
  useLayoutEffect(() => {
    engine?.look(desk.view)
  }, [engine, desk.view])
  useSession({ card, cardModel, failure: view.failure ?? null, announce, onSignedIn: focus.focusRoom })
  const { setIsReading } = openBook
  const isClosing = shownView ? openBook.isClosing : cratedBook.isClosing
  /** The element that had the focus when the book started to return. */
  const focusAtClose = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (isClosing) focusAtClose.current = document.activeElement
  }, [isClosing])
  const { onReturned, onLanded, onLabelClosed, onDrawerFree } = useLatest({
    onLabelClosed: focus.giveBack,
    onReturned: (itemId: string) => {
      openBook.forget()
      cratedBook.forget()
      if (cratedBook.shown) {
        focus.giveBack(`crate-book ${itemId}`)
        return
      }
      // The mirror is active again after the next render. The user can already be in a label or on the slip then.
      focus.giveBackToBook(itemId, focusAtClose.current)
    },
    onLanded: (itemId: string) => {
      focus.offerFocus(itemId)
    },
    onDrawerFree: catalog.onDrawerFree,
  })
  useEffect(() => {
    engine?.listen({
      onRead: setIsReading,
      onReturned,
      onLanded,
      onDrawerFree,
      onSwitch: setIsSwitching,
      onShown: () => {
        setIsShown(true)
      },
    })
  }, [engine, onReturned, onLanded, onDrawerFree, setIsReading])

  useEffect(startAudio, [])
  useLayoutEffect(() => chooseReducedMotion({ REDUCED: true, FULL: false }[settings.motion] ?? null), [settings.motion])
  useEffect(() => {
    void setSoundOn(settings.isSoundOn)
  }, [settings.isSoundOn])
  useEffect(() => forgetOldCarets(), [])
  useEffect(() => (isOpen ? prepareAudio() : undefined), [isOpen, settings.isSoundOn])
  useNotices(engine, view, model)

  // The objects of the room. The shelves move without React, and only a new stop renders their values.
  const [, refresh] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    engine?.listenToShelves(refresh)
  }, [engine])
  // One paper at a time is in front of the reader.
  const openOnly = (itemId: string) => {
    catalog.close()
    if (catalog.added?.itemIds.includes(itemId)) catalog.forgetAdded()
    openBook.open(itemId)
  }
  const isAtDesk = desk.view !== 'library'
  const { isDusterInHand } = view
  const crate = useCrate({
    engine, view: crateView, model: crateModel, announce, focusItem: focus.focusItem,
    isElsewhere: isRoomBusy || catalog.isCardOut || isDusterInHand || !!view.heldItemId || isAtDesk || isOut,
    lift: (itemId) => {
      model.pickUp(itemId)
      focus.focusRoom()
    },
    read: (itemId) => {
      catalog.close()
      cratedBook.open(itemId)
    },
  })
  const isCrated = (itemId: string) => crateView.books.some(({ book }) => book.itemId === itemId)
  const catalogLabelActions: LabelActions = {
    ...labelActions,
    edit: (shelfId) => {
      catalog.close()
      labelActions.edit(shelfId)
    },
    add: () => {
      catalog.close()
      labelActions.add()
    },
  }
  const state: RoomState = {
    engine, view, model, settings, settingsModel, shelves, labelActions: catalogLabelActions, catalog: catalog.drawerState, undo, undoModel, crate, desk, isReady, announce, refresh, focusItem: focus.focusItem, lastFocusedId: focus.lastFocusedId,
  }
  const items = describeItems(state).filter((item) => !isAtDesk || isDeskItem(item.name))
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
    if (engine) updateBodies(engine.objects, state)
  })

  /** The hand gives a book back to the place where it took it. */
  const putBack = () => {
    const { heldItemId: itemId } = view
    model.putBack()
    if (itemId && isCrated(itemId)) {
      announce(`${crateView.books.find(({ book }) => book.itemId === itemId)?.book.title ?? ''} is back in the crate.`)
      focus.giveBack(`crate-book ${itemId}`)
    }
  }
  const drop = () => {
    // The pointer can have carried the book to a place after the last render. The cart says why it refuses a book.
    const { hasTarget, isRefused } = model.getSnapshot()
    if (hasTarget || isRefused) model.drop()
    else putBack()
  }
  /** The book goes from the hand into the crate. It stays there until the reader takes it out or lets it fall. */
  const giveAway = (itemId: string) => {
    const next = findNeighbor(view, itemId, 'right') ?? findNeighbor(view, itemId, 'left')
    if (isCrated(itemId)) {
      putBack()
      return
    }
    const title = findBook(view, itemId)?.placed.book.title ?? engine?.field.bookOf(itemId)?.title ?? ''
    crateModel.put(itemId)
    const { notice } = crateModel.getSnapshot()
    if (notice?.kind === 'NO_SPACE') {
      crateModel.dismissNotice()
      engine?.objects.crate.shake()
      explainReturn(notice.text)
      model.putBack()
      return
    }
    announce(`${title} is in the crate.`)
    if (next !== null) focus.focusBook(next)
    else focus.giveBack(`crate-book ${itemId}`)
  }
  const { onDuster } = useLatest({
    // The duster goes over the front of the shelves, where the card stands.
    onDuster: () => {
      catalog.close()
    },
  })
  useEffect(() => {
    if (isDusterInHand) onDuster()
  }, [isDusterInHand, onDuster])
  // Nothing stays in the hand of a reader who left.
  useEffect(() => {
    if (isOut && isDusterInHand) hangDuster({ model, focusItem: () => undefined })
  }, [isOut, isDusterInHand, model])
  const isHeld = !!view.heldItemId
  const isBusy = shown !== null || isDusterInHand || isHeld
  const pointer = usePointer(engine, world, { isReading: shown !== null, isDusterInHand, isHeld, hasTarget: view.hasTarget, isAtDesk }, {
    leaveDesk: desk.leave,
    open: (itemId) => {
      if (isCrated(itemId)) crate.raise(itemId)
      else openOnly(itemId)
    },
    closeBook,
    leave: () => {
      crate.close()
      catalog.close()
    },
    pickUp: (itemId) => {
      if (isCrated(itemId)) crate.lift(itemId)
      else model.pickUp(itemId)
    },
    carryOver: (rowId, board, offsetMm) => {
      model.carryOver(rowId, board, offsetMm)
    },
    carryAway: () => {
      model.carryAway()
    },
    drop,
    fits: (itemId) => isCrated(itemId) || crateModel.fits(itemId),
    give: giveAway,
    putBack,
    putDuster: (point) => {
      putDuster(state, point)
    },
  })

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
  const escape = (): boolean => {
    if (isAtDesk) {
      if (!desk.isDrawerOpen && card.form && !isOut) cardModel.closeForm()
      else desk.leave()
    } else if (shelves.draft && !shown) shelvesModel.cancelLabel()
    else if (shown) closeBook(true)
    else if (isHeld) {
      pointer?.cancel()
      putBack()
    } else if (isDusterInHand) hangDuster({ model, focusItem: focus.focusItem })
    else if (closeCrate()) return true
    else if (catalog.isCardOut) catalog.back(true)
    else return false
    return true
  }
  const carries: Record<string, () => void> = {
    ArrowLeft: () => { model.carryLeft() },
    ArrowRight: () => { model.carryRight() },
    ArrowUp: () => { model.carryUp() },
    ArrowDown: () => { model.carryDown() },
    Enter: drop,
    ' ': drop,
    Delete: () => { if (view.heldItemId) giveAway(view.heldItemId) },
    Backspace: () => { if (view.heldItemId) giveAway(view.heldItemId) },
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
  useKeys((key) => {
    if (!isOpen) return false
    if (key === 'Escape') return escape()
    if (shown || isAtDesk) return false
    // The pointer carries its book itself. The page keys then move the boards under it.
    if (isHeld && !pointer?.isDragging) {
      carries[key]?.()
      return key in carries
    }
    if (key !== 'PageDown' && key !== 'PageUp') return false
    turnPage(key === 'PageDown' ? 1 : -1)
    return true
  })

  const hasScene = canDraw && !isLost
  const framing = frameRoom(screen.width, screen.height, room, tokens)
  const front = crateFront(room)
  // The card of a list makes way for its books.
  const targetBay = engine?.plan.sections.find(({ row }) => row.id === catalog.listTarget)?.bay
  const target = targetBay === undefined ? room.cart : room.bays[targetBay]
  const listTarget = catalog.listTarget === null || !target ? null : (target.left + target.right) / 2
  const slipPlace = {
    bookRight: null as number | null,
    crate: hasScene ? placeOnWindow(framing, front.box, front.z) : null,
    canPan: framing.stops.length > 1,
  }
  const raised = crate.books.find(({ book }) => book.itemId === crate.raisedId)
  const highest = Math.max(0, ...crate.books.map(({ book }) => book.heightMm), (raised?.book.heightMm ?? 0) + 60)
  const strip = stripRect(screen.width, screen.height, hasScene ? placeOnWindow(framing, { ...front.box, top: Math.max(front.box.top, front.box.bottom + highest) }, front.z, engine?.rig.targetX) : null)
  const deskPlan = planDesk(framing, tokens)
  const spread = shown && hasScene ? spreadOf(shown, screen.width, screen.height) : null
  if (spread && shown) slipPlace.bookRight = spread.x + pagesOf(shown).width * spread.scale
  return (
    <main className="world" ref={world} tabIndex={-1} inert={!isOpen}>
      <h1 className="visually-hidden">Art Library</h1>
      <p className="visually-hidden" aria-live="polite">
        <span key={announcement.number}>{isLifted ? announcement.text : ''}</span>
      </p>
      {canDraw && (
        <Stage
          engine={engine}
          room={room}
          isSlow={webGl === 'processor'}
          maxPixelRatio={Math.min(MAX_PIXEL_RATIO, screen.ratio)}
          isShown={isShown}
          onEngine={setEngine}
          onLost={setIsLost}
        />
      )}
      <Mirror
        view={view}
        items={items}
        tabStops={focus.tabStops}
        isInert={shown !== null}
        isVisible={!hasScene}
        isAtDesk={isAtDesk}
        isClosed={isOut || isSwitching}
        awayId={shown?.itemId ?? null}
        onOpen={(itemId) => {
          if (!isBusy) openOnly(itemId)
        }}
        onLift={(itemId) => {
          if (isBusy) return
          model.pickUp(itemId)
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
      <ReaderCard isRoomOpen={isOpen} engine={hasScene ? engine : null} plan={deskPlan} card={card} model={cardModel} desk={desk} announce={announce} />
      <DrawerList engine={hasScene ? engine : null} plan={deskPlan} desk={desk} settings={settings} onMotion={(motion) => { settingsModel.setMotion(motion) }} />
      {shownView && shown && (
        <Page
          key={shown.itemId}
          ref={page}
          engine={engine}
          book={shown}
          view={shownView}
          isClosing={isClosing}
          model={openBook.model}
          spread={spread}
          pixelRatio={settledRatio}
          isReading={openBook.isReading}
          onClose={() => {
            page.current?.paint()
            openBook.close()
          }}
        />
      )}
      {cratedBook.shown && !shownView && (
        <ReadOnlyPage
          key={cratedBook.shown.itemId}
          ref={page}
          engine={engine}
          book={cratedBook.shown}
          privateNotes={crateView.books.find(({ book }) => book.itemId === cratedBook.shown?.itemId)?.privateNotes ?? null}
          sign="Give away"
          label={`${cratedBook.shown.title}, in the crate “Give away”`}
          isClosing={isClosing}
          spread={spread}
          pixelRatio={settledRatio}
          isReading={openBook.isReading}
          onClose={() => {
            page.current?.paint()
            cratedBook.close()
          }}
        />
      )}
      <LabelEditor
        engine={hasScene ? engine : null}
        shelves={shelves}
        model={shelvesModel}
        screen={screen}
        isAway={isOut || isAtDesk || !isReady}
        onClosed={onLabelClosed}
        onCount={setLabelCount}
      />
      <CatalogCard
        engine={hasScene ? engine : null}
        catalog={catalog}
        view={catalogView}
        model={catalogModel}
        shelves={shelves}
        place={placeCard(framing, room, catalog.drawer, listTarget)}
        onShowBook={(itemId) => {
          catalog.close()
          if (isCrated(itemId)) {
            engine?.revealCrate()
            crate.raise(itemId)
            focus.giveBack(`crate-book ${itemId}`)
            return
          }
          engine?.reveal(itemId)
          focus.focusBook(itemId)
        }}
      />
      <CrateStrip engine={hasScene ? engine : null} crate={crate} rect={strip} onClose={closeCrate} />
      <UndoSlip
        engine={hasScene ? engine : null}
        // At the desk, the slip waits below the window. Its time goes on.
        note={isAtDesk || isOut ? null : slip.note}
        rect={slipRect(screen.width, screen.height, slipPlace)}
        onUndo={slip.undo}
        onStill={slip.setIsStill}
        onLeave={slip.leave}
      />
    </main>
  )
}
