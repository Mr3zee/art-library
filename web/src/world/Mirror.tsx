import type { BookcaseView, PlacedBookView, RowView } from 'art-library-client'
import { memo, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { useLatest } from '../useLatest.ts'
import type { ItemKind, Position } from './books/itemKind.ts'
import { placedPosition } from './books/positions.ts'
import { t } from '../texts/texts.ts'
import { isTurnKey } from './useKeys.ts'
import { onKeyboardChange } from './keyboard.ts'
import { itemsOf, rowsOf, type Step } from './library.ts'
import type { GroupItem, Item, MenuItem, RoomItem, SliderItem } from './objects/RoomObject.ts'

const NO_ROWS: readonly RowView[] = []
/** Shift with an arrow key leads to the next room, wherever the focus is. */
const isForRoom = ({ key, shiftKey }: Pick<KeyboardEvent, 'key' | 'shiftKey'>) => shiftKey && (key === 'ArrowLeft' || key === 'ArrowRight')

const STEPS: Record<string, Step> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end' }

/** A type and not an interface, because `useLatest` takes any record of functions. */
export type BookActions = {
  onOpen: (itemId: string) => void
  onLift: (itemId: string) => void
  onTurn: (itemId: string) => void
  onStep: (itemId: string, step: Step) => void
  /** @param isShown the room brings the item into the view. The mark of the focus is another question, see `keyboard.ts`. */
  onFocusBook: (itemId: string | null, isShown: boolean) => void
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
  /** The room is the one of a friend. The mirror names the friend at each book, and the user can't move a book. */
  owner?: { name: string; address: string; status: string | null } | null
  /** The text of an item for a screen reader. */
  describe: ItemKind['describe']
  describeRow: ItemKind['describeRow']
  onFocusItem: (name: string | null) => void
  /** Something is in front of the room when this mirror is new. So its books come in parts, and no frame gets long. */
  isCovered: boolean
  /** Tells if all books are there. */
  onFill: (isFull: boolean) => void
}

/** With so many new books in one frame, the motion of the door stays smooth. */
const BOOKS_IN_A_FRAME = 100

/** The rows that the mirror has now. The new ones come in the next frames, and a row that is there stays. */
function useRowsInParts(rows: readonly RowView[], isInParts: boolean, onFill: (isFull: boolean) => void): readonly RowView[] {
  /** The IDs of the rows that are there, or `null` when all rows come at once. */
  const [there, setThere] = useState<ReadonlySet<string> | null>(() => (isInParts ? withNextRows(new Set(), rows) : null))
  const isFull = !there || rows.every(({ id }) => there.has(id))
  useLayoutEffect(() => {
    onFill(isFull)
  }, [isFull, onFill])
  useEffect(() => {
    if (!there || isFull) return
    const request = requestAnimationFrame(() => {
      setThere(withNextRows(there, rows))
    })
    return () => {
      cancelAnimationFrame(request)
    }
  }, [there, isFull, rows])
  return isFull ? rows : rows.filter(({ id }) => there.has(id))
}

/** At least one more row, also when it has more books than a part. */
function withNextRows(there: ReadonlySet<string>, rows: readonly RowView[]): ReadonlySet<string> {
  const next = new Set(there)
  let count = 0
  for (const { id, books } of rows) {
    if (next.has(id)) continue
    if (count > 0 && count + books.length > BOOKS_IN_A_FRAME) break
    count += books.length
    next.add(id)
  }
  return next
}

/**
 * The room as real elements, for the keyboard and for screen readers: each shelf is a list with all its books, and each
 * object is a button, a switch, or a slider. The elements aren't visible. The 3D scene shows the focus.
 */
export function Mirror(props: MirrorProps) {
  const { view, tabStops, isVisible, onFocusItem, owner = null } = props
  const actions: BookActions = useLatest({
    onOpen: props.onOpen,
    onLift: props.onLift,
    onTurn: props.onTurn,
    onStep: props.onStep,
    onFocusBook: props.onFocusBook,
  })
  const marks = useLatest({ onFocusItem })
  const root = useRef<HTMLDivElement>(null)
  // The thing with the focus gets its mark with the first key, and loses it with the next press of the pointer.
  useEffect(() => onKeyboardChange((isMoving) => {
    const { activeElement: active } = document
    if (!(active instanceof HTMLElement) || !root.current?.contains(active)) return
    const { item, object } = active.dataset
    if (item !== undefined) actions.onFocusBook(item, isMoving)
    else if (object !== undefined) marks.onFocusItem(isMoving ? object : null)
  }), [actions, marks])
  const rows = useRowsInParts(props.isClosed ? NO_ROWS : rowsOf(view).filter((row) => row !== view.cart || view.hasCart), props.isCovered, props.onFill)
  return (
    <div ref={root} className={isVisible ? 'mirror mirror-visible' : 'mirror'} inert={props.isInert}>
      {owner && <h2>{`Library of ${owner.name}, ${owner.address}`}</h2>}
      {owner && <p role="status">{owner.status}</p>}
      <p id="book-help">
        {owner ? t('room.help.guest.spoken') : t('room.help.spoken')}
      </p>
      {!view.isLoaded && !view.failure && !props.isClosed && <p role="status">The library is loading.</p>}
      <div className="mirror-cards">
        <div inert={props.isAtDesk}>
          {rows.map((row) => (
            <Row
              key={row.id}
              row={row}
              label={props.describeRow(row === view.cart ? null : row.name, itemsOf(row).length)}
              tabStop={tabStops[row.id] ?? null}
              awayId={props.awayId}
              ownerName={owner?.name ?? null}
              describe={props.describe}
              actions={actions}
            />
          ))}
        </div>
        {isVisible ? <Cards items={props.items} onFocusItem={onFocusItem} /> : props.items.map((item) => <RoomElement key={item.name} item={item} onFocusItem={onFocusItem} />)}
      </div>
    </div>
  )
}

function RoomElement({ item, onFocusItem }: ItemProps<RoomItem>) {
  if (item.role === 'menu') return <Menu menu={item} onFocusItem={onFocusItem} />
  if (item.role === 'group') return <Group group={item} onFocusItem={onFocusItem} />
  return <ItemElement item={item} onFocusItem={onFocusItem} />
}

/** The label of a shelf, a new shelf, and the duster change the shelves. */
const isOfShelves = ({ name }: Item) => name.startsWith('label ') || name === 'spare' || name === 'duster'

/** The things of the room on the visible page: cards with lists, like the ones of the shelves. A group before the first thing stays before it, for example the rooms of the first question. A slider moves only the view of the room, so it isn't here. */
function Cards({ items, onFocusItem }: { items: readonly RoomItem[]; onFocusItem: (name: string | null) => void }) {
  const things = items.filter((item) => item.role === 'button' || item.role === 'switch')
  const cards = [
    { title: t('room.lists.shelves'), items: things.filter(isOfShelves) },
    { title: t('room.lists.things'), items: things.filter((item) => !isOfShelves(item)) },
  ]
  const first = items.findIndex((item) => item.role === 'button' || item.role === 'switch')
  const groups = (from: number, to?: number) => items.slice(from, to).map((item) => (item.role === 'menu' || item.role === 'group') && <RoomElement key={item.name} item={item} onFocusItem={onFocusItem} />)
  return (
    <>
      {groups(0, Math.max(0, first))}
      {cards.map(({ title, items }) => items.length > 0 && (
        <section key={title} aria-label={title}>
          <h2>{title}</h2>
          <ul>
            {items.map((item) => <li key={item.name}><ItemElement item={item} onFocusItem={onFocusItem} /></li>)}
          </ul>
        </section>
      ))}
      {groups(Math.max(0, first))}
    </>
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
        if (isForRoom(event)) return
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
    if (isForRoom(event)) return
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
          // Also for the pointer: the room brings the item into the view. The engine draws the mark only for the keyboard.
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
      {group.note !== undefined && <p>{group.note}</p>}
      <ul>
        {items.map((item, index) => (
          <li key={item.name}>
            <button
              type="button"
              data-object={item.name}
              tabIndex={group.hasTabStops || item.name === current ? 0 : -1}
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
                if (isForRoom(event) || group.hasTabStops) return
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
  ownerName: string | null
  describe: ItemKind['describe']
  actions: BookActions
}

/** A change of the library renders only the rows that changed. */
const Row = memo(function Row({ row, label, tabStop, awayId, ownerName, describe, actions }: RowProps) {
  const books = itemsOf(row)
  const stop = books.some(({ book }) => book.itemId === tabStop) ? tabStop : books[0]?.book.itemId
  return (
    <section aria-label={label} data-row={row.id}>
      <h2>{label}</h2>
      <ul>
        {books.map((placed, index) => (
          <Book
            key={placed.book.itemId}
            placed={placed}
            placeInStack={placeInStack(row.books, placed)}
            position={index + 1}
            count={books.length}
            isTabStop={placed.book.itemId === stop}
            isAway={placed.book.itemId === awayId}
            ownerName={ownerName}
            describe={describe}
            actions={actions}
          />
        ))}
      </ul>
    </section>
  )
})

/** The place of a lying item in its stack, from 1 at the bottom, or 0 for an item that is in no stack. */
function placeInStack(books: readonly PlacedBookView[], { stackId, belowMm }: PlacedBookView): number {
  if (stackId == null) return 0
  const stack = books.filter((other) => other.stackId === stackId)
  return stack.length === 1 ? 0 : 1 + stack.filter((other) => other.belowMm < belowMm).length
}

/** How an item is on its board. A standing one needs no words. */
function positionText(item: string, position: Position, place: number): string {
  if (position === 'face-out') return t('room.item.face-out.spoken', { item })
  if (position === 'standing') return item
  return place === 0 ? t('room.item.lying.spoken', { item }) : t('room.item.in-stack.spoken', { item, place })
}

interface BookProps {
  placed: PlacedBookView
  placeInStack: number
  position: number
  count: number
  isTabStop: boolean
  isAway: boolean
  ownerName: string | null
  describe: ItemKind['describe']
  actions: BookActions
}

const Book = memo(function Book({ placed, placeInStack, position, count, isTabStop, isAway, ownerName, describe, actions }: BookProps) {
  const { book } = placed
  const { itemId } = book
  const text = positionText(describe(book), placedPosition(placed), placeInStack)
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
          if (isForRoom(event)) return
          const step = STEPS[event.key]
          if (event.key === ' ' || event.key === 'm') actions.onLift(itemId)
          else if (isTurnKey(event)) actions.onTurn(itemId)
          else if (event.key === 'Enter') actions.onOpen(itemId)
          else if (step) actions.onStep(itemId, step)
          else return
          event.preventDefault()
          // The same key press must not reach the listener for the book in the hand.
          event.stopPropagation()
        }}
      >
        {ownerName === null ? text : `${text}, in the library of ${ownerName}`}
      </button>
    </li>
  )
})
