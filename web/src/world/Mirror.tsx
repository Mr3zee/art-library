import type { BookcaseView, PlacedBookView, RowView } from 'art-library-client'
import { memo, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { useLatest } from '../useLatest.ts'
import { describeBook } from './books/text.ts'
import { rowsOf, type Step } from './library.ts'
import type { GroupItem, Item, MenuItem, RoomItem, SliderItem } from './objects/RoomObject.ts'

const STEPS: Record<string, Step> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end' }

/** A type and not an interface, because `useLatest` takes any record of functions. */
export type BookActions = {
  onOpen: (itemId: string) => void
  onLift: (itemId: string) => void
  onStep: (itemId: string, step: Step) => void
  onFocusBook: (itemId: string | null, isVisible: boolean) => void
}

interface MirrorProps extends BookActions {
  view: BookcaseView
  /** The objects of the room, see `objects/RoomObject.ts`. */
  items: readonly RoomItem[]
  /** The book of each row that had the focus last. It is the only tab stop of the row. */
  tabStops: Record<string, string>
  /** The reader has a book, so the room isn't active. */
  isInert: boolean
  /** Without the 3D scene, the lists are visible. */
  isVisible: boolean
  /** The reader is at the front desk, so the shelves aren't active. */
  isAtDesk: boolean
  /** Nobody is signed in, so there are no shelves. */
  isClosed: boolean
  awayId: string | null
  onFocusItem: (name: string | null) => void
}

/**
 * The room as real elements, for the keyboard and for screen readers: each shelf is a list with all its books, and each
 * object is a button, a switch, or a slider. The elements aren't visible. The 3D scene shows the focus.
 */
export function Mirror(props: MirrorProps) {
  const { view, tabStops, isVisible, onFocusItem } = props
  const actions: BookActions = useLatest({
    onOpen: props.onOpen,
    onLift: props.onLift,
    onStep: props.onStep,
    onFocusBook: props.onFocusBook,
  })
  return (
    <div className={isVisible ? 'mirror mirror-visible' : 'mirror'} inert={props.isInert}>
      <p id="book-help">Enter opens the book. Space lifts it, the arrow keys carry it, Space puts it down, Escape puts it back, and Delete puts it into the crate to give it away.</p>
      {!view.isLoaded && !view.failure && !props.isClosed && <p role="status">The library is loading.</p>}
      <div inert={props.isAtDesk}>
        {!props.isClosed && rowsOf(view).map((row) => (
          <Row
            key={row.id}
            row={row}
            label={row === view.cart ? `Wishlist cart, ${String(row.books.length)} books` : `${row.name}, ${String(row.books.length)} books`}
            tabStop={tabStops[row.id] ?? null}
            awayId={props.awayId}
            actions={actions}
          />
        ))}
      </div>
      {props.items.map((item) =>
        item.role === 'menu' ? <Menu key={item.name} menu={item} onFocusItem={onFocusItem} /> : item.role === 'group' ? <Group key={item.name} group={item} onFocusItem={onFocusItem} /> : <ItemElement key={item.name} item={item} onFocusItem={onFocusItem} />,
      )}
    </div>
  )
}

interface ItemProps<I> {
  item: I
  onFocusItem: (name: string | null) => void
}

function ItemElement({ item, onFocusItem }: ItemProps<Item>) {
  const focus = {
    onFocus: (event: FocusEvent) => {
      if (event.currentTarget.matches(':focus-visible')) onFocusItem(item.name)
    },
    onBlur: () => {
      onFocusItem(null)
    },
  }
  if (item.role === 'slider') return <Slider item={item} {...focus} />
  return (
    <button
      type="button"
      data-object={item.name}
      {...(item.role === 'switch' ? { role: 'switch', 'aria-checked': item.isOn } : { 'aria-expanded': item.isExpanded })}
      {...focus}
      onClick={item.useWithKeys ?? item.use}
    >
      {item.label}
    </button>
  )
}

/** The keys of a slider: one step, two steps, and the two ends. */
function Slider({ item, ...focus }: { item: SliderItem; onFocus: (event: FocusEvent) => void; onBlur: () => void }) {
  const { value, last } = item
  const steps: Record<string, number> = { ArrowDown: value + 1, ArrowRight: value + 1, ArrowUp: value - 1, ArrowLeft: value - 1, PageDown: value + 2, PageUp: value - 2, Home: 0, End: last }
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={item.label}
      aria-orientation="vertical"
      aria-valuemin={1}
      aria-valuemax={last + 1}
      aria-valuenow={value + 1}
      aria-valuetext={item.valueText}
      data-object={item.name}
      {...focus}
      onKeyDown={(event) => {
        const next = steps[event.key]
        if (next === undefined) return
        item.set(Math.max(0, Math.min(last, next)))
        event.preventDefault()
        event.stopPropagation()
      }}
    />
  )
}

/** A menu takes the focus when it appears, for example the tags of the duster. */
function Menu({ menu, onFocusItem }: { menu: MenuItem; onFocusItem: (name: string | null) => void }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    root.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [])
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (step) {
      const items = [...(root.current?.querySelectorAll('button') ?? [])]
      const current = items.findIndex((item) => item === document.activeElement)
      items[(current + step + items.length) % items.length]?.focus({ preventScroll: true })
    } else if (event.key === 'ArrowDown') menu.onStep(1)
    else if (event.key === 'ArrowUp') menu.onStep(-1)
    else if (event.key === 'Tab') menu.onLeave()
    else return
    event.preventDefault()
  }
  return (
    <div ref={root} role="menu" aria-label={menu.label} onKeyDown={onKeyDown}>
      {menu.items.map((item, index) => (
        <button
          key={item.name}
          type="button"
          role="menuitem"
          tabIndex={index === 0 ? 0 : -1}
          onFocus={() => {
            onFocusItem(item.name)
          }}
          onClick={item.use}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

/** One stop of the Tab key. The arrow keys go from one item to the next, and the last one keeps the stop. */
function Group({ group, onFocusItem }: { group: GroupItem; onFocusItem: (name: string | null) => void }) {
  const { items } = group
  const [stop, setStop] = useState<string | null>(null)
  const current = items.some(({ name }) => name === stop) ? stop : items[0]?.name
  return (
    <section aria-label={group.label} data-group={group.name}>
      <h2>{group.label}</h2>
      <ul>
        {items.map((item, index) => (
          <li key={item.name}>
            <button
              type="button"
              data-object={item.name}
              tabIndex={item.name === current ? 0 : -1}
              aria-expanded={item.isExpanded}
              onFocus={(event) => {
                setStop(item.name)
                if (event.currentTarget.matches(':focus-visible')) onFocusItem(item.name)
              }}
              onBlur={() => {
                onFocusItem(null)
              }}
              onClick={item.useWithKeys ?? item.use}
              onKeyDown={(event) => {
                const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: items.length - 1 }[event.key]
                if (event.key === ' ' && item.lift) item.lift()
                else if (next !== undefined) event.currentTarget.closest('ul')?.querySelectorAll('button')[next]?.focus({ preventScroll: true })
                else return
                event.preventDefault()
                event.stopPropagation()
              }}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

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
          <Book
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

interface BookProps {
  placed: PlacedBookView
  position: number
  count: number
  isTabStop: boolean
  isAway: boolean
  actions: BookActions
}

const Book = memo(function Book({ placed: { book }, position, count, isTabStop, isAway, actions }: BookProps) {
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
