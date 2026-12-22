import type { BookcaseView, PlacedBookView, RowView } from 'art-library-client'
import { memo, useEffect, useRef, type KeyboardEvent } from 'react'
import { useLatest } from '../useLatest.ts'
import { describeBook } from './books/text.ts'
import type { ObjectName } from './objects/Hotspot.ts'
import { SORTS } from './objects/DusterObject.ts'
import { rowsOf, type Step } from './library.ts'

const STEPS: Record<string, Step> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end' }

export interface MirrorActions {
  onOpen: (itemId: string) => void
  onLift: (itemId: string) => void
  onStep: (itemId: string, step: Step) => void
  onFocusBook: (itemId: string | null, isVisible: boolean) => void
  onFocusObject: (name: ObjectName | null) => void
  onUse: (name: ObjectName) => void
  onTakeDuster: () => void
  onHangDuster: () => void
  onNextShelf: (step: 1 | -1) => void
}

interface MirrorProps extends MirrorActions {
  view: BookcaseView
  /** The book of each row that had the focus last. It is the only tab stop of the row. */
  tabStops: Record<string, string>
  isSoundOn: boolean
  isLampOn: boolean
  /** The reader has a book, so the room isn't active. */
  isInert: boolean
  /** Without the 3D scene, the lists are visible. */
  isVisible: boolean
  drawers: number
  /** The levers of the bookcase and of the cart. */
  levers: LeverProps[]
  openDrawer: number | null
  awayId: string | null
}

/**
 * The room as real elements, for the keyboard and for screen readers: each shelf is a list with all its books, and each
 * object is a button. The elements aren't visible. The 3D scene shows the focus.
 */
export function Mirror(props: MirrorProps) {
  const { view, tabStops, isVisible, openDrawer, drawers } = props
  const actions: BookActions = useLatest({
    onOpen: props.onOpen,
    onLift: props.onLift,
    onStep: props.onStep,
    onFocusBook: props.onFocusBook,
  })
  const object = (name: ObjectName) => ({
    onFocus: (event: React.FocusEvent) => {
      if (event.currentTarget.matches(':focus-visible')) props.onFocusObject(name)
    },
    onBlur: () => {
      props.onFocusObject(null)
    },
    onClick: () => {
      props.onUse(name)
    },
  })
  const dusted = view.shelves.find((row) => row.id === view.dustedShelfId)
  return (
    <div className={isVisible ? 'mirror mirror-visible' : 'mirror'} inert={props.isInert}>
      <p id="book-help">Enter opens the book. Space lifts it, the arrow keys carry it, Space puts it down, and Escape puts it back.</p>
      {rowsOf(view).map((row) => (
        <Row
          key={row.id}
          row={row}
          label={row === view.cart ? `Wishlist cart, ${String(row.books.length)} books` : `${row.name}, ${String(row.books.length)} books`}
          tabStop={tabStops[row.id] ?? null}
          awayId={props.awayId}
          actions={actions}
        />
      ))}
      {props.levers.map((lever) => (
        <LeverSlider key={lever.name} {...lever} {...object(lever.name)} />
      ))}
      <button type="button" role="switch" aria-checked={props.isLampOn} data-object="lamp" {...object('lamp')}>
        Lamp. To turn it on also loads the library again.
      </button>
      <button type="button" role="switch" aria-checked={props.isSoundOn} data-object="bell" {...object('bell')}>
        Sounds
      </button>
      <button
        type="button"
        data-object="duster"
        {...object('duster')}
        onClick={props.onTakeDuster}
      >
        Feather duster: tidy up a shelf
      </button>
      {Array.from({ length: drawers }, (_, index) => (
        <button key={index} type="button" aria-expanded={openDrawer === index} data-object={`drawer-${String(index)}`} {...object(`drawer-${String(index)}`)}>
          Card catalog, drawer {index + 1}
        </button>
      ))}
      {view.notice && !view.notice.isFromCart && (
        <button type="button" data-object="note" {...object('note')}>
          Take the note away: {view.notice.text}
        </button>
      )}
      {dusted && <SortMenu key={dusted.id} name={dusted.name} {...props} />}
    </div>
  )
}

export interface LeverProps {
  name: 'lever' | 'cart-lever'
  label: string
  /** The first visible shelf, from 0, and the last one. */
  shelf: number
  lastShelf: number
  /** The names of the shelves in the view. */
  text: string
  onMove: (shelf: number) => void
}

/** The keys of the lever: one shelf, two shelves, and the two ends. */
function LeverSlider({ name, label, shelf, lastShelf, text, onMove, onFocus, onBlur }: LeverProps & { onFocus: (event: React.FocusEvent) => void; onBlur: () => void }) {
  const steps: Record<string, number> = { ArrowDown: shelf + 1, ArrowRight: shelf + 1, ArrowUp: shelf - 1, ArrowLeft: shelf - 1, PageDown: shelf + 2, PageUp: shelf - 2, Home: 0, End: lastShelf }
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={1}
      aria-valuemax={lastShelf + 1}
      aria-valuenow={shelf + 1}
      aria-valuetext={`${String(shelf + 1)} of ${String(lastShelf + 1)}${text ? `: ${text}` : ''}`}
      data-object={name}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={(event) => {
        const next = steps[event.key]
        if (next === undefined) return
        onMove(Math.max(0, Math.min(lastShelf, next)))
        event.preventDefault()
        event.stopPropagation()
      }}
    />
  )
}

/** The five tags of the duster. */
function SortMenu({ name, onUse, onFocusObject, onHangDuster, onNextShelf }: { name: string } & MirrorActions) {
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    menu.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [])
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (step) {
      const items = [...(menu.current?.querySelectorAll('button') ?? [])]
      const current = items.findIndex((item) => item === document.activeElement)
      items[(current + step + items.length) % items.length]?.focus({ preventScroll: true })
    } else if (event.key === 'ArrowDown') onNextShelf(1)
    else if (event.key === 'ArrowUp') onNextShelf(-1)
    else if (event.key === 'Tab') onHangDuster()
    else return
    event.preventDefault()
  }
  return (
    <div ref={menu} role="menu" aria-label={`Sort the shelf ${name}`} onKeyDown={onKeyDown}>
      {SORTS.map(({ sort, label }, index) => (
        <button
          key={sort}
          type="button"
          role="menuitem"
          tabIndex={index === 0 ? 0 : -1}
          onFocus={() => {
            onFocusObject(`tag-${String(index)}`)
          }}
          onClick={() => {
            onUse(`tag-${String(index)}`)
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

type BookActions = Pick<MirrorActions, 'onOpen' | 'onLift' | 'onStep' | 'onFocusBook'>

interface RowProps {
  row: RowView
  label: string
  tabStop: string | null
  awayId: string | null
  actions: BookActions
}

/** A change of the library renders only the rows that changed. */
const Row = memo(function Row({ row, label, tabStop, awayId, actions }: RowProps) {
  const stop = row.books.some(({ book }) => book.itemId === tabStop) ? tabStop : row.books[0]?.book.itemId
  return (
    <section aria-label={label} data-row={row.id}>
      <h2>{label}</h2>
      <ul>
        {row.books.map((placed, index) => (
          <Item
            key={placed.book.itemId}
            placed={placed}
            position={index + 1}
            count={row.books.length}
            isTabStop={placed.book.itemId === stop}
            isAway={placed.book.itemId === awayId}
            actions={actions}
          />
        ))}
      </ul>
    </section>
  )
})

interface ItemProps {
  placed: PlacedBookView
  position: number
  count: number
  isTabStop: boolean
  isAway: boolean
  actions: BookActions
}

const Item = memo(function Item({ placed: { book }, position, count, isTabStop, isAway, actions }: ItemProps) {
  const { itemId } = book
  return (
    <li aria-posinset={position} aria-setsize={count}>
      <button
        type="button"
        data-item={itemId}
        aria-describedby="book-help"
        aria-hidden={isAway}
        tabIndex={isTabStop ? 0 : -1}
        onFocus={(event) => {
          actions.onFocusBook(itemId, event.currentTarget.matches(':focus-visible'))
        }}
        onBlur={() => {
          actions.onFocusBook(null, false)
        }}
        onClick={() => {
          actions.onOpen(itemId)
        }}
        onKeyDown={(event) => {
          const step = STEPS[event.key]
          if (event.key === ' ' || event.key === 'm') actions.onLift(itemId)
          else if (event.key === 'Enter') actions.onOpen(itemId)
          else if (step) actions.onStep(itemId, step)
          else return
          event.preventDefault()
          // The same key press must not reach the listener for the book in the hand.
          event.stopPropagation()
        }}
      >
        {describeBook(book)}
      </button>
    </li>
  )
})
