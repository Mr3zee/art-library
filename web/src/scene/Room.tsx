import {
  createBookcaseViewModel,
  createOpenBookViewModel,
  type BookView,
} from 'art-library-client'
import { AnimatePresence, motion } from 'motion/react'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { BookRow, type Landing } from '../bookcase/BookRow.tsx'
import { Cart } from '../cart/Cart.tsx'
import { tokens } from '../design/design.ts'
import { seconds } from '../design/motion.ts'
import { Duster } from '../duster/Duster.tsx'
import { gateway } from '../gateway.ts'
import { CarriedBook, type Goal } from '../hand/CarriedBook.tsx'
import { OpenBook } from '../open-book/OpenBook.tsx'
import { useLatest } from '../useLatest.ts'
import { useViewModel } from '../useViewModel.ts'
import { computeGeometry, type Rect } from './geometry.ts'
import { Lamp, PinnedNote } from './Lamp.tsx'
import { findMoved, findNeighbor, findTabStop, useStableIds, type Step } from './books.ts'
import { CART, findSpot, locate, placeSections, toScreen, type Scene, type Spot } from './rows.ts'
import { ScrollSlider } from './ScrollSlider.tsx'
import { useDrag } from './useDrag.ts'
import { useViewport } from './useViewport.ts'
import './room.css'

const createBookcase = () => createBookcaseViewModel(gateway)
const createOpenBook = () => createOpenBookViewModel(gateway)

/** The boards have at least this height, so a library of small books doesn't have large books. */
const MIN_TALLEST_MM = 230

const STEPS: Record<string, Step> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Home: 'home',
  End: 'end',
}

/** A book between two places: in the hand, or on its way to a place. */
interface Carried {
  number: number
  book: BookView
  from: Spot
}

export function Room() {
  const viewport = useViewport()
  const [view, model] = useViewModel(createBookcase)
  const [openView, openModel] = useViewModel(createOpenBook)

  const tallest = Math.max(MIN_TALLEST_MM, view.tallestMm)
  const geometry = useMemo(
    () => computeGeometry(viewport.width, viewport.height, tallest, tokens),
    [viewport.width, viewport.height, tallest],
  )
  const { mm, opening, bookcase, camera, cart } = geometry
  const { sections, ends } = useMemo(() => placeSections(view.shelves, geometry.bays), [view.shelves, geometry.bays])
  const scene: Scene = { geometry, tokens, sections, view }
  const rows = Math.max(geometry.visibleRows, ...ends)

  useEffect(() => {
    model.resize(geometry.bayWidth / geometry.mm, tokens['size.cart-board'])
  }, [model, geometry])

  const bookcaseScroller = useRef<HTMLDivElement>(null)
  const cartScroller = useRef<HTMLDivElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const duster = useRef<HTMLButtonElement>(null)
  const getScrolls = () => ({
    bookcase: bookcaseScroller.current?.scrollTop ?? 0,
    cart: cartScroller.current?.scrollTop ?? 0,
  })

  const [carried, setCarried] = useState<Carried[]>([])
  const [landing, setLanding] = useState<Landing | null>(null)
  const [focusedIds, setFocusedIds] = useState<Record<string, string>>({})
  const [shown, setShown] = useState<BookView | null>(null)
  const [sweep, setSweep] = useState<{ number: number; rect: Rect } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [scroll, setScroll] = useState(0)
  const [focusRequest, setFocusRequest] = useState<{ itemId: string } | null>(null)
  const focusAfterLanding = useRef<string | null>(null)

  // The book stays on the screen until it is back on the shelf.
  if (openView.book && openView.book !== shown) setShown(openView.book)

  // A book that changed its row without a hand flies to its place, for example after a rejected move.
  const [lastView, setLastView] = useState(view)
  if (lastView !== view) {
    setLastView(view)
    const flights = findMoved({ ...scene, view: lastView, sections: placeSections(lastView.shelves, geometry.bays).sections }, scene)
      .filter(({ book }) => carried.every((each) => each.book.itemId !== book.itemId))
    if (flights.length > 0) {
      const number = nextNumber(carried)
      setCarried([...carried, ...flights.map((flight, index) => ({ ...flight, number: number + index }))])
    }
  }

  const takeInHand = (itemId: string) => {
    const spot = findSpot(scene, itemId)
    if (!spot) return
    setCarried((all) => [
      ...all.filter((each) => each.book.itemId !== itemId),
      { number: nextNumber(all), book: spot.placed.book, from: spot },
    ])
  }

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

  const isReading = openView.book !== null
  const isBusy = shown !== null || view.isDusterInHand || view.heldItemId !== null

  const focusBook = (itemId: string) => {
    room.current?.querySelector<HTMLElement>(selectorOf(itemId))?.focus({ preventScroll: true })
  }

  // The book is on the shelf again after the render that sets the request.
  useEffect(() => {
    if (!focusRequest) return
    room.current?.querySelector<HTMLElement>(selectorOf(focusRequest.itemId))?.focus({ preventScroll: true })
  }, [focusRequest])

  const revealBoard = (spot: Spot) => {
    const scroller = spot.area === 'cart' ? cartScroller.current : bookcaseScroller.current
    if (!scroller) return
    const top = spot.y - geometry.rowHeight
    if (top < scroller.scrollTop) scroller.scrollTo({ top })
    else if (spot.y + 30 * mm > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTo({ top: spot.y + 30 * mm - scroller.clientHeight })
    }
  }

  // Keyboard on a book.
  const onKey = (event: KeyboardEvent<HTMLElement>, itemId: string) => {
    const step = STEPS[event.key]
    if (event.key === 'Enter') openModel.pullOut(itemId)
    else if (event.key === ' ' || event.key === 'm') {
      takeInHand(itemId)
      focusAfterLanding.current = itemId
      model.pickUp(itemId)
      room.current?.focus({ preventScroll: true })
    } else if (step) {
      const next = findNeighbor(scene, itemId, step)
      if (next) {
        const spot = findSpot(scene, next)
        if (spot) revealBoard(spot)
        focusBook(next)
      }
    } else return
    event.preventDefault()
    // The same key press must not reach the listener for the book in the hand.
    event.stopPropagation()
  }
  const onPress = (event: PointerEvent<HTMLElement>, itemId: string) => {
    if (!isBusy) drag.startPress(event, itemId)
  }
  const onFocus = (itemId: string) => {
    const row = findSpot(scene, itemId)?.row
    if (row && focusedIds[row.id] !== itemId) setFocusedIds({ ...focusedIds, [row.id]: itemId })
  }
  const actions = useLatest({ onKey, onPress, onFocus })

  // Keyboard with a book in the hand, and Escape.
  const onRoomKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      if (isReading) closeBook()
      else if (view.heldItemId) {
        drag.cancelDrag()
        model.putBack()
      } else if (view.isDusterInHand) hangDuster()
      else return
      event.preventDefault()
      return
    }
    if (!view.heldItemId || drag.isDragging) return
    if (event.key === 'ArrowLeft') model.carryLeft()
    else if (event.key === 'ArrowRight') model.carryRight()
    else if (event.key === 'ArrowUp') model.carryUp()
    else if (event.key === 'ArrowDown') model.carryDown()
    else if (event.key === 'Enter' || event.key === ' ') model.drop()
    else if (event.key !== 'Tab') return
    event.preventDefault()
  }

  const closeBook = () => {
    openModel.putBack()
  }
  const onReturned = () => {
    if (!shown) return
    setLanding({ itemId: shown.itemId, number: (landing?.number ?? 0) + 1 })
    setShown(null)
    setFocusRequest({ itemId: shown.itemId })
  }

  // The duster.
  const dusterPress = useRef<{ x: number; y: number } | null>(null)
  const hangDuster = () => {
    model.hangDuster()
    requestAnimationFrame(() => duster.current?.focus({ preventScroll: true }))
  }
  const takeDuster = (event: PointerEvent | null) => {
    model.takeDuster()
    dusterPress.current = event && { x: event.clientX, y: event.clientY }
    if (event) return
    const first = sections.find(({ row }) => Object.values(focusedIds).some((id) => row.books.some((each) => each.book.itemId === id)))
    aimDuster((first ?? sections[0])?.row.id)
  }
  const aimDuster = (shelfId: string | undefined) => {
    const section = sections.find(({ row }) => row.id === shelfId)
    if (!section) return
    revealBoard({ area: 'bookcase', x: 0, y: (section.start + 1) * geometry.rowHeight })
    model.aimDuster(section.row.id)
  }
  const shelfRect = (shelfId: string): (Rect & { id: string; name: string }) | null => {
    const section = sections.find(({ row }) => row.id === shelfId)
    if (!section) return null
    return {
      id: shelfId,
      name: section.row.name,
      left: opening.left + geometry.bayLeft(section.bay),
      top: opening.top + section.start * geometry.rowHeight - scroll,
      width: geometry.bayWidth,
      height: section.row.boards * geometry.rowHeight,
    }
  }
  const tidyUp = (sort: string) => {
    const shelf = view.dustedShelfId && shelfRect(view.dustedShelfId)
    if (shelf) setSweep({ number: (sweep?.number ?? 0) + 1, rect: { ...shelf, height: geometry.rowHeight } })
    model.tidyUp(sort)
    setAnnouncement(shelf ? `${shelf.name} is tidy.` : '')
    requestAnimationFrame(() => duster.current?.focus({ preventScroll: true }))
  }

  /** The user can also drag the duster from its hook to a shelf. */
  const onRoomRelease = (event: PointerEvent<HTMLElement>) => {
    const start = dusterPress.current
    dusterPress.current = null
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 40) onRoomPress(event)
  }
  /** With the duster in the hand, a press selects a shelf, or hangs the duster on its hook. */
  const onRoomPress = (event: PointerEvent<HTMLElement>) => {
    if (!view.isDusterInHand || (event.target as Element).closest('.duster-tags')) return
    const hit = locate(scene, event.clientX, event.clientY, getScrolls())
    if (hit && hit.rowId !== CART) aimDuster(hit.rowId)
    else hangDuster()
  }

  // The text for a screen reader while the keyboard or the pointer moves a book.
  const held = view.heldItemId ? findSpot(scene, view.heldItemId) : null
  const heldText = view.isRefused
    ? 'You have read this book, so it stays in the library.'
    : held
      ? `${held.placed.book.title} over ${held.row.name || 'Wishlist'}, position ${String(held.row.books.indexOf(held.placed) + 1)} of ${String(held.row.books.length)}`
      : null

  const isHoveringPlace = view.heldItemId !== null && !drag.isDragging
  const heldSpotY = held?.y
  const reveal = useEffectEvent(() => {
    if (held) revealBoard(held)
  })
  useEffect(() => {
    if (isHoveringPlace && heldSpotY !== undefined) reveal()
  }, [isHoveringPlace, heldSpotY])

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

  const awayIds = useStableIds([...carried.map((each) => each.book.itemId), ...(shown ? [shown.itemId] : [])])
  const isLit = view.isLoaded && !view.failure
  const refusal = view.isRefused
    ? 'You have read this book. It stays in the library.'
    : view.notice?.isFromCart
      ? view.notice.text
      : null
  const note = view.notice && !view.notice.isFromCart && !view.failure ? view.notice.text : (view.failure ? `${view.failure} Pull the lamp cord to try again.` : null)
  const onScroll = useCallback(() => {
    setScroll(bookcaseScroller.current?.scrollTop ?? 0)
  }, [])

  return (
    <main
      ref={room}
      className="room"
      data-scale
      tabIndex={-1}
      data-busy={drag.isDragging || view.isDusterInHand}
      style={{ '--mm': `${String(mm)}px`, '--lamp-x': `${String(geometry.lampX)}px`, outline: 'none' } as CSSProperties}
      onKeyDown={onRoomKey}
      onPointerDownCapture={onRoomPress}
      onPointerUpCapture={onRoomRelease}
    >
      <h1 className="visually-hidden">Art Library</h1>
      <p id="book-help" className="visually-hidden">
        Enter opens the book. Space lifts it, the arrow keys carry it, Space puts it down, and Escape puts it back.
      </p>
      <p className="visually-hidden" aria-live="polite">
        {heldText ?? announcement}
      </p>

      <div className="room-objects" inert={isReading}>
        <div className="wall" />
        <div className="floor" />
        <div className="bookcase-shadow" style={bookcase} />
        <div className="bookcase-inside" style={opening} />
        <div className="bookcase-frame" style={bookcase}>
          <div className="cornice" />
          <div className="bookcase-base">
            {Array.from({ length: geometry.bays * 4 }, (_, index) => (
              <div key={index} className="catalog-drawer" style={{ '--grain': `${String(index * -211)}px` } as CSSProperties} />
            ))}
          </div>
        </div>

        <div
          ref={bookcaseScroller}
          className="bookcase-scroller"
          onScroll={onScroll}
          style={{
            ...opening,
            perspective: camera.distance,
            perspectiveOrigin: `${String(camera.x - opening.left)}px ${String(camera.y - opening.top)}px`,
          }}
        >
          <div className="bookcase-content" style={{ height: rows * geometry.rowHeight }}>
            {sections.map(({ row, bay, start }, index) => (
              <div key={row.id} className="bookcase-content" style={{ height: 0 }}>
                <BookRow
                  row={row}
                  label={`${row.name}, ${String(row.books.length)} books`}
                  left={geometry.bayLeft(bay)}
                  start={start}
                  seed={index * 5 + 1}
                  width={geometry.bayWidth}
                  rowHeight={geometry.rowHeight}
                  scale={mm}
                  awayIds={awayIds}
                  openId={shown?.itemId ?? null}
                  tabStop={findTabStop(row.books, focusedIds[row.id])}
                  landing={landing}
                  tidyUp={view.lastTidyUp?.shelfId === row.id ? view.lastTidyUp.number : 0}
                  actions={actions}
                  sign={row.name}
                  isAimed={view.dustedShelfId === row.id}
                />
              </div>
            ))}
            {Array.from({ length: geometry.bays + 1 }, (_, index) => (
              <div
                key={index}
                className="stile"
                style={{ left: index * (geometry.bayWidth + tokens['size.stile'] * mm), backgroundPosition: `0 0, ${String(index * 61)}px 0` }}
              />
            ))}
            {view.isLoaded &&
              ends.map(
                (end, bay) =>
                  end < rows && (
                    <div
                      key={bay}
                      className="cabinet"
                      style={{
                        left: geometry.bayLeft(bay),
                        top: end * geometry.rowHeight,
                        width: geometry.bayWidth,
                        height: (rows - end) * geometry.rowHeight,
                      }}
                    >
                      <div className="cabinet-door" style={{ '--grain': '-40px' } as CSSProperties} />
                      <div className="cabinet-door" style={{ '--grain': '-130px' } as CSSProperties} />
                    </div>
                  ),
              )}
          </div>
        </div>

        {rows > geometry.visibleRows && (
          <ScrollSlider
            geometry={geometry}
            share={geometry.visibleRows / rows}
            position={scroll / ((rows - geometry.visibleRows) * geometry.rowHeight)}
            onMove={(position) => {
              bookcaseScroller.current?.scrollTo({
                top: position * (rows - geometry.visibleRows) * geometry.rowHeight,
              })
            }}
          />
        )}

        <Cart row={view.cart} geometry={geometry} refusal={refusal} scroller={cartScroller}>
          <div className="bookcase-content" style={{ height: view.cart.boards * geometry.rowHeight }}>
            <BookRow
              row={view.cart}
              label={`Wishlist cart, ${String(view.cart.books.length)} books`}
              left={0}
              start={0}
              seed={17}
              width={cart.width - 2 * tokens['size.cart-post'] * mm}
              rowHeight={geometry.rowHeight}
              scale={mm}
              awayIds={awayIds}
              openId={shown?.itemId ?? null}
              tabStop={findTabStop(view.cart.books, focusedIds[CART])}
              landing={landing}
              tidyUp={0}
              actions={actions}
              sign={null}
            />
          </div>
        </Cart>

        <Lamp
          x={geometry.lampX}
          isLit={isLit}
          failure={view.failure ?? null}
          onPull={() => {
            model.reload()
          }}
        />
        <AnimatePresence>{note && <PinnedNote key={note} x={geometry.lampX} text={note} />}</AnimatePresence>

        <Duster
          geometry={geometry}
          isInHand={view.isDusterInHand}
          shelf={view.dustedShelfId ? shelfRect(view.dustedShelfId) : null}
          sweep={sweep}
          handle={duster}
          onTake={takeDuster}
          onSort={tidyUp}
          onHang={hangDuster}
          onNextShelf={(step) => {
            const index = sections.findIndex(({ row }) => row.id === view.dustedShelfId)
            aimDuster(sections[index + step]?.row.id)
          }}
        />
      </div>

      <motion.div
        className="light light-reading"
        initial={false}
        animate={{ opacity: isReading ? 1 : 0 }}
        transition={{ duration: seconds('motion.light') }}
      />

      {carried.map(({ number, book, from }) => {
        const isHeld = view.heldItemId === book.itemId
        const goal: Goal = !isHeld ? 'land' : drag.isDragging ? 'follow' : 'hover'
        return (
          <CarriedBook
            key={number}
            {...{ book, geometry, goal }}
            grip={drag.grip}
            from={from}
            spot={findSpot(scene, book.itemId)}
            toPoint={(each) => toScreen(scene, each, getScrolls())}
            scroll={scroll}
            isRefused={isHeld && view.isRefused}
            onLanded={() => {
              setCarried((all) => all.filter((each) => each.number !== number))
              setLanding({ itemId: book.itemId, number: (landing?.number ?? 0) + 1 })
              if (focusAfterLanding.current === book.itemId) {
                focusAfterLanding.current = null
                setFocusRequest({ itemId: book.itemId })
              }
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
          onReturned={onReturned}
        />
      )}

      <div className="light light-lamp" />
      <motion.div
        className="light light-off"
        initial={{ opacity: 1 }}
        animate={{ opacity: isLit ? [1, 0.25, 0.7, 0] : 1 }}
        transition={{ duration: seconds('motion.light'), times: isLit ? [0, 0.22, 0.4, 1] : [0] }}
      />
    </main>
  )
}

function selectorOf(itemId: string): string {
  return `[data-item="${CSS.escape(itemId)}"]`
}

function nextNumber(carried: Carried[]): number {
  return Math.max(0, ...carried.map((each) => each.number)) + 1
}
