import { createBookcaseViewModel, createOpenBookViewModel, type BookView, type RowView } from 'art-library-client'
import { AnimatePresence, motion, useTransform } from 'motion/react'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties } from 'react'
import { BookRow, type BoardWindow } from '../bookcase/BookRow.tsx'
import { Cart } from '../cart/Cart.tsx'
import { tokens } from '../design/design.ts'
import { seconds } from '../design/motion.ts'
import { Duster } from '../duster/Duster.tsx'
import { gateway } from '../gateway.ts'
import { CarriedBook } from '../hand/CarriedBook.tsx'
import { OpenBook } from '../open-book/OpenBook.tsx'
import { playSound } from '../sound/player.ts'
import { Bell } from '../sound/Bell.tsx'
import { useViewModel } from '../useViewModel.ts'
import { Bookcase } from './Bookcase.tsx'
import { findTabStop, useStableIds } from './books.ts'
import { computeGeometry, MAX_CART_BOARDS } from './geometry.ts'
import { Lamp, PinnedNote } from './Lamp.tsx'
import { CART, findSpot, placeSections, toScreen, type Scene, type Spot } from './rows.ts'
import { RoomMotionContext } from './roomMotion.ts'
import { useAnnouncements } from './useAnnouncements.ts'
import { useBookActions } from './useBookActions.ts'
import { useCarried } from './useCarried.ts'
import { useDrag } from './useDrag.ts'
import { useDusterControl } from './useDusterControl.ts'
import { useRoomKeys } from './useRoomKeys.ts'
import { useRoomMotionSource } from './useRoomMotion.ts'
import { useViewport } from './useViewport.ts'
import './room.css'

const createBookcase = () => createBookcaseViewModel(gateway)
const createOpenBook = () => createOpenBookViewModel(gateway)

/** The boards have at least this height, so a library of small books doesn't have large books. */
const MIN_TALLEST_MM = 230

const BELL_BELOW_HOOK_MM = 230

export function Room() {
  const viewport = useViewport()
  const [view, model] = useViewModel(createBookcase)
  const [openView, openModel] = useViewModel(createOpenBook)

  const tallest = Math.max(MIN_TALLEST_MM, view.tallestMm)
  const geometry = useMemo(
    () => computeGeometry(viewport.width, viewport.height, tallest, tokens),
    [viewport.width, viewport.height, tallest],
  )
  const { mm } = geometry
  const { sections, ends } = useMemo(() => placeSections(view.shelves, geometry.bays), [view.shelves, geometry.bays])
  const rows = Math.max(geometry.visibleRows, ...ends)
  const scene: Scene = { geometry, tokens, sections, view }

  useEffect(() => {
    model.resize(geometry.bayWidth / geometry.mm, tokens['size.cart-board'])
  }, [model, geometry])

  const { motion: roomMotion, swingLamp } = useRoomMotionSource(geometry)
  const lightX = useTransform(() => roomMotion.shadow.get() * -2.2 + roomMotion.cameraX.get() * 0.8)

  const bookcaseScroller = useRef<HTMLDivElement>(null)
  const cartScroller = useRef<HTMLDivElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const dusterHandle = useRef<HTMLButtonElement>(null)
  const [scroll, setScroll] = useState(0)
  const [cartScroll, setCartScroll] = useState(0)
  const onScroll = useCallback(() => {
    setScroll(bookcaseScroller.current?.scrollTop ?? 0)
    setCartScroll(cartScroller.current?.scrollTop ?? 0)
  }, [])
  const window = windowAt(scroll, geometry.opening.height, geometry.rowHeight)
  const cartWindow = windowAt(cartScroll, MAX_CART_BOARDS * geometry.rowHeight, geometry.rowHeight)
  const getScrolls = () => ({
    bookcase: bookcaseScroller.current?.scrollTop ?? 0,
    cart: cartScroller.current?.scrollTop ?? 0,
  })
  const revealBoard = (spot: Spot) => {
    const scroller = spot.area === 'cart' ? cartScroller.current : bookcaseScroller.current
    if (!scroller) return
    const top = spot.y - geometry.rowHeight
    const bottom = spot.y + (tokens['size.plank'] + tokens['size.setback']) * mm
    if (top < scroller.scrollTop) scroller.scrollTo({ top })
    else if (bottom > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTo({ top: bottom - scroller.clientHeight })
    }
    // The boards at the new position must be in the DOM with the next render, not after the scroll event.
    onScroll()
  }

  const { carried, landing, land, takeInHand, finish } = useCarried(scene)
  const { announcement, announce } = useAnnouncements(scene)

  // The open book stays on the screen until it is back on the shelf.
  const [shown, setShown] = useState<BookView | null>(null)
  if (openView.book && openView.book !== shown) setShown(openView.book)
  const isReading = openView.book !== null
  const isBusy = shown !== null || view.isDusterInHand || view.heldItemId !== null

  const drag = useDrag({
    scene,
    model,
    getScrolls,
    scrollBookcase: (distance) => {
      bookcaseScroller.current?.scrollBy({ top: distance })
    },
    onClick: (itemId) => {
      openModel.pullOut(itemId)
    },
    onLift: takeInHand,
  })

  const { actions, focusedIds, focusedId, requestFocus } = useBookActions({
    scene,
    room,
    isBusy,
    revealBoard,
    onOpen: (itemId) => {
      openModel.pullOut(itemId)
    },
    onLift: (itemId) => {
      takeInHand(itemId)
      model.pickUp(itemId)
    },
    onPress: drag.startPress,
  })

  const duster = useDusterControl({
    scene,
    model,
    scroll,
    getScrolls,
    revealBoard,
    handle: dusterHandle,
    focusedIds,
    announce,
  })

  const closeBook = () => {
    openModel.putBack()
  }
  useRoomKeys({
    view,
    model,
    isReading,
    isDragging: drag.isDragging,
    onCloseBook: closeBook,
    onCancelDrag: drag.cancelDrag,
    onHangDuster: duster.hang,
  })

  // The keyboard can carry a book to a board that isn't visible.
  const heldSpot = view.heldItemId ? findSpot(scene, view.heldItemId) : null
  const hoverY = drag.isDragging ? undefined : heldSpot?.y
  const revealHeld = useEffectEvent(() => {
    if (heldSpot) revealBoard(heldSpot)
  })
  useEffect(() => {
    if (hoverY !== undefined) revealHeld()
  }, [hoverY])

  const isCartNotice = view.notice?.isFromCart === true
  useEffect(() => {
    if (!isCartNotice) return
    const timer = setTimeout(() => {
      model.dismissNotice()
    }, tokens['motion.sign'])
    return () => {
      clearTimeout(timer)
    }
  }, [isCartNotice, model])
  const refusal = view.isRefused || isCartNotice ? 'You have read this book. It stays in the library.' : null
  const note = view.failure
    ? `${view.failure} Pull the lamp cord to try again.`
    : view.notice && !isCartNotice
      ? view.notice.text
      : null

  const awayIds = useStableIds([...carried.map((each) => each.book.itemId), ...(shown ? [shown.itemId] : [])])
  const has = (row: RowView, itemId: string | undefined) => row.books.some(({ book }) => book.itemId === itemId)
  const rowProps = (row: RowView, start: number, near: BoardWindow, left: number) => ({
    row,
    start,
    ...clip(near, start, row.boards),
    pinnedId: focusedId !== null && has(row, focusedId) ? focusedId : null,
    labelEvery: geometry.visibleRows,
    cameraX: geometry.camera.x - left,
    lampX: geometry.lampX - left,
    rowHeight: geometry.rowHeight,
    scale: mm,
    awayIds,
    openId: shown && has(row, shown.itemId) ? shown.itemId : null,
    tabStop: findTabStop(row.books, focusedIds[row.id]),
    landing: landing && has(row, landing.itemId) ? landing : null,
    actions,
  })

  const isLit = view.isLoaded && !view.failure
  return (
    <RoomMotionContext value={roomMotion}>
    <main
      ref={room}
      className="room"
      data-scale
      tabIndex={-1}
      data-busy={drag.isDragging || view.isDusterInHand}
      style={{ '--mm': `${String(mm)}px`, '--lamp-x': `${String(geometry.lampX)}px` } as CSSProperties}
      onPointerDownCapture={duster.onRoomPress}
      onPointerUpCapture={duster.onRoomRelease}
    >
      <h1 className="visually-hidden">Art Library</h1>
      <p id="book-help" className="visually-hidden">
        Enter opens the book. Space lifts it, the arrow keys carry it, Space puts it down, and Escape puts it back.
      </p>
      <p className="visually-hidden" aria-live="polite">
        <span key={announcement.number}>{announcement.text}</span>
      </p>

      <div className="room-objects" inert={isReading}>
        <div className="wall" />
        <div className="floor" />
        <Bookcase
          geometry={geometry}
          ends={ends}
          rows={rows}
          hasDoors={view.isLoaded}
          scroll={scroll}
          window={{ first: window.first, last: Math.min(rows - 1, window.last) }}
          scroller={bookcaseScroller}
          onScroll={onScroll}
        >
          {sections.map(({ row, bay, start }, index) => (
            <BookRow
              key={row.id}
              {...rowProps(row, start, window, geometry.opening.left + geometry.bayLeft(bay))}
              label={`${row.name}, ${String(row.books.length)} books`}
              left={geometry.bayLeft(bay)}
              seed={index * 5 + 1}
              width={geometry.bayWidth}
              tidyUp={view.lastTidyUp?.shelfId === row.id ? view.lastTidyUp.number : 0}
              sign={row.name}
              isAimed={view.dustedShelfId === row.id}
            />
          ))}
        </Bookcase>

        <Cart row={view.cart} geometry={geometry} refusal={refusal} scroller={cartScroller} onScroll={onScroll}>
          <div className="bookcase-content" style={{ height: view.cart.boards * geometry.rowHeight }}>
            <BookRow
              key={CART}
              {...rowProps(view.cart, 0, cartWindow, geometry.cart.boardLeft)}
              label={`Wishlist cart, ${String(view.cart.books.length)} books`}
              left={0}
              seed={17}
              width={geometry.cart.width - 2 * tokens['size.cart-post'] * mm}
              tidyUp={0}
              sign={null}
            />
          </div>
        </Cart>

        <Lamp
          x={geometry.lampX}
          scale={mm}
          isLit={isLit}
          failure={view.failure ?? null}
          onPull={() => {
            swingLamp()
            playSound('cord')
            model.reload()
          }}
        />
        <AnimatePresence>{note && <PinnedNote key={note} x={geometry.lampX} text={note} />}</AnimatePresence>
        <Bell x={geometry.duster.x} y={geometry.duster.y + BELL_BELOW_HOOK_MM * mm} />
        <Duster
          geometry={geometry}
          isInHand={view.isDusterInHand}
          shelf={duster.shelf}
          sweep={duster.sweep}
          handle={dusterHandle}
          onTake={duster.take}
          onSort={duster.sort}
          onHang={duster.hang}
          onNextShelf={duster.aimNext}
        />
      </div>

      <motion.div
        className="light light-reading"
        initial={false}
        animate={{ opacity: isReading ? 1 : 0 }}
        transition={{ duration: seconds('motion.light') }}
      />

      {carried.map((each) => {
        const { number, book, from } = each
        const isHeld = view.heldItemId === book.itemId
        return (
          <CarriedBook
            key={number}
            book={book}
            geometry={geometry}
            goal={!isHeld ? 'land' : drag.isDragging ? 'follow' : 'hover'}
            grip={drag.grip}
            from={from}
            spot={findSpot(scene, book.itemId)}
            toPoint={(spot) => toScreen(scene, spot, getScrolls())}
            scroll={scroll}
            isRefused={isHeld && view.isRefused}
            onLanded={() => {
              finish(each)
              requestFocus(book.itemId, 'unless-elsewhere')
            }}
          />
        )
      })}

      {shown && (
        <OpenBook
          key={shown.itemId}
          book={shown}
          geometry={geometry}
          isOpen={isReading}
          getPlace={() => {
            const spot = findSpot(scene, shown.itemId)
            return spot ? toScreen(scene, spot, getScrolls()) : { x: geometry.width / 2, y: geometry.height * 2 }
          }}
          onClose={closeBook}
          onReturned={() => {
            land(shown.itemId)
            setShown(null)
            requestFocus(shown.itemId, 'always')
          }}
        />
      )}

      <motion.div className="light light-lamp" style={{ x: lightX }} />
      <motion.div className="light light-glow" style={{ x: lightX }} />
      <motion.div
        className="light light-off"
        initial={{ opacity: 1 }}
        animate={{ opacity: isLit ? [1, 0.25, 0.7, 0] : 1 }}
        transition={{ duration: seconds('motion.light'), times: isLit ? [0, 0.22, 0.4, 1] : [0] }}
      />
    </main>
    </RoomMotionContext>
  )
}

/** The boards in the view, and one more at each end for a fast scroll. */
function windowAt(scroll: number, height: number, rowHeight: number): BoardWindow {
  return {
    first: Math.max(0, Math.floor(scroll / rowHeight) - 1),
    last: Math.ceil((scroll + height) / rowHeight),
  }
}

/** The part of the window in one row. It is the same value for all rows outside, so they don't render again. */
function clip(window: BoardWindow, start: number, boards: number): { firstBoard: number; lastBoard: number } {
  const firstBoard = Math.max(0, window.first - start)
  const lastBoard = Math.min(boards - 1, window.last - start)
  return firstBoard <= lastBoard ? { firstBoard, lastBoard } : { firstBoard: 0, lastBoard: -1 }
}
